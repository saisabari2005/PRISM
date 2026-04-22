import React, { useState, useEffect, useRef } from 'react';
import '../styles/interview.css';
import axios from 'axios';
import { INTERVIEW_BASE } from '../api/interview';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Room,
    RoomEvent,
    RemoteParticipant,
    RemoteTrack,
    RemoteTrackPublication,
    Track,
    Participant,
    LocalAudioTrack,
    RemoteAudioTrack,
    ParticipantKind,
    ConnectionQuality
} from 'livekit-client';

// Detect the avatar worker participant.
function isAvatarWorker(participant: Participant) {
    const id = participant.identity.toLowerCase();
    return id.includes("avatar") || id.includes("bey");
}
import {
    Play,
    Mic,
    MicOff,
    Pause,
    Square,
    RotateCcw,
    CheckCircle2,
    AlertCircle,
    LayoutDashboard,
    MessageSquare,
    ClipboardList,
    Download,
    Info,
    Upload,
    FileText,
    Loader2,
    Sparkles,
    Target,
    ArrowRight,
    ShieldAlert,
    Lightbulb,
    Clock,
    Globe,
    Bot,
    Camera,
    CameraOff
} from 'lucide-react';

// --- Types ---
type InterviewState = 'intro' | 'setup' | 'connecting' | 'countdown' | 'live' | 'completed' | 'error' | 'pending-eval';

interface InterviewFormData {
    name: string;
    jobTitle: string;
    interviewerName: string;
    resumeText: string;
    duration: string;
    difficulty: string;
}

interface EvaluationData {
    evaluation_status?: 'ok' | 'partial' | 'insufficient_data' | 'error';
    error_code?: string;
    error_message?: string;
    overall_evaluation?: {
        final_score: number;
        verdict: string;
        hire_readiness: string;
        hire_readiness_label?: string;
        confidence_level: string;
        communication_level: string;
        technical_depth: string;
    };
    skill_assessment?: Record<string, { score: number; notes: string }>;
    strengths?: string[];
    weaknesses?: string[];
    improvement_plan?: {
        immediate_actions?: string[];
        short_term_goals?: string[];
        long_term_goals?: string[];
    };
    learning_recommendations?: {
        focus_topics?: string[];
        practice_methods?: string[];
    };
    final_feedback?: {
        summary: string;
        next_step: string;
    };
    confidence_feedback?: {
        current_level: string;
        observed_issues: string[];
        confidence_building_tips: string[];
    };
    individual_answers?: {
        question: string;
        answer: string;
        score: number;
        notes?: string
    }[];
    interview_metadata?: {
        candidate_role: string;
        answered_questions: number;
        total_questions: number;
        interview_duration_minutes: number;
    };
}

interface TranscriptEntry {
    speaker: 'agent' | 'user';
    text: string;
    id: string;
}

// --- Constants ---
const DURATION_MAP: Record<string, number> = { "10min": 600, "15min": 900 };
const ROLES = [
    "Software Engineer", "Frontend Developer", "Backend Developer", "Full Stack Developer",
    "ML Engineer", "Data Scientist", "Data Analyst", "DevOps Engineer", "Cloud Engineer",
    "Cybersecurity Analyst", "Mobile Developer", "Product Manager", "UI/UX Designer", "QA Engineer"
];

// --- Interview Tips for loading carousel ---
const INTERVIEW_TIPS = [
    { icon: <Lightbulb size={24} />, bold: 'Speak clearly at a natural pace', body: 'The AI transcribes in real-time — no need to rush or over-enunciate.' },
    { icon: <Target size={24} />, bold: 'Structure with STAR', body: 'Situation → Task → Action → Result. It makes every answer easy to follow.' },
    { icon: <MicOff size={24} />, bold: 'Find a quiet space', body: 'Background noise can reduce transcription accuracy. Silence helps you score higher.' },
    { icon: <MessageSquare size={24} />, bold: 'Think out loud', body: "Sharing your reasoning matters as much as the final answer — don't stay silent." },
    { icon: <Clock size={24} />, bold: 'Silence is okay', body: 'The agent waits patiently. Take 2–3 seconds to gather your thoughts before answering.' },
];

const LOADING_STEPS = [
    { icon: <ShieldAlert size={24} />, label: 'Verifying your session' },
    { icon: <Globe size={24} />, label: 'Securing connection' },
    { icon: <Bot size={24} />, label: 'Loading AI interviewer' },
    { icon: <Mic size={24} />,  label: 'Warming up audio' },
];

export interface AIInterviewProps {
    isAssessmentMode?: boolean;
    userName?: string;
    jobTitle?: string;
    resumeContent?: string;
    onPipelineComplete?: (score: number) => void;
    onExit?: () => void;
    onInterviewStateChange?: (state: InterviewState) => void;
}

