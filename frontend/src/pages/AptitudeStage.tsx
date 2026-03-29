import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
    Brain, Clock, AlertTriangle, 
    ShieldAlert, Eye, CheckCircle,
    Maximize
} from 'lucide-react';

import { api } from '../api/api';
import { useSession } from '../context/SessionContext';
import ProctoringConsent from './ProctoringConsent';

// ─── Groq Config ────────────────────────────────────────────────────────────
const GROQ_MODEL   = 'llama-3.3-70b-versatile';
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || '';

const SECONDS_PER_QUESTION = 60;
const TOTAL_QUESTIONS       = 20;
const MAX_WARNINGS          = 2;

// DevTools: size difference threshold in pixels
const DEVTOOLS_THRESHOLD = 160;
// How many consecutive checks before flagging
const DEVTOOLS_CONSEC    = 2;

interface Question {
  id: number;
  text: string;
  options: { A: string; B: string; C: string; D: string };
  answer: string;
  explanations?: { A: string; B: string; C: string; D: string };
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
async function fetchQuestions(apiKey: string): Promise<Question[]> {
  const prompt = `Generate exactly 20 high-level MCQ aptitude questions for a professional proctored assessment.
The questions must be extremely tricky and elite-level.

Distribution:
- 9 Quantitative Aptitude (7 Average, 2 Very Hard/Tricky)
- 5 Logical Reasoning (4 Average, 1 Very Hard/Tricky)
- 6 Verbal Ability (4 Average, 2 Very Hard/Tricky)

CRITICAL REQUIREMENT: YOU MUST GENERATE EXACTLY 20 QUESTIONS in the array. Do not stop early. 

Return ONLY a valid JSON object containing a "questions" array. No other text. Use this exact schema:
{
  "questions": [
    { "question":"...", "optionA":"...", "optionB":"...", "optionC":"...", "optionD":"...", "answer":"A/B/C/D", "explanationA":"...", "explanationB":"...", "explanationC":"...", "explanationD":"..." }
  ]
}`;

  const res = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ 
      model: GROQ_MODEL, 
      messages: [{ role: 'user', content: prompt }], 
      temperature: 0.7,
      max_tokens: 8000,
      response_format: { type: "json_object" }
    }),
  });
  
  if (!res.ok) {
    const errText = await res.text();
    console.error('[PRISM] Groq Error Response:', errText);
    throw new Error('Failed to fetch questions: ' + res.status);
  }
  
  const data = await res.json();
  const content = data.choices[0].message.content;
  
  try {
    const parsed = JSON.parse(content);
    if (!parsed.questions || !Array.isArray(parsed.questions)) {
      console.error('[PRISM] Groq Output did not contain "questions" array:', content);
      throw new Error('No JSON questions array in response');
    }
    
    return parsed.questions.map((q: any, i: number) => ({
      id: i, text: q.question,
      options: { A: q.optionA, B: q.optionB, C: q.optionC, D: q.optionD },
      answer: String(q.answer).trim().toUpperCase().charAt(0),
      explanations: { A: q.explanationA || '', B: q.explanationB || '', C: q.explanationC || '', D: q.explanationD || '' },
    }));
  } catch (err) {
    console.error('[PRISM] JSON parsing failed. Raw Groq output:', content);
    throw err;
  }
}

function getFallbackQuestions(): Question[] {
  const fallbacks = [
    { text: 'A train travels 300 km in 5 hours. What is its speed?', options: { A: '50 km/h', B: '60 km/h', C: '70 km/h', D: '80 km/h' }, answer: 'B' },
    { text: 'If 12 workers finish a job in 6 days, how many days for 9 workers?', options: { A: '6', B: '7', C: '8', D: '9' }, answer: 'C' },
    { text: 'Synonym of BENEVOLENT:', options: { A: 'Cruel', B: 'Kind', C: 'Selfish', D: 'Timid' }, answer: 'B' },
    { text: 'Next term: 2, 6, 12, 20, 30, ?', options: { A: '40', B: '42', C: '44', D: '46' }, answer: 'B' },
    { text: 'What percent of 400 is 60?', options: { A: '12%', B: '14%', C: '15%', D: '16%' }, answer: 'C' },
    { text: 'P is 20% more efficient than Q. Q finishes in 30 days. P finishes in?', options: { A: '24 days', B: '25 days', C: '26 days', D: '28 days' }, answer: 'B' },
    { text: 'All cats are animals. All animals are mortal. Therefore:', options: { A: 'Some cats are not mortal', B: 'All cats are mortal', C: 'No cats are mortal', D: 'Some animals are cats' }, answer: 'B' },
    { text: 'RS is coded as ST. What is KL coded as?', options: { A: 'LK', B: 'LM', C: 'KM', D: 'MN' }, answer: 'B' },
    { text: 'Shopkeeper bought at ₹80, sold at ₹100. Profit %?', options: { A: '20%', B: '25%', C: '30%', D: '33%' }, answer: 'B' },
    { text: 'Average of 5 consecutive even numbers is 30. Smallest?', options: { A: '26', B: '28', C: '24', D: '22' }, answer: 'A' },
  ];
  return fallbacks.map((f, i) => ({ id: i, ...f }));
}

