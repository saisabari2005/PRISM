import { motion } from 'framer-motion';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

interface RoundIntroProps {
  roundNumber: number;
  roundName: string;
  icon: ReactNode;
  evaluates: string;
  details: { label: string; value: string }[];
  tips: string[];
  ctaLabel?: string;
  onStart: () => void;
}

export default function RoundIntro({
  roundNumber,
  roundName,
  icon,
  evaluates,
  details,
  tips,
  ctaLabel = 'Start Round',
  onStart,
}: RoundIntroProps) {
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
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        style={{ width: '100%', maxWidth: 680 }}
      >
        {/* Round badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
          <div style={{
            background: 'var(--primary)',
            color: 'white',
            fontSize: 11,
            fontWeight: 900,
            borderRadius: 20,
            padding: '4px 14px',
            letterSpacing: 1,
            textTransform: 'uppercase',
          }}>
            Round {roundNumber} of 4
          </div>
        </div>

        {/* Header card */}
        <div style={{
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '40px',
          boxShadow: 'var(--shadow-xl)',
          marginBottom: 20,
        }}>
          <div style={{
            width: 72,
            height: 72,
            borderRadius: '50%',
            background: 'var(--primary-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 24,
          }}>
            {icon}
          </div>
          <h1 style={{
            fontSize: 34,
            fontWeight: 900,
            color: 'var(--text)',
            margin: '0 0 8px',
            fontFamily: "'Outfit', sans-serif",
          }}>
            {roundName}
          </h1>
          <p style={{ color: 'var(--muted)', fontSize: 15, fontWeight: 500, margin: '0 0 28px', lineHeight: 1.6 }}>
            {evaluates}
          </p>

          {/* Detail pills */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
            {details.map(d => (
              <div key={d.label} style={{
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: '10px 18px',
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--text)',
              }}>
                <span style={{ color: 'var(--muted)', fontWeight: 600 }}>{d.label}: </span>{d.value}
              </div>
            ))}
          </div>
        </div>

        {/* Tips */}
        <div style={{
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '32px 40px',
          boxShadow: 'var(--shadow-lg)',
          marginBottom: 24,
        }}>
          <h3 style={{ fontSize: 16, fontWeight: 900, color: 'var(--text)', margin: '0 0 16px', letterSpacing: 0.5 }}>
            💡 TIPS FOR THIS ROUND
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {tips.map((tip, i) => (
              <div key={i} style={{
                display: 'flex',
                gap: 12,
                alignItems: 'flex-start',
                padding: '10px 14px',
                background: 'var(--surface-2)',
                borderRadius: 10,
                border: '1px solid var(--border)',
              }}>
                <span style={{ color: 'var(--primary)', fontWeight: 900, fontSize: 15, minWidth: 20 }}>{i + 1}.</span>
                <span style={{ fontSize: 14, color: 'var(--text)', fontWeight: 500, lineHeight: 1.5 }}>{tip}</span>
              </div>
            ))}
          </div>
        </div>

        {/* CTA */}
        <motion.button
          onClick={onStart}
          whileHover={{ scale: 1.01, y: -2 }}
          whileTap={{ scale: 0.98 }}
          style={{
            width: '100%',
            padding: '19px',
            background: 'var(--primary)',
            border: 'none',
            borderRadius: 'var(--radius-pill)',
            color: 'white',
            fontSize: 18,
            fontWeight: 800,
            cursor: 'pointer',
            fontFamily: "'Outfit', sans-serif",
            boxShadow: '0 10px 20px rgba(139, 92, 246, 0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          {ctaLabel} <ChevronRight size={20} />
        </motion.button>
      </motion.div>
    </div>
  );
}
