import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Eye, Clipboard, Monitor, AlertTriangle, CheckCircle } from 'lucide-react';

interface Props {
  rollNo: string;
  domain: string;
  onConsent: () => void;
  stageName?: string;
  stageNumber?: number;
  totalStages?: number;
}

const MONITORED_ITEMS = [
  { icon: <Monitor size={18} color="#8b5cf6" />, title: 'Fullscreen Enforcement', desc: 'You must remain in fullscreen. Exiting pauses your timer and logs a violation.' },
  { icon: <Eye size={18} color="#8b5cf6" />,     title: 'Tab & Window Switching', desc: 'Switching tabs or minimizing the window will be detected and flagged.' },
  { icon: <Clipboard size={18} color="#8b5cf6" />, title: 'Copy, Paste & Shortcuts', desc: 'Ctrl+C, Ctrl+V, F12, right-click, and PrintScreen are disabled and logged.' },
  { icon: <Monitor size={18} color="#8b5cf6" />, title: 'DevTools Detection', desc: 'Opening browser DevTools is detected and will count as a violation.' },
  { icon: <AlertTriangle size={18} color="#fbbf24" />, title: '2-Strike Policy', desc: '2 violations = immediate test termination with a score of 0. Violations are permanent.' },
];

export default function ProctoringConsent({ 
  rollNo, 
  domain, 
  onConsent,
  stageName = 'Aptitude Assessment',
  stageNumber = 2,
  totalStages = 4
}: Props) {
  const [agreed, setAgreed] = useState(false);
  const [showError, setShowError] = useState(false);

  const handleStart = () => {
    if (!agreed) { setShowError(true); return; }
    onConsent();
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--bg)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '40px 20px', fontFamily: "'Inter', sans-serif",
      width: '100%',
    }}>
      <motion.div
        initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }}
        style={{ maxWidth: 580, width: '100%' }}
      >
        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--primary-light)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px', boxShadow: 'var(--shadow)' }}>
            <Shield size={32} color="var(--primary)" />
          </div>
          <h1 style={{ color: 'var(--text)', fontSize: 26, fontWeight: 900, margin: '0 0 8px', fontFamily: "'Outfit', sans-serif" }}>
            Secure Proctored Environment
          </h1>
          <p style={{ color: 'var(--muted)', fontSize: 14, margin: 0, fontWeight: 600 }}>
            Stage {stageNumber} of {totalStages} · {stageName} · <span style={{ color: 'var(--primary)' }}>{domain}</span>
          </p>
        </div>

        {/* Candidate info bar */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
          {[
            { label: 'Candidate', value: rollNo },
            { label: 'Domain',    value: domain },
            { label: 'Duration',  value: '15 minutes' },
            { label: 'Questions', value: '10 MCQs' },
          ].map(item => (
            <div key={item.label} style={{ flex: 1, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '12px', textAlign: 'center', boxShadow: 'var(--shadow)' }}>
              <div style={{ fontSize: 10, fontWeight: 800, color: 'var(--muted)', letterSpacing: 0.5, marginBottom: 4 }}>{item.label.toUpperCase()}</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>{item.value}</div>
            </div>
          ))}
        </div>

        {/* Monitored items */}
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 24, padding: 32, marginBottom: 20, boxShadow: 'var(--shadow)' }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--muted)', letterSpacing: 1, marginBottom: 20 }}>
            THE FOLLOWING ACTIONS ARE MONITORED &amp; LOGGED
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {MONITORED_ITEMS.map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
                <div style={{ width: 40, height: 40, borderRadius: 12, background: 'var(--primary-light)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {item.icon}
                </div>
                <div>
                  <div style={{ color: 'var(--text)', fontWeight: 800, fontSize: 15, marginBottom: 2, fontFamily: "'Outfit', sans-serif" }}>{item.title}</div>
                  <div style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.5, fontWeight: 500 }}>{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Integrity note */}
        <div style={{ background: 'rgba(139,92,246,0.05)', border: '1px solid var(--border)', borderRadius: 16, padding: '16px 20px', marginBottom: 24, fontSize: 13, color: 'var(--text)', lineHeight: 1.6, fontWeight: 500 }}>
          📊 An <strong style={{ color: 'var(--primary)' }}>Integrity Confidence Score</strong> will appear on your final Prism Score report alongside your academic score. Clean test-taking results in a High Integrity rating.
        </div>

        {/* Consent checkbox */}
        <div
          onClick={() => { setAgreed(!agreed); setShowError(false); }}
          style={{ display: 'flex', alignItems: 'flex-start', gap: 16, cursor: 'pointer', marginBottom: 12, padding: '18px 20px', background: agreed ? 'var(--primary-light)' : 'var(--surface)', border: `2px solid ${agreed ? 'var(--primary)' : 'var(--border)'}`, borderRadius: 16, transition: 'all 0.2s', boxShadow: agreed ? 'none' : 'var(--shadow)' }}
        >
          <div style={{ width: 24, height: 24, borderRadius: 8, border: `2px solid ${agreed ? 'var(--primary)' : 'var(--border)'}`, background: agreed ? 'var(--primary)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 0.2s', marginTop: 1 }}>
            {agreed && <CheckCircle size={16} color="white" />}
          </div>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--text)', lineHeight: 1.6, fontWeight: 600 }}>
            I understand that this assessment is <strong style={{ color: 'black' }}>proctored and monitored</strong>. I agree that any violations will be logged and may affect my Integrity Score on the final Prism report.
          </p>
        </div>

        <AnimatePresence>
          {showError && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
              style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 12, paddingLeft: 8, fontWeight: 600 }}>
              ⚠️ Please agree to the proctoring terms to continue.
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button
          onClick={handleStart}
          whileHover={{ scale: agreed ? 1.01 : 1, y: agreed ? -2 : 0 }} whileTap={{ scale: 0.98 }}
          style={{
            width: '100%', marginTop: 12, padding: '18px',
            background: agreed ? 'var(--primary)' : 'var(--border)',
            border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 17, fontWeight: 800,
            cursor: agreed ? 'pointer' : 'not-allowed',
            fontFamily: "'Outfit', sans-serif",
            boxShadow: agreed ? '0 10px 20px rgba(139, 92, 246, 0.2)' : 'none',
            transition: 'all 0.2s',
          }}
        >
          🔒 I Agree — Enter Secure Test Mode
        </motion.button>
        <p style={{ textAlign: 'center', fontSize: 12, color: 'var(--muted)', marginTop: 20, fontWeight: 500 }}>
          Your webcam is NOT required for this version. Only browser behaviour is monitored.
        </p>
      </motion.div>
    </div>
  );
}