// ─── Component ───────────────────────────────────────────────────────────────
export default function AptitudeStage() {
  const { sessionId, setAptitudeScore, setAptitudeCompleted, setStage } = useSession();

  const [phase, setPhase] = useState<'loading' | 'consent' | 'test' | 'result' | 'disqualified'>('loading');
  const [questions, setQuestions]     = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx]   = useState(0);
  const [answers, setAnswers]         = useState<Record<number, string>>({});
  const [timeLeft, setTimeLeft]       = useState(TOTAL_QUESTIONS * SECONDS_PER_QUESTION);
  const [timerPaused, setTimerPaused] = useState(false);
  const [testStartTime, setTestStartTime] = useState<number>(0);
  const [error, setError]             = useState('');
  const [submitting, setSubmitting]   = useState(false);
  // Change 1: track if we fell back to static questions
  const [usedFallback, setUsedFallback] = useState(false);


  // Anti-cheat state
  const [warnings, setWarnings]                 = useState(0);
  const [showWarning, setShowWarning]           = useState(false);
  const [warningType, setWarningType]           = useState<MalpracticeType>('tab_switch');
  const submittedRef       = useRef(false);        // prevent race-condition double-submit
  const [showFullscreenModal, setShowFullscreenModal] = useState(false);
  const [disqualifyReason, setDisqualifyReason] = useState('');

  // Malpractice event log (sent to backend)
  const malpracticeLog = useRef<{ type: string; timestamp: string }[]>([]);

  // Refs for closures
  const warningsRef    = useRef(0);
  const isTestActive   = useRef(false);
  const timerPausedRef = useRef(false);
  const devToolsCount  = useRef(0);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const devToolsRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const loadedRef   = useRef(false); // guard against React Strict Mode double-mount

  useEffect(() => {
    if (loadedRef.current) return; // already loaded — don't re-run
    loadedRef.current = true;
    loadQuestions();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (devToolsRef.current) clearInterval(devToolsRef.current);
    };
  }, []);

  // ── Fullscreen ──────────────────────────────────────────────────────────
  const requestFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
    } catch { /* browser may deny */ }
  };

  const returnToFullscreen = async () => {
    await requestFullscreen();
    setShowFullscreenModal(false);
    timerPausedRef.current = false;
    setTimerPaused(false);
  };

  useEffect(() => {
    if (phase !== 'test') return;

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && isTestActive.current) {
        // Paused while not fullscreen
        timerPausedRef.current = true;
        setTimerPaused(true);
        setShowFullscreenModal(true);
        triggerMalpractice('fullscreen_exit');
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [phase]);

  // ── DevTools detection ──────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== 'test') return;

    devToolsRef.current = setInterval(() => {
      const widthDiff  = window.outerWidth  - window.innerWidth;
      const heightDiff = window.outerHeight - window.innerHeight;
      if (widthDiff > DEVTOOLS_THRESHOLD || heightDiff > DEVTOOLS_THRESHOLD) {
        devToolsCount.current += 1;
        if (devToolsCount.current >= DEVTOOLS_CONSEC) {
          devToolsCount.current = 0;
          triggerMalpractice('devtools_open');
        }
      } else {
        devToolsCount.current = 0;
      }
    }, 2000);

    return () => { if (devToolsRef.current) clearInterval(devToolsRef.current); };
  }, [phase]);

  // ── Tab / focus / clipboard ─────────────────────────────────────────────
  useEffect(() => {
    if (phase !== 'test') return;
    isTestActive.current = true;

    const handleVisibility = () => {
      if (document.hidden && isTestActive.current) triggerMalpractice('visibility_hidden');
    };
    const handleBlur = () => {
      if (isTestActive.current) triggerMalpractice('focus_lost');
    };
    const handleCopy  = (e: ClipboardEvent) => { e.preventDefault(); triggerMalpractice('copy_paste'); };
    const handlePaste = (e: ClipboardEvent) => { e.preventDefault(); triggerMalpractice('copy_paste'); };
    const handleContextMenu = (e: MouseEvent) => e.preventDefault();

    // Block Ctrl+A, Ctrl+C, Ctrl+V, PrintScreen, F12
    const handleKeydown = (e: KeyboardEvent) => {
      const blocked = (
        (e.ctrlKey && ['a','c','v','u','s','p'].includes(e.key.toLowerCase())) ||
        e.key === 'PrintScreen' ||
        e.key === 'F12'
      );
      if (blocked) {
        e.preventDefault();
        triggerMalpractice('keyboard_shortcut');
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('copy',        handleCopy as any);
    document.addEventListener('paste',       handlePaste as any);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('keydown',     handleKeydown);

    return () => {
      isTestActive.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('copy',        handleCopy as any);
      document.removeEventListener('paste',       handlePaste as any);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('keydown',     handleKeydown);
    };
  }, [phase]);

  // ── Malpractice trigger ─────────────────────────────────────────────────
  const triggerMalpractice = (type: MalpracticeType) => {
    // Log every event
    malpracticeLog.current.push({ type, timestamp: new Date().toISOString() });
    // Try to log to backend (fire-and-forget)
    if (sessionId) {
      fetch('/api/proctor/log-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, event_type: type, timestamp: new Date().toISOString() }),
      }).catch(() => {});
    }

    warningsRef.current += 1;
    setWarningType(type);
    setWarnings(warningsRef.current);

    if (warningsRef.current >= MAX_WARNINGS) {
      isTestActive.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (devToolsRef.current) clearInterval(devToolsRef.current);
      setDisqualifyReason(MALPRACTICE_LABELS[type]);
      setPhase('disqualified');
    } else {
      setShowWarning(true);
      setTimeout(() => setShowWarning(false), 6000);
    }
  };

  // ── Load questions ──────────────────────────────────────────────────────
  // Change 1: explicit fallback detection with console warning + visible banner
  const loadQuestions = async () => {
    setPhase('loading');
    setUsedFallback(false);
    let qs: Question[];

    if (!GROQ_API_KEY) {
      console.warn('[PRISM] VITE_GROQ_API_KEY is not set — falling back to static questions.');
      setUsedFallback(true);
      qs = getFallbackQuestions();
    } else {
      try {
        qs = await fetchQuestions(GROQ_API_KEY);
        // Confirm we got a reasonable count (at least 10)
        if (qs.length < 10) {
          console.warn(`[PRISM] Groq returned only ${qs.length} questions (expected 20). Using fallback.`);
          setUsedFallback(true);
          qs = getFallbackQuestions();
        }
      } catch (err) {
        console.warn('[PRISM] Groq API failed — falling back to static questions.', err);
        setUsedFallback(true);
        qs = getFallbackQuestions();
      }
    }

    setQuestions(qs);
    setPhase('consent');
  };

  const startTest = async () => {
    setTestStartTime(Date.now());
    setPhase('test');
    startTimer(questions.length * SECONDS_PER_QUESTION);
    // Enter fullscreen must be triggered by user gesture (this click)
    await requestFullscreen();
  };

  // ── Timer ───────────────────────────────────────────────────────────────
  const startTimer = (total: number) => {
    setTimeLeft(total);
    timerRef.current = setInterval(() => {
      if (timerPausedRef.current) return; // paused when fullscreen exited
      setTimeLeft(prev => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          setTimeout(() => submitTest(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  // ── Submit ──────────────────────────────────────────────────────────────
  const submitTest = useCallback(async () => {
    // Guard: prevent double-submission from timer auto-submit + manual submit racing
    if (submittedRef.current) return;
    submittedRef.current = true;

    if (timerRef.current) clearInterval(timerRef.current);
    isTestActive.current = false;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});

    const elapsed    = Math.round((Date.now() - testStartTime) / 1000);
    const m          = Math.floor(elapsed / 60), s = elapsed % 60;
    const timeTaken  = m > 0 ? `${m}m ${s}s` : `${s}s`;

    let correct = 0;
    questions.forEach(q => { if (answers[q.id] === q.answer) correct++; });
    const total = questions.length;
    const score = total > 0 ? Math.round((correct / total) * 100) : 0;

    setPhase('result');

    if (sessionId) {
      setSubmitting(true);
      try {
        await api.submitAptitude(sessionId, score, correct, total, timeTaken);
        setAptitudeScore(score);
        setAptitudeCompleted(); // Mark complete on success
      } catch (e: any) {
        // 409 = already submitted (double-call race) — score IS saved, still mark complete
        if (e.message && e.message.includes('409')) {
          setAptitudeCompleted();
        } else if (e.message && (e.message.includes('already') || e.message.includes('submitted'))) {
          setAptitudeCompleted();
        } else {
          setError(e.message);
          // Even on error, mark complete so the user isn't permanently blocked
          setAptitudeCompleted();
        }
        setAptitudeScore(score); // Always persist the frontend score
      } finally {
        setSubmitting(false);
      }
    } else {
      // No session — still mark complete so navigation works
      setAptitudeCompleted();
    }
  }, [questions, answers, testStartTime, sessionId]);

  const selectAnswer = (qId: number, opt: string) => setAnswers(prev => ({ ...prev, [qId]: opt }));

  const goNext = () => {
    if (currentIdx === questions.length - 1) submitTest();
    else setCurrentIdx(i => i + 1);
  };

  const formatTime = (secs: number) =>
    `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;

  const totalTime  = (questions.length || TOTAL_QUESTIONS) * SECONDS_PER_QUESTION;
  const timerPct   = timeLeft / totalTime;
  const timerColor = timerPct <= 0.1 ? '#ef4444' : timerPct <= 0.25 ? '#f59e0b' : '#10b981';

  const basePage: React.CSSProperties = {
    minHeight: '100vh',
    background: 'var(--bg)',
    padding: '40px 20px',
    fontFamily: "'Inter', sans-serif",
    userSelect: 'none',
    WebkitUserSelect: 'none',
  };

  // ── LOADING ────────────────────────────────────────────────────────────
  if (phase === 'loading') return (
    <div style={{ ...basePage, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 24 }}>
      <motion.div animate={{ rotate: 360 }} transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}>
        <Brain size={64} color="var(--primary)" />
      </motion.div>
      <div style={{ color: 'var(--text)', fontSize: 24, fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>Preparing your questions...</div>
      <div style={{ color: 'var(--muted)', fontSize: 15, fontWeight: 500 }}>Preparing secure environment</div>
    </div>
  );

  // ── CONSENT ────────────────────────────────────────────────────────────
  if (phase === 'consent') return (
    <ProctoringConsent
      rollNo={sessionId || 'CANDIDATE'}
      domain={questions[0]?.text ? 'Aptitude' : 'General'}
      stageName="Aptitude Assessment"
      stageNumber={2}
      totalStages={4}
      onConsent={startTest}
    />
  );

  // ── DISQUALIFIED ───────────────────────────────────────────────────────
  if (phase === 'disqualified') return (
    <div style={{ ...basePage, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
        style={{ maxWidth: 540, width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '48px 40px', textAlign: 'center', boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'rgba(251, 113, 133, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 28px' }}>
          <ShieldAlert size={40} color="var(--danger)" />
        </div>
        <h2 style={{ color: 'var(--danger)', fontSize: 28, fontWeight: 900, margin: '0 0 16px', fontFamily: "'Outfit', sans-serif" }}>Test Terminated</h2>
        <p style={{ color: 'var(--muted)', fontSize: 16, lineHeight: 1.6, margin: '0 0 12px', fontWeight: 500 }}>
          Multiple malpractice violations were detected. Your assessment has been terminated for integrity reasons.
        </p>
        <div style={{ background: 'var(--primary-light)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 20px', margin: '20px 0 32px', fontSize: 14, color: 'var(--text)', fontWeight: 600 }}>
          Final violation: <strong style={{ color: 'var(--danger)' }}>{disqualifyReason}</strong><br />
          <span style={{ color: 'var(--muted)', fontSize: 12, fontWeight: 400 }}>{malpracticeLog.current.length} total event(s) logged</span>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: 14, margin: '0 0 32px', fontWeight: 500 }}>
          A score of 0 has been recorded. Contact your administrator if you believe this is an error.
        </p>
        <motion.button
          onClick={async () => {
            if (sessionId) {
              await api.submitAptitude(sessionId, 0, 0, TOTAL_QUESTIONS, '0s').catch(() => {});
              setAptitudeScore(0);
            }
            setStage('technical_intro');
          }}
          whileHover={{ scale: 1.01, y: -2 }}
          style={{ width: '100%', padding: '18px', background: 'var(--danger)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 17, fontWeight: 700, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", boxShadow: '0 10px 20px rgba(251, 113, 133, 0.2)' }}
        >
          Continue to Interview Stage →
        </motion.button>
      </motion.div>
    </div>
  );

  // ── RESULT — Change 3: Show ONLY completion confirmation, NO scores ──────────────────────────────────────────────────────
  if (phase === 'result') {
    return (
      <div style={basePage}>
        <div style={{ maxWidth: 580, margin: '0 auto' }}>
          <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}
            style={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: 48,
              textAlign: 'center',
              marginBottom: 24,
              boxShadow: 'var(--shadow-xl)',
            }}>
            {/* Completion icon */}
            <div style={{
              width: 80, height: 80, borderRadius: '50%',
              background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 28px',
              boxShadow: '0 12px 24px rgba(139, 92, 246, 0.2)',
            }}>
              <CheckCircle size={40} color="white" />
            </div>
            <h2 style={{ color: 'var(--text)', marginBottom: 12, fontSize: 28, fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>
              Aptitude Round Complete!
            </h2>
            <p style={{ color: 'var(--muted)', margin: '0 0 12px', fontWeight: 500, fontSize: 15, lineHeight: 1.6 }}>
              Your responses have been recorded. Your score will appear on the final PRISM Score report.
            </p>
            <div style={{
              background: 'var(--primary-light)',
              border: '1px solid var(--border)',
              borderRadius: 12, padding: '12px 20px',
              margin: '24px 0 0',
              fontSize: 14, color: 'var(--muted)', fontWeight: 600,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
            }}>
              <AlertTriangle size={16} color="var(--muted)" />
              {malpracticeLog.current.length} integrity event(s) logged
            </div>
          </motion.div>

          {/* Fallback warning — Change 1 */}
          {usedFallback && (
            <div style={{
              background: 'rgba(251, 191, 36, 0.08)',
              border: '1px solid var(--warning)',
              borderRadius: 12, padding: '12px 18px',
              fontSize: 13, color: 'var(--text)', fontWeight: 600,
              marginBottom: 16,
              display: 'flex', alignItems: 'center', gap: 10,
            }}>
              <AlertTriangle size={16} color="var(--warning)" />
              Note: AI service was unavailable; static fallback questions were used for this session.
            </div>
          )}

          {error && <div style={{ background: 'rgba(251, 113, 133, 0.05)', border: '1px solid var(--danger)', borderRadius: 12, padding: '14px 20px', color: 'var(--danger)', fontSize: 14, fontWeight: 700, marginBottom: 20 }}>{error}</div>}

          <motion.button
            onClick={() => setStage('technical_intro')} /* Change 2: go to technical intro, not directly interview */
            disabled={submitting}
            whileHover={{ scale: submitting ? 1 : 1.01, y: submitting ? 0 : -2 }}
            style={{ width: '100%', padding: '18px', background: submitting ? 'var(--border)' : 'var(--primary)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 18, fontWeight: 800, cursor: submitting ? 'not-allowed' : 'pointer', fontFamily: "'Outfit', sans-serif", boxShadow: submitting ? 'none' : '0 10px 20px rgba(139, 92, 246, 0.2)' }}>
            {submitting ? 'Saving...' : 'Proceed to Technical Round →'}
          </motion.button>
        </div>
      </div>
    );
  }

  // ── TEST ───────────────────────────────────────────────────────────────
  if (!questions.length) return null;
  const q           = questions[currentIdx];
  const selectedOpt = answers[q?.id];

  return (
    <div style={basePage}>

      {/* ── Fullscreen Exit Modal ─────────────────────────────────────── */}
      <AnimatePresence>
        {showFullscreenModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(255, 255, 255, 0.85)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              style={{ maxWidth: 480, width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 48, textAlign: 'center', boxShadow: 'var(--shadow-lg)' }}>
              <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(251, 113, 133, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
                <Maximize size={32} color="var(--danger)" />
              </div>
              <h3 style={{ color: 'var(--text)', fontSize: 24, fontWeight: 900, margin: '0 0 12px', fontFamily: "'Outfit', sans-serif" }}>Fullscreen Exited!</h3>
              <p style={{ color: 'var(--muted)', fontSize: 15, lineHeight: 1.6, margin: '0 0 12px', fontWeight: 500 }}>
                The test requires fullscreen mode. <strong style={{ color: 'var(--danger)' }}>Timer is paused</strong> until you return.
              </p>
              <div style={{ background: 'var(--primary-light)', borderRadius: 12, padding: '12px 20px', margin: '20px 0 32px', fontSize: 14, color: 'var(--text)', fontWeight: 600 }}>
                Warning {warnings}/{MAX_WARNINGS} — Violation logged.
              </div>
              <motion.button onClick={returnToFullscreen} whileHover={{ scale: 1.01, y: -2 }}
                style={{ width: '100%', padding: '18px', background: 'var(--primary)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 16, fontWeight: 700, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, boxShadow: '0 10px 20px rgba(139, 92, 246, 0.2)' }}>
                <Maximize size={18} /> Return to Fullscreen
              </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Malpractice Warning Toast ──────────────────────────────────── */}
      <AnimatePresence>
        {showWarning && (
          <motion.div initial={{ opacity: 0, y: -60 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -60 }}
            style={{ position: 'fixed', top: 24, left: '50%', x: '-50%', transform: 'translateX(-50%)', zIndex: 9999, maxWidth: 540, width: '90%', background: 'var(--surface)', border: '1px solid var(--warning)', backdropFilter: 'blur(16px)', borderRadius: 20, padding: '24px', display: 'flex', alignItems: 'flex-start', gap: 16, boxShadow: 'var(--shadow-xl)' }}>
            <div style={{ width: 44, height: 44, borderRadius: '50%', background: 'rgba(251, 191, 36, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <AlertTriangle size={24} color="var(--warning)" />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ color: 'var(--text)', fontWeight: 800, fontSize: 16, marginBottom: 4, fontFamily: "'Outfit', sans-serif" }}>
                ⚠️ Malpractice Warning {warnings}/{MAX_WARNINGS}
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 14, fontWeight: 500 }}>
                <strong>{MALPRACTICE_LABELS[warningType]}</strong> — This incident has been logged.
              </div>
              <div style={{ color: 'var(--danger)', fontSize: 13, marginTop: 6, fontWeight: 700 }}>
                {MAX_WARNINGS - warnings} more violation{MAX_WARNINGS - warnings !== 1 ? 's' : ''} will terminate your test!
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Timer Paused Banner ───────────────────────────────────────── */}
      {timerPaused && !showFullscreenModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9998, background: 'rgba(239,68,68,0.9)', padding: '12px', textAlign: 'center', fontSize: 14, fontWeight: 700, color: 'white' }}>
          ⏸ Timer Paused — Return to fullscreen to resume
        </div>
      )}

      <div style={{ maxWidth: 680, margin: '0 auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 32 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ background: 'var(--primary)', borderRadius: 12, padding: 10, display: 'flex', boxShadow: '0 4px 10px rgba(139, 92, 246, 0.2)' }}>
              <Brain size={24} color="white" />
            </div>
            <div>
              <h2 style={{ margin: 0, color: 'var(--text)', fontWeight: 900, fontSize: 22, fontFamily: "'Outfit', sans-serif" }}>Aptitude Test</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <Eye size={12} color="var(--success)" />
                <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5 }}>Live Proctoring</span>
              </div>
            </div>
          </div>
          {/* Timer */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '10px 18px', boxShadow: 'var(--shadow)' }}>
            <Clock size={18} color={timerColor} />
            <span style={{ fontSize: 24, fontWeight: 900, color: timerColor, fontVariantNumeric: 'tabular-nums', fontFamily: "'Outfit', sans-serif" }}>
              {timerPaused ? '⏸ ' : ''}{formatTime(timeLeft)}
            </span>
          </div>
        </div>

        {/* Warnings bar */}
        {warnings > 0 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 10, padding: '8px 14px', marginBottom: 16 }}>
            <ShieldAlert size={14} color="#f87171" />
            <span style={{ fontSize: 13, color: '#f87171' }}>
              <strong>{warnings}</strong> violation{warnings > 1 ? 's' : ''} logged · {MAX_WARNINGS - warnings} remaining before termination
            </span>
          </motion.div>
        )}

        {/* Progress */}
        <div style={{ marginBottom: 32 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: 'var(--muted)', marginBottom: 10, fontWeight: 600 }}>
            <span>Question {currentIdx + 1} of {questions.length}</span>
            <span style={{ color: 'var(--primary)' }}>{Object.keys(answers).length} answered</span>
          </div>
          <div style={{ height: 8, background: 'var(--surface-2)', borderRadius: 4, overflow: 'hidden' }}>
            <motion.div animate={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
              style={{ height: '100%', background: 'linear-gradient(90deg, var(--primary), var(--secondary))', borderRadius: 4 }} />
          </div>
        </div>

        {/* Question Card */}
        <AnimatePresence mode="wait">
          <motion.div key={currentIdx}
            initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 40, marginBottom: 24, boxShadow: 'var(--shadow)' }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)', lineHeight: 1.6, marginBottom: 32 }}>
              <span style={{ color: 'var(--primary)', fontWeight: 900, marginRight: 8 }}>{currentIdx + 1}.</span> {q?.text}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {q && (['A','B','C','D'] as const).map(opt => {
                const isSel = selectedOpt === opt;
                return (
                  <motion.button key={opt} onClick={() => selectAnswer(q.id, opt)}
                    whileHover={{ scale: 1.01, boxShadow: isSel ? 'none' : '0 4px 12px rgba(0,0,0,0.05)' }}
                    whileTap={{ scale: 0.99 }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 16, padding: '16px 20px',
                      background: isSel ? 'var(--primary-light)' : 'var(--surface)',
                      border: `2px solid ${isSel ? 'var(--primary)' : 'var(--border)'}`,
                      borderRadius: 14, cursor: 'pointer', textAlign: 'left', transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                    }}>
                    <span style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0, background: isSel ? 'var(--primary)' : 'var(--surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, color: isSel ? 'white' : 'var(--muted)', transition: 'all 0.2s' }}>{opt}</span>
                    <span style={{ fontSize: 15, fontWeight: isSel ? 700 : 500, color: isSel ? 'var(--primary)' : 'var(--text)', lineHeight: 1.4, flex: 1 }}>{q.options[opt]}</span>
                    {isSel && <CheckCircle size={20} color="var(--primary)" style={{ flexShrink: 0 }} />}
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 16 }}>
          <motion.button
            onClick={() => { if (window.confirm('Submit now? Unanswered questions will be marked wrong.')) submitTest(); }}
            style={{ flex: 1, padding: '18px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-pill)', color: 'var(--muted)', fontSize: 16, fontWeight: 700, cursor: 'pointer', fontFamily: "'Outfit', sans-serif" }}>
            Submit Early
          </motion.button>
          <motion.button onClick={goNext} disabled={!selectedOpt}
            whileHover={{ scale: !selectedOpt ? 1 : 1.01, y: !selectedOpt ? 0 : -2 }}
            style={{
              flex: 2, padding: '18px',
              background: !selectedOpt ? 'var(--border)' : currentIdx === questions.length - 1 ? 'var(--success)' : 'var(--primary)',
              border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 17, fontWeight: 800,
              cursor: !selectedOpt ? 'not-allowed' : 'pointer', fontFamily: "'Outfit', sans-serif",
              boxShadow: selectedOpt ? `0 10px 20px ${currentIdx === questions.length - 1 ? 'rgba(110, 231, 183, 0.2)' : 'rgba(139, 92, 246, 0.2)'}` : 'none',
            }}>
            {currentIdx === questions.length - 1 ? '✓ Complete Test' : 'Next Question →'}
          </motion.button>
        </div>

        <p style={{ textAlign: 'center', fontSize: 12, color: 'var(--muted)', marginTop: 24, fontWeight: 500, opacity: 0.8 }}>
          🔒 Secure Proctoring Active · Tab focus, copy-paste and shortcuts are monitored
        </p>
      </div>
    </div>
  );
}