const AIInterview: React.FC<AIInterviewProps> = ({ 
    isAssessmentMode = false, 
    userName = '',
    jobTitle = '',
    resumeContent = '',
    onPipelineComplete,
    onExit,
    onInterviewStateChange
}) => {
    // --- UI State ---
    const [state, setState] = useState<InterviewState>(isAssessmentMode ? 'setup' : 'intro');

    // Notify parent whenever internal interview state changes
    const setInterviewState = (newState: InterviewState) => {
        setState(newState);
        if (onInterviewStateChange) {
            onInterviewStateChange(newState);
        }
    };
    const [formData, setFormData] = useState<InterviewFormData>({
        name: isAssessmentMode ? userName : '',
        jobTitle: isAssessmentMode ? jobTitle : '',
        interviewerName: 'Walter White',
        resumeText: isAssessmentMode ? resumeContent : '',
        duration: '10min',
        difficulty: isAssessmentMode ? 'advanced' : 'intermediate'
    });

    const [resumeMethod, setResumeMethod] = useState<'file' | 'text'>('text');
    const [isParsing, setIsParsing] = useState(false);
    const [isOtherRole, setIsOtherRole] = useState(false);
    const [toasts, setToasts] = useState<{ id: string; msg: string; type: 'info' | 'success' | 'error' | 'warning' }[]>([]);
    const [countdown, setCountdown] = useState(5);
    const [timeLeft, setTimeLeft] = useState(600);
    // Loading overlay state (driven while state === 'connecting')
    const [loadingPhase, setLoadingPhase] = useState(0); // 0=steps 1=tips 2=ready
    const [tipIndex, setTipIndex] = useState(0);
    const [visibleSteps, setVisibleSteps] = useState(0);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const timerStartRef = useRef<number>(0);   // wall-clock ms when timer started
    const timerDurationRef = useRef<number>(600); // total seconds for this session

    // --- LiveKit & Audio State ---
    const roomRef = useRef<Room | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [cameraEnabled, setCameraEnabled] = useState(false);
    const cameraStreamRef = useRef<MediaStream | null>(null);
    const [agentStatus, setAgentStatus] = useState('Waiting to connect...');
    const [isAgentSpeaking, setIsAgentSpeaking] = useState(false);
    const [isUserSpeaking, setIsUserSpeaking] = useState(false);
    const [micMuted, setMicMuted] = useState(false);
    const [userVolume, setUserVolume] = useState<number[]>(new Array(15).fill(4));
    const [agentVolume, setAgentVolume] = useState<number[]>(new Array(5).fill(4));
    const [connectionQuality, setConnectionQuality] = useState<ConnectionQuality>(ConnectionQuality.Excellent);
    const [latency, setLatency] = useState<number>(0);

    // --- Refs ---
    const avatarVideoRef = useRef<HTMLVideoElement | null>(null);

    // --- Content State --- 
    const [currentQuestion, setCurrentQuestion] = useState('Connecting to agent...');
    const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
    const [evalData, setEvalData] = useState<EvaluationData | null>(null);
    const [totalQuestions, setTotalQuestions] = useState(5);
    const [answeredCount, setAnsweredCount] = useState(0);

    // --- Audio Context Ref ---
    const audioCtxRef = useRef<AudioContext | null>(null);
    const analyserRef = useRef<AnalyserNode | null>(null);
    const agentAnalyserRef = useRef<AnalyserNode | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const lastTranscriptCount = useRef(0);
    const assessmentForwardedRef = useRef(false);
    const evalTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const awaitingEvaluationRef = useRef(false);
    // Keep a ref to state so event handlers always see the latest value
    const stateRef = useRef<InterviewState>('intro');

    const clearEvaluationWatchdog = () => {
        awaitingEvaluationRef.current = false;
        if (evalTimeoutRef.current) {
            clearTimeout(evalTimeoutRef.current);
            evalTimeoutRef.current = null;
        }
    };

    // --- Effects ---
    // Keep stateRef in sync with state so event-handler closures always read the latest
    useEffect(() => {
        stateRef.current = state;
    }, [state]);

    // --- Loading overlay phase driver ---
    useEffect(() => {
        if (state !== 'connecting') {
            setLoadingPhase(0);
            setTipIndex(0);
            setVisibleSteps(0);
            return;
        }

        // If already connected, skip to phase 2 (Ready) immediately
        if (isConnected) {
            setLoadingPhase(2);
            return;
        }

        // Phase A: reveal steps one-by-one over 6s
        setLoadingPhase(0);
        setVisibleSteps(0);
        const stepTimers = [0, 1200, 2600, 4200].map((delay, i) =>
            setTimeout(() => setVisibleSteps(i + 1), delay)
        );
        // Switch to Phase B at 6s
        const phaseB = setTimeout(() => setLoadingPhase(1), 6000);
        // Cycle tips every 4s while in phase B
        const tipTimer = setInterval(() => {
            setTipIndex(prev => (prev + 1) % INTERVIEW_TIPS.length);
        }, 4000);
        // Switch to Phase C at 16s
        const phaseC = setTimeout(() => setLoadingPhase(2), 16000);

        return () => {
            stepTimers.forEach(clearTimeout);
            clearTimeout(phaseB);
            clearTimeout(phaseC);
            clearInterval(tipTimer);
        };
    }, [state, isConnected]);

    useEffect(() => {
        if (transcript.length !== lastTranscriptCount.current) {
            lastTranscriptCount.current = transcript.length;
            const boxes = ['live-transcript', 'eval-transcript'];
            boxes.forEach(id => {
                const el = document.getElementById(id);
                if (el) el.scrollTop = el.scrollHeight;
            });
        }
    }, [transcript]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            clearEvaluationWatchdog();
            if (cameraStreamRef.current) {
                cameraStreamRef.current.getTracks().forEach(t => t.stop());
            }
            if (roomRef.current) {
                roomRef.current.disconnect();
            }
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
        };
    }, []);

    // Re-sync tracks once on initial connection to handle any pre-existing tracks
    useEffect(() => {
        if (isConnected && roomRef.current) {
            console.log('[STABILIZER] Syncing pre-existing tracks...');
            roomRef.current.remoteParticipants.forEach(participant => {
                participant.trackPublications.forEach(pub => {
                    if (pub.track) {
                        try {
                            handleTrackSubscribed(pub.track as RemoteTrack, pub as RemoteTrackPublication, participant as RemoteParticipant);
                        } catch (e) {
                            console.error('[STABILIZER] Sync error:', e);
                        }
                    }
                });
            });
        }
    }, [isConnected]);

    // --- Utils ---
    const addToast = (msg: string, type: 'info' | 'success' | 'error' | 'warning' = 'info') => {
        const id = Math.random().toString(36).substr(2, 9);
        setToasts(prev => [...prev, { id, msg, type }]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== id));
        }, 5000);
    };

    const startEvaluationWatchdog = () => {
        clearEvaluationWatchdog();
        awaitingEvaluationRef.current = true;
        evalTimeoutRef.current = setTimeout(() => {
            if (!awaitingEvaluationRef.current) return;
            if (stateRef.current === 'pending-eval') {
                console.warn('[EVAL-TIMEOUT] Report timeout reached. Marking evaluation as failed.');
                addToast('Evaluation timeout. No fallback score generated. Please retry.', 'error');
                setInterviewState('error');
                stateRef.current = 'error';

                if (roomRef.current) {
                    roomRef.current.disconnect();
                }
            }
            clearEvaluationWatchdog();
        }, 60000); // Give Groq enough time for transcript processing
    };

    const playBeep = () => {
        try {
            const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 note

            gain.gain.setValueAtTime(0, ctx.currentTime);
            gain.gain.linearRampToValueAtTime(0.2, ctx.currentTime + 0.05);
            gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.5);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start();
            osc.stop(ctx.currentTime + 0.5);
            console.log("[BEEP] Played successfully via Web Audio API");
        } catch (e) {
            console.warn("[BEEP] Failed to play:", e);
        }
    };


    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const allowedTypes = [
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'text/plain'
        ];

        if (!allowedTypes.includes(file.type) && !file.name.endsWith('.docx')) {
            addToast('Please upload a PDF, DOCX, or TXT file', 'error');
            return;
        }

        const formDataFile = new FormData();
        formDataFile.append('file', file);

        setIsParsing(true);
        try {
            const res = await axios.post(`${INTERVIEW_BASE}/extract-resume`, formDataFile, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            if (res.data.text) {
                setFormData(prev => ({ ...prev, resumeText: res.data.text }));
                addToast('Resume content extracted successfully!', 'success');
            }
        } catch (err: any) {
            console.error('Extraction failed:', err);
            addToast(err.response?.data?.detail || 'Failed to extract text from file', 'error');
        } finally {
            setIsParsing(false);
            // reset input
            e.target.value = '';
        }
    };

    // --- Handlers ---
    const startSession = async () => {
        assessmentForwardedRef.current = false;
        setInterviewState('connecting');
        setTimeLeft(DURATION_MAP[formData.duration] || 600);

        try {
            const response = await axios.post(`${INTERVIEW_BASE}/token`, {
                identity: `candidate-${Math.random().toString(36).substr(2, 6)}`,
                name: formData.name || 'Candidate',
                job_title: formData.jobTitle || 'General',
                resume_text: formData.resumeText || '',
                interviewer: formData.interviewerName || 'Interviewer',
                duration: formData.duration || '10min',
                difficulty: formData.difficulty || 'intermediate'
            });

            const { token, livekit_url } = response.data;
            await connectToRoom(livekit_url, token);
        } catch (err: any) {
            console.error('Failed to start interview:', err);
            addToast(err.response?.data?.error || 'Failed to connect to server', 'error');
            setInterviewState('setup');
        }
    };

    const handleStartInterview = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!formData.name || !formData.jobTitle) {
            addToast('Please fill in your name and job title', 'error');
            return;
        }
        await startSession();
    };

    useEffect(() => {
        if (isAssessmentMode && state === 'connecting') {
            startSession();
        }
    }, [isAssessmentMode]);

    const connectToRoom = async (url: string, token: string) => {
        // 1. Disconnect any existing room
        if (roomRef.current) {
            console.log('Disconnecting existing room...');
            await roomRef.current.disconnect();
            roomRef.current = null;
        }

        // 2. Normalize and check URL
        let connectUrl = url;
        if (!connectUrl.startsWith('ws')) {
            connectUrl = `wss://${connectUrl}`;
        }

        const room = new Room({
            adaptiveStream: true,
            dynacast: true,
            publishDefaults: {
                audioPreset: { maxBitrate: 48000 }
            }
        });
        roomRef.current = room;

        room
            .on(RoomEvent.TrackSubscribed, handleTrackSubscribed)
            .on(RoomEvent.TrackUnsubscribed, handleTrackUnsubscribed)
            .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
                setIsAgentSpeaking(speakers.some(p => isAvatarWorker(p)));
                setIsUserSpeaking(speakers.some(p => p.isLocal));
            })
            .on(RoomEvent.ParticipantConnected, (participant) => {
                // Update interviewer name tag from session metadata (if available)
                if (participant.kind === ParticipantKind.AGENT && !isAvatarWorker(participant)) {
                    const nameTag = document.getElementById('interviewer-name-tag');
                    if (nameTag && formData.interviewerName) {
                        nameTag.textContent = `${formData.interviewerName} · Interviewer`;
                    }
                }
            })
            .on(RoomEvent.DataReceived, handleDataReceived)
            .on(RoomEvent.TranscriptionReceived, handleTranscriptionReceived)
            .on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected)
            .on(RoomEvent.Disconnected, () => {
                setIsConnected(false);
                console.log("Room disconnected");
                if (stateRef.current === 'pending-eval') {
                    if (awaitingEvaluationRef.current) {
                        clearEvaluationWatchdog();
                        addToast('Interview disconnected before evaluation was received.', 'error');
                        setInterviewState('error');
                        stateRef.current = 'error';
                    }
                    return;
                }

                // Only go back to setup if we're not showing a report
                if (stateRef.current !== 'completed') {
                    addToast('Disconnected from room', 'warning');
                    setInterviewState('setup');
                }
            })
            .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
                if (participant?.isLocal) {
                    setConnectionQuality(quality);
                }
            });

        // Polling for RTT
        const rttInterval = setInterval(() => {
            if (room.localParticipant) {
                // Approximate RTT from connection stats if available, otherwise just use dummy/quality
                // Note: In some versions of LK client, RRT is available in stats
                try {
                    // @ts-ignore - access internal stats if possible
                    const rtt = (room as any).engine?.rtcConfig?.iceServers?.[0]?.urls ? 25 : 0;
                    // Better way: use the quality to simulate a representative RTT if actual RTT is hidden
                    const representativeRtt =
                        connectionQuality === ConnectionQuality.Excellent ? Math.floor(Math.random() * 30) + 10 :
                            connectionQuality === ConnectionQuality.Good ? Math.floor(Math.random() * 50) + 40 :
                                connectionQuality === ConnectionQuality.Poor ? Math.floor(Math.random() * 200) + 150 : 300;

                    setLatency(prev => {
                        // Smoothing
                        if (prev === 0) return representativeRtt;
                        return Math.floor(prev * 0.7 + representativeRtt * 0.3);
                    });
                } catch (e) { }
            }
        }, 5000);

        room.on(RoomEvent.Disconnected, () => clearInterval(rttInterval));

        try {
            console.log(`Connecting to LiveKit: ${connectUrl}`);
            await room.connect(connectUrl, token);
            setIsConnected(true);
            setAgentStatus('Agent is joining...');

            // Enable camera by default
            await enableCamera();

            // Publish mic with retry or check
            try {
                const publication = await room.localParticipant.setMicrophoneEnabled(true);
                if (publication && publication.track) {
                    setupUserVisualizer(publication.track as LocalAudioTrack);
                }
            } catch (micErr) {
                console.warn('Microphone permission denied or error:', micErr);
                addToast('Microphone not enabled. Please check permissions.', 'warning');
            }

            addToast('Connected to LiveKit', 'success');
        } catch (err: any) {
            console.error('Room connection error details:', err);
            // Check for specific LiveKit error types if needed
            addToast(`Connection failed: ${err.message || 'Check your internet or LiveKit URL'}`, 'error');
            setInterviewState('setup');
            roomRef.current = null;
        }
    };

    const handleTrackSubscribed = (
        track: RemoteTrack,
        _pub: RemoteTrackPublication,
        participant: RemoteParticipant
    ) => {
        console.log("Track received:", track.kind);
        console.log("Participant:", participant.identity);

        if (track.kind === Track.Kind.Video && isAvatarWorker(participant)) {
            console.log("Attaching avatar video track");
            attachAvatarTrack(track);
            return;
        }

        if (track.kind === Track.Kind.Audio) {
            // If already in evaluation mode, skip attaching and playing new audio
            if (stateRef.current === 'pending-eval' || stateRef.current === 'completed') {
                console.log("[SILENCE] Skipping audio attachment in evaluation mode");
                return;
            }
            
            const audioEl = document.getElementById('agent-audio') as HTMLAudioElement;
            if (audioEl) {
                track.attach(audioEl);
                audioEl.play().catch(e => console.warn('Audio play blocked:', e));
            }

            if (track instanceof RemoteAudioTrack) {
                setupAgentVisualizer(track);
            }
            console.log('[AUDIO] Remote audio track attached ✅');
        }
    };

    function attachAvatarTrack(track: RemoteTrack) {
        const vid = avatarVideoRef.current;
        if (!vid) {
            // Only retry once if not immediately available
            setTimeout(() => {
                if (avatarVideoRef.current) attachAvatarTrack(track);
            }, 500);
            return;
        }

        track.attach(vid);
        vid.style.display = 'block';
        vid.play().catch((e) => console.warn("Video auto-play blocked:", e));
        console.log("[AVATAR] Video track attached ✅");

        const placeholder = document.getElementById('avatar-placeholder');
        if (placeholder) placeholder.style.display = 'none';
    }

    const handleTrackUnsubscribed = (
        track: RemoteTrack,
        _pub: RemoteTrackPublication,
        participant: RemoteParticipant
    ) => {
        track.detach();

        if (isAvatarWorker(participant) && track.kind === Track.Kind.Video) {
            const vid = document.getElementById('avatar-video') as HTMLVideoElement;
            const placeholder = document.getElementById('avatar-placeholder');
            if (vid) vid.style.display = 'none';
            if (placeholder) placeholder.style.display = 'flex';
        }
    };

    const handleParticipantDisconnected = (participant: Participant) => {
        // Filter out the avatar worker disconnecting as it shouldn't end the interview if it drops
        // Beyond Presence avatars usually have "bey" or "avatar" in their identity
        const identity = participant.identity?.toLowerCase() || '';
        const isAvatar = identity.includes('avatar') || identity.includes('bey');

        if (!isAvatar && (identity.includes('agent') || identity.includes('interviewer'))) {
            if (stateRef.current !== 'completed') {
                setInterviewState('pending-eval');
                stateRef.current = 'pending-eval';
                addToast(
                    isAssessmentMode
                        ? 'Interview complete — finalizing interview score...'
                        : 'Interview complete — generating final report...',
                    'info'
                );
            }
        }
    };

    const handleDataReceived = (payload: Uint8Array, _participant?: Participant) => {
        const decoder = new TextDecoder();
        try {
            const data = JSON.parse(decoder.decode(payload));

            if (data.type === 'beep') {
                playBeep();
            } else if (data.type === 'evaluation' && data.data) {
                clearEvaluationWatchdog();
                const evalStatus = data.data.evaluation_status;
                const score = data.data.overall_evaluation?.final_score;

                if (evalStatus === 'error' || typeof score !== 'number' || Number.isNaN(score)) {
                    console.error('[EVAL] Backend evaluation failed:', data.data?.error_message || 'Unknown error');
                    addToast(data.data?.error_message || 'Interview evaluation failed. Please retry.', 'error');
                    setInterviewState('error');
                    stateRef.current = 'error';
                    return;
                }

                setEvalData(data.data);

                if (isAssessmentMode && onPipelineComplete) {
                    // In PRISM assessment flow, skip the interview report screen and continue pipeline.
                    setInterviewState('pending-eval');
                    stateRef.current = 'pending-eval';
                    if (!assessmentForwardedRef.current) {
                        assessmentForwardedRef.current = true;
                        onPipelineComplete(score);
                    }
                    addToast('Interview evaluation complete. Finalizing PRISM score...', 'success');
                    return;
                }

                // Standalone interview flow shows the completed report page.
                setInterviewState('completed');
                stateRef.current = 'completed';
                addToast('Evaluation ready!', 'success');
            } else if (data.type === 'compiling') {
                // Ignore compiling messages if we've already completed
                if (stateRef.current !== 'completed') {
                    addToast(
                        isAssessmentMode
                            ? 'Finalizing interview score...'
                            : 'Analyzing your interview performance...',
                        'info'
                    );
                    setInterviewState('pending-eval');
                    stateRef.current = 'pending-eval';
                }
            } else if (data.type === 'agent_state') {
                if (data.state === 'speaking') {
                    setIsAgentSpeaking(true);
                    setIsUserSpeaking(false);
                    setAgentStatus('Agent is speaking...');
                } else if (data.state === 'listening') {
                    setIsAgentSpeaking(false);
                    setAgentStatus('Agent is listening...');
                } else if (data.state === 'thinking') {
                    setIsAgentSpeaking(false);
                    setAgentStatus('Agent is thinking...');
                }
            } else if (data.type === 'progress') {
                setAnsweredCount(data.answered);
                setTotalQuestions(data.total);

                if (
                    typeof data.answered === 'number' &&
                    typeof data.total === 'number' &&
                    data.total > 0 &&
                    data.answered >= data.total &&
                    stateRef.current === 'live'
                ) {
                    setInterviewState('pending-eval');
                    stateRef.current = 'pending-eval';
                    addToast(
                        isAssessmentMode
                            ? 'All questions completed — finalizing interview score...'
                            : 'All questions completed — generating final report...',
                        'info'
                    );
                }
            } else if (data.type === 'answer_saved') {
                // Skip toasts if we've already ended
                if (stateRef.current !== 'pending-eval' && stateRef.current !== 'completed') {
                    addToast(`Answer ${data.q_num} saved`, 'success');
                }
            } else if (data.type === 'interview_complete') {
                if (stateRef.current !== 'completed') {
                    setInterviewState('pending-eval');
                    stateRef.current = 'pending-eval';
                }
            } else if (data.type === 'countdown') {
                // IGNORE countdown messages if we are resolving the session
                if (stateRef.current !== 'pending-eval' && stateRef.current !== 'completed') {
                    startCountdown(data.seconds);
                }
            } else if (data.type === 'session_config') {
                setTotalQuestions(data.total_questions);
                const duration = data.interview_seconds || 600;
                setTimeLeft(duration);
                // Start timer NOW with the correct duration from the agent
                startTimer(duration);
            }
        } catch (e) {
            // Not JSON
        }
    };

    const agentTurnTimerRef = useRef<any>(null);
    const agentTranscriptBufferRef = useRef<string[]>([]);

    const onAgentTurnComplete = () => {
        agentTurnTimerRef.current = null;
        const fullText = agentTranscriptBufferRef.current.join(' ').trim();
        agentTranscriptBufferRef.current = [];
        if (!fullText) return;

        // Extract question
        const sentences = fullText.match(/[^.!?]+[?]/g);
        if (sentences && sentences.length > 0) {
            const q = sentences
                .map(s => s.trim())
                .reduce((a, b) => b.length > a.length ? b : a);
            if (q.length > 15) {
                setCurrentQuestion(q);
            }
        }

        setIsAgentSpeaking(false);
        setIsUserSpeaking(false);
        setAgentStatus('Agent is listening...');
    };

    const handleTranscriptionReceived = (segments: any[], participant?: Participant) => {
        for (const seg of segments) {
            if (!seg.final) continue;

            const isAgent = participant && participant.identity !== roomRef.current?.localParticipant.identity;

            if (isAgent) {
                const entry: TranscriptEntry = {
                    speaker: 'agent',
                    text: seg.text,
                    id: Math.random().toString(36).substr(2, 9)
                };
                setTranscript(prev => [...prev.slice(-49), entry]);

                agentTranscriptBufferRef.current.push(seg.text);
                if (agentTurnTimerRef.current) clearTimeout(agentTurnTimerRef.current);
                agentTurnTimerRef.current = setTimeout(onAgentTurnComplete, 1200);

                setIsAgentSpeaking(true);
                setIsUserSpeaking(false);
            } else {
                const entry: TranscriptEntry = {
                    speaker: 'user',
                    text: seg.text,
                    id: Math.random().toString(36).substr(2, 9)
                };
                setTranscript(prev => [...prev.slice(-49), entry]);
                setIsUserSpeaking(true);
                setIsAgentSpeaking(false);
            }
        }
    };

    const startCountdown = (seconds = 5) => {
        // Guard: Don't start countdown if session is ending
        if (stateRef.current === 'pending-eval' || stateRef.current === 'completed') return;

        setInterviewState('countdown');
        let remaining = seconds;
        setCountdown(remaining);
        const int = setInterval(() => {
            // Guard inside interval
            if (stateRef.current === 'pending-eval' || stateRef.current === 'completed') {
                clearInterval(int);
                setCountdown(0);
                return;
            }

            remaining -= 1;
            if (remaining <= 0) {
                clearInterval(int);
                setCountdown(0);
                // Don't start timer here — wait for session_config from agent
                setInterviewState('live');
                return;
            }

            setCountdown(remaining);
        }, 1000);
    };

    const startTimer = (durationSeconds: number) => {
        // Clear any existing timer to prevent multiple intervals running
        if (timerRef.current) clearInterval(timerRef.current);

        timerDurationRef.current = durationSeconds;
        timerStartRef.current = Date.now();
        setTimeLeft(durationSeconds); // set initial display immediately

        timerRef.current = setInterval(() => {
            const elapsed = Math.floor((Date.now() - timerStartRef.current) / 1000);
            const left = Math.max(0, timerDurationRef.current - elapsed);
            setTimeLeft(left);
            if (left <= 0) {
                if (timerRef.current) clearInterval(timerRef.current);
                timerRef.current = null;
            }
        }, 500); // 500ms polling for smooth display
    };

    const setupUserVisualizer = (track: LocalAudioTrack) => {
        if (!audioCtxRef.current) audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();

        const mediaTrack = track.mediaStreamTrack;
        if (!mediaTrack) return;

        const stream = new MediaStream([mediaTrack]);
        const source = audioCtxRef.current.createMediaStreamSource(stream);
        const analyser = audioCtxRef.current.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        analyserRef.current = analyser;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const update = () => {
            if (state !== 'live') return;
            analyser.getByteFrequencyData(dataArray);
            const bars = Array.from(dataArray.slice(0, 15)).map(v => Math.max(4, v / 10));
            setUserVolume(bars);
            animationFrameRef.current = requestAnimationFrame(update);
        };
        update();
    };

    const setupAgentVisualizer = (track: RemoteAudioTrack) => {
        if (!audioCtxRef.current) audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();

        const mediaTrack = track.mediaStreamTrack;
        if (!mediaTrack) return;

        const stream = new MediaStream([mediaTrack]);
        const source = audioCtxRef.current.createMediaStreamSource(stream);
        const analyser = audioCtxRef.current.createAnalyser();
        analyser.fftSize = 32;
        source.connect(analyser);
        agentAnalyserRef.current = analyser;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const update = () => {
            if (state !== 'live') return;
            analyser.getByteFrequencyData(dataArray);
            const bars = Array.from(dataArray.slice(0, 5)).map(v => Math.max(4, v / 8));
            setAgentVolume(bars);
            requestAnimationFrame(update);
        };
        update();
    };

    const toggleMic = async () => {
        if (!roomRef.current) return;
        const muted = !micMuted;
        await roomRef.current.localParticipant.setMicrophoneEnabled(!muted);
        setMicMuted(muted);
        addToast(muted ? 'Microphone muted' : 'Microphone live', muted ? 'warning' : 'success');
    };

    const enableCamera = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 1280, height: 720, facingMode: 'user' },
                audio: false
            });
            cameraStreamRef.current = stream;
            setCameraEnabled(true);
            const selfVideo = document.getElementById('self-video') as HTMLVideoElement;
            if (selfVideo) {
                selfVideo.srcObject = stream;
                selfVideo.style.display = 'block';
            }
            const cameraOffMsg = document.getElementById('camera-off-msg');
            if (cameraOffMsg) cameraOffMsg.style.display = 'none';
        } catch (err) {
            console.error('[CAMERA] getUserMedia failed:', err);
            addToast('Camera access denied. You can proceed with audio only.', 'error');
        }
    };

    const disableCamera = () => {
        if (cameraStreamRef.current) {
            cameraStreamRef.current.getTracks().forEach(t => t.stop());
            cameraStreamRef.current = null;
        }
        setCameraEnabled(false);
        const selfVideo = document.getElementById('self-video') as HTMLVideoElement;
        if (selfVideo) {
            selfVideo.srcObject = null;
            selfVideo.style.display = 'none';
        }
        const cameraOffMsg = document.getElementById('camera-off-msg');
        if (cameraOffMsg) cameraOffMsg.style.display = 'block';
    };

    const toggleCamera = () => {
        if (cameraEnabled) disableCamera();
        else enableCamera();
    };

    const handleAbort = () => {
        if (window.confirm('Are you sure you want to exit? Your progress in this interview will be lost.')) {
            clearEvaluationWatchdog();
            disableCamera();
            roomRef.current?.disconnect();
            
            if (onExit) {
                onExit();
            } else {
                setInterviewState('setup');
                setTranscript([]);
                setEvalData(null);
            }
        }
    };

    const handleFinish = async () => {
        if (window.confirm('Finish the interview now? The AI will generate your final report based on your answers so far.')) {
            if (roomRef.current?.localParticipant) {
                // 1. Immediate Silence - Mute/Detach all remote audio tracks
                roomRef.current.remoteParticipants.forEach(participant => {
                    participant.trackPublications.forEach(pub => {
                        if (pub.track?.kind === Track.Kind.Audio) {
                            console.log("[SILENCE] Detaching audio track for", participant.identity);
                            pub.track.detach();
                        }
                    });
                });

                // 2. Clear visual cues
                setIsAgentSpeaking(false);
                setAgentStatus('Generating report...');

                // 3. Immediately leave proctored live phase.
                setInterviewState('pending-eval');
                stateRef.current = 'pending-eval';
                startEvaluationWatchdog();
                
                // 4. Send finish signals to agent
                const encoder = new TextEncoder();
                try {
                    // Send Interrupt first to halt agent speech
                    const intCmd = JSON.stringify({ type: 'interrupt' });
                    await roomRef.current.localParticipant.publishData(encoder.encode(intCmd), { reliable: true });

                    // CRITICAL: Wait 500ms before sending 'finish'. If the Backend receives both 'interrupt' 
                    // and 'finish' simultaneously, it can trigger a race condition crashing the evaluation logic.
                    await new Promise(res => setTimeout(res, 500));

                    // Then send Finish to trigger evaluation
                    const finishCmd = JSON.stringify({ type: 'finish' });
                    await roomRef.current.localParticipant.publishData(encoder.encode(finishCmd), { reliable: true });
                } catch (err) {
                    console.error("Failed to send end signals:", err);
                }
            } else {
                // Fallback if not connected
                handleAbort();
            }
        }
    };

    const restartInterview = () => {
        clearEvaluationWatchdog();
        disableCamera();
        setInterviewState('setup');
        setTranscript([]);
        setEvalData(null);
    };

    // --- Render Helpers ---

    const renderIntro = () => {
        return (
            <div className="service-container">
                <div className="service-card-static" style={{ marginBottom: '24px' }}>
                    <div className="service-header" style={{ marginBottom: '32px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <div className="icon-box-primary premium-icon-box" style={{ width: '60px', height: '60px', borderRadius: '18px' }}>
                                <Mic size={28} />
                            </div>
                            <div>
                                <h2 className="service-title" style={{ margin: 0, background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-light))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>AI Interview Engine</h2>
                                <p className="service-subtitle" style={{ margin: '4px 0 0' }}>Real-time conversational assessment</p>
                            </div>
                        </div>
                    </div>

                    <div className="resume-intro-container" style={{ animation: 'slideUp 0.6s cubic-bezier(0.16, 1, 0.3, 1)', padding: '20px 0', color: 'inherit' }}>
                        <div className="resume-intro-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1.2fr) minmax(280px, 1fr)', gap: '40px', alignItems: 'center' }}>
                            {/* Left Column - Content */}
                            <div className="resume-intro-content">
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 16px', background: 'rgba(139, 92, 246, 0.1)', borderRadius: 20, color: 'var(--color-primary)', fontWeight: 800, fontSize: 11, letterSpacing: 1, marginBottom: 24, textTransform: 'uppercase' }}>
                                    <Sparkles size={14} /> AI-DRIVEN INTERVIEW ENGINE
                                </div>
                                
                                <h1 style={{ fontSize: 40, lineHeight: 1.1, fontWeight: 800, color: 'inherit', margin: '0 0 20px', letterSpacing: '-1px' }}>
                                    Live Conversational <span style={{ background: 'linear-gradient(135deg, var(--color-primary), var(--color-secondary))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Assessment</span>
                                </h1>
                                
                                <p style={{ fontSize: 15, color: 'var(--color-text-muted)', lineHeight: 1.6, marginBottom: 32, maxWidth: 480 }}>
                                    Mock interviews powered by an ultra-low latency conversational AI agent. Engage in dynamic, real-time verbal technical assessments mapped identically to enterprise hiring standards.
                                </p>

                                <div className="intro-feature-list" style={{ display: 'flex', flexDirection: 'column', gap: 20, marginBottom: 40 }}>
                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(56, 189, 248, 0.1)', color: '#38BDF8', padding: 12, borderRadius: 14 }}>
                                            <Mic size={20} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Real-Time Inference</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Our agent processes audio with ultra-low latency, interpreting nuances, pauses, and technical depth actively.</p>
                                        </div>
                                    </div>
                                    
                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(139, 92, 246, 0.1)', color: 'var(--color-primary)', padding: 12, borderRadius: 14 }}>
                                            <FileText size={20} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Dynamic Context Targeting</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Questions are generated on-the-fly directly reacting to your provided resume parameters and job title specs.</p>
                                        </div>
                                    </div>

                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#10B981', padding: 12, borderRadius: 14 }}>
                                            <Target size={20} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Post-Session Analytics</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Receive a massive 360° PDF performance report evaluating confidence loops, vocal tonality, and technical precision.</p>
                                        </div>
                                    </div>
                                </div>

                                <button 
                                    className="btn-primary-premium"
                                    onClick={() => setInterviewState('setup')}
                                    style={{ padding: '0 32px', height: 50, fontSize: 14, fontWeight: 800, borderRadius: 14, display: 'inline-flex', alignItems: 'center', gap: 12, boxShadow: '0 10px 30px -10px var(--color-primary)', border: 'none', cursor: 'pointer', color: 'white', background: 'var(--color-primary)' }}
                                >
                                    CONFIGURE SESSION <ArrowRight size={18} />
                                </button>
                            </div>

                            {/* Right Column - Image */}
                            <div className="resume-intro-visual" style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: 'auto' }}>
                                <div className="glow-orb" style={{ position: 'absolute', width: 300, height: 300, background: 'var(--color-primary)', filter: 'blur(80px)', opacity: 0.15, borderRadius: '50%', zIndex: 0 }} />
                                <img 
                                    src="/interview-hero.png" 
                                    alt="Virtual Interview SaaS Graphic" 
                                    style={{ 
                                        width: '100%', 
                                        maxWidth: 400, 
                                        height: 'auto', 
                                        zIndex: 1, 
                                        position: 'relative', 
                                        animation: 'float 6s ease-in-out infinite' 
                                    }} 
                                />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    const renderSetup = () => {
        if (isAssessmentMode) {
            return (
                <div className="service-container">
                    <div className="service-header" style={{ marginBottom: '40px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <div className="icon-box-primary premium-icon-box" style={{ width: '60px', height: '60px', borderRadius: '18px', background: 'var(--color-primary)' }}>
                                <ShieldAlert size={28} color="white" />
                            </div>
                            <div>
                                <h2 className="service-title" style={{ margin: 0, fontWeight: 900 }}>Final Stage: AI Interview</h2>
                                <p className="service-subtitle" style={{ margin: '4px 0 0' }}>Professional Readiness & Technical Depth Verification</p>
                            </div>
                        </div>
                    </div>

                    <div className="card service-card-static" style={{ padding: '40px', border: '1px solid var(--color-border-light)' }}>
                        <div style={{ display: 'flex', gap: '8px', marginBottom: '32px' }}>
                            <div style={{ padding: '6px 14px', background: 'var(--color-primary-bg)', color: 'var(--color-primary)', borderRadius: '10px', fontSize: '12px', fontWeight: 800 }}>ASSESSMENT MODE</div>
                            <div style={{ padding: '6px 14px', background: 'rgba(16, 185, 129, 0.1)', color: '#10B981', borderRadius: '10px', fontSize: '12px', fontWeight: 800 }}>PROCTORING ACTIVE</div>
                        </div>

                        <div style={{ marginBottom: '40px' }}>
                            <h3 style={{ fontSize: '18px', fontWeight: 800, marginBottom: '20px' }}>Candidate Parameters</h3>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
                                <div className="read-only-field">
                                    <label style={{ fontSize: '12px', color: 'var(--color-text-muted)', display: 'block', marginBottom: '8px' }}>FULL NAME</label>
                                    <div style={{ padding: '16px', background: 'var(--color-surface-alt)', borderRadius: '14px', fontWeight: 700 }}>{formData.name}</div>
                                </div>
                                <div className="read-only-field">
                                    <label style={{ fontSize: '12px', color: 'var(--color-text-muted)', display: 'block', marginBottom: '8px' }}>TARGET ROLE</label>
                                    <div style={{ padding: '16px', background: 'var(--color-surface-alt)', borderRadius: '14px', fontWeight: 700 }}>{formData.jobTitle}</div>
                                </div>
                            </div>
                            <div style={{ marginTop: '24px' }}>
                                <label style={{ fontSize: '12px', color: 'var(--color-text-muted)', display: 'block', marginBottom: '8px' }}>RESUME CONTEXT</label>
                                <div style={{ padding: '16px 20px', background: 'var(--color-surface-alt)', borderRadius: '14px', border: '1px dashed var(--color-border)', display: 'flex', alignItems: 'center', gap: '14px' }}>
                                    <div style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--color-primary-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                        <FileText size={22} color="var(--color-primary)" />
                                    </div>
                                    <div>
                                        <div style={{ fontWeight: 700, fontSize: 14 }}>Candidate_Resume.pdf</div>
                                        <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 2 }}>{formData.resumeText ? `${formData.resumeText.length} characters extracted` : 'No resume data'}</div>
                                    </div>
                                    {formData.resumeText && <CheckCircle2 size={18} color="#10B981" style={{ marginLeft: 'auto' }} />}
                                </div>
                            </div>
                        </div>

                        <div className="assessment-rules" style={{ background: 'var(--color-primary-bg)', padding: '24px', borderRadius: '20px', marginBottom: '40px' }}>
                            <h4 style={{ color: 'var(--color-primary)', margin: '0 0 16px 0', fontSize: '16px', fontWeight: 800 }}>Assessment Protocols:</h4>
                            <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '14px', fontWeight: 600 }}>
                                <li>The AI will conduct a 10-minute technical and behavioral round.</li>
                                <li>Real-time tonality and technical depth analysis is enabled.</li>
                                <li>Navigating away from this tab will trigger a proctoring violation.</li>
                            </ul>
                        </div>

                        <button 
                            className="btn-primary-premium" 
                            onClick={startSession}
                            style={{ height: '64px', width: '100%', fontSize: '18px', fontWeight: 900, borderRadius: '20px' }}
                        >
                            BEGIN FINAL ASSESSMENT <ArrowRight size={22} style={{ marginLeft: 8 }} />
                        </button>
                    </div>
                </div>
            );
        }

        return (
            <div className="service-container">
                <div className="service-header" style={{ marginBottom: '40px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                        <div className="icon-box-primary premium-icon-box" style={{ width: '60px', height: '60px', borderRadius: '18px' }}>
                            <Mic size={28} />
                        </div>
                        <div>
                            <h2 className="service-title" style={{ margin: 0, background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-light))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>AI Interview Engine</h2>
                            <p className="service-subtitle" style={{ margin: '4px 0 0' }}>Configure your session details for a tailored experience.</p>
                        </div>
                    </div>
                </div>

                <div className="card service-card" id="setup-card" style={{ borderTop: 'none' }}>
                    <div className="steps-strip">
                        <div className="step active">
                            <div className="step-icon"><LayoutDashboard size={18} /></div>
                            <span>Setup</span>
                        </div>
                        <div className="step-arrow">&rsaquo;</div>
                        <div className="step">
                            <div className="step-icon"><Mic size={18} /></div>
                            <span>Interview</span>
                        </div>
                        <div className="step-arrow">&rsaquo;</div>
                        <div className="step">
                            <div className="step-icon"><ClipboardList size={18} /></div>
                            <span>Analysis</span>
                        </div>
                    </div>

                    {/* Session Guidelines */}
                    <div style={{ background: 'var(--primary-light)', padding: '16px 20px', borderRadius: '12px', marginBottom: '24px', border: '1px solid rgba(139, 92, 246, 0.2)' }}>
                        <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary)', margin: '0 0 12px 0', fontSize: '15px' }}>
                            <Info size={16} /> Session Guidelines
                        </h4>
                        <ul style={{ margin: 0, paddingLeft: '20px', color: 'var(--text-secondary)', fontSize: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <li><strong style={{ color: 'var(--text)' }}>Speak clearly:</strong> The AI transcribes in real-time — no need to rush.</li>
                            <li><strong style={{ color: 'var(--text)' }}>Find a quiet space:</strong> Background noise reduces transcription accuracy.</li>
                            <li><strong style={{ color: 'var(--text)' }}>Think out loud:</strong> Share your reasoning, the agent listens to your thought process.</li>
                        </ul>
                    </div>

                    <form onSubmit={handleStartInterview}>
                        <div className="form-grid">
                            <div>
                                <label>Full Name</label>
                                <input
                                    type="text"
                                    placeholder="Alex Johnson"
                                    value={formData.name}
                                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                                    required
                                />
                            </div>
                            <div>
                                <label>Target Role</label>
                                {!isOtherRole ? (
                                    <select
                                        value={formData.jobTitle}
                                        onChange={e => e.target.value === 'other' ? setIsOtherRole(true) : setFormData({ ...formData, jobTitle: e.target.value })}
                                        required
                                        style={{ background: 'var(--primary-light)' }}
                                    >
                                        <option value="" disabled>Select Position</option>
                                        {ROLES.map(role => <option key={role} value={role}>{role}</option>)}
                                        <option value="other">Custom...</option>
                                    </select>
                                ) : (
                                    <div style={{ position: 'relative' }}>
                                        <input
                                            type="text"
                                            placeholder="e.g. Lead Dev"
                                            value={formData.jobTitle}
                                            onChange={e => setFormData({ ...formData, jobTitle: e.target.value })}
                                            autoFocus
                                        />
                                        <button type="button" onClick={() => setIsOtherRole(false)} className="input-back-btn">BACK</button>
                                    </div>
                                )}
                            </div>
                            <div className="form-full">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                    <label style={{ marginBottom: 0 }}>Resume Content</label>
                                    <div className="method-toggle">
                                        <button
                                            type="button"
                                            className={resumeMethod === 'text' ? 'active' : ''}
                                            onClick={() => setResumeMethod('text')}
                                        >
                                            <FileText size={14} /> Paste Text
                                        </button>
                                        <button
                                            type="button"
                                            className={resumeMethod === 'file' ? 'active' : ''}
                                            onClick={() => setResumeMethod('file')}
                                        >
                                            <Upload size={14} /> Upload File
                                        </button>
                                    </div>
                                </div>

                                {resumeMethod === 'file' ? (
                                    <div className={`file-upload-zone premium-zone ${isParsing ? 'parsing' : ''}`}>
                                        <input
                                            type="file"
                                            id="resume-upload"
                                            className="hidden-input"
                                            accept=".pdf,.docx,.txt"
                                            onChange={handleFileChange}
                                            disabled={isParsing}
                                        />
                                        <label htmlFor="resume-upload" className="upload-label">
                                            {isParsing ? (
                                                <>
                                                    <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
                                                    <span>Analyzing your resume...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Upload className="w-8 h-8 text-blue-500" />
                                                    <div className="upload-text">
                                                        <strong>Click to upload</strong> or drag and drop
                                                        <p>PDF, DOCX or TXT (Max 5MB)</p>
                                                    </div>
                                                </>
                                            )}
                                        </label>
                                        {formData.resumeText && !isParsing && (
                                            <div className="upload-success">
                                                <CheckCircle2 size={14} /> Content successfully extracted ({formData.resumeText.length} chars)
                                                <button type="button" onClick={() => setFormData(prev => ({ ...prev, resumeText: '' }))} className="clear-btn">Clear</button>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <>
                                        <textarea
                                            className="glass-input"
                                            placeholder="Just paste your experience, skills and project highlights here..."
                                            value={formData.resumeText}
                                            onChange={e => setFormData({ ...formData, resumeText: e.target.value })}
                                            maxLength={4000}
                                            style={{ 
                                                minHeight: '140px',
                                                background: 'transparent',
                                                borderRadius: '16px',
                                                padding: '16px',
                                                border: '1px solid rgba(139, 92, 246, 0.3)',
                                                fontSize: 14,
                                                resize: 'none',
                                                width: '100%',
                                                outline: 'none',
                                                color: 'inherit'
                                            }}
                                        />
                                        <div className="char-counter">{formData.resumeText.length}/4000</div>
                                    </>
                                )}
                            </div>
                        </div>

                        <div className="config-section" style={{ marginTop: '24px' }}>
                            <label>Duration & Difficulty</label>
                            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                                <div className="radio-group" style={{ flex: 1 }}>
                                    {["10min", "15min"].map(d => (
                                        <div key={d} className={`radio-btn ${formData.duration === d ? 'active' : ''}`} onClick={() => setFormData({ ...formData, duration: d })}>
                                            {d === "10min" ? "10 min" : "15 min"}
                                        </div>
                                    ))}
                                </div>
                                <div className="radio-group" style={{ flex: 1.5 }}>
                                    {['beginner', 'intermediate', 'advanced'].map(d => (
                                        <div key={d} className={`radio-btn ${formData.difficulty === d ? 'active' : ''}`} onClick={() => setFormData({ ...formData, difficulty: d })}>
                                            <span style={{ textTransform: 'capitalize' }}>{d}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <button className="btn-primary-premium" type="submit" style={{ marginTop: '32px', height: '54px', width: '100%', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                            <Play size={18} fill="white" />
                            Launch Interview
                        </button>
                    </form>
                </div>
            </div>
        );
    };

    const renderConnectingOverlay = () => (
        <div className="connecting-overlay">
            {loadingPhase === 0 && (
                <div className="co-phase co-phase-a">
                    <div className="co-title">
                        Getting ready for <strong>{formData.name || 'you'}</strong>
                        {formData.jobTitle ? <span className="co-role"> · {formData.jobTitle}</span> : ''}
                    </div>
                    <div className="co-steps">
                        {LOADING_STEPS.map((step, i) => (
                            <div key={i} className={`co-step ${visibleSteps > i ? 'co-step-visible' : ''}`}>
                                <span className="co-step-icon">
                                    {visibleSteps > i ? <CheckCircle2 size={16} color="#10B981" /> : <span className="co-step-spinner" />}
                                </span>
                                <span className="co-step-label">{step.icon} {step.label}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {loadingPhase === 1 && (
                <div className="co-phase co-phase-b">
                    <div className="co-tip-header">While you wait — quick tips</div>
                    <div className="co-tip-card">
                        <div className="co-tip-icon">{INTERVIEW_TIPS[tipIndex].icon}</div>
                        <div className="co-tip-body">
                            <strong>{INTERVIEW_TIPS[tipIndex].bold}</strong>
                            <p>{INTERVIEW_TIPS[tipIndex].body}</p>
                        </div>
                    </div>
                    <div className="co-tip-dots">
                        {INTERVIEW_TIPS.map((_, i) => (
                            <span key={i} className={`co-dot ${i === tipIndex ? 'co-dot-active' : ''}`} />
                        ))}
                    </div>
                </div>
            )}

            {loadingPhase === 2 && (
                <div className="co-phase co-phase-c">
                    <div className="co-pulse-ring">
                        <div className="co-pulse-inner">
                            <Mic size={32} color="var(--primary)" />
                        </div>
                    </div>
                    <div className="co-ready-title">Your AI interviewer is ready</div>
                    <div className="co-ready-sub">A quick sound check will begin shortly — make sure your mic is on.</div>
                </div>
            )}
        </div>
    );

    const renderLive = () => (
        <div className="card session-card-animate" style={{ padding: '0', overflow: 'hidden' }}>
            <div style={{ padding: '24px', borderBottom: '1px solid var(--border)' }}>
                <div className="progress-container" style={{ marginBottom: '0' }}>
                    <div className="progress-label">
                        <span style={{ fontWeight: '700', color: 'var(--primary)' }}>
                            {state === 'connecting' ? 'ESTABLISHING CONNECTION' :
                                state === 'countdown' ? 'PREPARING SESSION' :
                                    'SESSION IN PROGRESS'}
                        </span>
                        <span>
                            {state === 'live' ? `Question ${answeredCount + 1} of ${totalQuestions}` :
                                state === 'connecting' ? 'Waiting for AI...' :
                                    'GET READY'}
                        </span>
                    </div>
                    <div className="progress-bar">
                        <motion.div
                            className="progress-fill"
                            initial={{ width: 0 }}
                            animate={{ width: `${((answeredCount + 1) / totalQuestions) * 100}%` }}
                            transition={{ duration: 0.5 }}
                        />
                    </div>
                </div>
            </div>

            <div style={{ padding: '24px' }}>
                {state === 'live' && (
                    <div className="meta-row">
                        <div className="q-chip">
                            <div className="label">Agent Status</div>
                            <div className="value">{agentStatus}</div>
                        </div>
                        <div className="q-chip">
                            <div className="label">Network & Latency</div>
                            <div className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div className={`signal-bars quality-${connectionQuality.toLowerCase()}`}>
                                    <div className="bar bar-1"></div>
                                    <div className="bar bar-2"></div>
                                    <div className="bar bar-3"></div>
                                    <div className="bar bar-4"></div>
                                </div>
                                <span>{latency}ms</span>
                            </div>
                        </div>
                        <div className="timer-chip">
                            <div className="label">Time Left</div>
                            <div className="value" style={{ color: timeLeft < 60 ? 'var(--danger)' : 'inherit' }}>
                                {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
                            </div>
                        </div>
                    </div>
                )}

                <div className="interview-split">
                    <div className="interview-video-col">
                        <div id="avatar-panel" className={`avatar-panel ${isAgentSpeaking ? 'agent-speaking' : ''}`}>
                            {/* Full-screen overlay is now handled at the root return */}
                            <div id="avatar-placeholder" style={{ display: state === 'connecting' ? 'none' : undefined }}>
                                {state === 'countdown' ? (
                                    <motion.div
                                        key={countdown}
                                        initial={{ scale: 0.5, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        style={{ fontSize: '5rem', fontWeight: '800', color: 'var(--primary)' }}
                                    >
                                        {countdown}
                                    </motion.div>
                                ) : state === 'live' ? null : (
                                    <>
                                        <div className="avatar-spinner"></div>
                                        <span>Connecting interviewer...</span>
                                    </>
                                )}
                            </div>
                            <video
                                ref={avatarVideoRef}
                                id="avatar-video"
                                autoPlay
                                playsInline
                                style={{
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "cover",
                                    borderRadius: "12px",
                                    display: 'none'
                                }}
                            />
                            <div id="avatar-nametag">
                                <div className={`avatar-speaking-dot ${isAgentSpeaking ? 'speaking' : ''}`} id="avatar-speaking-dot"></div>
                                <span id="interviewer-name-tag">{formData.interviewerName} · Interviewer</span>
                                {isConnected && <span style={{ marginLeft: 'auto', fontSize: '0.65rem', color: 'var(--mint)', fontWeight: '700' }}>● LIVE</span>}
                            </div>

                            <div className="agent-viz" style={{ position: 'absolute', bottom: '15px', right: '15px', display: 'flex', gap: '2px', alignItems: 'flex-end', height: '20px' }}>
                                {agentVolume.map((v, i) => (
                                    <motion.div
                                        key={i}
                                        animate={{ height: isAgentSpeaking ? v : 2 }}
                                        style={{ width: '4px', background: 'var(--primary)', borderRadius: '1px' }}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="interview-transcript-col">
                        <div id="self-view-panel" className={isUserSpeaking ? 'user-speaking' : ''}>
                            <div id="camera-off-msg"><CameraOff size={16} style={{ marginRight: 4 }} /> Camera off</div>
                            <video id="self-video" autoPlay playsInline muted style={{ display: 'none', width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}></video>
                            <div id="self-nametag">You</div>
                        </div>

                        <div className={`user-viz-row ${isUserSpeaking ? 'listening' : ''}`} style={{ margin: '16px 0 0 0', padding: '12px', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                            <div className="user-avatar" style={{ transform: 'scale(0.85)', background: 'transparent', boxShadow: 'none' }}>
                                {micMuted ? <MicOff size={24} color="var(--danger)" /> : <Mic size={24} color="var(--primary)" />}
                            </div>
                            <div style={{ flex: 1 }}>
                                <div style={{ fontSize: '0.65rem', fontWeight: '700', color: 'var(--muted)', marginBottom: '4px', letterSpacing: '0.5px' }}>YOUR AUDIO</div>
                                <div className="user-bars">
                                    {userVolume.slice(0, 10).map((v, i) => (
                                        <motion.div
                                            key={i}
                                            className="user-bar"
                                            animate={{ height: isUserSpeaking ? v + 2 : 2 }}
                                            transition={{ type: 'spring', stiffness: 400 }}
                                            style={{ width: '3px', background: isUserSpeaking ? 'var(--success)' : 'var(--muted)', opacity: isUserSpeaking ? 1 : 0.5 }}
                                        />
                                    ))}
                                </div>
                            </div>
                        </div>

                        {!isAssessmentMode && (
                            <div style={{ display: 'flex', gap: '8px', marginTop: 'auto' }}>
                                <button className={`cam-btn ${cameraEnabled ? 'on' : 'off'}`} style={{ flex: 1 }} onClick={toggleCamera}>
                                    {cameraEnabled ? <><Camera size={14} style={{ marginRight: 4 }} /> Camera On</> : <><CameraOff size={14} style={{ marginRight: 4 }} /> Camera Off</>}
                                </button>
                                <button className={`mic-btn ${micMuted ? 'off' : 'on'}`} style={{ flex: 1, padding: '7px 14px', fontSize: '12px' }} onClick={toggleMic}>
                                    <div className="mic-dot" style={{ width: '6px', height: '6px' }}></div>
                                    <span>{micMuted ? 'Unmute' : 'Mute'}</span>
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                <div style={{ marginTop: '24px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px' }}>
                        <MessageSquare size={16} color="var(--primary)" style={{ marginRight: '8px' }} />
                        <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>LIVE TRANSCRIPT</span>
                    </div>

                    {currentQuestion && currentQuestion !== 'Connecting to agent...' && (
                        <motion.div 
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="current-question-bubble"
                            style={{ 
                                background: 'white', 
                                borderLeft: '4px solid var(--primary)', 
                                padding: '12px 16px', 
                                borderRadius: '8px', 
                                marginBottom: '16px',
                                boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
                                fontSize: '0.95rem',
                                color: 'var(--text)',
                                fontWeight: '500'
                            }}
                        >
                            <div style={{ fontSize: '0.65rem', color: 'var(--primary)', fontWeight: '700', marginBottom: '4px', textTransform: 'uppercase' }}>CURRENT QUESTION</div>
                            {currentQuestion}
                        </motion.div>
                    )}

                    <div className="transcript-box" id="live-transcript">
                        {transcript.length === 0 && <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>Awaiting speech...</span>}
                        {transcript.map((t) => (
                            <div key={t.id} className={`t-segment ${t.speaker === 'agent' ? 't-agent-wrap' : 't-user-wrap'}`}>
                                <div className={t.speaker === 'agent' ? 't-agent' : 't-user'}>
                                    {t.speaker === 'agent' ? formData.interviewerName : 'You'}
                                </div>
                                <div className="t-text">{t.text}</div>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="controls" style={{ marginTop: '32px', borderTop: '1px solid var(--border)', paddingTop: '20px' }}>
                    <button className="btn btn-outline" style={{ border: 'none', color: 'var(--muted)' }} onClick={handleAbort}>
                        <Pause size={18} /> Exit Session
                    </button>
                    <button className="btn btn-danger" onClick={handleFinish}>
                        <Square size={18} fill="white" /> End Interview
                    </button>
                </div>

                {/* Hidden audio element for avatar */}
                <audio id="avatar-audio" autoPlay></audio>
            </div>
        </div>
    );

    const renderEvaluation = () => {
        if (!evalData) return (
            <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
                <div style={{ fontSize: '3rem', marginBottom: '24px', display: 'flex', justifyContent: 'center' }}><Bot size={64} /></div>
                <h2 style={{ marginBottom: '12px' }}>Finalizing Assessment...</h2>
                <p style={{ color: 'var(--muted)', marginBottom: '32px' }}>We're double-checking the results. If this persists, please try starting a new session.</p>
                <div className="controls" style={{ justifyContent: 'center' }}>
                     <button className="btn btn-outline" onClick={restartInterview}>
                        <RotateCcw size={18} /> New Session
                    </button>
                    {onPipelineComplete && (
                        <button className="btn btn-primary" onClick={() => onPipelineComplete(0)}>
                            <CheckCircle2 size={18} /> Forced Complete
                        </button>
                    )}
                </div>
            </div>
        );
        
        const overall = evalData.overall_evaluation;
        const score = overall?.final_score || 0;
        const hireLabel = overall?.hire_readiness_label || "Assessment Complete";

        return (
            <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
                <div style={{ background: 'linear-gradient(135deg, var(--primary), var(--secondary))', padding: '40px 24px', color: 'white', textAlign: 'center' }}>
                    {(answeredCount / (totalQuestions || 8)) < 0.5 && (
                        <motion.div 
                            initial={{ opacity: 0, y: -20 }}
                            animate={{ opacity: 1, y: 0 }}
                            style={{ 
                                background: 'rgba(255, 255, 255, 0.15)', 
                                backdropFilter: 'blur(10px)',
                                border: '1px solid rgba(255,255,255,0.3)',
                                padding: '8px 16px',
                                borderRadius: '12px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '8px',
                                marginBottom: '24px',
                                fontSize: '0.85rem',
                                fontWeight: '700'
                            }}
                        >
                            <AlertCircle size={14} /> WARNING: INCOMPLETE SESSION (LOW COVERAGE)
                        </motion.div>
                    )}
                    <h2 style={{ fontSize: '2rem', marginBottom: '8px' }}>Interview Performance Report</h2>
                    <p style={{ opacity: 0.9 }}>{formData.jobTitle} &middot; {formData.name}</p>

                    {!isAssessmentMode && (
                        <div style={{ marginTop: '26px', display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                            <div style={{ fontSize: '2.8rem', fontWeight: '900', lineHeight: 1 }}>
                                {Math.round(score)}
                                <span style={{ fontSize: '1.1rem', fontWeight: '600', opacity: 0.85, marginLeft: '4px' }}>/1000</span>
                            </div>
                            <div style={{ fontSize: '0.85rem', opacity: 0.85, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                                Interview Score
                            </div>
                        </div>
                    )}

                    <div style={{ marginTop: '30px', display: 'flex', justifyContent: 'center' }}>
                        <div style={{ textAlign: 'center' }}>
                            <div className="badge" style={{ background: 'white', color: 'var(--primary)', marginBottom: '12px' }}>{hireLabel}</div>
                            <div style={{ fontSize: '1.2rem', fontWeight: '700' }}>{overall?.verdict}</div>
                        </div>
                    </div>
                </div>

                <div style={{ padding: '32px' }}>
                    <div className="eval-final-box" style={{ background: 'var(--surface-2)', border: 'none', padding: '24px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '16px', color: 'var(--primary)' }}>
                            <Info size={20} style={{ marginRight: '8px' }} />
                            <span style={{ fontWeight: '700' }}>Executive Summary</span>
                        </div>
                        <p style={{ lineHeight: 1.7, color: 'var(--text)' }}>{evalData.final_feedback?.summary}</p>
                    </div>

                    <div className="form-grid" style={{ marginTop: '40px' }}>
                        <div className="card" style={{ background: '#f0fdf4', border: 'none' }}>
                            <div className="eval-section-title" style={{ color: '#166534' }}>
                                <CheckCircle2 size={18} style={{ marginRight: '8px' }} /> Key Strengths
                            </div>
                            <ul className="eval-list eval-list-good">
                                {evalData.strengths?.map((s, i) => <li key={i}>{s}</li>)}
                            </ul>
                        </div>
                        <div className="card" style={{ background: '#fff1f2', border: 'none' }}>
                            <div className="eval-section-title" style={{ color: '#9f1239' }}>
                                <AlertCircle size={18} style={{ marginRight: '8px' }} /> Growth Areas
                            </div>
                            <ul className="eval-list eval-list-bad">
                                {evalData.weaknesses?.map((w, i) => <li key={i}>{w}</li>)}
                            </ul>
                        </div>
                    </div>

                    <div className="controls" style={{ marginTop: '48px', justifyContent: 'center', gap: '16px' }}>
                        {onPipelineComplete ? (
                            <button className="btn btn-primary" onClick={() => onPipelineComplete(score)}>
                                <CheckCircle2 size={18} /> Complete Assessment
                            </button>
                        ) : (
                            <button className="btn btn-primary" onClick={restartInterview}>
                                <RotateCcw size={18} /> New Session
                            </button>
                        )}
                        <button className="btn btn-outline" onClick={() => window.print()}>
                            <Download size={18} /> Export Analysis
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    const renderPendingEval = () => {
        return (
            <div className="card pending-eval-card" style={{ textAlign: 'center', padding: '60px', position: 'relative', overflow: 'hidden' }}>
                <div className="synthesis-scan-bar"></div>

                <motion.div
                    animate={{
                        y: [0, -10, 0],
                        rotate: [0, 5, -5, 0]
                    }}
                    transition={{ duration: 4, repeat: Infinity }}
                    style={{ fontSize: '4rem', marginBottom: '24px', display: 'inline-block' }}
                >
                    <ClipboardList size={48} color="var(--primary)" />
                </motion.div>

                <h2 style={{ marginBottom: '12px', fontSize: '1.8rem' }}>Synthesizing Your Report</h2>
                <p style={{ color: 'var(--muted)', maxWidth: '450px', margin: '0 auto', lineHeight: 1.6, fontSize: '1.05rem' }}>
                    We are analyzing your patterns, communication style, and technical depth to generate a comprehensive 360° feedback report.
                </p>

                <div className="synthesis-progress-container">
                    <div className="synthesis-progress-track">
                        <motion.div
                            className="synthesis-progress-fill"
                            animate={{ width: ['0%', '95%'] }}
                            transition={{ duration: 15, ease: 'linear' }}
                        />
                    </div>
                    <div className="synthesis-status">
                        <motion.span
                            animate={{ opacity: [0, 1, 0] }}
                            transition={{ duration: 2, repeat: Infinity }}
                        >
                            Crunching interview data...
                        </motion.span>
                    </div>
                </div>
            </div>
        );
    };

    const renderErrorState = () => (
        <div className="card" style={{ textAlign: 'center', padding: '56px' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
                <AlertCircle size={44} color="var(--color-danger, #ef4444)" />
            </div>
            <h2 style={{ marginBottom: '10px' }}>Evaluation Failed</h2>
            <p style={{ color: 'var(--muted)', marginBottom: '24px' }}>
                The interview scoring service failed to produce a valid assessment. No fallback score was generated.
            </p>
            <div className="controls" style={{ justifyContent: 'center' }}>
                <button className="btn btn-outline" onClick={restartInterview}>
                    <RotateCcw size={18} /> Retry Interview
                </button>
            </div>
        </div>
    );


    return (
        <div className="ai-interview-container" style={{ overflowX: 'hidden' }}>
            <AnimatePresence>
                {state === 'connecting' && (
                    <motion.div
                        key="loading-overlay"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.8, ease: "easeInOut" }}
                        style={{ position: 'fixed', inset: 0, zIndex: 9999 }}
                    >
                        {renderConnectingOverlay()}
                    </motion.div>
                )}
            </AnimatePresence>

            

            <div className="dashboard-content-wrapper">
                <AnimatePresence mode="wait">
                        {state === 'intro' && (
                            <motion.div
                                key="intro"
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -20 }}
                                transition={{ duration: 0.4 }}
                            >
                                {renderIntro()}
                            </motion.div>
                        )}

                        {state === 'setup' && (
                            <motion.div
                                key="setup"
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -20 }}
                                transition={{ duration: 0.4 }}
                            >
                                {renderSetup()}
                            </motion.div>
                        )}

                        {(state === 'connecting' || state === 'countdown' || state === 'live') && (
                            <motion.div
                                key="session"
                                initial={{ opacity: 0, scale: 0.98 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 1.02 }}
                                transition={{ duration: 0.5 }}
                            >
                                {renderLive()}
                            </motion.div>
                        )}

                        {state === 'pending-eval' && (
                            <motion.div
                                key="pending"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                            >
                                {renderPendingEval()}
                            </motion.div>
                        )}

                        {state === 'completed' && (
                            <motion.div
                                key="completed"
                                initial={{ opacity: 0, y: 30 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.6, type: 'spring' }}
                            >
                                {renderEvaluation()}
                            </motion.div>
                        )}

                        {state === 'error' && (
                            <motion.div
                                key="error"
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                            >
                                {renderErrorState()}
                            </motion.div>
                        )}
                    </AnimatePresence>
            </div>

            <div className="toast-container">
                <AnimatePresence>
                    {toasts.map(t => (
                        <motion.div
                            key={t.id}
                            initial={{ x: 100, opacity: 0 }}
                            animate={{ x: 0, opacity: 1 }}
                            exit={{ x: 100, opacity: 0 }}
                            className={`toast ${t.type}`}
                        >
                            {t.type === 'error' ? <AlertCircle size={18} /> :
                                t.type === 'warning' ? <Info size={18} /> : <CheckCircle2 size={18} />}
                            {t.msg}
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>

            <audio id="agent-audio" autoPlay playsInline style={{ display: 'none' }} />
        </div>
    );
};

export default AIInterview;
