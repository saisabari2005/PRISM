import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
    Clock, AlertTriangle, 
    CheckCircle,
    Cpu, ShieldAlert
} from 'lucide-react';

import { api } from '../api/api';
import { useSession } from '../context/SessionContext';
import ProctoringConsent from './ProctoringConsent';

// ─── Groq Config ────────────────────────────────────────────────────────────
const GROQ_MODEL   = 'llama-3.3-70b-versatile';
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || '';

const TOTAL_QUESTIONS = 10;
const SECONDS_PER_QUESTION = 60; // 10 mins total
const MAX_WARNINGS = 2;

const FALLBACK_QUESTIONS: TechnicalQuestion[] = [
  { id: 1, question: "What is the primary purpose of a 'key' in a React list?", options: { A: "To uniquely identify elements for efficient updates", B: "To style the elements", C: "To provide a label for accessibility", D: "To store local state" }, correct_answer: "A", topic: "React", difficulty: "Easy", explanation: "" },
  { id: 2, question: "Which of the following is NOT a valid JavaScript data type?", options: { A: "Number", B: "String", C: "Float", D: "Boolean" }, correct_answer: "C", topic: "JavaScript", difficulty: "Easy", explanation: "" },
  { id: 3, question: "In Python, which keyword is used to create a function?", options: { A: "func", B: "define", C: "def", D: "function" }, correct_answer: "C", topic: "Python", difficulty: "Easy", explanation: "" },
  { id: 4, question: "What does SQL stand for?", options: { A: "System Query Language", B: "Structured Query Language", C: "Standard Query Language", D: "Sequential Query Language" }, correct_answer: "B", topic: "Databases", difficulty: "Easy", explanation: "" },
  { id: 5, question: "Which HTTP method is typically used to create a new resource?", options: { A: "GET", B: "PUT", C: "POST", D: "DELETE" }, correct_answer: "C", topic: "Networking", difficulty: "Easy", explanation: "" },
  { id: 6, question: "What is the Big O complexity of searching an element in a balanced BST?", options: { A: "O(1)", B: "O(n)", C: "O(log n)", D: "O(n log n)" }, correct_answer: "C", topic: "Data Structures", difficulty: "Medium", explanation: "" },
  { id: 7, question: "Which principle focuses on subclasses being replaceable by their base classes?", options: { A: "Single Responsibility", B: "Liskov Substitution", C: "Interface Segregation", D: "Dependency Inversion" }, correct_answer: "B", topic: "Software Design", difficulty: "Hard", explanation: "" },
  { id: 8, question: "What is a 'deadlock' in operating systems?", options: { A: "A process finishing early", B: "A process waiting for a resource held by another waiting process", C: "A system crash", D: "Memory leak" }, correct_answer: "B", topic: "OS", difficulty: "Medium", explanation: "" },
  { id: 9, question: "Which of these is a NoSQL database?", options: { A: "PostgreSQL", B: "MySQL", C: "MongoDB", D: "SQLite" }, correct_answer: "C", topic: "Databases", difficulty: "Easy", explanation: "" },
  { id: 10, question: "What does 'git merge' do?", options: { A: "Creates a new branch", B: "Combines changes from different branches", C: "Deletes a branch", D: "Uploads code to server" }, correct_answer: "B", topic: "Git", difficulty: "Easy", explanation: "" }
];

interface TechnicalQuestion {
  id: number;
  question: string;
  options: { A: string; B: string; C: string; D: string };
  correct_answer: string;
  difficulty: string;
  topic: string;
  explanation: string;
}

type MalpracticeType = 'tab_switch' | 'visibility_hidden' | 'focus_lost' | 'fullscreen_exit' | 'devtools_open' | 'copy_paste' | 'keyboard_shortcut';

const MALPRACTICE_LABELS: Record<MalpracticeType, string> = {
  tab_switch:         'Tab Switch Detected',
  visibility_hidden:  'Tab Hidden Detected',
  focus_lost:         'Window Focus Lost',
  fullscreen_exit:    'Fullscreen Exited',
  devtools_open:      'DevTools Detected',
  copy_paste:         'Copy / Paste Attempt',
  keyboard_shortcut:  'Blocked Keyboard Shortcut',
};

