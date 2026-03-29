import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Mic, MicOff, Square, MessageSquare,
    AlertTriangle, Brain, CheckCircle, Timer, Trophy, Video
} from 'lucide-react';
import { Room, RoomEvent, Track, Participant, LocalAudioTrack, ConnectionQuality } from 'livekit-client';
import { api } from '../api/api';
import { useSession } from '../context/SessionContext';

type InterviewPhase = 'pre' | 'connecting' | 'countdown' | 'live' | 'ended';

interface TranscriptEntry {
    speaker: 'agent' | 'user';
    text: string;
    id: string;
}

const INTERVIEW_TIPS = [
    { icon: '💡', bold: 'Speak clearly at a natural pace', body: 'The AI transcribes in real-time — no need to rush or over-enunciate.' },
    { icon: '🎯', bold: 'Structure with STAR', body: 'Situation → Task → Action → Result. It makes every answer easy to follow.' },
    { icon: '🔇', bold: 'Find a quiet space', body: 'Background noise can reduce transcription accuracy. Silence helps you score higher.' },
    { icon: '📝', bold: 'Think out loud', body: "Sharing your reasoning matters as much as the final answer — don't stay silent." },
    { icon: '⏱', bold: 'Silence is okay', body: 'The agent waits patiently. Take 2–3 seconds to gather your thoughts before answering.' },
];

const LOADING_STEPS = [
    { icon: '🔐', label: 'Verifying your session' },
    { icon: '🌐', label: 'Securing connection' },
    { icon: '🤖', label: 'Loading AI interviewer' },
    { icon: '🎙️',  label: 'Warming up audio' },
];

function isAvatarWorker(participant: Participant) {
    const id = participant.identity.toLowerCase();
    return id.includes("avatar") || id.includes("bey");
}

