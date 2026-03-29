import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileText, Brain, Mic, ChevronRight,
  Shield, Clock, Eye, AlertTriangle, Maximize, Ban, CheckSquare, Cpu
} from 'lucide-react';
import { useSession } from '../context/SessionContext';

const ROUNDS = [
  {
    number: 1,
    icon: <FileText size={28} color="var(--primary)" />,
    name: 'Resume Analysis',
    desc: 'Upload your resume for AI-powered skills extraction, ATS scoring, and domain match analysis.',
    duration: '2–5 min',
    color: 'var(--primary)',
  },
  {
    number: 2,
    icon: <Brain size={28} color="var(--secondary)" />,
    name: 'Aptitude Assessment',
    desc: 'Core cognitive evaluation across Quantitative, Logical Reasoning, and Verbal Ability.',
    duration: '15 min',
    color: 'var(--secondary)',
  },
  {
    number: 3,
    icon: <Cpu size={28} color="var(--warning)" />,
    name: 'Technical MCQ',
    desc: 'Domain-specific technical assessment evaluating core engineering and problem-solving concepts.',
    duration: '10 min',
    color: 'var(--warning)',
  },
  {
    number: 4,
    icon: <Mic size={28} color="var(--info)" />,
    name: 'AI Behavioral Interview',
    desc: 'Live AI-conducted voice interview tailored to your domain. Camera always on for proctoring.',
    duration: '~10 min',
    color: 'var(--info)',
  },
];

const RULES = [
  { icon: <Maximize size={18} />, text: 'Fullscreen mode is mandatory during the Aptitude Assessment.' },
  { icon: <Eye size={18} />, text: 'Tab switching, window minimizing, and copy-paste are monitored and flagged.' },
  { icon: <Clock size={18} />, text: 'Each aptitude question has a 60-second timer. The entire test is auto-submitted.' },
  { icon: <AlertTriangle size={18} />, text: '2 violations = immediate test termination with a score of 0.' },
  { icon: <Shield size={18} />, text: 'Your camera stays ON throughout the AI Interview for integrity verification.' },
];

const DO_NOTS = [
  'Do NOT use your phone, notes, or any reference material during the assessment.',
  'Do NOT open other browser tabs, windows, or applications.',
  'Do NOT record or screenshot the screen using any method.',
  'Do NOT share your screen with anyone or allow remote access to your device.',
  'Do NOT speak to or receive help from any other person during the test.',
  'Do NOT refresh or close the browser tab once the assessment has started.',
];

