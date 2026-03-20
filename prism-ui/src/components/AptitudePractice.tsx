import { useState, useEffect, useRef } from 'react';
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
    RotateCcw 
} from 'lucide-react';
import IconMorphLoader from './IconMorphLoader';
import '../aptitude.css';

const GROQ_API_KEY = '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';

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

const SECONDS_PER_QUESTION = 90;

interface Question {
    id: number;
    text: string;
    options: { [key: string]: string };
    answer: string;
    explanations: { [key: string]: string };
}

export default function AptitudePractice() {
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

    // History from local storage
    const [history, setHistory] = useState<any[]>(() => 
        JSON.parse(localStorage.getItem('prism_history') || '[]')
    );

    useEffect(() => {
        return () => {
            if (timerRef.current) clearInterval(timerRef.current);
        };
    }, []);

    const startTest = async (selectedTopic: string) => {
        setTopic(selectedTopic);
        setView('loading');
        
        const prompt = `Generate exactly 10 MCQ questions for:
Category: ${category}
Topic: ${selectedTopic}
Difficulty: ${level}

Return ONLY a valid JSON array with this exact structure:
[
  {
    "question": "...",
    "optionA": "...",
    "optionB": "...",
    "optionC": "...",
    "optionD": "...",
    "answer": "B",
    "explanationA": "...",
    "explanationB": "...",
    "explanationC": "...",
    "explanationD": "..."
  }
]`;

        try {
            const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${GROQ_API_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: 'llama-3.3-70b-versatile',
                    messages: [
                        { role: 'system', content: 'You are a placement aptitude question generator.' },
                        { role: 'user', content: prompt }
                    ],
                    temperature: 0.75
                })
            });

            if (!response.ok) throw new Error('API request failed');

            const data = await response.json();
            const jsonStr = data.choices[0].message.content.trim();
            const match = jsonStr.match(/\[[\s\S]*\]/);
            if (!match) throw new Error('No JSON data foundation');
            
            const generated = JSON.parse(match[0]);
            const formatted = generated.map((q: any, i: number) => ({
                id: i,
                text: q.question,
                options: { A: q.optionA, B: q.optionB, C: q.optionC, D: q.optionD },
                answer: String(q.answer).trim().toUpperCase().charAt(0),
                explanations: {
                    A: q.explanationA || '',
                    B: q.explanationB || '',
                    C: q.explanationC || '',
                    D: q.explanationD || ''
                }
            }));

            setQuestions(formatted);
            setAnswers({});
            setCurrentIndex(0);
            setTimerRemaining(formatted.length * SECONDS_PER_QUESTION);
            testStartTimeRef.current = Date.now();
            setView('test');
            startTimer(formatted.length * SECONDS_PER_QUESTION);
        } catch (err) {
            console.error(err);
            // Fallback
            const fallback = Array.from({ length: 10 }, (_, i) => ({
                id: i,
                text: `[Fallback] Service temporarily unavailable. Practicing ${selectedTopic} question ${i + 1}.`,
                options: { A: 'Option A', B: 'Option B', C: 'Option C', D: 'Option D' },
                answer: 'A',
                explanations: { A: 'Fallback answer', B: '', C: '', D: '' }
            }));
            setQuestions(fallback);
            setView('test');
            startTimer(10 * SECONDS_PER_QUESTION);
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
        
        setView('results');
    };

    const formatTime = (s: number) => {
        const min = Math.floor(s / 60);
        const sec = s % 60;
        return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    };

    if (view === 'setup') {
        return (
            <div className="apt-container">
                <div className="service-header" style={{ marginBottom: '40px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                        <div className="icon-box-primary premium-icon-box" style={{ width: '60px', height: '60px', borderRadius: '18px' }}>
                            <Brain size={28} />
                        </div>
                        <div>
                            <h2 className="service-title" style={{ margin: 0 }}>Aptitude Mastery</h2>
                            <p className="service-subtitle" style={{ margin: '4px 0 0' }}>Adaptive placement preparation & skill refinement</p>
                        </div>
                    </div>
                </div>

                <div className="apt-setup-card">
                    <p className="apt-subtitle" style={{ marginTop: 0 }}>Choose your challenge level and category to begin.</p>
                    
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
                                <span className="apt-cat-name">{cat.name}</span>
                                <span className="apt-cat-meta">{cat.count} Topics available</span>
                            </div>
                        ))}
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
                        <button className="apt-back-btn" onClick={() => {
                            if (confirm('Are you sure you want to exit? Your progress will be lost.')) setView('setup');
                        }}>Exit Session</button>
                        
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

    return null;
}