export default function InterviewStage() {
    const { sessionId, domain, aptitudeCompleted, setInterviewScore, setStage } = useSession();
    const [phase, setPhase] = useState<InterviewPhase>('pre');

    const [wasManuallyEnded, setWasManuallyEnded] = useState(false);
    const [warnings, setWarnings] = useState(0);
    const [showWarning, setShowWarning] = useState(false);
    const [warningType, setWarningType] = useState<string>('tab_switch');
    const warningsRef = useRef(0);
    const isInterviewActive = useRef(false);
    const devToolsCount = useRef(0);
    const devToolsRef = useRef<ReturnType<typeof setInterval> | null>(null);
    
    // Livekit Stats
    const roomRef = useRef<Room | null>(null);
    const [, setIsConnected] = useState(false);
    
    // Mic & Camera
    const [micMuted, setMicMuted] = useState(false);
    const [cameraEnabled, setCameraEnabled] = useState(false);
    const cameraStreamRef = useRef<MediaStream | null>(null);
    
    // State Tracking
    const [isUserSpeaking, setIsUserSpeaking] = useState(false);
    
    // UI Values
    const [error, setError] = useState('');
    const [elapsed, setElapsed] = useState(0);
    const [, setDifficulty] = useState('intermediate');
    const [submitting, setSubmitting] = useState(false);
    
    // Connecting phase states
    const [loadingPhase, setLoadingPhase] = useState(0); 
    const [tipIndex, setTipIndex] = useState(0);
    const [visibleSteps, setVisibleSteps] = useState(0);
    const [countdown, setCountdown] = useState(5);
    
    // Video / Audio refs
    const avatarVideoRef = useRef<HTMLVideoElement | null>(null);
    const audioCtxRef = useRef<AudioContext | null>(null);
    const [userVolume, setUserVolume] = useState<number[]>(new Array(15).fill(4));
    
    // Transcript State
    const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
    const lastTranscriptCount = useRef(0);
    const [answeredCount, setAnsweredCount] = useState(0);
    const [totalQuestions, setTotalQuestions] = useState(10);
    const [aiEvaluation, setAiEvaluation] = useState<any>(null);
    const [evalPending, setEvalPending] = useState(false);
    const [evalCountdown, setEvalCountdown] = useState(30); // timeout countdown
    const evalTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const evalCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
    
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const phraseRef = useRef<InterviewPhase>('pre');
    // Dedup guard: only process the first evaluation DataChannel message
    const evaluationProcessedRef = useRef(false);
    
    useEffect(() => { phraseRef.current = phase; }, [phase]);
    
    useEffect(() => {
        if (transcript.length !== lastTranscriptCount.current) {
            lastTranscriptCount.current = transcript.length;
            const el = document.getElementById('live-transcript');
            if (el) el.scrollTop = el.scrollHeight;
        }
    }, [transcript]);

    useEffect(() => {
        if (phase !== 'connecting') {
            setLoadingPhase(0); setTipIndex(0); setVisibleSteps(0);
            return;
        }
        setLoadingPhase(0); setVisibleSteps(0);
        const stepTimers = [0, 1200, 2600, 4200].map((delay, i) => setTimeout(() => setVisibleSteps(i + 1), delay));
        const phaseB = setTimeout(() => setLoadingPhase(1), 6000);
        const tipTimer = setInterval(() => setTipIndex(p => (p + 1) % INTERVIEW_TIPS.length), 4000);
        const phaseC = setTimeout(() => setLoadingPhase(2), 16000);
        return () => { stepTimers.forEach(clearTimeout); clearTimeout(phaseB); clearTimeout(phaseC); clearInterval(tipTimer); };
    }, [phase]);

    useEffect(() => {
        if (phase === 'live') {
            isInterviewActive.current = true;
            setupSecurity();
        } else if (phase === 'ended') {
            isInterviewActive.current = false;
            cleanupSecurity();
        }
        return () => cleanupSecurity();
    }, [phase]);

    const setupSecurity = () => {
        document.addEventListener('visibilitychange', handleVisibility);
        window.addEventListener('blur', handleBlur);
        document.addEventListener('contextmenu', handleContextMenu);
        document.addEventListener('keydown', handleKeydown);
        
        devToolsRef.current = setInterval(() => {
            const widthDiff = window.outerWidth - window.innerWidth;
            const heightDiff = window.outerHeight - window.innerHeight;
            if (widthDiff > 160 || heightDiff > 160) {
                devToolsCount.current += 1;
                if (devToolsCount.current >= 2) {
                    devToolsCount.current = 0;
                    triggerMalpractice('devtools_open');
                }
            } else {
                devToolsCount.current = 0;
            }
        }, 2000);
    };

    const cleanupSecurity = () => {
        document.removeEventListener('visibilitychange', handleVisibility);
        window.removeEventListener('blur', handleBlur);
        document.removeEventListener('contextmenu', handleContextMenu);
        document.removeEventListener('keydown', handleKeydown);
        if (devToolsRef.current) clearInterval(devToolsRef.current);
    };

    const handleVisibility = () => { if (document.hidden && isInterviewActive.current) triggerMalpractice('visibility_hidden'); };
    const handleBlur = () => { if (isInterviewActive.current) triggerMalpractice('focus_lost'); };
    const handleContextMenu = (e: MouseEvent) => e.preventDefault();
    const handleKeydown = (e: KeyboardEvent) => {
        const blocked = (e.ctrlKey && ['a','c','v','u','s','p'].includes(e.key.toLowerCase())) || e.key === 'PrintScreen' || e.key === 'F12';
        if (blocked) { e.preventDefault(); triggerMalpractice('keyboard_shortcut'); }
    };

    const triggerMalpractice = (type: string) => {
        if (sessionId) {
            fetch('/api/proctor/log-event', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ session_id: sessionId, event_type: type, timestamp: new Date().toISOString() }),
            }).catch(() => {});
        }

        warningsRef.current += 1;
        setWarnings(warningsRef.current);
        setWarningType(type);

        if (warningsRef.current >= 2) {
            isInterviewActive.current = false;
            endInterview(); // Stop the interview
            // Optionally redirect to a disqualification page or show a modal
            setError("Disqualified: Multiple security violations detected.");
        } else {
            setShowWarning(true);
            setTimeout(() => setShowWarning(false), 5000);
        }
    };

    useEffect(() => {
        return () => {
             if (timerRef.current) clearInterval(timerRef.current);
             if (roomRef.current) roomRef.current.disconnect();
             if (cameraStreamRef.current) cameraStreamRef.current.getTracks().forEach(t => t.stop());
             cleanupSecurity();
        };
    }, []);

    const startInterview = async () => {
        if (!sessionId) return;
        setPhase('connecting');
        setError('');
        
        try {
            const res = await api.startInterview(sessionId);
            setDifficulty(res.difficulty);
            
            const lkRoom = new Room({ adaptiveStream: true, dynacast: true });
            roomRef.current = lkRoom;
            
            lkRoom.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
                if (track.kind === Track.Kind.Video && isAvatarWorker(participant)) {
                     const tryAttach = () => {
                         const vid = avatarVideoRef.current;
                         if (!vid) { setTimeout(tryAttach, 200); return; }
                         track.attach(vid);
                         vid.style.display = 'block';
                         vid.play().catch(() => {});
                         const placeholder = document.getElementById('avatar-placeholder');
                         if (placeholder) placeholder.style.display = 'none';
                     };
                     tryAttach();
                }
                if (track.kind === Track.Kind.Audio) {
                    console.log(`[LIVEKIT] Subscribed to audio track from: ${participant.identity}`);
                    const tryAttachAudio = () => {
                        const audioEl = document.getElementById('agent-audio') as HTMLAudioElement;
                        if (audioEl) {
                            console.log(`[LIVEKIT] Attaching audio track to agent-audio element`);
                            track.attach(audioEl);
                            audioEl.play().catch(err => {
                                console.error("[AUDIO] play failed:", err);
                                setError("Audio playback blocked. Please click anywhere on the page.");
                            });
                        } else {
                            setTimeout(tryAttachAudio, 250);
                        }
                    };
                    tryAttachAudio();
                }
            })
            .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
                const avatarSpeaking = speakers.some(p => isAvatarWorker(p));
                const userSpeaking = speakers.some(p => p.isLocal);
                document.getElementById('avatar-panel')?.classList.toggle('agent-speaking', avatarSpeaking);
                document.getElementById('self-view-panel')?.classList.toggle('user-speaking', userSpeaking);
                // setIsAgentSpeaking(avatarSpeaking); // Removed as per instruction
                setIsUserSpeaking(userSpeaking);
            })
            .on(RoomEvent.DataReceived, (payload) => {
                 try {
                     const dec = new TextDecoder();
                     const data = JSON.parse(dec.decode(payload));
                     if (data.type === 'progress') {
                         setAnsweredCount(data.answered);
                         setTotalQuestions(data.total);
                     } else if (data.type === 'countdown') {
                         setPhase('countdown');
                         setCountdown(data.seconds);
                         let left = data.seconds;
                         const intr = setInterval(() => {
                             left -= 1;
                             setCountdown(left);
                             if (left <= 1) { clearInterval(intr); setPhase('live'); }
                         }, 1000);
                     } else if (data.type === 'evaluation') {
                         // Dedup: only process the very first evaluation message
                         if (evaluationProcessedRef.current) return;
                         evaluationProcessedRef.current = true;
                         // Clear the timeout — evaluation arrived in time
                         if (evalTimeoutRef.current) clearTimeout(evalTimeoutRef.current);
                         if (evalCountdownRef.current) clearInterval(evalCountdownRef.current);
                         // AI evaluation received — extract score + feedback
                         setAiEvaluation(data.data);
                         setEvalPending(false);
                     }
                 } catch {}
            })
            .on(RoomEvent.TranscriptionReceived, (segments, participant) => {
                 for (const seg of segments) {
                     if (!seg.final) continue;
                     const isAgent = participant && participant.identity !== lkRoom.localParticipant.identity;
                     const entry: TranscriptEntry = {
                         speaker: isAgent ? 'agent' : 'user',
                         text: seg.text,
                         id: Math.random().toString(36).substr(2, 9)
                     };
                     setTranscript(prev => [...prev.slice(-49), entry]);
                 }
            })
            .on(RoomEvent.ParticipantDisconnected, (participant) => {
                 if (!isAvatarWorker(participant)) {
                     endInterview();
                 }
            })
            .on(RoomEvent.Disconnected, () => {
                 if (phraseRef.current !== 'ended') setPhase('pre');
            });
            
            await lkRoom.connect(res.livekit_url, res.token);
            setIsConnected(true);
            
            try {
                const publication = await lkRoom.localParticipant.setMicrophoneEnabled(true);
                if (publication && publication.track) {
                    setupUserVisualizer(publication.track as LocalAudioTrack);
                }
            } catch {}
            
            timerRef.current = setInterval(() => setElapsed(prev => prev + 1), 1000);
            
        } catch (e: any) {
            setError(e.message || 'Failed to connect');
            setPhase('pre');
        }
    };
    
    const toggleMic = async () => {
        if (!roomRef.current) return;
        const enabled = roomRef.current.localParticipant.isMicrophoneEnabled;
        await roomRef.current.localParticipant.setMicrophoneEnabled(!enabled);
        setMicMuted(enabled);
    };

    const enableCamera = async () => {
        try {
            const str = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: 'user' }, audio: false });
            cameraStreamRef.current = str;
            setCameraEnabled(true);
            const selfVideo = document.getElementById('self-video') as HTMLVideoElement;
            if (selfVideo) { selfVideo.srcObject = str; selfVideo.style.display = 'block'; }
            const msg = document.getElementById('camera-off-msg');
            if (msg) msg.style.display = 'none';
        } catch {}
    };

    const disableCamera = () => {
        if (cameraStreamRef.current) { cameraStreamRef.current.getTracks().forEach(t => t.stop()); cameraStreamRef.current = null; }
        setCameraEnabled(false);
        const selfVideo = document.getElementById('self-video') as HTMLVideoElement;
        if (selfVideo) { selfVideo.srcObject = null; selfVideo.style.display = 'none'; }
        const msg = document.getElementById('camera-off-msg');
        if (msg) msg.style.display = 'block';
    };

    const endInterview = () => {
        setWasManuallyEnded(true);
        if (timerRef.current) clearInterval(timerRef.current);
        disableCamera();
        roomRef.current?.disconnect();
        setEvalPending(true);
        setEvalCountdown(30);
        setPhase('ended');

        // Countdown display
        evalCountdownRef.current = setInterval(() => {
            setEvalCountdown(prev => {
                if (prev <= 1) {
                    if (evalCountdownRef.current) clearInterval(evalCountdownRef.current);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);

        // 30-second hard timeout — give up waiting and show the button
        evalTimeoutRef.current = setTimeout(() => {
            if (evalCountdownRef.current) clearInterval(evalCountdownRef.current);
            setEvalPending(false); // unblock the button
        }, 30_000);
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
        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const update = () => {
            if (phraseRef.current !== 'live' && phraseRef.current !== 'countdown' && phraseRef.current !== 'connecting') return;
            analyser.getByteFrequencyData(dataArray);
            const bars = Array.from(dataArray.slice(0, 15)).map(v => Math.max(4, v / 10));
            setUserVolume(bars);
            requestAnimationFrame(update);
        };
        update();
    };

    const autoSubmitScore = async (score: number) => {
        if (!sessionId) return;
        setSubmitting(true);
        try {
            await api.completeInterview(sessionId, score, elapsed, answeredCount || 5);
            setInterviewScore(score);
            setStage('score');
        } catch (e: any) { setError(e.message || 'Failed to submit score.'); }
        finally { setSubmitting(false); }
    };

    const submitScore = async () => {
        // Guard: prevent double-submission
        if (submitting) return;
        // Extract AI score: final_score is on 0-10 scale, scale to 0-1000
        // CRITICAL: If manually ended, force 0 regardless of whether an evaluation arrived.
        const finalScore = wasManuallyEnded ? 0 : (
            aiEvaluation?.overall_evaluation?.weighted_skill_score
            ?? aiEvaluation?.overall_evaluation?.final_score
            ?? 5 // background fallback
        ); 
        const scaledScore = Math.min(1000, Math.max(0, Math.round(finalScore * 100)));
        await autoSubmitScore(scaledScore);
    };
    
    // Renders
    const formatTime = (secs: number) => {
        const m = String(Math.floor(secs / 60)).padStart(2, '0');
        const s = String(secs % 60).padStart(2, '0');
        return `${m}:${s}`;
    };
    
    const renderPre = () => (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} style={{ maxWidth: 640, width: '100%', margin: '0 auto' }}>
            <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 48, textAlign: 'center', boxShadow: 'var(--shadow-lg)' }}>
                <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'linear-gradient(135deg, var(--primary), var(--secondary))', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 28px', boxShadow: '0 10px 20px rgba(139, 92, 246, 0.2)' }}>
                    <Mic size={36} color="white" />
                </div>
                <h2 style={{ color: 'var(--text)', fontSize: 32, fontWeight: 900, margin: '0 0 12px', fontFamily: "'Outfit', sans-serif" }}>AI Interview</h2>
                <p style={{ color: 'var(--muted)', fontSize: 16, margin: '0 0 32px', fontWeight: 500 }}>Stage 3 of 3 · Domain: <span style={{ color: 'var(--primary)', fontWeight: 700 }}>{domain}</span></p>
                <div style={{ display: 'flex', gap: 14, justifyContent: 'center', marginBottom: 40, flexWrap: 'wrap' }}>
                    {[
                        { icon: <Mic size={18} color="var(--primary)" />, text: 'Real-time voice' },
                        { icon: <Brain size={18} color="var(--primary)" />, text: `${domain} Focus` },
                        { icon: <Timer size={18} color="var(--primary)" />, text: '~10 Minutes' }
                    ].map((i) => (
                        <div key={i.text} style={{ background: 'var(--primary-light)', border: '1px solid var(--border)', borderRadius: 14, padding: '12px 20px', fontSize: 14, color: 'var(--text)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span style={{ display: 'flex', alignItems: 'center' }}>{i.icon}</span> {i.text}
                        </div>
                    ))}
                </div>
                <div style={{ padding: '4px 12px', background: 'var(--primary)', color: 'white', borderRadius: 8, fontSize: 11, fontWeight: 900, marginBottom: 8, letterSpacing: 1 }}>FRONT CAMERA ON</div>
                {error && <div style={{ background: 'rgba(251, 113, 133, 0.05)', border: '1px solid var(--danger)', borderRadius: 12, padding: '14px 20px', color: 'var(--danger)', fontSize: 14, fontWeight: 700, marginBottom: 24 }}>{error}</div>}
                <motion.button onClick={startInterview} whileHover={{ scale: 1.01, y: -2 }} whileTap={{ scale: 0.98 }} style={{ padding: '18px 56px', background: 'var(--primary)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 18, fontWeight: 800, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", boxShadow: '0 10px 20px rgba(139, 92, 246, 0.2)' }}>🚀 Start AI Interview</motion.button>
            </div>
        </motion.div>
    );

    const renderConnectingOverlay = () => (
         <div className="connecting-overlay" style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {loadingPhase === 0 && (
                <div className="co-phase co-phase-a" style={{ textAlign: 'center' }}>
                    <div className="co-title" style={{ fontSize: 32, fontWeight: 900, color: 'var(--text)', marginBottom: 40, fontFamily: "'Outfit', sans-serif" }}>Getting ready for <strong>you</strong></div>
                    <div className="co-steps" style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'flex-start', maxWidth: 320, margin: '0 auto' }}>
                        {LOADING_STEPS.map((step, i) => (
                            <div key={i} className={`co-step ${visibleSteps > i ? 'co-step-visible' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 18, fontWeight: 600, color: visibleSteps > i ? 'var(--text)' : 'var(--muted)', transition: 'all 0.3s' }}>
                                <span className="co-step-icon">{visibleSteps > i ? '✅' : <span className="co-step-spinner" style={{ width: 18, height: 18, border: '2px solid var(--primary-light)', borderTopColor: 'var(--primary)', borderRadius: '50%', display: 'inline-block' }} />}</span>
                                <span className="co-step-label">{step.icon} {step.label}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            {loadingPhase === 1 && (
                <div className="co-phase co-phase-b" style={{ textAlign: 'center', maxWidth: 600 }}>
                    <div className="co-tip-header" style={{ fontSize: 14, fontWeight: 800, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: 1.5, marginBottom: 16 }}>Quick Tips</div>
                    <div className="co-tip-card" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 40, boxShadow: 'var(--shadow)', display: 'flex', alignItems: 'center', gap: 24 }}>
                        <div className="co-tip-icon" style={{ fontSize: 40 }}>{INTERVIEW_TIPS[tipIndex].icon}</div>
                        <div className="co-tip-body" style={{ textAlign: 'left' }}>
                            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text)', marginBottom: 8, fontFamily: "'Outfit', sans-serif" }}>{INTERVIEW_TIPS[tipIndex].bold}</div>
                            <p style={{ color: 'var(--muted)', fontSize: 16, fontWeight: 500, margin: 0 }}>{INTERVIEW_TIPS[tipIndex].body}</p>
                        </div>
                    </div>
                </div>
            )}
            {loadingPhase === 2 && (
                <div className="co-phase co-phase-c" style={{ textAlign: 'center' }}>
                    <div className="co-pulse-ring" style={{ width: 120, height: 120, borderRadius: '50%', background: 'var(--primary-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 32px' }}>
                        <div className="co-pulse-inner"><Mic size={48} color="var(--primary)" /></div>
                    </div>
                    <div className="co-ready-title" style={{ fontSize: 32, fontWeight: 900, color: 'var(--text)', fontFamily: "'Outfit', sans-serif" }}>AI is ready. Connecting...</div>
                </div>
            )}
        </div>
    );

    const renderLive = () => (
        <div className="dashboard-container" style={{ width: '100%', maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column' }}>
            <div className="card session-card-animate" style={{ padding: '0', overflow: 'hidden', flex: 1, minHeight: '80vh' }}>
                 <div style={{ padding: '24px', borderBottom: '1px solid var(--border)' }}>
                     <div className="progress-container" style={{ marginBottom: '0' }}>
                         <div className="progress-label">
                             <span style={{ fontWeight: 700, color: 'var(--primary)' }}>SESSION IN PROGRESS</span>
                             <span>Question {answeredCount + 1} of {totalQuestions}  |  {formatTime(elapsed)} elapsed</span>
                         </div>
                     </div>
                 </div>
                 
                 <div style={{ padding: '24px', flex: 1, display: 'flex', flexDirection: 'column', position: 'relative' }}>
                    <AnimatePresence>
                        {showWarning && (
                            <motion.div
                                initial={{ opacity: 0, y: -20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -20 }}
                                style={{
                                    position: 'absolute', top: 20, left: '50%', transform: 'translateX(-50%)',
                                    zIndex: 100, background: 'var(--surface)', border: '1px solid var(--danger)',
                                    borderRadius: 16, padding: '12px 24px', display: 'flex', alignItems: 'center',
                                    gap: 12, boxShadow: 'var(--shadow-lg)'
                                }}
                            >
                                <span style={{ fontSize: 24 }}>⚠️</span>
                                <div>
                                    <div style={{ fontWeight: 800, color: 'var(--danger)', fontSize: 14 }}>Security Alert: {warningType.replace('_', ' ')}</div>
                                    <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
                                        Warning {warningsRef.current}/2. Multiple violations will terminate the session.
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                     <div className="interview-split">
                         <div className="interview-video-col" style={{ position: 'relative' }}>
                             <div id="avatar-panel" className="avatar-panel">
                                 <div id="avatar-placeholder">
                                     {phase === 'countdown' ? <motion.div key={countdown} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ fontSize: '5rem', fontWeight: 800, color: 'var(--primary)' }}>{countdown}</motion.div> : <><div className="avatar-spinner"></div><span>Connecting...</span></>}
                                 </div>
                                 <video ref={avatarVideoRef} id="avatar-video" autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '12px', display: 'none' }} />
                                 <div id="avatar-nametag"><div className="avatar-speaking-dot" id="avatar-speaking-dot"></div><span id="interviewer-name-tag">Interviewer ({domain})</span></div>
                             </div>
                         </div>
                         <div className="interview-transcript-col">
                              <div id="self-view-panel" style={{ height: '220px', minHeight: '220px' }}>
                                   <div id="camera-off-msg">📷 Camera off</div>
                                   <video id="self-video" autoPlay playsInline muted style={{ display: 'none', width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}></video>
                                   <div id="self-nametag">You</div>
                              </div>
                              <div className={`user-viz-row ${isUserSpeaking ? 'listening' : ''}`} style={{ margin: '16px 0 0 0', padding: '12px', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                                   <div className="user-avatar" style={{ transform: 'scale(0.85)' }}>{micMuted ? <MicOff size={18} color="var(--danger)" /> : <Mic size={18} color="var(--primary)" />}</div>
                                   <div style={{ flex: 1 }}>
                                       <div style={{ fontSize: '0.65rem', fontWeight: 700, color: 'var(--muted)', marginBottom: '4px' }}>YOUR AUDIO</div>
                                       <div className="user-bars">
                                            {userVolume.slice(0, 10).map((v, i) => <motion.div key={i} className="user-bar" animate={{ height: isUserSpeaking ? v + 2 : 2 }} transition={{ type: 'spring', stiffness: 400 }} style={{ width: 3, background: isUserSpeaking ? 'var(--success)' : 'var(--muted)', opacity: isUserSpeaking ? 1 : 0.5 }} />)}
                                       </div>
                                   </div>
                              </div>
                              <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
                                   <div style={{ flex: 1, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: 'var(--success-light)', color: 'var(--success)', borderRadius: 8, fontSize: 12, fontWeight: 800, border: '1px solid var(--success-border)' }}>
                                       <Video size={14} /> Proctoring Active
                                   </div>
                                   <button className={`mic-btn ${micMuted ? 'off' : 'on'}`} style={{ flex: 1, padding: '7px 14px', fontSize: 12 }} onClick={toggleMic}><div className="mic-dot" style={{ width: 6, height: 6 }}></div><span>{micMuted ? 'Unmute' : 'Mute'}</span></button>
                              </div>
                         </div>
                     </div>
                     <div style={{ marginTop: '24px', flex: 1, minHeight: '180px', display: 'flex', flexDirection: 'column' }}>
                          <div style={{ display: 'flex', alignItems: 'center', marginBottom: '12px' }}><MessageSquare size={16} color="var(--primary)" style={{ marginRight: 8 }} /><span style={{ fontWeight: 700, fontSize: '0.85rem' }}>LIVE TRANSCRIPT</span></div>
                          <div className="transcript-box" id="live-transcript" style={{ flex: 1, minHeight: '150px', maxHeight: '200px', overflowY: 'auto' }}>
                               {transcript.length === 0 && <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>Awaiting speech...</span>}
                               {transcript.map(t => <div key={t.id} className={`t-segment ${t.speaker === 'agent' ? 't-agent-wrap' : 't-user-wrap'}`}><div className={t.speaker === 'agent' ? 't-agent' : 't-user'}>{t.speaker === 'agent' ? 'Interviewer' : 'You'}</div><div className="t-text">{t.text}</div></div>)}
                          </div>
                     </div>
                     <div className="controls" style={{ marginTop: '32px', borderTop: '1px solid var(--border)', paddingTop: '20px' }}>
                          <button className="btn btn-danger" onClick={endInterview}><Square size={18} fill="white" /> End Interview</button>
                     </div>
                 </div>
                  {/* Audio is handled via the root agent-audio element for stability across phases */}
             </div>
        </div>
    );

    const renderEnded = () => {
        // Change 3: No scores displayed here. Scores appear exclusively on PrismScorePage.
        // CRITICAL: If manually ended, force 0 score.
        const eval_ = aiEvaluation;
        const overallEval = eval_?.overall_evaluation;
        const finalScore = wasManuallyEnded ? 0 : (
            overallEval?.weighted_skill_score
            ?? overallEval?.final_score
            ?? 5
        );
        const scaledScore = Math.min(1000, Math.max(0, Math.round(finalScore * 100)));

        return (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} style={{ maxWidth: 540, margin: '0 auto', width: '100%', paddingBottom: 60 }}>
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 24, padding: 48, boxShadow: 'var(--shadow-xl)', textAlign: 'center' }}>
                {/* Completion icon */}
                <div style={{
                    width: 80, height: 80, borderRadius: '50%',
                    background: wasManuallyEnded
                        ? 'linear-gradient(135deg, var(--danger), var(--warning))'
                        : 'linear-gradient(135deg, var(--primary), var(--secondary))',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    margin: '0 auto 28px',
                    boxShadow: '0 12px 24px rgba(139, 92, 246, 0.2)',
                }}>
                    <CheckCircle size={40} color="white" />
                </div>

                <h2 style={{ color: 'var(--text)', margin: '0 0 12px', fontSize: 26, fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>
                    {wasManuallyEnded ? 'Interview Terminated' : 'Interview Round Complete!'}
                </h2>

                {wasManuallyEnded ? (
                    <div style={{
                        background: 'rgba(251,113,133,0.08)',
                        border: '1px solid var(--danger)',
                        borderRadius: 14, padding: '16px 20px',
                        fontSize: 14, color: 'var(--text)',
                        fontWeight: 600, lineHeight: 1.6, marginBottom: 28,
                    }}>
                        The interview was ended prematurely. As per policy, a penalty score is applied.
                        Your final PRISM Score will reflect this.
                    </div>
                ) : (
                    evalPending && !eval_ ? (
                        <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--muted)', marginBottom: 28 }}>
                            <motion.div animate={{ rotate: 360 }} transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }} style={{ display: 'inline-block', marginBottom: 16 }}>
                                <div style={{ width: 44, height: 44, borderRadius: '50%', border: '4px solid var(--primary-light)', borderTopColor: 'var(--primary)' }} />
                            </motion.div>
                            <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)', fontFamily: "'Outfit', sans-serif" }}>Syncing AI Evaluation...</div>
                            <div style={{ fontSize: 14, marginTop: 8, color: 'var(--muted)', fontWeight: 700 }}>
                                {evalCountdown > 0
                                    ? `The AI is scoring your responses · ${evalCountdown}s`
                                    : 'Finalizing standardized Prism Metric...'}
                            </div>
                        </div>
                    ) : (
                        <p style={{ color: 'var(--muted)', fontSize: 15, fontWeight: 500, margin: '0 0 28px', lineHeight: 1.6 }}>
                            Your interview has been recorded and evaluated. All scores will appear on your final PRISM Score report.
                        </p>
                    )
                )}

                {error && <div style={{ background: 'rgba(251,113,133,0.05)', border: '1px solid var(--danger)', borderRadius: 12, padding: '14px', color: 'var(--danger)', fontSize: 14, marginBottom: 16, fontWeight: 700 }}>{error}</div>}

                {/* Show button only once evaluation arrives or timeout occurred */}
                {(!evalPending || eval_ || wasManuallyEnded) && (
                    <motion.button
                        onClick={submitScore}
                        disabled={submitting}
                        whileHover={{ scale: 1.01, y: -2 }}
                        whileTap={{ scale: 0.98 }}
                        style={{ width: '100%', padding: '18px', background: 'var(--primary)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 18, fontWeight: 800, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", boxShadow: '0 10px 20px rgba(139, 92, 246, 0.2)' }}
                    >
                        {submitting ? 'Submitting...' : 'View PRISM Score →'}
                    </motion.button>
                )}
            </div>
        </motion.div>
        );
    };

    // Change 2: Block interview if aptitude not complete, with corrected message
    if (!aptitudeCompleted) {
        return (
            <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
                <motion.div
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    style={{ maxWidth: 480, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 48, textAlign: 'center', boxShadow: 'var(--shadow-lg)' }}
                >
                    <Brain size={48} color="var(--warning)" style={{ marginBottom: 20 }} />
                    <h2 style={{ color: 'var(--text)', fontSize: 22, fontWeight: 900, margin: '0 0 12px', fontFamily: "'Outfit', sans-serif" }}>Prerequisites Not Met</h2>
                    <p style={{ color: 'var(--muted)', fontSize: 15, fontWeight: 500, lineHeight: 1.6, margin: 0 }}>
                        Please complete the Aptitude Assessment before starting the Interview round.
                    </p>
                </motion.div>
            </div>
        );
    }

    return (
        <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', fontFamily: "'Inter', sans-serif", width: '100%' }}>
            <AnimatePresence>
                {phase === 'connecting' && <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ position: 'fixed', inset: 0, zIndex: 1000 }}>{renderConnectingOverlay()}</motion.div>}
            </AnimatePresence>
            {phase === 'pre' && renderPre()}
            {(phase === 'countdown' || phase === 'live') && renderLive()}
            {phase === 'ended' && renderEnded()}
            
            <audio id="agent-audio" autoPlay playsInline style={{ display: 'none' }} />
        </div>
    );
}