// ─── Question fetching ───────────────────────────────────────────────────────
async function fetchTechnicalQuestions(domain: string): Promise<TechnicalQuestion[]> {
  const prompt = `You are an expert technical interviewer and assessment designer.

Generate exactly 20 multiple-choice questions for a candidate from the following domain: ${domain}

Candidate Level: Fresher
Distribution: Core Concepts (6Q), Application/Problem Solving (8Q), Best Practices & Tradeoffs (4Q), Scenario-Based (2Q)
Difficulty: Easy (4Q), Medium (10Q), Hard (6Q)

Rules:
- Each question tests practical, real-world understanding — not just definitions
- Exactly 4 options per question (A, B, C, D)
- Only one clearly correct answer
- Distractors must be plausible
- No repeated concepts
- No trick or ambiguous questions

Return ONLY a valid JSON array. No explanation, no markdown, no preamble.

Format:
[
  {
    "id": 1,
    "question": "Question text here?",
    "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
    "correct_answer": "B",
    "difficulty": "medium",
    "topic": "Sub-topic name",
    "explanation": "Why the correct answer is right"
  }
]`;

  const res = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ 
      model: GROQ_MODEL, 
      messages: [{ role: 'user', content: prompt }], 
      temperature: 0.6,
      max_tokens: 8000,
      response_format: { type: "json_object" }
    }),
  });
  
  if (!res.ok) throw new Error('Failed to fetch technical questions');
  
  const data = await res.json();
  let content = data.choices[0].message.content;
  
  // Handle cases where the model returns an object with a key instead of a raw array
  try {
    let parsed = JSON.parse(content);
    if (!Array.isArray(parsed)) {
        // Look for any array property
        const arrayKey = Object.keys(parsed).find(k => Array.isArray(parsed[k]));
        if (arrayKey) parsed = parsed[arrayKey];
    }
    return parsed.slice(0, 20);
  } catch (err) {
    console.error('[PRISM] JSON Parsing Error:', err);
    throw err;
  }
}

// ─── Scoring via Groq ────────────────────────────────────────────────────────
async function scoreTechnicalAssessment(domain: string, qaData: any[]): Promise<any> {
  const prompt = `You are a technical assessment evaluator for the PRISM Score system.

Domain: ${domain}
Evaluate these technical MCQ responses and return a score report.

${JSON.stringify(qaData, null, 2)}

Return ONLY valid JSON:
{
  "total_questions": 20,
  "correct": <number>,
  "score_percentage": <number>,
  "prism_technical_score": <score out of 100>,
  "topic_breakdown": [
    { "topic": "...", "correct": 2, "total": 4, "strength": "strong/average/weak" }
  ],
  "strengths": ["..."],
  "improvement_areas": ["..."],
  "overall_verdict": "Excellent / Good / Average / Needs Improvement"
}`;

  const res = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ 
      model: GROQ_MODEL, 
      messages: [{ role: 'user', content: prompt }], 
      temperature: 0.3,
      response_format: { type: "json_object" }
    }),
  });

  if (!res.ok) throw new Error('Scoring failed');
  const data = await res.json();
  return JSON.parse(data.choices[0].message.content);
}

