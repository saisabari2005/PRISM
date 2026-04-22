import { useState, useEffect, useRef } from 'react'; // Refreshed: 2026-03-29T18:09:47
import {
    Divide,
    Brain,
    FileText,
    Timer,
    Check,
    ArrowRight,
    ArrowLeft,
    Trophy,
    Target,
    RotateCcw,
    Sparkles,
    AlertCircle,
    BarChart,
    Timer as TimerIcon
} from 'lucide-react';
import IconMorphLoader from './IconMorphLoader';
import '../aptitude.css';
import { generateAptitudeQuestions } from '../api/student';

// GROQ logic moved to backend Lambda component securely
const TOPICS = {
    'Quantitative Aptitude': [
        'Number System', 'Percentages', 'Ratio and Proportion', 'Averages',
        'Profit and Loss', 'Simple Interest', 'Compound Interest', 'Time and Work',
        'Pipes and Cisterns', 'Time Speed Distance', 'Boats and Streams',
        'Mixtures and Allegations', 'Permutations and Combinations', 'Probability',
        'Partnership', 'Ages', 'Data Interpretation', 'Quadratic Equations', 'Mensuration'
    ],
    'Logical Reasoning': [
        'Number Series', 'Alphabet Series', 'Coding-Decoding', 'Blood Relations',
        'Direction Sense', 'Syllogisms', 'Analogy', 'Odd One Out',
        'Statement and Conclusion', 'Statement and Assumption', 'Statement and Argument',
        'Cause and Effect', 'Puzzle Tests', 'Seating Arrangement',
        'Logical Sequences', 'Pattern Recognition', 'Calendar Problems', 'Clock Problems'
    ],
    'Verbal Ability': [
        'Synonyms', 'Antonyms', 'Vocabulary', 'One Word Substitution',
        'Idioms and Phrases', 'Fill in the Blanks', 'Sentence Correction',
        'Sentence Improvement', 'Sentence Rearrangement', 'Error Spotting',
        'Reading Comprehension', 'Para Jumbles', 'Active Passive Voice',
        'Direct Indirect Speech', 'Prepositions', 'Articles', 'Tenses'
    ]
};



interface Question {
    id: number;
    text: string;
    options: { [key: string]: string };
    answer: string;
    explanations?: { [key: string]: string };
}

export interface AptitudePracticeProps {
    isAssessmentMode?: boolean;
    onPipelineComplete?: (score: number) => void;
}

