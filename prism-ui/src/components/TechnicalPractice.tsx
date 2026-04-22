import { useState, useEffect, useRef, useCallback } from 'react';
import {
    Cpu,
    Clock,
    AlertTriangle,
    CheckCircle,
    RotateCcw,
    Target,
    ArrowRight
} from 'lucide-react';
import { generateTechnicalQuestions } from '../api/student';
import type { AptitudeQuestion } from '../api/student';
import IconMorphLoader from './IconMorphLoader';

type MalpracticeType = 'tab_switch' | 'visibility_hidden' | 'focus_lost' | 'fullscreen_exit';

const MALPRACTICE_LABELS: Record<MalpracticeType, string> = {
    tab_switch: 'Tab Switch Detected',
    visibility_hidden: 'Tab Hidden Detected',
    focus_lost: 'Window Focus Lost',
    fullscreen_exit: 'Fullscreen Exited'
};

const MAX_WARNINGS = 2;
const SECONDS_PER_QUESTION = 90;

export interface TechnicalPracticeProps {
    isAssessmentMode?: boolean;
    domain?: string;
    resumeText?: string;
    onComplete?: (score: number) => void;
}

export default function TechnicalPractice({ isAssessmentMode = false, domain = 'Software Engineering', resumeText = '', onComplete }: TechnicalPracticeProps) {
    const [view, setView] = useState<'setup' | 'loading' | 'test' | 'results'>('setup');
    const [questions, setQuestions] = useState<AptitudeQuestion[]>([]);
    const [answers, setAnswers] = useState<Record<number, string>>({});
    const [currentIndex, setCurrentIndex] = useState(0);
    const [timeLeft, setTimeLeft] = useState(0);

    const [results, setResults] = useState<{
        correct: number;
        wrong: number;
        total: number;
        percent: number;
        score: number;
        timeTaken: string;
    } | null>(null);

    // Proctoring states
    const [warnings, setWarnings] = useState<MalpracticeType[]>([]);
    const [isDisqualified, setIsDisqualified] = useState(false);
    const [showWarningModal, setShowWarningModal] = useState<MalpracticeType | null>(null);

    const timerRef = useRef<number | null>(null);
    const testStartTimeRef = useRef<number>(0);

    // Load Questions
    const startTest = async () => {
        setView('loading');
        try {
            const fetched = await generateTechnicalQuestions(domain, resumeText);
            setQuestions(fetched);
            setAnswers({});
            setCurrentIndex(0);

            const totalSeconds = fetched.length * SECONDS_PER_QUESTION;
            setTimeLeft(totalSeconds);
            testStartTimeRef.current = Date.now();
            setView('test');

            if (isAssessmentMode) {
                // Request fullscreen on assessment mode
                if (document.documentElement.requestFullscreen) {
                    document.documentElement.requestFullscreen().catch(() => { });
                }
            }
            startTimer(totalSeconds);
        } catch (err: any) {
            console.error(err);
            alert("Failed to fetch technical questions. Please try again.");
            setView('setup');
        }
    };

    const startTimer = (seconds: number) => {
        if (timerRef.current) clearInterval(timerRef.current);
        setTimeLeft(seconds);
        timerRef.current = setInterval(() => {
            setTimeLeft(prev => {
                if (prev <= 1) {
                    clearInterval(timerRef.current!);
                    submitTest();
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
    };

    const handleMalpractice = useCallback((type: MalpracticeType) => {
        if (view !== 'test' || !isAssessmentMode || isDisqualified) return;

        setWarnings(prev => {
            const updated = [...prev, type];
            if (updated.length >= MAX_WARNINGS) {
                setIsDisqualified(true);
                clearInterval(timerRef.current || undefined);
                alert("Assessment Terminated due to proctoring violation.");
                submitTest(true); // submit with 0
                return updated;
            }
            setShowWarningModal(type);
            return updated;
        });
    }, [view, isAssessmentMode, isDisqualified]);

    // Security listeners
    useEffect(() => {
        if (!isAssessmentMode || view !== 'test') return;

        const onBlur = () => handleMalpractice('focus_lost');
        const onVisibility = () => { if (document.visibilityState === 'hidden') handleMalpractice('visibility_hidden'); };
        const onFullscreen = () => { if (!document.fullscreenElement) handleMalpractice('fullscreen_exit'); };

        window.addEventListener('blur', onBlur);
        document.addEventListener('visibilitychange', onVisibility);
        document.addEventListener('fullscreenchange', onFullscreen);

        return () => {
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('visibilitychange', onVisibility);
            document.removeEventListener('fullscreenchange', onFullscreen);
        };
    }, [isAssessmentMode, view, handleMalpractice]);

    const submitTest = (forceZero = false) => {
        if (timerRef.current) clearInterval(timerRef.current);

        const elapsedSec = Math.round((Date.now() - testStartTimeRef.current) / 1000);
        const timeTaken = `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`;

        let correct = 0;
        if (!forceZero) {
            questions.forEach(q => {
                if (answers[q.id] === q.answer) correct++;
            });
        }

        const total = questions.length;
        const percent = Math.round((correct / total) * 100);

        const res = { correct, wrong: total - correct, total, percent, score: percent, timeTaken };
        setResults(res);

        if (isAssessmentMode && onComplete) {
            onComplete(res.score);
        } else {
            setView('results');
        }
    };

    if (view === 'setup') {
        return (
            <div className="apt-container" style={{ animation: 'fadeIn 0.5s ease-out' }}>
                <div className="service-card-static" style={{ maxWidth: 700, margin: '40px auto', padding: 40 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
                        <div className="icon-box-primary premium-icon-box" style={{ width: 60, height: 60, borderRadius: '18px' }}>
                            <Cpu size={32} />
                        </div>
                        <div>
                            <h2 style={{ fontSize: 24, fontWeight: 900, margin: 0, color: 'var(--text)' }}>
                                Technical Evaluation
                            </h2>
                            <p style={{ margin: '4px 0 0', color: 'var(--color-text-muted)' }}>
                                Domain: {domain}
                            </p>
                        </div>
                    </div>

                    <p style={{ color: 'var(--color-text-muted)', lineHeight: 1.6, fontSize: 15, marginBottom: 32 }}>
                        {isAssessmentMode
                            ? "This is a proctored technical assessment. Switching tabs, losing window focus, or exiting fullscreen will result in termination."
                            : "Practice technical MCQs adapted to your selected domain and resume context."}
                    </p>

                    <button
                        className="btn-primary-premium"
                        onClick={startTest}
                        style={{
                            padding: '16px 40px',
                            fontSize: '14px',
                            fontWeight: 800,
                            borderRadius: '16px',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            width: '100%',
                            justifyContent: 'center',
                            background: 'var(--color-primary)',
                            color: 'white',
                            boxShadow: '0 10px 30px rgba(124, 58, 237, 0.2)'
                        }}
                    >
                        {isAssessmentMode ? "BEGIN PROCTORED ASSESSMENT" : "START PRACTICE"} <ArrowRight size={18} />
                    </button>
                </div>
            </div>
        );
    }

    if (view === 'loading') {
        return (
            <div className="apt-container" style={{ textAlign: 'center', paddingTop: '100px' }}>
                <IconMorphLoader text="Generating Technical Questions..." />
                <p className="apt-subtitle" style={{ marginTop: '16px' }}>Analyzing {domain} concepts for optimal logic testing.</p>
            </div>
        );
    }

    if (view === 'test' && questions.length > 0) {
        const q = questions[currentIndex];
        const progress = ((currentIndex + 1) / questions.length) * 100;

        return (
            <div className="apt-container">
                <div className="apt-test-card" style={{ maxWidth: 800, margin: '20px auto' }}>
                    <div className="apt-test-header">
                        <div>
                            <h3 style={{ margin: 0, fontWeight: 800 }}>{domain}</h3>
                            <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>Question {currentIndex + 1} / {questions.length}</span>
                        </div>
                        <div className={`apt-timer ${timeLeft < 120 ? (timeLeft < 60 ? 'danger' : 'warn') : ''}`} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Clock size={16} /> {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
                        </div>
                    </div>

                    <div className="apt-progress-bar">
                        <div className="apt-progress-fill" style={{ width: `${progress}%` }}></div>
                    </div>

                    <div className="apt-question-text" style={{ fontSize: 18, lineHeight: 1.5, margin: '32px 0' }}>
                        {q.text}
                    </div>

                    <div className="apt-options-grid" style={{ display: 'grid', gap: '16px' }}>
                        {Object.entries(q.options).map(([key, val]) => (
                            <div
                                key={key}
                                className={`apt-option ${answers[q.id] === key ? 'selected' : ''}`}
                                onClick={() => setAnswers({ ...answers, [q.id]: key })}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: 16, padding: '16px 20px',
                                    background: answers[q.id] === key ? 'var(--primary-light)' : 'var(--bg)',
                                    border: '1px solid',
                                    borderColor: answers[q.id] === key ? 'var(--color-primary)' : 'var(--border)',
                                    borderRadius: 12, cursor: 'pointer', transition: 'all 0.2s',
                                    fontWeight: 500
                                }}
                            >
                                <span style={{
                                    width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    background: answers[q.id] === key ? 'var(--color-primary)' : 'var(--surface)',
                                    color: answers[q.id] === key ? 'white' : 'inherit',
                                    fontWeight: 800
                                }}>
                                    {key}
                                </span>
                                <span>{val}</span>
                            </div>
                        ))}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 32 }}>
                        {!isAssessmentMode && (
                            <button className="apt-back-btn" onClick={() => {
                                if (confirm('Wait! Your progress will be lost.')) setView('setup');
                            }}>Exit</button>
                        )}
                        {isAssessmentMode && <div />}

                        <button
                            className="btn-primary"
                            disabled={!answers[q.id]}
                            onClick={() => {
                                if (currentIndex === questions.length - 1) submitTest();
                                else setCurrentIndex(currentIndex + 1);
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 24px', borderRadius: 12 }}
                        >
                            {currentIndex === questions.length - 1 ? (
                                <>Submit Round <CheckCircle size={18} /></>
                            ) : (
                                <>Next <ArrowRight size={18} /></>
                            )}
                        </button>
                    </div>
                </div>

                {/* Warning Modal */}
                {showWarningModal && (
                    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(8px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <div style={{ maxWidth: 400, background: 'var(--card-bg)', padding: 40, borderRadius: 24, textAlign: 'center', animation: 'scaleUp 0.3s ease-out' }}>
                            <AlertTriangle size={64} color="#ef4444" style={{ margin: '0 auto 16px' }} />
                            <h3 style={{ fontSize: 24, fontWeight: 900, marginBottom: 8 }}>{MALPRACTICE_LABELS[showWarningModal]}</h3>
                            <p style={{ color: 'var(--color-text-muted)', marginBottom: 24 }}>System has detected a proctoring violation.</p>
                            <p style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', padding: '12px', borderRadius: 12, fontWeight: 700 }}>
                                Warning {warnings.length} / {MAX_WARNINGS}
                            </p>
                            <button onClick={() => {
                                setShowWarningModal(null);
                                if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => { });
                            }} className="btn-primary" style={{ marginTop: 24, width: '100%' }}>
                                I Understand
                            </button>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    if (view === 'results' && results && !isAssessmentMode) {
        return (
            <div className="apt-container">
                <div className="apt-setup-card" style={{ maxWidth: 700, margin: '40px auto' }}>
                    <h1 style={{ margin: '0 0 10px 0', fontSize: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
                        <Target size={32} color="var(--color-primary)" /> Technical Score: {results.score}%
                    </h1>
                    <p className="apt-subtitle" style={{ textAlign: 'center' }}>{domain} Module Completed in {results.timeTaken}</p>

                    <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', marginTop: '32px' }}>
                        <button className="apt-back-btn" onClick={() => setView('setup')}>Back to Setup</button>
                        <button className="btn-primary" onClick={startTest} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            Re-Take Practice <RotateCcw size={18} />
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return null;
}