export default function TechnicalStage() {
  const { sessionId, domain, setStage, setTechnicalScore, setTechnicalCompleted, technicalCompleted } = useSession();
  
  const [questions, setQuestions] = useState<TechnicalQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [timeLeft, setTimeLeft] = useState(TOTAL_QUESTIONS * SECONDS_PER_QUESTION);
  
  const [loading, setLoading] = useState(true);
  const [isConsentGranted, setIsConsentGranted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [warnings, setWarnings] = useState<MalpracticeType[]>([]);
  const [isDisqualified, setIsDisqualified] = useState(false);
  const [isFinished, setIsFinished] = useState(technicalCompleted || false);
  const [showWarningModal, setShowWarningModal] = useState<MalpracticeType | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);

  const timerRef = useRef<any>(null);

  // Load questions
  useEffect(() => {
    if (technicalCompleted) {
      setIsFinished(true);
      setLoading(false);
      return;
    }

    async function load() {
      setLoading(true);
      try {
        const qs = await fetchTechnicalQuestions(domain || 'Software Engineering');
        if (qs && qs.length > 0) {
          setQuestions(qs);
        } else {
          throw new Error("Empty questions returned from AI");
        }
      } catch (err: any) {
        console.error("[PRISM] Failed to load technical questions:", err);
        setQuestions(FALLBACK_QUESTIONS);
        setUsedFallback(true);
      } finally {
        setLoading(false);
      }
    }
    if (isConsentGranted && !technicalCompleted) load();
  }, [domain, isConsentGranted, technicalCompleted]);

  // Global Timer
  useEffect(() => {
    if (loading || isFinished || isDisqualified || !isConsentGranted) return;
    
    timerRef.current = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          handleSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timerRef.current);
  }, [loading, isFinished, isDisqualified, isConsentGranted]);

  const handleMalpractice = useCallback((type: MalpracticeType) => {
    if (isFinished || isDisqualified) return;
    
    setWarnings(prev => {
      const updated = [...prev, type];
      if (updated.length >= MAX_WARNINGS) {
        setIsDisqualified(true);
        clearInterval(timerRef.current);
        // Force submit with 0?
        return updated;
      }
      setShowWarningModal(type);
      return updated;
    });
  }, [isFinished, isDisqualified]);

  // Security listeners
  useEffect(() => {
    if (!isConsentGranted || isFinished || isDisqualified) return;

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
  }, [isConsentGranted, isFinished, isDisqualified, handleMalpractice]);

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    clearInterval(timerRef.current);

    try {
      const qaData = questions.map(q => ({
        id: q.id,
        question: q.question,
        topic: q.topic,
        correct_answer: q.correct_answer,
        user_answer: answers[q.id] || 'NO_ANSWER'
      }));

      const result = await scoreTechnicalAssessment(domain || 'General Technical', qaData);
      
      const score = result.prism_technical_score || result.score_percentage || 0;
      
      await api.submitTechnical(
        sessionId!,
        score,
        result.correct || 0,
        TOTAL_QUESTIONS,
        `${Math.floor((TOTAL_QUESTIONS * SECONDS_PER_QUESTION - timeLeft) / 60)}m`,
        result
      );

      setTechnicalScore(score * 10);
      setTechnicalCompleted();
      setIsFinished(true);
    } catch (err) {
      console.error('[PRISM] Technical Submission Error:', err);
      // Fallback: simple score calculation if Groq scoring fails
      let correct = 0;
      questions.forEach(q => {
          if (answers[q.id] === q.correct_answer) correct++;
      });
      const score = (correct / TOTAL_QUESTIONS) * 100;
      await api.submitTechnical(sessionId!, score, correct, TOTAL_QUESTIONS, '15m', { topic_breakdown: [] });
      setTechnicalScore(score * 10);
      setTechnicalCompleted();
      setIsFinished(true);
    } finally {
        setIsSubmitting(false);
    }
  };

  if (!isConsentGranted) {
    return (
      <ProctoringConsent
        rollNo={sessionId || 'CANDIDATE'}
        domain={domain || 'Technical'}
        stageName="Technical Assessment"
        stageNumber={3}
        totalStages={4}
        onConsent={() => {
          setIsConsentGranted(true);
          if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
          }
        }}
      />
    );
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '80vh', gap: 24 }}>
        <motion.div animate={{ rotate: 360 }} transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}>
          <Cpu size={64} color="var(--primary)" />
        </motion.div>
        <div style={{ color: 'var(--text)', fontSize: 24, fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>Crafting your assessment...</div>
        <div style={{ color: 'var(--muted)', fontSize: 15, fontWeight: 500 }}>Technical Round Initialization</div>
      </div>
    );
  }

  if (isDisqualified) {
    return (
      <div style={{ maxWidth: 600, margin: '100px auto', textAlign: 'center' }}>
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ background: 'var(--card)', padding: 48, borderRadius: 24, border: '1px solid var(--border)', boxShadow: 'var(--shadow-xl)' }}>
          <ShieldAlert size={80} color="var(--danger)" style={{ margin: '0 auto 24px' }} />
          <h2 style={{ fontSize: 32, fontWeight: 900, marginBottom: 16 }}>Assessment Terminated</h2>
          
          <div style={{ background: '#fff1f2', borderRadius: 12, padding: '16px 20px', border: '1px solid #ffe4e6', marginBottom: 24 }}>
            <div style={{ color: 'var(--danger)', fontWeight: 800, fontSize: 16, marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <AlertTriangle size={20} /> Proctoring Violation
            </div>
            <span style={{ color: 'var(--muted)', fontSize: 12, fontWeight: 400 }}>{warnings.length} total event(s) logged</span>
          </div>

          <p style={{ color: 'var(--muted)', fontSize: 14, margin: '0 0 32px', fontWeight: 500 }}>
            A score of 0 has been recorded. Contact your administrator if you believe this is an error.
          </p>

          <motion.button
            onClick={async () => {
              if (sessionId) {
                await api.submitTechnical(sessionId, 0, 0, TOTAL_QUESTIONS, '0s', { topic_breakdown: [] }).catch(() => {});
                setTechnicalScore(0);
                setTechnicalCompleted();
              }
              setStage('interview_intro');
            }}
            whileHover={{ scale: 1.01, y: -2 }}
            style={{ width: '100%', padding: '18px', background: 'var(--danger)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 17, fontWeight: 700, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", boxShadow: '0 10px 20px rgba(251, 113, 133, 0.2)' }}
          >
            Continue to Interview Stage →
          </motion.button>
        </motion.div>
      </div>
    );
  }

  if (isFinished) {
    return (
      <div style={{ maxWidth: 600, margin: '100px auto', textAlign: 'center' }}>
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ background: 'var(--card)', padding: 48, borderRadius: 24, border: '1px solid var(--border)', boxShadow: 'var(--shadow-xl)' }}>
          <CheckCircle size={80} color="var(--success)" style={{ margin: '0 auto 24px' }} />
          <h2 style={{ fontSize: 32, fontWeight: 900, marginBottom: 16 }}>Technical Round Complete</h2>
          <p style={{ color: 'var(--muted)', fontSize: 18, marginBottom: 40 }}>Your technical competencies have been recorded. Proceed to final behavioral round.</p>
          <button 
            onClick={() => setStage('interview_intro')}
            style={{ width: '100%', padding: '18px', background: 'var(--primary)', border: 'none', borderRadius: 12, color: 'white', fontSize: 18, fontWeight: 700, cursor: 'pointer' }}
          >
            Proceed to AI Interview →
          </button>
        </motion.div>
      </div>
    );
  }

  const q = questions[currentIndex];
  const progress = ((currentIndex + 1) / TOTAL_QUESTIONS) * 100;

  return (
    <div style={{ maxWidth: 900, margin: '40px auto', padding: '0 20px' }}>
      {/* Header Info */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ padding: '8px 16px', background: 'var(--primary-light)', borderRadius: 12, color: 'var(--primary)', fontWeight: 800, fontSize: 14 }}>
            Round 3: Technical Assessment
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)', fontWeight: 600, fontSize: 14 }}>
            <Clock size={16} /> {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
          </div>
        </div>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}>
          Question {currentIndex + 1} / {TOTAL_QUESTIONS}
        </div>
      </div>

      {/* Progress Bar */}
      <div style={{ height: 6, background: 'var(--surface-2)', borderRadius: 3, marginBottom: 20, overflow: 'hidden' }}>
        <motion.div animate={{ width: `${progress}%` }} style={{ height: '100%', background: 'var(--primary)' }} />
      </div>

      {usedFallback && (
        <div style={{ background: 'rgba(251, 191, 36, 0.08)', border: '1px solid var(--warning)', borderRadius: 12, padding: '10px 16px', fontSize: 13, color: 'var(--text)', fontWeight: 600, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10 }}>
          <AlertTriangle size={16} color="var(--warning)" />
          Note: AI service is currently at capacity; static fallback questions are being used.
        </div>
      )}

      {/* Question Card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentIndex}
          initial={{ x: 20, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: -20, opacity: 0 }}
          style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 24, padding: 40, boxShadow: 'var(--shadow-lg)' }}
        >
          <div style={{ color: 'var(--muted)', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 }}>
            Topic: {q?.topic || 'General'} • {q?.difficulty || 'Medium'}
          </div>
          <h2 style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.5, marginBottom: 32, color: 'var(--text)' }}>
            {q.question}
          </h2>

          <div style={{ display: 'grid', gap: 16 }}>
            {Object.entries(q.options).map(([key, value]) => (
              <button
                key={key}
                onClick={() => setAnswers(prev => ({ ...prev, [q.id]: key }))}
                style={{
                  display: 'flex', alignItems: 'center', gap: 16, padding: '20px 24px', textAlign: 'left',
                  background: answers[q.id] === key ? 'var(--primary-light)' : 'var(--surface-1)',
                  border: '2px solid',
                  borderColor: answers[q.id] === key ? 'var(--primary)' : 'transparent',
                  borderRadius: 16, cursor: 'pointer', transition: 'all 0.2s',
                  color: answers[q.id] === key ? 'var(--primary)' : 'var(--text)',
                  fontWeight: 600, fontSize: 16,
                }}
              >
                <div style={{ width: 32, height: 32, borderRadius: 8, background: answers[q.id] === key ? 'var(--primary)' : 'var(--surface-2)', color: answers[q.id] === key ? 'white' : 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>
                  {key}
                </div>
                {value}
              </button>
            ))}
          </div>
        </motion.div>
      </AnimatePresence>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 32 }}>
        <button
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex(c => c - 1)}
          style={{ padding: '12px 24px', background: 'transparent', border: '1px solid var(--border)', borderRadius: 12, fontWeight: 700, cursor: currentIndex === 0 ? 'not-allowed' : 'pointer' }}
        >
          Previous
        </button>

        {currentIndex < TOTAL_QUESTIONS - 1 && (
          <button
            onClick={() => { if (window.confirm('Submit assessment early? Unanswered questions will be marked as skipped.')) handleSubmit(); }}
            style={{ padding: '12px 24px', background: 'transparent', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--muted)', fontWeight: 700, cursor: 'pointer' }}
          >
            Submit Early
          </button>
        )}

        {currentIndex === TOTAL_QUESTIONS - 1 ? (
          <button
            onClick={handleSubmit}
            disabled={isSubmitting}
            style={{ padding: '12px 32px', background: 'var(--success)', border: 'none', borderRadius: 12, color: 'white', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}
          >
            {isSubmitting ? 'Evaluating...' : 'Finish Assessment'}
          </button>
        ) : (
          <button
            onClick={() => setCurrentIndex(c => c + 1)}
            style={{ padding: '12px 32px', background: 'var(--primary)', border: 'none', borderRadius: 12, color: 'white', fontWeight: 800, cursor: 'pointer' }}
          >
            Next Question
          </button>
        )}
      </div>

      {/* Warning Modal */}
      {showWarningModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(8px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} style={{ maxWidth: 400, background: 'var(--card)', padding: 40, borderRadius: 24, textAlign: 'center' }}>
            <AlertTriangle size={64} color="var(--warning)" style={{ margin: '0 auto 16px' }} />
            <h3 style={{ fontSize: 24, fontWeight: 900, marginBottom: 8 }}>{MALPRACTICE_LABELS[showWarningModal]}</h3>
            <p style={{ color: 'var(--muted)', marginBottom: 24 }}>System has detected a proctoring violation. Please stay on the assessment page.</p>
            <p style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--danger)', padding: '12px', borderRadius: 12, fontWeight: 700 }}>
              Warning {warnings.length} / {MAX_WARNINGS}
            </p>
            <button onClick={() => {
                setShowWarningModal(null);
                if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().catch(() => {});
                }
            }} style={{ marginTop: 24, width: '100%', padding: 12, background: 'var(--primary)', color: 'white', border: 'none', borderRadius: 12, fontWeight: 800, cursor: 'pointer' }}>
              I Understand
            </button>
          </motion.div>
        </div>
      )}
    </div>
  );
}