export default function AptitudePractice({ isAssessmentMode = false, onPipelineComplete }: AptitudePracticeProps) {
    const [hasStarted, setHasStarted] = useState(false);
    const [assessmentReady, setAssessmentReady] = useState(false); // User must click to begin in assessment mode
    const [view, setView] = useState<'setup' | 'topics' | 'loading' | 'test' | 'results'>('setup');
    const [category, setCategory] = useState<string | null>(null);
    const [topic, setTopic] = useState<string | null>(null);
    const [level, setLevel] = useState<'Easy' | 'Intermediate' | 'Advanced'>('Easy');
    const [questions, setQuestions] = useState<Question[]>([]);
    const [answers, setAnswers] = useState<{ [key: number]: string }>({});
    const [currentIndex, setCurrentIndex] = useState(0);
    const [timerRemaining, setTimerRemaining] = useState(0);
    const [results, setResults] = useState<{
        correct: number;
        wrong: number;
        total: number;
        percent: number;
        timeTaken: string;
    } | null>(null);

    const timerRef = useRef<number | null>(null);
    const testStartTimeRef = useRef<number>(0);
    const isGeneratingRef = useRef(false); // Guard: prevent concurrent Groq calls

    // History from local storage
    const [history, setHistory] = useState<any[]>(() =>
        JSON.parse(localStorage.getItem('prism_history') || '[]')
    );

    // In assessment mode the user sees an instruction screen first.
    // The Groq call only fires when they click "Begin Assessment" — no auto-trigger.
    useEffect(() => {
        if (isAssessmentMode && assessmentReady) {
            setCategory('Mixed');
            startTest('All Topics');
        }
    }, [assessmentReady]);

    useEffect(() => {
        return () => {
            if (timerRef.current) clearInterval(timerRef.current);
        };
    }, []);

    const startTest = async (selectedTopic: string) => {
        // Guard: if a Groq call is already in-flight, ignore this trigger
        if (isGeneratingRef.current) return;
        isGeneratingRef.current = true;

        setTopic(selectedTopic);
        setView('loading');

        try {
            const limit = isAssessmentMode ? 20 : 10;
            const needs_explanation = !isAssessmentMode;
            const formatted = await generateAptitudeQuestions(
                category || (isAssessmentMode ? 'Mixed' : 'Quantitative Aptitude'), 
                selectedTopic, 
                level,
                limit,
                needs_explanation
            );

            setQuestions(formatted);
            setAnswers({});
            setCurrentIndex(0);
            
            const seconds = isAssessmentMode ? (15 * 60) : (10 * 60);
            
            setTimerRemaining(seconds);
            testStartTimeRef.current = Date.now();
            setView('test');
            startTimer(seconds);
            isGeneratingRef.current = false; // Release guard on success
        } catch (err) {
            isGeneratingRef.current = false; // Release guard on error
            console.error(err);
            if (isAssessmentMode) {
                // In assessment mode, we show an error with a retry button instead of silent fallback
                setView('error' as any); 
            } else {
                // Fallback for practice mode
                const fallback = Array.from({ length: 10 }, (_, i) => ({
                    id: i,
                    text: `[Fallback] Service temporarily unavailable. Practicing ${selectedTopic} question ${i + 1}.`,
                    options: { A: 'Option A', B: 'Option B', C: 'Option C', D: 'Option D' },
                    answer: 'A',
                    explanations: { A: 'Fallback answer', B: '', C: '', D: '' }
                }));
                setQuestions(fallback);
                setView('test');
                startTimer(10 * 60);
            }
        }
    };

    const startTimer = (seconds: number) => {
        if (timerRef.current) clearInterval(timerRef.current);
        setTimerRemaining(seconds);
        timerRef.current = setInterval(() => {
            setTimerRemaining(prev => {
                if (prev <= 1) {
                    clearInterval(timerRef.current!);
                    submitTest();
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
    };

    const submitTest = () => {
        if (timerRef.current) clearInterval(timerRef.current);

        const elapsedSec = Math.round((Date.now() - testStartTimeRef.current) / 1000);
        const timeTaken = `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`;

        let correct = 0;
        questions.forEach(q => {
            if (answers[q.id] === q.answer) correct++;
        });

        const total = questions.length;
        const percent = Math.round((correct / total) * 100);

        const res = { correct, wrong: total - correct, total, percent, timeTaken };
        setResults(res);

        // Update History
        const newEntry = {
            category, topic, level,
            ...res,
            date: new Date().toISOString()
        };
        const updatedHistory = [...history, newEntry].slice(-50);
        setHistory(updatedHistory);
        localStorage.setItem('prism_history', JSON.stringify(updatedHistory));

        if (isAssessmentMode && onPipelineComplete) {
            // Scale from 0-100 percent → 0-1000 for PRISM engine uniformity
            onPipelineComplete(res.percent * 10);
        } else {
            setView('results');
        }
    };

    const formatTime = (s: number) => {
        const min = Math.floor(s / 60);
        const sec = s % 60;
        return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    };

    // ── ASSESSMENT MODE: Instruction Screen ──────────────────────────────────
    if (isAssessmentMode && !assessmentReady) {
        return (
            <div style={{ maxWidth: 760, margin: '0 auto', padding: '20px 0' }}>
                {/* Header badge */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 32 }}>
                    <div style={{ padding: '8px 20px', background: 'rgba(139,92,246,0.12)', borderRadius: 24, color: 'var(--color-primary)', fontWeight: 800, fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase' }}>
                        ◆ PRISM Assessment · Round 2
                    </div>
                </div>

                {/* Title */}
                <h1 style={{ fontSize: 36, fontWeight: 900, lineHeight: 1.15, margin: '0 0 12px', letterSpacing: '-1px' }}>
                    Aptitude <span style={{ background: 'linear-gradient(135deg, var(--color-primary), var(--color-secondary))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Mastery</span> Evaluation
                </h1>
                <p style={{ color: 'var(--color-text-muted)', fontSize: 16, lineHeight: 1.6, marginBottom: 40, maxWidth: 580 }}>
                    AI-generated questions spanning Quantitative, Logical, and Verbal domains. Demonstrate your cognitive agility and problem-solving precision.
                </p>

                {/* Stats row */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 40 }}>
                    {[
                        { icon: <BarChart size={28} />, label: 'Questions', value: '20 MCQs', color: 'var(--color-primary)' },
                        { icon: <TimerIcon size={28} />, label: 'Time Limit', value: '15 Minutes', color: '#10b981' },
                        { icon: <Target size={28} />, label: 'AI Generated', value: 'Mixed Topics', color: '#f59e0b' },
                    ].map(stat => (
                        <div key={stat.label} className="service-card-static" style={{ padding: '20px 24px', textAlign: 'center', border: `1px solid ${stat.color}22` }}>
                            <div style={{ fontSize: 28, marginBottom: 8 }}>{stat.icon}</div>
                            <div style={{ fontSize: 22, fontWeight: 900, color: stat.color, lineHeight: 1 }}>{stat.value}</div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1 }}>{stat.label}</div>
                        </div>
                    ))}
                </div>

                {/* Instructions */}
                <div className="service-card-static" style={{ padding: '28px 32px', marginBottom: 36, borderLeft: '4px solid var(--color-primary)' }}>
                    <h3 style={{ margin: '0 0 20px', fontSize: 16, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ background: 'var(--color-primary)', color: 'white', width: 28, height: 28, borderRadius: 8, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>!</span>
                        Instructions
                    </h3>
                    <div style={{ display: 'grid', gap: 14 }}>
                        {[
                            'Each question has exactly one correct answer — choose carefully.',
                            'You cannot return to this round once you navigate away.',
                            'The timer starts immediately after you click Begin.',
                            'You can navigate between questions using Previous and Next buttons.',
                            'Questions are uniquely AI-generated for each session.',
                        ].map((item, i) => (
                            <div key={i} style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                                <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--color-primary-bg)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 12, flexShrink: 0 }}>{i + 1}</div>
                                <span style={{ color: 'var(--color-text-secondary)', fontSize: 14, lineHeight: 1.6, paddingTop: 2 }}>{item}</span>
                            </div>
                        ))}
                    </div>
                </div>

                <button
                    onClick={() => setAssessmentReady(true)}
                    className="btn-primary-premium"
                    style={{ width: '100%', height: 60, fontSize: 16, fontWeight: 800, borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, background: 'var(--color-primary)', boxShadow: '0 8px 32px rgba(124,58,237,0.3)' }}
                >
                    <Brain size={22} /> BEGIN APTITUDE ASSESSMENT <ArrowRight size={20} />
                </button>
                <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', fontSize: 12, marginTop: 16 }}>
                    Questions are being prepared in the background. They'll be ready instantly when you begin.
</p>
            </div>
        );
    }

    if (view === 'setup') {
        if (!hasStarted) {
            return (
                <div className="service-container">
                    <div className="service-card-static">
                        {/* --- INSTITUTIONAL BRANDING HEADER (MATCHING INTELLIGENCE MAPPING) --- */}
                        <div className="service-header" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '24px', marginBottom: '32px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                                <div className="icon-box-primary premium-icon-box" style={{ width: 60, height: 60, borderRadius: '18px' }}>
                                    <Brain size={28} />
                                </div>
                                <div>
                                    <h2 className="service-title" style={{ margin: 0, background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-light))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Aptitude Mastery Evaluation</h2>
                                    <p className="service-subtitle" style={{ margin: '4px 0 0' }}>
                                        AI-powered cognitive benchmarking & analytical assessment
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* --- HERO SECTION (AESTHETIC INTRO) --- */}
                        <div className="intro-container" style={{
                            display: 'grid',
                            gridTemplateColumns: 'minmax(400px, 1.2fr) 0.8fr',
                            gap: '60px',
                            padding: '20px 0',
                            animation: 'fadeIn 0.8s ease-out'
                        }}>
                            <div className="intro-content">
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 16px', background: 'rgba(139, 92, 246, 0.1)', borderRadius: 20, color: 'var(--color-primary)', fontWeight: 800, fontSize: 11, letterSpacing: 1, marginBottom: 24, textTransform: 'uppercase' }}>
                                    <Sparkles size={14} /> AI-DRIVEN COGNITIVE ENGINE
                                </div>

                                <h1 style={{ fontSize: 40, lineHeight: 1.1, fontWeight: 800, color: 'inherit', margin: '0 0 24px', letterSpacing: '-1px' }}>
                                    Master <span style={{ background: 'linear-gradient(135deg, var(--color-primary), var(--color-secondary))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Structural Logic</span> <br /> of Data & Reason
                                </h1>

                                <p style={{ fontSize: 16, color: 'var(--color-text-muted)', lineHeight: 1.6, marginBottom: 40, maxWidth: 520 }}>
                                    Step into PRISM's advanced cognitive forge. Benchmarking your logic velocity and precision patterns through adaptive neural assessment cycles.
                                </p>

                                <div className="intro-feature-list" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '20px', marginBottom: '40px' }}>
                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(139, 92, 246, 0.1)', color: 'var(--color-primary)', padding: 12, borderRadius: 14 }}>
                                            <Divide size={22} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Quantitative Proficiency</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Master the art of numerical logic and complex data interpretation with precise accuracy.</p>
                                        </div>
                                    </div>

                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--color-coral)', padding: 12, borderRadius: 14 }}>
                                            <Brain size={22} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Logical Reasoning Edge</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Sharpen your analytical thinking through intricate pattern recognition and deductive reasoning.</p>
                                        </div>
                                    </div>

                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#10B981', padding: 12, borderRadius: 14 }}>
                                            <FileText size={22} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Verbal Skill Mastery</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Enhance your linguistic precision and reading comprehension for high-stakes corporate communication.</p>
                                        </div>
                                    </div>
                                </div>

                                <button
                                    className="btn-primary-premium"
                                    onClick={() => setHasStarted(true)}
                                    style={{
                                        padding: '16px 40px',
                                        fontSize: '13px',
                                        fontWeight: 800,
                                        borderRadius: '16px',
                                        background: 'var(--color-primary)',
                                        color: 'white',
                                        border: 'none',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '12px',
                                        boxShadow: '0 10px 30px rgba(124, 58, 237, 0.2)',
                                        transition: 'all 0.3s ease'
                                    }}
                                >
                                    {isAssessmentMode ? 'INITIATE ASSESSED MASTERY SESSION' : 'INITIATE MASTERY SESSION'} <ArrowRight size={18} />
                                </button>
                            </div>

                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <div className="glow-orb" style={{ position: 'absolute', width: 350, height: 350, background: 'var(--color-primary)', filter: 'blur(100px)', opacity: 0.1, borderRadius: '50%', zIndex: 0 }} />
                                <img
                                    src={new URL('../assets/illustration-aptitude-highkey.png', import.meta.url).href}
                                    alt="Aptitude Mastery"
                                    style={{
                                        width: '120%',
                                        maxWidth: '520px',
                                        height: 'auto',
                                        zIndex: 1,
                                        filter: 'drop-shadow(0 20px 50px rgba(0,0,0,0.1))',
                                        animation: 'float 6s ease-in-out infinite'
                                    }}
                                />
                            </div>
                        </div>
                    </div>
                </div>
            );
        }

        return (
            <div className="apt-container" style={{ animation: 'slideUp 0.5s ease-out' }}>
                <div className="service-header" style={{ marginBottom: '40px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                        <div className="icon-box-primary premium-icon-box" style={{ width: '56px', height: '56px', borderRadius: '16px' }}>
                            <Brain size={24} />
                        </div>
                        <div>
                            <h2 className="service-title" style={{ margin: 0, fontSize: '24px' }}>Configure Parameters</h2>
                            <p className="service-subtitle" style={{ margin: '2px 0 0', fontSize: '14px' }}>Target specific cognitive domains and complexity</p>
                        </div>
                    </div>
                </div>

                <div className="apt-setup-card">
                    <div style={{ marginBottom: '32px' }}>
                        <label className="adm-label" style={{ display: 'block', marginBottom: '16px', fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-primary)', letterSpacing: '1px' }}>
                            Complexity Threshold
                        </label>
                        <div className="apt-diff-bar">
                            {['Easy', 'Intermediate', 'Advanced'].map(l => (
                                <div
                                    key={l}
                                    className={`apt-diff-pill ${level === l ? 'active' : ''}`}
                                    onClick={() => setLevel(l as any)}
                                >
                                    {l}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label className="adm-label" style={{ display: 'block', marginBottom: '16px', fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-primary)', letterSpacing: '1px' }}>
                            Target Domain Selection
                        </label>
                        <div className="apt-categories-grid">
                            {[
                                { name: 'Quantitative Aptitude', icon: <Divide size={24} />, count: 19 },
                                { name: 'Logical Reasoning', icon: <Brain size={24} />, count: 18 },
                                { name: 'Verbal Ability', icon: <FileText size={24} />, count: 17 }
                            ].map(cat => (
                                <div key={cat.name} className="apt-category-card" onClick={() => {
                                    setCategory(cat.name);
                                    setView('topics');
                                }}>
                                    <span className="apt-cat-icon" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{cat.icon}</span>
                                    <span className="apt-cat-name" style={{ fontSize: '18px' }}>{cat.name}</span>
                                    <span className="apt-cat-meta">{cat.count} Specialized Topics</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (view === 'topics') {
        return (
            <div className="apt-container">
                <div className="apt-topics-header">
                    <button className="apt-back-btn" onClick={() => setView('setup')} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <ArrowLeft size={16} /> Back
                    </button>
                    <div>
                        <h2 style={{ margin: 0, fontWeight: 800 }}>{category}</h2>
                        <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>Select a topic to start your practice session</p>
                    </div>
                </div>
                <div className="apt-topics-grid">
                    {TOPICS[category as keyof typeof TOPICS].map((t, i) => (
                        <div key={t} className="apt-topic-btn" onClick={() => startTest(t)}>
                            <span className="apt-topic-num">{i + 1}</span>
                            {t}
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    if (view === 'loading') {
        return (
            <div className="apt-container" style={{ textAlign: 'center', paddingTop: '100px' }}>
                <IconMorphLoader text="Generating Questions..." />
                <p className="apt-subtitle" style={{ marginTop: '16px' }}>Our AI is curating a unique test session for you.</p>
            </div>
        );
    }

    if (view === 'test' && questions.length > 0) {
        const q = questions[currentIndex];
        const progress = ((currentIndex + 1) / questions.length) * 100;

        return (
            <div className="apt-container">
                <div className="apt-test-card">
                    <div className="apt-test-header">
                        <div>
                            <h3 style={{ margin: 0, fontWeight: 800 }}>{topic}</h3>
                            <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>{category} • Question {currentIndex + 1} / {questions.length}</span>
                        </div>
                        <div className={`apt-timer ${timerRemaining < 120 ? (timerRemaining < 60 ? 'danger' : 'warn') : ''}`} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Timer size={16} /> {formatTime(timerRemaining)}
                        </div>
                    </div>

                    <div className="apt-progress-bar">
                        <div className="apt-progress-fill" style={{ width: `${progress}%` }}></div>
                    </div>

                    <div className="apt-question-text">{q.text}</div>

                    <div className="apt-options-grid">
                        {Object.entries(q.options).map(([key, val]) => (
                            <div
                                key={key}
                                className={`apt-option ${answers[q.id] === key ? 'selected' : ''}`}
                                onClick={() => setAnswers({ ...answers, [q.id]: key })}
                            >
                                <span className="apt-opt-label">{key}</span>
                                <span>{val}</span>
                            </div>
                        ))}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        {!isAssessmentMode ? (
                            <button className="apt-back-btn" onClick={() => {
                                if (confirm('Are you sure you want to exit? Your progress will be lost.')) setView('setup');
                            }}>Exit Session</button>
                        ) : (
                            <button
                                className="apt-back-btn"
                                disabled={currentIndex === 0}
                                onClick={() => setCurrentIndex(currentIndex - 1)}
                                style={{ display: 'flex', alignItems: 'center', gap: '6px', opacity: currentIndex === 0 ? 0.4 : 1 }}
                            >
                                <ArrowLeft size={16} /> Previous
                            </button>
                        )}

                        <button
                            className="btn-primary"
                            disabled={!answers[q.id]}
                            onClick={() => {
                                if (currentIndex === questions.length - 1) {
                                    submitTest();
                                } else {
                                    setCurrentIndex(currentIndex + 1);
                                }
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                        >
                            {currentIndex === questions.length - 1 ? (
                                <>Finish Test <Check size={18} /></>
                            ) : (
                                <>Next Question <ArrowRight size={18} /></>
                            )}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (view === 'results' && results) {
        return (
            <div className="apt-container">
                <div className="apt-setup-card">
                    <h1 style={{ margin: '0 0 10px 0', fontSize: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
                        {results.percent >= 70 ? (
                            <><Trophy size={32} color="#F59E0B" /> Amazing Work!</>
                        ) : (
                            <><Target size={32} color="var(--color-primary)" /> Practice Makes Perfect!</>
                        )}
                    </h1>
                    <p className="apt-subtitle">You've completed the session on {topic}.</p>

                    <div className="apt-results-grid">
                        <div className="apt-stat-card">
                            <span className="apt-stat-val" style={{ color: 'var(--color-primary)' }}>{results.percent}%</span>
                            <span className="apt-stat-label">Accuracy</span>
                        </div>
                        <div className="apt-stat-card">
                            <span className="apt-stat-val" style={{ color: '#10b981' }}>{results.correct}</span>
                            <span className="apt-stat-label">Correct</span>
                        </div>
                        <div className="apt-stat-card">
                            <span className="apt-stat-val" style={{ color: '#ef4444' }}>{results.wrong}</span>
                            <span className="apt-stat-label">Wrong</span>
                        </div>
                        <div className="apt-stat-card">
                            <span className="apt-stat-val">{results.timeTaken}</span>
                            <span className="apt-stat-label">Time</span>
                        </div>
                    </div>

                    <div className="apt-analysis-section" style={{ textAlign: 'left' }}>
                        <h3 style={{ margin: '0 0 24px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Brain size={20} color="var(--color-primary)" /> Performance Analysis
                        </h3>

                        {/* Session Score Bar */}
                        <div className="apt-analysis-row">
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '14px', fontWeight: 600 }}>
                                <span>Session Mastery: {topic}</span>
                                <span>{results.percent}%</span>
                            </div>
                            <div className="apt-bar-track">
                                <div className="apt-bar-fill" style={{
                                    width: `${results.percent}%`,
                                    background: results.percent < 40 ? '#ef4444' : (results.percent < 70 ? '#f59e0b' : '#10b981')
                                }}></div>
                            </div>
                        </div>

                        <div style={{ marginTop: '24px', padding: '16px', borderRadius: '12px', background: 'var(--color-bg)', fontSize: '14px' }}>
                            <strong>Analysis:</strong> {results.percent < 40 ?
                                `You struggled with ${topic}. We recommend revisiting the basics and trying more "Easy" level questions before advancing.` :
                                results.percent < 70 ?
                                    `Good grasp of ${topic}, but there's room for improvement. Try focusing on the specific patterns you missed in the answer review.` :
                                    `Excellent mastery! You're ready for more advanced challenges in this category.`}
                        </div>
                    </div>

                    {/* ===== ANSWER REVIEW ===== */}
                    <div className="apt-review-section">
                        <h3 style={{ margin: '24px 0 20px 0', display: 'flex', alignItems: 'center', gap: '10px', textAlign: 'left' }}>
                            <FileText size={20} color="var(--color-primary)" /> Answer Review
                        </h3>
                        {questions.map((q, index) => {
                            const selected = answers[q.id];
                            const isCorrect = selected === q.answer;
                            return (
                                <div key={q.id} className={`apt-review-item ${isCorrect ? 'apt-review-correct' : 'apt-review-wrong'}`}>
                                    <div className="apt-review-q-header">
                                        <span className={`apt-review-badge ${isCorrect ? 'badge-correct' : 'badge-wrong'}`}>
                                            {isCorrect ? '✓ Correct' : '✗ Incorrect'}
                                        </span>
                                        <span style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginLeft: 'auto' }}>Q{index + 1}</span>
                                    </div>
                                    <div className="apt-review-q-text">{q.text}</div>
                                    <div className="apt-review-options">
                                        {Object.entries(q.options).map(([key, val]) => {
                                            const isAnswerKey = key === q.answer;
                                            const isUserWrong = key === selected && !isCorrect;
                                            let optCls = 'apt-review-option';
                                            if (isAnswerKey) optCls += ' is-correct-ans';
                                            else if (isUserWrong) optCls += ' is-wrong-ans';
                                            const explanation = q.explanations?.[key] || '';
                                            return (
                                                <div key={key} className={optCls}>
                                                    <div className="apt-review-opt-top">
                                                        <span className="apt-review-opt-label"><strong>{key}</strong></span>
                                                        <span className="apt-review-opt-text">{val}</span>
                                                        {isAnswerKey && key === selected && (
                                                            <span className="apt-review-indicator ind-correct">✓ Your Answer (Correct)</span>
                                                        )}
                                                        {isAnswerKey && key !== selected && (
                                                            <span className="apt-review-indicator ind-correct">✓ Correct Answer</span>
                                                        )}
                                                        {isUserWrong && (
                                                            <span className="apt-review-indicator ind-wrong">✗ Your Answer</span>
                                                        )}
                                                    </div>
                                                    {explanation && (
                                                        <div className="apt-review-explanation">{explanation}</div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', marginTop: '32px' }}>
                        <button className="apt-back-btn" onClick={() => setView('setup')}>Return to Dashboard</button>
                        <button className="btn-primary" onClick={() => startTest(topic!)} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            Retry Topic <RotateCcw size={18} />
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if ((view as string) === 'error') {
        return (
            <div className="apt-container" style={{ textAlign: 'center', paddingTop: '100px' }}>
                <div className="service-card-static" style={{ maxWidth: 500, margin: '0 auto', padding: '40px' }}>
                    <AlertCircle size={64} color="var(--color-danger)" style={{ margin: '0 auto 20px' }} />
                    <h2 style={{ fontSize: '24px', fontWeight: 800, marginBottom: 12 }}>Generation Failed</h2>
                    <p style={{ color: 'var(--color-text-secondary)', marginBottom: 32 }}>
                        Our AI service is currently experiencing high latency. Would you like to try again?
                    </p>
                    <button 
                        className="btn-primary-premium"
                        onClick={() => startTest(topic || 'All Topics')}
                        style={{ width: '100%', height: '54px' }}
                    >
                        RETRY GENERATION <RotateCcw size={18} />
                    </button>
                </div>
            </div>
        );
    }

    return null;
}
