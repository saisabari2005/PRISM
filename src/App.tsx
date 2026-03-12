import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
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
    DataPacket_Kind
} from 'livekit-client';
import {
    Play,
    Mic,
    MicOff,
    Pause,
    Square,
    RotateCcw,
    CheckCircle2,
    AlertCircle,
    Clock,
    LayoutDashboard,
    MessageSquare,
    ClipboardList,
    Download,
    Copy,
    Info,
    Upload,
    FileText,
    Loader2
} from 'lucide-react';

// --- Types ---
type InterviewState = 'setup' | 'connecting' | 'countdown' | 'live' | 'completed' | 'error' | 'pending-eval';

interface InterviewFormData {
    name: string;
    jobTitle: string;
    interviewerName: string;
    resumeText: string;
    duration: string;
    difficulty: string;
}

interface EvaluationData {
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

const App: React.FC = () => {
    // --- UI State ---
    const [state, setState] = useState<InterviewState>('setup');
    const [formData, setFormData] = useState<InterviewFormData>({
        name: '',
        jobTitle: '',
        interviewerName: 'Lakshmi',
        resumeText: '',
        duration: '10min',
        difficulty: 'intermediate'
    });
    const [resumeMethod, setResumeMethod] = useState<'file' | 'text'>('text');
    const [isParsing, setIsParsing] = useState(false);
    const [isOtherRole, setIsOtherRole] = useState(false);
    const [toasts, setToasts] = useState<{ id: string; msg: string; type: 'info' | 'success' | 'error' | 'warning' }[]>([]);
    const [countdown, setCountdown] = useState(5);
    const [timeLeft, setTimeLeft] = useState(600);
    const [isPaused, setIsPaused] = useState(false);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const timerStartRef = useRef<number>(0);   // wall-clock ms when timer started
    const timerDurationRef = useRef<number>(600); // total seconds for this session

    // --- LiveKit & Audio State ---
    const roomRef = useRef<Room | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [agentStatus, setAgentStatus] = useState('Waiting to connect...');
    const [isAgentSpeaking, setIsAgentSpeaking] = useState(false);
    const [isUserSpeaking, setIsUserSpeaking] = useState(false);
    const [micMuted, setMicMuted] = useState(false);
    const [userVolume, setUserVolume] = useState<number[]>(new Array(15).fill(4));
    const [agentVolume, setAgentVolume] = useState<number[]>(new Array(5).fill(4));

    // --- Content State ---
    const [currentQuestion, setCurrentQuestion] = useState('Connecting to agent...');
    const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
    const [answersLog, setAnswersLog] = useState<EvaluationData['individual_answers']>([]);
    const [evalData, setEvalData] = useState<EvaluationData | null>(null);
    const [totalQuestions, setTotalQuestions] = useState(5);
    const [answeredCount, setAnsweredCount] = useState(0);

    // --- Audio Context Ref ---
    const audioCtxRef = useRef<AudioContext | null>(null);
    const analyserRef = useRef<AnalyserNode | null>(null);
    const agentAnalyserRef = useRef<AnalyserNode | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const lastTranscriptCount = useRef(0);
    // Keep a ref to state so event handlers always see the latest value
    const stateRef = useRef<InterviewState>('setup');

    // --- Effects ---
    // Keep stateRef in sync with state so event-handler closures always read the latest
    useEffect(() => {
        stateRef.current = state;
    }, [state]);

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
            if (roomRef.current) {
                roomRef.current.disconnect();
            }
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
        };
    }, []);

    // --- Utils ---
    const addToast = (msg: string, type: 'info' | 'success' | 'error' | 'warning' = 'info') => {
        const id = Math.random().toString(36).substr(2, 9);
        setToasts(prev => [...prev, { id, msg, type }]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== id));
        }, 5000);
    };

    const formatTime = (seconds: number) => {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        return `${m}:${s.toString().padStart(2, '0')}`;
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
            const res = await axios.post('/extract-resume', formDataFile, {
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
    const handleStartInterview = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!formData.name || !formData.jobTitle) {
            addToast('Please fill in your name and job title', 'error');
            return;
        }

        setState('connecting');
        setTimeLeft(DURATION_MAP[formData.duration] || 600);

        try {
            const response = await axios.post('/token', {
                identity: `candidate-${Math.random().toString(36).substr(2, 6)}`,
                name: formData.name,
                job_title: formData.jobTitle,
                resume_text: formData.resumeText,
                interviewer: formData.interviewerName,
                duration: formData.duration,
                difficulty: formData.difficulty
            });

            const { token, livekit_url } = response.data;
            await connectToRoom(livekit_url, token);
        } catch (err: any) {
            console.error('Failed to start interview:', err);
            addToast(err.response?.data?.error || 'Failed to connect to server', 'error');
            setState('setup');
        }
    };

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
            .on(RoomEvent.DataReceived, handleDataReceived)
            .on(RoomEvent.TranscriptionReceived, handleTranscriptionReceived)
            .on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected)
            .on(RoomEvent.Disconnected, () => {
                setIsConnected(false);
                // Only go back to setup if we're not showing a report
                if (stateRef.current !== 'completed' && stateRef.current !== 'pending-eval') {
                    addToast('Disconnected from room', 'warning');
                    setState('setup');
                }
                // If still pending-eval when room closes, stay pending — eval
                // message should have already arrived or will arrive momentarily
            });

        try {
            console.log(`Connecting to LiveKit: ${connectUrl}`);
            await room.connect(connectUrl, token);
            setIsConnected(true);
            setAgentStatus('Agent is joining...');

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
            setState('setup');
            roomRef.current = null;
        }
    };

    const handleTrackSubscribed = (
        track: RemoteTrack,
        publication: RemoteTrackPublication,
        participant: RemoteParticipant
    ) => {
        if (track.kind === Track.Kind.Audio) {
            const audioEl = document.getElementById('agent-audio') as HTMLAudioElement;
            if (audioEl) {
                track.attach(audioEl);
            }
            if (track instanceof RemoteAudioTrack || (track.kind === Track.Kind.Audio)) {
                setupAgentVisualizer(track as RemoteAudioTrack);
            }
        }
    };

    const handleTrackUnsubscribed = (
        track: RemoteTrack,
        publication: RemoteTrackPublication,
        participant: RemoteParticipant
    ) => {
        track.detach();
    };

    const handleParticipantDisconnected = (participant: Participant) => {
        // If the agent (interviewer) disconnects, consider the interview finished naturally
        // CRITICAL: use stateRef.current (NOT the `state` closure variable) so we always
        // read the latest state value. Without this, if eval already arrived and set state
        // to 'completed', the stale closure still sees 'live' and re-triggers 'pending-eval',
        // causing the spinning "Analyzing" screen to reappear after the report was shown.
        if (participant.identity?.toLowerCase().includes('agent') ||
            participant.identity?.toLowerCase().includes('interviewer')) {
            if (stateRef.current !== 'completed') {
                setState('pending-eval');
                stateRef.current = 'pending-eval';
                addToast('Interview complete — generating final report...', 'info');
            }
        }
    };

    const handleDataReceived = (payload: Uint8Array, participant?: Participant) => {
        const decoder = new TextDecoder();
        try {
            const data = JSON.parse(decoder.decode(payload));

            if (data.type === 'evaluation' && data.data) {
                setEvalData(data.data);
                if (data.data.individual_answers) {
                    setAnswersLog(data.data.individual_answers);
                }
                // Always transition to completed when eval arrives, even if room already closed
                setState('completed');
                stateRef.current = 'completed';
                addToast('Evaluation ready!', 'success');
            } else if (data.type === 'compiling') {
                addToast('Analyzing your interview performance...', 'info');
                setState('pending-eval');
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
            } else if (data.type === 'answer_saved') {
                addToast(`Answer ${data.q_num} saved`, 'success');
            } else if (data.type === 'answer_data') {
                setAnswersLog(prev => [...(prev || []), {
                    question: data.question,
                    answer: data.answer,
                    score: data.score || 0
                }]);
            } else if (data.type === 'interview_complete') {
                setState('pending-eval');
            } else if (data.type === 'countdown') {
                startCountdown(data.seconds);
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
        setState('countdown');
        setCountdown(seconds);
        const int = setInterval(() => {
            setCountdown(prev => {
                if (prev <= 1) {
                    clearInterval(int);
                    // Don't start timer here — wait for session_config from agent
                    setState('live');
                    return 0;
                }
                return prev - 1;
            });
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

    const handleLeave = () => {
        if (window.confirm('End the interview? Your progress will be saved.')) {
            roomRef.current?.disconnect();
            setState('setup');
            // Reset state
            setTranscript([]);
            setAnswersLog([]);
            setEvalData(null);
        }
    };

    const restartInterview = () => {
        setState('setup');
        setTranscript([]);
        setAnswersLog([]);
        setEvalData(null);
    };

    // --- Render Helpers ---
    const renderSetup = () => (
        <div className="card" id="setup-card" style={{ borderTop: '4px solid var(--primary)' }}>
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

            <div style={{ marginBottom: '24px' }}>
                <h2 style={{ fontSize: '1.6rem', color: 'var(--text)', marginBottom: '8px' }}>Interview Orientation</h2>
                <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>Configure your session details for a tailored experience.</p>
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
                                <option value="other">✏️ Custom...</option>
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
                            <label style={{ marginBottom: 0 }}>Resume Agent Context</label>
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
                            <div className={`file-upload-zone ${isParsing ? 'parsing' : ''}`}>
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
                                    placeholder="Just paste your experience, skills and project highlights here..."
                                    value={formData.resumeText}
                                    onChange={e => setFormData({ ...formData, resumeText: e.target.value })}
                                    maxLength={4000}
                                    style={{ minHeight: '140px' }}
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

                <button className="btn btn-primary btn-full" type="submit" style={{ marginTop: '32px', height: '54px' }}>
                    <Play size={18} fill="white" />
                    Launch Interview
                </button>
            </form>
        </div>
    );

    const renderLive = () => (
        <div className="card session-card-animate" style={{ padding: '0', overflow: 'hidden' }}>
            <div style={{ padding: '24px', borderBottom: '1px solid var(--border)' }}>
                <div className="progress-container" style={{ marginBottom: '0' }}>
                    <div className="progress-label">
                        <span style={{ fontWeight: '700', color: 'var(--primary)' }}>SESSION IN PROGRESS</span>
                        <span>Question {answeredCount + 1} of {totalQuestions}</span>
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
                <div className="viz-row" style={{ background: 'var(--primary-light)', padding: '20px', borderRadius: '16px', marginBottom: '24px' }}>
                    <div className={`avatar ${isAgentSpeaking ? 'speaking' : ''}`}>🤖</div>
                    <div className="viz-info">
                        <div className="viz-name">{formData.interviewerName}</div>
                        <div className="viz-status">{agentStatus}</div>
                        {agentStatus.includes('thinking') && (
                            <div className="thinking"><i></i><i></i><i></i></div>
                        )}
                    </div>
                    <div className="agent-vol">
                        {agentVolume.map((v, i) => (
                            <motion.div
                                key={i}
                                className="agent-vol-bar"
                                animate={{ height: isAgentSpeaking ? v * 2 + 4 : 4 }}
                                transition={{ type: 'spring', stiffness: 300 }}
                            />
                        ))}
                    </div>
                </div>

                <div className="meta-row">
                    <div className="q-chip">
                        <div className="label"><MessageSquare size={14} style={{ marginRight: '6px' }} /> CURRENT QUESTION</div>
                        <div className="value">{currentQuestion}</div>
                    </div>
                    <div className={`timer-chip ${timeLeft < 60 ? 'warning' : ''}`}>
                        <div className="label"><Clock size={14} style={{ marginRight: '6px' }} /> TIME REMAINING</div>
                        <div className="value">{formatTime(timeLeft)}</div>
                    </div>
                </div>

                <div className={`user-viz-row ${isUserSpeaking ? 'listening' : ''}`}>
                    <div className="user-avatar">
                        {micMuted ? <MicOff size={20} color="var(--danger)" /> : <Mic size={20} color="var(--primary)" />}
                    </div>
                    <div style={{ flex: 1 }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--muted)', marginBottom: '8px', letterSpacing: '0.5px' }}>CANDIDATE AUDIO</div>
                        <div className="user-bars">
                            {userVolume.map((v, i) => (
                                <motion.div
                                    key={i}
                                    className="user-bar"
                                    animate={{ height: isUserSpeaking ? v * 1.5 + 4 : 4 }}
                                    transition={{ type: 'spring', stiffness: 400 }}
                                />
                            ))}
                        </div>
                    </div>
                    <button className={`mic-btn ${micMuted ? 'off' : 'on'}`} onClick={toggleMic}>
                        <div className="mic-dot"></div>
                        <span>{micMuted ? 'Unmute' : 'Mute'}</span>
                    </button>
                </div>

                <div style={{ marginTop: '24px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px' }}>
                        <MessageSquare size={16} color="var(--primary)" style={{ marginRight: '8px' }} />
                        <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>LIVE TRANSCRIPT</span>
                    </div>
                    <div className="transcript-box" id="live-transcript">
                        {transcript.length === 0 && <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>Awaiting speech...</span>}
                        {transcript.map((t, i) => (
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
                    <button className="btn btn-outline" style={{ border: 'none', color: 'var(--muted)' }} onClick={handleLeave}>
                        <Pause size={18} /> Exit Session
                    </button>
                    <button className="btn btn-danger" onClick={handleLeave}>
                        <Square size={18} fill="white" /> End Interview
                    </button>
                </div>
            </div>
        </div>
    );

    const renderEvaluation = () => {
        if (!evalData) return <div className="card">Loading evaluation...</div>;
        const overall = evalData.overall_evaluation;
        const score = overall?.final_score || 0;
        const hireLabel = overall?.hire_readiness_label || "Assessment Complete";

        return (
            <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
                <div style={{ background: 'linear-gradient(135deg, var(--primary), var(--secondary))', padding: '40px 24px', color: 'white', textAlign: 'center' }}>
                    <h2 style={{ fontSize: '2rem', marginBottom: '8px' }}>Interview Performance Report</h2>
                    <p style={{ opacity: 0.9 }}>{formData.jobTitle} &middot; {formData.name}</p>

                    <div style={{ marginTop: '30px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '40px' }}>
                        <div className="eval-score-wrap">
                            <svg className="eval-ring" viewBox="0 0 120 120">
                                <circle className="eval-ring-bg" cx="60" cy="60" r="50" style={{ stroke: 'rgba(255,255,255,0.2)' }} />
                                <motion.circle
                                    className="eval-ring-fill"
                                    cx="60" cy="60" r="50"
                                    strokeDasharray="314"
                                    initial={{ strokeDashoffset: 314 }}
                                    animate={{ strokeDashoffset: 314 - (314 * score) / 10 }}
                                    transition={{ duration: 1.5, ease: 'easeOut' }}
                                    style={{ stroke: '#fff' }}
                                />
                            </svg>
                            <div className="eval-score-center" style={{ color: 'white' }}>
                                <div className="eval-score-num">{score}</div>
                                <div className="eval-score-label">OVERALL</div>
                            </div>
                        </div>
                        <div style={{ textAlign: 'left' }}>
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

                    <div style={{ marginTop: '40px' }}>
                        <div className="eval-section-title">
                            <LayoutDashboard size={18} style={{ marginRight: '8px' }} /> Skill Assessment
                        </div>
                        <div className="skill-grid">
                            {evalData.skill_assessment && Object.entries(evalData.skill_assessment).map(([name, info]: [string, any]) => (
                                <div key={name} className="skill-card">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                                        <span style={{ fontWeight: '700', textTransform: 'capitalize' }}>{name.replace(/_/g, ' ')}</span>
                                        <span style={{ color: 'var(--primary)', fontWeight: '700' }}>{info.score}/10</span>
                                    </div>
                                    <div className="progress-bar" style={{ height: '8px' }}>
                                        <motion.div
                                            className="progress-fill"
                                            initial={{ width: 0 }}
                                            animate={{ width: `${info.score * 10}%` }}
                                            style={{ background: info.score < 5 ? 'var(--coral)' : info.score < 8 ? 'var(--peach)' : 'var(--mint)' }}
                                        />
                                    </div>
                                    {info.notes && <p style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '8px', lineHeight: 1.4 }}>{info.notes}</p>}
                                </div>
                            ))}
                        </div>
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
                        <button className="btn btn-primary" onClick={restartInterview}>
                            <RotateCcw size={18} /> New Session
                        </button>
                        <button className="btn btn-outline" onClick={() => window.print()}>
                            <Download size={18} /> Export Analysis
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    const renderPendingEval = () => (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
            <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
                style={{ fontSize: '3rem', marginBottom: '24px' }}
            >
                ⚙️
            </motion.div>
            <h2 style={{ marginBottom: '12px' }}>Analyzing Your Session</h2>
            <p style={{ color: 'var(--muted)', maxWidth: '400px', margin: '0 auto', lineHeight: 1.6 }}>
                Our AI is currently synthesizing your responses and calculating performance metrics. This usually takes around 15 seconds.
            </p>
            <div className="thinking" style={{ justifyContent: 'center', marginTop: '32px' }}><i></i><i></i><i></i></div>
        </div>
    );

    const renderCountdown = () => (
        <div className="card" style={{ textAlign: 'center', padding: '80px 20px' }}>
            <p style={{ color: 'var(--primary)', fontWeight: '700', letterSpacing: '2px', fontSize: '0.9rem' }}>PREPARING INTERVIEWER</p>
            <motion.div
                key={countdown}
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                style={{ fontSize: '8rem', fontWeight: '800', color: 'var(--primary)', margin: '20px 0' }}
            >
                {countdown}
            </motion.div>
            <p style={{ color: 'var(--muted)' }}>The session will begin as soon as the interviewer is ready.</p>
        </div>
    );

    return (
        <div className="app">
            <header className="header">
                <div className="logo">
                    <div className="logo-icon">🚀</div>
                    <span>PRISM AI</span>
                </div>
                <div className={`badge ${state === 'live' ? 'badge-live' : state === 'completed' ? 'badge-done' : 'badge-idle'}`}>
                    {state === 'live' ? 'Recording Live' : state === 'completed' ? 'Interview Ended' : 'System Ready'}
                </div>
            </header>

            <main className="dashboard-container">
                <aside className="sidebar">
                    <div className="sidebar-nav">
                        <div className={`nav-item ${state === 'setup' ? 'active' : ''}`} onClick={() => state === 'completed' && restartInterview()}>
                            <LayoutDashboard size={20} />
                            <span>Dashboard</span>
                        </div>
                        <div className={`nav-item ${state === 'live' ? 'active' : ''}`}>
                            <MessageSquare size={20} />
                            <span>Interview</span>
                        </div>
                        <div className={`nav-item ${state === 'completed' ? 'active' : ''}`}>
                            <ClipboardList size={20} />
                            <span>Report</span>
                        </div>
                    </div>

                    <div style={{ marginTop: 'auto', padding: '16px', background: 'var(--primary-light)', borderRadius: '16px', fontSize: '0.85rem' }}>
                        <div style={{ fontWeight: '700', color: 'var(--primary)', marginBottom: '8px', display: 'flex', alignItems: 'center' }}>
                            <Info size={16} style={{ marginRight: '6px' }} /> Pro Tip
                        </div>
                        <p style={{ color: 'var(--text)', lineHeight: 1.5, opacity: 0.8 }}>
                            You can ask the interviewer for clarification if a question is unclear.
                        </p>
                    </div>
                </aside>

                <section className="dashboard-content">
                    <AnimatePresence mode="wait">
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

                        {state === 'connecting' && (
                            <motion.div
                                key="connecting"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                className="card"
                                style={{ textAlign: 'center', padding: '60px' }}
                            >
                                <div className="thinking" style={{ justifyContent: 'center', marginBottom: '20px' }}><i></i><i></i><i></i></div>
                                <p style={{ fontSize: '1.2rem', fontWeight: '600', color: 'var(--primary)' }}>Establishing Secure Connection</p>
                                <p style={{ color: 'var(--muted)', marginTop: '8px' }}>Waiting for AI Interviewer to join...</p>
                            </motion.div>
                        )}

                        {state === 'countdown' && (
                            <motion.div
                                key="countdown"
                                initial={{ scale: 0.8, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                exit={{ scale: 1.2, opacity: 0 }}
                                transition={{ type: 'spring', damping: 12 }}
                            >
                                {renderCountdown()}
                            </motion.div>
                        )}

                        {state === 'live' && (
                            <motion.div
                                key="live"
                                initial={{ opacity: 0, scale: 0.98 }}
                                animate={{ opacity: 1, scale: 1 }}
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
                    </AnimatePresence>
                </section>
            </main>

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

export default App;
