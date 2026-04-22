import { useState, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
    Clock, 
    ChevronRight,
    RotateCcw,
    AlertCircle,
    Code2,
    ArrowRight,
    CheckCircle2,
    Microscope,
    Timer as TimerIcon
} from 'lucide-react';
import { generateTechnicalQuestions, type AptitudeQuestion } from '../api/student';
import IconMorphLoader from './IconMorphLoader';

interface AssessmentTechnicalStageProps {
  domain: string;
  resumeText?: string;
  onComplete: (score: number, details: any) => void;
}

const TOTAL_QUESTIONS = 20;
const SECONDS_PER_QUESTION = 45;

export default function AssessmentTechnicalStage({ domain, resumeText, onComplete }: AssessmentTechnicalStageProps) {
  const [started, setStarted] = useState(false); // user must click to begin
  const [questions, setQuestions] = useState<AptitudeQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [timeLeft, setTimeLeft] = useState(TOTAL_QUESTIONS * SECONDS_PER_QUESTION);
  const [loading, setLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const timerRef = useRef<any>(null);
  const isLoadingRef = useRef(false);

  const loadQuestions = useCallback(async () => {
    if (isLoadingRef.current) return;
    isLoadingRef.current = true;
    setLoading(true);
    try {
      const qs = await generateTechnicalQuestions(domain, resumeText, TOTAL_QUESTIONS, false);
      if (!qs || qs.length === 0) throw new Error("No questions returned");
      setQuestions(qs.slice(0, TOTAL_QUESTIONS));
      // Start timer only after questions are loaded
      startTimer();
    } catch (err) {
      console.error("Failed to load technical questions:", err);
      setQuestions([]);
    } finally {
      setLoading(false);
      isLoadingRef.current = false;
    }
  }, [domain, resumeText]);

  const startTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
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
  };

  const handleBegin = () => {
    setStarted(true);
    loadQuestions();
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    clearInterval(timerRef.current);
    let correct = 0;
    questions.forEach((q, idx) => {
      if (answers[idx] === q.answer) correct++;
    });
    const scoreOutOf100 = (correct / TOTAL_QUESTIONS) * 100;
    // Scale to 0-1000 for PRISM engine uniformity
    const score = Math.round(scoreOutOf100 * 10);
    setTimeout(() => {
      onComplete(score, { correct, total: TOTAL_QUESTIONS });
    }, 1000);
  };

  // ── INSTRUCTION SCREEN (before user clicks begin) ─────────────────────────
  if (!started) {
    return (
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '20px 0' }}>
        {/* Badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 32 }}>
          <div style={{ padding: '8px 20px', background: 'rgba(139,92,246,0.12)', borderRadius: 24, color: 'var(--color-primary)', fontWeight: 800, fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase' }}>
            ◆ PRISM Assessment · Round 3
          </div>
        </div>

        {/* Title */}
        <h1 style={{ fontSize: 36, fontWeight: 900, lineHeight: 1.15, margin: '0 0 12px', letterSpacing: '-1px' }}>
          Technical <span style={{ background: 'linear-gradient(135deg, var(--color-primary), var(--color-secondary))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Proficiency</span> Challenge
        </h1>
        <p style={{ color: 'var(--color-text-muted)', fontSize: 16, lineHeight: 1.6, marginBottom: 40, maxWidth: 580 }}>
          Domain-specific MCQs calibrated to your profile in <strong style={{ color: 'var(--color-primary)' }}>{domain}</strong>. Prove your technical depth against real-world scenarios.
        </p>

        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 40 }}>
          {[
            { icon: <Code2 size={28} />, label: 'Questions', value: `${TOTAL_QUESTIONS} MCQs`, color: 'var(--color-primary)' },
            { icon: <TimerIcon size={28} />, label: 'Time Limit', value: `${(TOTAL_QUESTIONS * SECONDS_PER_QUESTION / 60).toFixed(0)} Minutes`, color: '#10b981' },
            { icon: <Microscope size={28} />, label: 'Domain', value: domain.length > 12 ? domain.slice(0,12) + '…' : domain, color: '#f59e0b' },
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
              `Questions are AI-tailored to your ${domain} domain and resume.`,
              'Each question tests both theoretical knowledge and practical application.',
              'The timer starts after the questions are generated and ready.',
              'You can navigate between questions using Previous and Next.',
              'Select your best answer — you can review before the final submit.',
            ].map((item, i) => (
              <div key={i} style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--color-primary-bg)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 12, flexShrink: 0 }}>{i + 1}</div>
                <span style={{ color: 'var(--color-text-secondary)', fontSize: 14, lineHeight: 1.6, paddingTop: 2 }}>{item}</span>
              </div>
            ))}
          </div>
        </div>

        <button
          onClick={handleBegin}
          className="btn-primary-premium"
          style={{ width: '100%', height: 60, fontSize: 16, fontWeight: 800, borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, background: 'var(--color-primary)', boxShadow: '0 8px 32px rgba(124,58,237,0.3)' }}
        >
          <Code2 size={22} /> START TECHNICAL ROUND <ArrowRight size={20} />
        </button>
        <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', fontSize: 12, marginTop: 16 }}>
          Questions are generated on-demand — takes about 5 seconds to prepare.
        </p>
      </div>
    );
  }

  // ── LOADING STATE ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '420px', gap: 24 }}>
        <IconMorphLoader text="Generating Questions..." />
        <p style={{ color: 'var(--color-text-muted)', fontSize: 14 }}>AI is personalising questions for {domain}</p>
      </div>
    );
  }

  // ── ERROR / RETRY STATE ───────────────────────────────────────────────────
  if (!loading && questions.length === 0) {
    return (
      <div className="service-card-static" style={{ maxWidth: 600, margin: '60px auto', textAlign: 'center', border: '1px solid var(--color-warn)' }}>
        <AlertCircle size={80} color="var(--color-warn)" style={{ margin: '0 auto 24px' }} />
        <h2 style={{ fontSize: '28px', fontWeight: 900, marginBottom: 16 }}>Generation Delayed</h2>
        <p style={{ color: 'var(--color-text-secondary)', marginBottom: 32 }}>The AI engine is taking longer than usual. Please try again.</p>
        <button
          onClick={loadQuestions}
          className="btn-primary-premium"
          style={{ width: '100%', height: '54px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}
        >
          <RotateCcw size={20} /> RETRY GENERATION
        </button>
      </div>
    );
  }

  // ── QUESTION VIEW ─────────────────────────────────────────────────────────
  const q = questions[currentIndex];
  const progress = ((currentIndex + 1) / TOTAL_QUESTIONS) * 100;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', paddingBottom: 60 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ padding: '10px 18px', background: 'var(--color-primary-bg)', borderRadius: '14px', color: 'var(--color-primary)', fontWeight: 800, fontSize: '13px' }}>
            ROUND 3: TECHNICAL
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: timeLeft < 60 ? 'var(--color-danger)' : 'var(--color-text-secondary)', fontWeight: 700, fontSize: '14px' }}>
            <Clock size={18} /> {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
          </div>
        </div>
        <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--color-text-muted)' }}>
          QUESTION {currentIndex + 1} / {TOTAL_QUESTIONS}
        </div>
      </div>

      {/* Progress Bar */}
      <div style={{ height: 6, background: 'var(--color-border-light)', borderRadius: 3, marginBottom: 32, overflow: 'hidden' }}>
        <motion.div animate={{ width: `${progress}%` }} style={{ height: '100%', background: 'var(--color-primary)' }} />
      </div>

      {/* Question Area */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentIndex}
          initial={{ x: 20, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: -20, opacity: 0 }}
          className="service-card-static"
          style={{ padding: '48px', boxShadow: 'var(--shadow-lg)' }}
        >
          <h2 style={{ fontSize: '22px', fontWeight: 800, lineHeight: 1.5, marginBottom: 40, color: 'var(--color-text)' }}>
            {q?.text}
          </h2>

          <div style={{ display: 'grid', gap: 16 }}>
            {Object.entries(q?.options || {}).map(([key, value]) => (
              <button
                key={key}
                onClick={() => setAnswers(prev => ({ ...prev, [currentIndex]: key }))}
                style={{
                  display: 'flex', alignItems: 'center', gap: 20, padding: '24px', textAlign: 'left',
                  background: answers[currentIndex] === key ? 'var(--color-primary-bg)' : 'var(--color-surface)',
                  border: '2px solid',
                  borderColor: answers[currentIndex] === key ? 'var(--color-primary)' : 'var(--color-border-light)',
                  borderRadius: '20px', cursor: 'pointer', transition: 'all 0.2s',
                  color: answers[currentIndex] === key ? 'var(--color-primary)' : 'var(--color-text)',
                  fontWeight: 700, fontSize: '16px',
                }}
              >
                <div style={{ width: 36, height: 36, borderRadius: '10px', background: answers[currentIndex] === key ? 'var(--color-primary)' : 'var(--color-surface-alt)', color: answers[currentIndex] === key ? 'white' : 'var(--color-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '15px' }}>
                  {key}
                </div>
                {value}
              </button>
            ))}
          </div>
        </motion.div>
      </AnimatePresence>

      {/* Footer Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 40 }}>
        <button
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex(c => c - 1)}
          style={{ padding: '14px 28px', background: 'transparent', border: '1px solid var(--color-border)', borderRadius: '14px', fontWeight: 700, cursor: 'pointer', color: 'var(--color-text-secondary)' }}
        >
          Previous
        </button>

        {currentIndex === TOTAL_QUESTIONS - 1 ? (
          <button
            onClick={handleSubmit}
            disabled={isSubmitting || !answers[currentIndex]}
            className="btn-primary-premium"
            style={{ padding: '0 40px', height: '56px', fontSize: '16px', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: 10, opacity: (!answers[currentIndex] || isSubmitting) ? 0.5 : 1, cursor: (!answers[currentIndex] || isSubmitting) ? 'not-allowed' : 'pointer' }}
          >
            {isSubmitting ? 'Evaluating...' : <><CheckCircle2 size={20} /> FINISH TECHNICAL ROUND</>}
          </button>
        ) : (
          <button
            onClick={() => setCurrentIndex(c => c + 1)}
            disabled={!answers[currentIndex]}
            className="btn-primary-premium"
            style={{ padding: '0 40px', height: '56px', fontSize: '16px', borderRadius: '16px', opacity: !answers[currentIndex] ? 0.5 : 1, cursor: !answers[currentIndex] ? 'not-allowed' : 'pointer' }}
          >
            NEXT QUESTION <ChevronRight size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
