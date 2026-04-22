import { motion } from 'framer-motion';
import { ChevronRight, Lightbulb } from 'lucide-react';
import React from 'react';

interface RoundIntroProps {
  roundNumber: number;
  totalRounds: number;
  roundName: string;
  icon: React.ReactNode;
  evaluates: string;
  details: { label: string; value: string }[];
  tips: string[];
  ctaLabel?: string;
  onStart: () => void;
}

export default function RoundIntro({
  roundNumber,
  totalRounds,
  roundName,
  icon,
  evaluates,
  details,
  tips,
  ctaLabel = 'Proceed to Assessment',
  onStart,
}: RoundIntroProps) {
  return (
    <div className="round-intro-container" style={{
      minHeight: '600px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '40px 20px',
      animation: 'fadeIn 0.5s ease-out'
    }}>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        style={{ width: '100%', maxWidth: 720 }}
      >
        {/* Round Badge */}
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 24 }}>
          <div style={{
            background: 'var(--color-primary)',
            color: 'white',
            fontSize: '11px',
            fontWeight: 800,
            borderRadius: '20px',
            padding: '6px 16px',
            letterSpacing: '1.2px',
            textTransform: 'uppercase',
            boxShadow: '0 4px 12px rgba(var(--color-primary-rgb), 0.2)'
          }}>
            Round {roundNumber} of {totalRounds}
          </div>
        </div>

        {/* Main Content Card */}
        <div className="service-card-static" style={{ 
          padding: '48px', 
          marginBottom: '24px', 
          textAlign: 'center',
          position: 'relative',
          overflow: 'hidden'
        }}>
          {/* Subtle background glow */}
          <div style={{ 
            position: 'absolute', 
            top: '-50px', 
            right: '-50px', 
            width: '200px', 
            height: '200px', 
            background: 'var(--color-primary)', 
            filter: 'blur(100px)', 
            opacity: 0.05, 
            borderRadius: '50%' 
          }} />

          <div style={{
            width: 80,
            height: 80,
            borderRadius: '24px',
            background: 'var(--color-primary-bg)',
            color: 'var(--color-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 24px',
            border: '1px solid var(--color-primary-lighter)'
          }}>
            {icon}
          </div>

          <h1 style={{
            fontSize: '36px',
            fontWeight: 800,
            color: 'var(--color-text)',
            margin: '0 0 12px',
            fontFamily: 'var(--font-heading)',
            letterSpacing: '-0.5px'
          }}>
            {roundName}
          </h1>

          <p style={{ 
            color: 'var(--color-text-secondary)', 
            fontSize: '16px', 
            fontWeight: 500, 
            margin: '0 auto 32px', 
            lineHeight: 1.6,
            maxWidth: '540px'
          }}>
            {evaluates}
          </p>

          {/* Feature Pills */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 8 }}>
            {details.map(d => (
              <div key={d.label} style={{
                background: 'var(--color-surface-alt)',
                border: '1px solid var(--color-border)',
                borderRadius: '14px',
                padding: '12px 20px',
                fontSize: '14px',
                fontWeight: 700,
                color: 'var(--color-text)'
              }}>
                <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>{d.label}: </span>
                {d.value}
              </div>
            ))}
          </div>
        </div>

        {/* Tips Section */}
        <div className="service-card-static" style={{ 
          padding: '32px 40px', 
          marginBottom: '32px',
          background: 'rgba(var(--color-primary-rgb), 0.02)',
          borderStyle: 'dashed'
        }}>
          <h3 style={{ 
            fontSize: '15px', 
            fontWeight: 800, 
            color: 'var(--color-primary)', 
            margin: '0 0 20px', 
            letterSpacing: '0.8px',
            textTransform: 'uppercase',
            display: 'flex',
            alignItems: 'center',
            gap: 10
          }}>
            <span style={{ fontSize: '20px', display: 'flex', alignItems: 'center' }}><Lightbulb size={20} /></span> Strategic Tips
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {tips.map((tip, i) => (
              <div key={i} style={{
                display: 'flex',
                gap: 16,
                alignItems: 'flex-start',
                padding: '12px 18px',
                background: 'var(--color-surface)',
                borderRadius: '16px',
                border: '1px solid var(--color-border-light)',
                boxShadow: 'var(--shadow-xs)'
              }}>
                <div style={{ 
                  color: 'var(--color-primary)', 
                  fontWeight: 900, 
                  fontSize: '14px', 
                  minWidth: '24px',
                  height: '24px',
                  background: 'var(--color-primary-bg)',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}>{i + 1}</div>
                <span style={{ fontSize: '14.5px', color: 'var(--color-text-secondary)', fontWeight: 500, lineHeight: 1.5 }}>{tip}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Action Button */}
        <motion.button
          onClick={onStart}
          whileHover={{ scale: 1.02, y: -2 }}
          whileTap={{ scale: 0.98 }}
          className="btn-primary-premium"
          style={{
            width: '100%',
            height: '64px',
            fontSize: '18px',
            fontWeight: 800,
            borderRadius: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            boxShadow: '0 12px 30px rgba(var(--color-primary-rgb), 0.25)',
            border: 'none',
            cursor: 'pointer'
          }}
        >
          {ctaLabel} <ChevronRight size={22} />
        </motion.button>
      </motion.div>

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}