export default function WelcomePage() {
  const { setStage } = useSession();
  const [fsError, setFsError] = useState('');

  const handleBegin = async () => {
    setFsError('');
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // Fullscreen denied – this is non-fatal; we still proceed
      setFsError('Fullscreen permission was denied. You may still proceed, but please maximise your browser window for the best experience.');
    }
    setStage('start');
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--bg)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '40px 20px',
      fontFamily: "'Inter', sans-serif",
    }}>
      {/* Hero */}
      <motion.div
        initial={{ opacity: 0, y: -24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        style={{ textAlign: 'center', marginBottom: 48 }}
      >
        <div style={{
          fontSize: 64,
          fontWeight: 900,
          background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          letterSpacing: '-3px',
          marginBottom: 6,
          fontFamily: "'Outfit', sans-serif",
        }}>
          PRISM ENGINE
        </div>
        <div style={{ fontSize: 18, color: 'var(--muted)', fontWeight: 600 }}>
          Placement Readiness Intelligence & Skills Measurement
        </div>
        <div style={{
          display: 'inline-block',
          marginTop: 16,
          background: 'var(--primary-light)',
          border: '1px solid var(--border)',
          borderRadius: 20,
          padding: '8px 24px',
          fontSize: 13,
          fontWeight: 700,
          color: 'var(--primary)',
          letterSpacing: 0.5,
        }}>
          A standardized metric for holistic placement readiness
        </div>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5, delay: 0.2 }}
        style={{
          width: '100%',
          maxWidth: 860,
          display: 'flex',
          flexDirection: 'column',
          gap: 28,
        }}
      >
        {/* Why PRISM */}
        <div style={{
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '36px 40px',
          boxShadow: 'var(--shadow-lg)',
        }}>
          <h2 style={{ color: 'var(--text)', fontSize: 22, fontWeight: 900, margin: '0 0 12px', fontFamily: "'Outfit', sans-serif" }}>
            What is PRISM Score?
          </h2>
          <p style={{ color: 'var(--muted)', fontSize: 15, lineHeight: 1.8, margin: 0, fontWeight: 500 }}>
            PRISM Score is a <strong style={{ color: 'var(--text)' }}>standardized, AI-driven assessment framework</strong> that evaluates your
            placement readiness across four dimensions — Resume Quality, Aptitude Proficiency, Technical Knowledge, and Behavioral Intelligence.
            Unlike traditional tests, PRISM adapts to your domain and provides a composite score out of <strong style={{ color: 'var(--primary)' }}>1000</strong>,
            reflecting a fair, holistic picture of your career readiness.
          </p>
        </div>

        {/* Assessment Flow */}
        <div style={{
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '36px 40px',
          boxShadow: 'var(--shadow-lg)',
        }}>
          <h2 style={{ color: 'var(--text)', fontSize: 22, fontWeight: 900, margin: '0 0 28px', fontFamily: "'Outfit', sans-serif" }}>
            Assessment Flow
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {ROUNDS.map((r, idx) => (
              <motion.div
                key={r.number}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.3 + idx * 0.1 }}
                style={{
                  display: 'flex',
                  gap: 20,
                  alignItems: 'flex-start',
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 14,
                  padding: '20px 24px',
                }}
              >
                <div style={{
                  width: 52,
                  height: 52,
                  borderRadius: '50%',
                  background: 'var(--primary-light)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  {r.icon}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
                    <span style={{ fontSize: 11, fontWeight: 900, color: 'var(--muted)', letterSpacing: 1, textTransform: 'uppercase' }}>Round {r.number}</span>
                    <span style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)', fontFamily: "'Outfit', sans-serif" }}>{r.name}</span>
                  </div>
                  <p style={{ color: 'var(--muted)', fontSize: 14, margin: '0 0 6px', lineHeight: 1.6, fontWeight: 500 }}>{r.desc}</p>
                  <div style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>⏱ {r.duration}</div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        {/* Rules */}
        <div style={{
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '36px 40px',
          boxShadow: 'var(--shadow-lg)',
        }}>
          <h2 style={{ color: 'var(--text)', fontSize: 22, fontWeight: 900, margin: '0 0 20px', fontFamily: "'Outfit', sans-serif" }}>
            Rules & Instructions
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {RULES.map((rule, i) => (
              <div key={i} style={{
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                padding: '12px 18px',
                background: 'var(--surface-2)',
                borderRadius: 12,
                border: '1px solid var(--border)',
              }}>
                <span style={{ color: 'var(--primary)', display: 'flex', flexShrink: 0 }}>{rule.icon}</span>
                <span style={{ fontSize: 14, color: 'var(--text)', fontWeight: 600, lineHeight: 1.5 }}>{rule.text}</span>
              </div>
            ))}
          </div>
        </div>
        {/* What NOT to Do */}
        <div style={{
          background: 'rgba(251, 113, 133, 0.04)',
          border: '1.5px solid rgba(251, 113, 133, 0.3)',
          borderRadius: 'var(--radius)',
          padding: '32px 40px',
          boxShadow: 'var(--shadow)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <Ban size={22} color="var(--danger)" />
            <h2 style={{ color: 'var(--danger)', fontSize: 20, fontWeight: 900, margin: 0, fontFamily: "'Outfit', sans-serif" }}>
              What You Must NOT Do
            </h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {DO_NOTS.map((item, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'flex-start', gap: 12,
                padding: '10px 16px',
                background: 'rgba(251, 113, 133, 0.06)',
                borderRadius: 10,
                border: '1px solid rgba(251, 113, 133, 0.15)',
              }}>
                <Ban size={14} color="var(--danger)" style={{ flexShrink: 0, marginTop: 2 }} />
                <span style={{ fontSize: 14, color: 'var(--text)', fontWeight: 600, lineHeight: 1.5 }}>{item}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Acknowledgement */}
        <div style={{
          background: 'var(--primary-light)',
          border: '1.5px solid var(--primary)',
          borderRadius: 'var(--radius)',
          padding: '24px 32px',
          display: 'flex', alignItems: 'flex-start', gap: 16,
        }}>
          <CheckSquare size={22} color="var(--primary)" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text)', marginBottom: 6, fontFamily: "'Outfit', sans-serif" }}>Candidate Acknowledgement</div>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0, fontWeight: 500, lineHeight: 1.7 }}>
              By clicking <strong style={{ color: 'var(--primary)' }}>"Begin Assessment"</strong>, I confirm that I have read and understood all rules and instructions. I acknowledge that
              this assessment is proctored, my camera and screen activity are monitored, and any malpractice will result in immediate disqualification with a score of 0.
              I agree to complete this assessment independently and in good faith.
            </p>
          </div>
        </div>

        <AnimatePresence>
          {fsError && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              style={{
                background: 'rgba(251, 191, 36, 0.1)',
                border: '1px solid var(--warning)',
                borderRadius: 12,
                padding: '14px 20px',
                color: 'var(--text)',
                fontSize: 14,
                fontWeight: 600,
                display: 'flex',
                gap: 10,
                alignItems: 'center',
              }}
            >
              <AlertTriangle size={18} color="var(--warning)" />
              {fsError}
            </motion.div>
          )}
        </AnimatePresence>

        {/* CTA */}
        <motion.button
          onClick={handleBegin}
          whileHover={{ scale: 1.01, y: -2 }}
          whileTap={{ scale: 0.98 }}
          style={{
            width: '100%',
            padding: '20px',
            background: 'var(--primary)',
            border: 'none',
            borderRadius: 'var(--radius-pill)',
            color: 'white',
            fontSize: 20,
            fontWeight: 800,
            cursor: 'pointer',
            fontFamily: "'Outfit', sans-serif",
            boxShadow: '0 12px 24px rgba(139, 92, 246, 0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
          }}
        >
          Begin Assessment <ChevronRight size={22} />
        </motion.button>

        <div style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13, fontWeight: 500, paddingBottom: 40 }}>
          Total estimated time: ~40–45 minutes · All results are saved and cannot be retaken.
        </div>
      </motion.div>
    </div>
  );
}
