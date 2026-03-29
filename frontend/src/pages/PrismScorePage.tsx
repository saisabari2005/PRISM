import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Award, ChevronDown, RotateCcw, FileText, Brain, Mic, Cpu, CheckCircle, Shield, Target, Star } from 'lucide-react';
import { api } from '../api/api';
import { useSession } from '../context/SessionContext';
import type { PrismScoreResult } from '../api/api';

// ── Components ───────────────────────────────────────────────────────────────

function FloatingBlob({ color, size, top, left, delay }: any) {
  return (
    <motion.div
      animate={{
        y: [0, 30, 0],
        x: [0, 20, 0],
        rotate: [0, 45, 0],
      }}
      transition={{
        duration: 10 + Math.random() * 5,
        repeat: Infinity,
        delay,
        ease: "easeInOut"
      }}
      style={{
        position: 'absolute',
        top, left,
        width: size, height: size,
        background: `radial-gradient(circle, ${color}33 0%, transparent 70%)`,
        borderRadius: '50%',
        zIndex: 0,
        pointerEvents: 'none',
        filter: 'blur(40px)',
      }}
    />
  );
}

function AnimatedScore({ target, color }: { target: number; color: string }) {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    const step = Math.max(target / 60, 1);
    let val = 0;
    const interval = setInterval(() => {
      val += step;
      if (val >= target) { setCurrent(target); clearInterval(interval); }
      else setCurrent(Math.floor(val));
    }, 16);
    return () => clearInterval(interval);
  }, [target]);

  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (current / 1000) * circumference;

  return (
    <div style={{ position: 'relative', width: 200, height: 200 }}>
      {/* Outer Glow Ring */}
      <svg width="200" height="200" style={{ transform: 'rotate(-90deg)', filter: `drop-shadow(0 0 15px ${color}66)` }}>
        <circle cx="100" cy="100" r={radius} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="12" />
        <motion.circle 
          cx="100" cy="100" r={radius} fill="none" stroke={color} strokeWidth="12"
          strokeDasharray={circumference} 
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1, ease: "easeOut" }}
          strokeLinecap="round" 
        />
      </svg>
      {/* Inner Score Display */}
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
      }}>
        <motion.div 
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.5, type: "spring", stiffness: 100 }}
          style={{ fontSize: 48, fontWeight: 900, color: 'var(--text)', fontFamily: "'Outfit', sans-serif", lineHeight: 1 }}
        >
          {current}
        </motion.div>
        <div style={{ fontSize: 14, color: 'var(--muted)', fontWeight: 700, marginTop: 4, letterSpacing: 1 }}>SCORE</div>
      </div>
    </div>
  );
}

function StageCard({ title, score, color, icon }: any) {
  return (
    <motion.div
      whileHover={{ y: -5, scale: 1.02 }}
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 24,
        padding: '24px 20px',
        textAlign: 'center',
        position: 'relative',
        overflow: 'hidden',
        boxShadow: 'var(--shadow)',
        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
      }}
    >
      <div style={{ 
        position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', 
        background: `radial-gradient(circle at top right, ${color}11, transparent 70%)`,
        zIndex: 0
      }} />
      <div style={{ position: 'relative', zIndex: 1 }}>
        <div style={{ 
          width: 44, height: 44, borderRadius: 12, background: `${color}15`, 
          display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px',
          border: `1px solid ${color}33`
        }}>
          {icon}
        </div>
        <div style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 700, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>{title}</div>
        <div style={{ fontSize: 32, fontWeight: 900, color, fontFamily: "'Outfit', sans-serif" }}>{score.toFixed(0)}</div>
      </div>
    </motion.div>
  );
}

function CollapsibleSection({ title, icon, children, defaultOpen = false }: any) {
  const [open, setOpen] = useState<boolean>(defaultOpen ?? false);
  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 24, overflow: 'hidden', marginBottom: 20, boxShadow: 'var(--shadow)' }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width: '100%', padding: '24px', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: 'var(--text)', fontFamily: "'Outfit', sans-serif" }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 18, fontWeight: 900 }}>
          <span style={{ fontSize: 24 }}>{icon}</span> {title}
        </span>
        <motion.div animate={{ rotate: open ? 180 : 0 }}>
          <ChevronDown size={24} color="var(--muted)" />
        </motion.div>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }} 
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            style={{ padding: '0 24px 24px' }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function PrismScorePage() {
  const { sessionId, studentName, domain, setPrismResult, reset } = useSession();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PrismScoreResult | null>(null);

  useEffect(() => {
    calculateScore();
  }, []);

  const calculateScore = async () => {
    if (!sessionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.calculateScore(sessionId);
      setResult(res);
      setPrismResult(res);
    } catch (e: any) {
      setError(e.message || 'Failed to calculate Prism Score.');
    } finally {
      setTimeout(() => setLoading(false), 2000); // Artificial delay for premium feel
    }
  };

  if (loading || !result) return (
    <div style={{
      minHeight: '100vh', background: 'var(--bg)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: 32, fontFamily: "'Inter', sans-serif", position: 'relative', overflow: 'hidden'
    }}>
      <FloatingBlob color="#8b5cf6" size={400} top="-100px" left="-100px" delay={0} />
      <FloatingBlob color="#3b82f6" size={300} top="60%" left="80%" delay={1} />
      
      <motion.div
        animate={{ rotate: [0, 360], scale: [1, 1.1, 1] }}
        transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
        style={{ position: 'relative', zIndex: 1 }}
      >
        <Award size={100} color="var(--primary)" style={{ filter: 'drop-shadow(0 0 20px rgba(139, 92, 246, 0.4))' }} />
      </motion.div>
      <div style={{ textAlign: 'center', zIndex: 1 }}>
        <h2 style={{ color: 'var(--text)', fontSize: 32, fontWeight: 900, fontFamily: "'Outfit', sans-serif", marginBottom: 12 }}>Unlocking Your Prism Report</h2>
        <p style={{ color: 'var(--muted)', fontSize: 16, fontWeight: 500 }}>Correlating assessment data into a finalized score profile...</p>
      </div>
      
      <div style={{ display: 'flex', gap: 12, zIndex: 1 }}>
        {[0, 1, 2, 3].map(i => (
          <motion.div key={i}
            animate={{ opacity: [0.3, 1, 0.3], y: [0, -10, 0] }}
            transition={{ duration: 1.5, repeat: Infinity, delay: i * 0.2 }}
            style={{ width: 12, height: 12, borderRadius: '50%', background: 'var(--primary)' }}
          />
        ))}
      </div>
    </div>
  );

  if (error) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ maxWidth: 540, textAlign: 'center', padding: 48, background: 'var(--surface)', borderRadius: 32, border: '1px solid var(--border)', boxShadow: 'var(--shadow-xl)' }}>
        <Shield size={64} color="var(--danger)" style={{ marginBottom: 24 }} />
        <h2 style={{ color: 'var(--text)', fontSize: 24, fontWeight: 900, marginBottom: 16, fontFamily: "'Outfit', sans-serif" }}>Analysis Interrupted</h2>
        <p style={{ color: 'var(--muted)', fontSize: 16, marginBottom: 32 }}>{error}</p>
        <button onClick={calculateScore} style={{ padding: '16px 40px', background: 'var(--primary)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontSize: 16, fontWeight: 800, cursor: 'pointer', boxShadow: '0 10px 20px rgba(139, 92, 246, 0.2)' }}>
          Restart Calculation
        </button>
      </div>
    </div>
  );

  const { prism_score, grade, score_breakdown, report } = result;

  return (
    <div style={{
      minHeight: '100vh', background: 'var(--bg)',
      padding: '80px 20px 120px', fontFamily: "'Inter', sans-serif",
      position: 'relative', overflow: 'hidden'
    }}>
      {/* Background Orbs */}
      <FloatingBlob color="#8b5cf6" size={500} top="-200px" left="-100px" delay={0} />
      <FloatingBlob color="#ec4899" size={400} top="40%" left="85%" delay={2} />
      <FloatingBlob color="#3b82f6" size={350} top="80%" left="10%" delay={4} />

      <div style={{ maxWidth: 1000, margin: '0 auto', position: 'relative', zIndex: 1 }}>

        {/* Premium Hero Section */}
        <motion.div 
          initial={{ opacity: 0, y: 30 }} 
          animate={{ opacity: 1, y: 0 }}
          style={{
            background: 'rgba(255, 255, 255, 0.03)',
            backdropFilter: 'blur(16px)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: 40, padding: '80px 40px', marginBottom: 48, textAlign: 'center',
            boxShadow: '0 40px 100px -20px rgba(0,0,0,0.5)', 
            position: 'relative', overflow: 'hidden'
          }}
        >
          {/* Animated Gradient Accent */}
          <div style={{ 
            position: 'absolute', top: 0, left: 0, width: '100%', height: 4, 
            background: `linear-gradient(90deg, transparent, ${grade.color}, transparent)`,
            filter: 'blur(2px)'
          }} />
          
          <motion.div
            initial={{ letterSpacing: '0px', opacity: 0 }}
            animate={{ letterSpacing: '4px', opacity: 1 }}
            transition={{ duration: 1 }}
            style={{ fontSize: 13, fontWeight: 900, color: 'var(--primary)', marginBottom: 40, textTransform: 'uppercase' }}
          >
            Prism Assessment Outcome
          </motion.div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32 }}>
            <AnimatedScore target={prism_score} color={grade.color} />
            
            <div style={{ textAlign: 'center' }}>
              <motion.h1 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.8 }}
                style={{ fontSize: 56, fontWeight: 950, fontFamily: "'Outfit', sans-serif", margin: '0 0 8px', color: 'var(--text)' }}
              >
                <span style={{ 
                  background: `linear-gradient(135deg, ${grade.color}, #fff)`,
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter: `drop-shadow(0 0 10px ${grade.color}44)`
                }}>
                  {grade.grade}
                </span>
              </motion.h1>
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 1 }}
                style={{ fontSize: 22, fontWeight: 700, color: 'var(--muted)', letterSpacing: '0.5px' }}
              >
                {grade.label}
              </motion.div>
            </div>

            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.2 }}
              style={{ padding: '16px 32px', borderRadius: 24, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', fontSize: 16, fontWeight: 600, color: 'var(--text)' }}
            >
              Candidate: <span style={{ color: 'var(--primary)', fontWeight: 800 }}>{studentName}</span> &nbsp;|&nbsp; <span style={{ color: 'var(--muted)' }}>{domain} Domain</span>
            </motion.div>
          </div>

          <AnimatePresence>
            {result.integrity_label && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }} 
                animate={{ opacity: 1, scale: 1 }} 
                transition={{ delay: 1.5 }}
                style={{ 
                  position: 'absolute', top: 40, right: 40,
                  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px', 
                  borderRadius: 100, background: 'rgba(255,255,255,0.03)', 
                  border: `1px solid ${result.integrity_label.color}33`,
                  cursor: 'help'
                }}
                title="Integrity Confidence based on proctoring analysis"
              >
                <span style={{ fontSize: 20 }}>{result.integrity_label.icon}</span>
                <span style={{ fontSize: 12, fontWeight: 900, color: result.integrity_label.color, textTransform: 'uppercase' }}>
                  {result.integrity_label.label} Integrity · {result.integrity_score}%
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Section Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 32, padding: '0 10px' }}>
          <h2 style={{ fontSize: 24, fontWeight: 900, color: 'var(--text)', margin: 0, fontFamily: "'Outfit', sans-serif" }}>Performance Breakdown</h2>
          <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--border), transparent)' }} />
        </div>

        {/* Stage Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 20, marginBottom: 64 }}>
          <StageCard title="Resume Analysis" score={score_breakdown.resume.score} color="#3b82f6" icon={<FileText size={22} color="#3b82f6" />} />
          <StageCard title="Aptitude Test" score={score_breakdown.aptitude.score} color="#8b5cf6" icon={<Brain size={22} color="#8b5cf6" />} />
          <StageCard title="Technical MCQ" score={score_breakdown.technical.score} color="#06b6d4" icon={<Cpu size={22} color="#06b6d4" />} />
          <StageCard title="AI Interview" score={score_breakdown.interview.score} color="#ec4899" icon={<Mic size={22} color="#ec4899" />} />
        </div>

        {/* Report Overview */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 32, padding: '0 10px' }}>
          <h2 style={{ fontSize: 24, fontWeight: 900, color: 'var(--text)', margin: 0, fontFamily: "'Outfit', sans-serif" }}>Competency Insights</h2>
          <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--border), transparent)' }} />
        </div>

        {/* AI Report Sections */}
        {report && (
          <div style={{ position: 'relative' }}>
            {report.summary && (
              <motion.div 
                initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                style={{
                  background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.1), rgba(59, 130, 246, 0.1))',
                  border: '1px solid rgba(139, 92, 246, 0.2)',
                  borderRadius: 24, padding: 32, marginBottom: 32,
                  fontSize: 16, color: 'var(--text)', lineHeight: 1.8, fontWeight: 500,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                  <Star size={20} color="var(--primary)" fill="var(--primary)" />
                  <span style={{ fontSize: 18, fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>Executive Summary</span>
                </div>
                {report.summary}
              </motion.div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>
              <CollapsibleSection title="Key Strengths" icon="🌟" defaultOpen={true}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {report.strengths?.map((s, i) => (
                    <div key={i} style={{ padding: '14px 18px', background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.1)', borderRadius: 16, color: 'var(--text)', fontSize: 14, fontWeight: 600, display: 'flex', gap: 12, alignItems: 'center' }}>
                      <CheckCircle size={18} color="#10b981" /> {s}
                    </div>
                  ))}
                </div>
              </CollapsibleSection>

              <CollapsibleSection title="Growth Areas" icon="🚀" defaultOpen={true}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {report.weaknesses?.map((w, i) => (
                    <div key={i} style={{ padding: '14px 18px', background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.1)', borderRadius: 16, color: 'var(--text)', fontSize: 14, fontWeight: 600, display: 'flex', gap: 12, alignItems: 'center' }}>
                      <Target size={18} color="#ef4444" /> {w}
                    </div>
                  ))}
                </div>
              </CollapsibleSection>
            </div>

            <CollapsibleSection title="Strategic Recommendations" icon="🎯" defaultOpen={false}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
                {report.recommendations?.map((r, i) => (
                  <div key={i} style={{
                    background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)',
                    borderRadius: 20, padding: 24,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                      <div style={{ fontSize: 14, fontWeight: 900, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: 1 }}>{r.area}</div>
                      <span style={{
                        fontSize: 10, fontWeight: 800, padding: '4px 10px', borderRadius: 100,
                        background: r.priority === 'High' ? 'rgba(239,68,68,0.1)' : r.priority === 'Medium' ? 'rgba(245,158,11,0.1)' : 'rgba(16,185,129,0.1)',
                        color: r.priority === 'High' ? '#ef4444' : r.priority === 'Medium' ? '#f59e0b' : '#10b981',
                        border: '1px solid currentColor'
                      }}>{r.priority} PRIORITY</span>
                    </div>
                    <div style={{ fontSize: 14, color: 'var(--text)', lineHeight: 1.6, fontWeight: 500 }}>{r.action}</div>
                  </div>
                ))}
              </div>
            </CollapsibleSection>

            {report.placement_readiness && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  background: 'linear-gradient(90deg, rgba(16, 185, 129, 0.1), transparent)',
                  border: '1px solid rgba(16, 185, 129, 0.2)',
                  borderRadius: 24, padding: 32, marginTop: 32,
                  display: 'flex', alignItems: 'center', gap: 24
                }}
              >
                <div style={{ 
                  width: 64, height: 64, borderRadius: 20, background: 'rgba(16, 185, 129, 0.2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                }}>
                  <Award size={32} color="#10b981" />
                </div>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: '#10b981', marginBottom: 4 }}>Placement Readiness Score</div>
                  <div style={{ fontSize: 15, color: 'var(--text)', fontWeight: 600, lineHeight: 1.6 }}>{report.placement_readiness}</div>
                </div>
              </motion.div>
            )}
          </div>
        )}

        <motion.div 
          style={{ textAlign: 'center', marginTop: 80 }} 
          initial={{ opacity: 0 }} 
          animate={{ opacity: 1 }} 
          transition={{ delay: 2 }}
        >
          <button
            onClick={reset}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 12,
              padding: '20px 48px', background: 'var(--primary)',
              border: 'none', borderRadius: 100,
              color: 'white', fontSize: 18, fontWeight: 900, cursor: 'pointer',
              fontFamily: "'Outfit', sans-serif", 
              boxShadow: '0 20px 40px rgba(139, 92, 246, 0.3)',
              transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
            onMouseOver={e => {
              e.currentTarget.style.transform = 'translateY(-4px)';
              e.currentTarget.style.boxShadow = '0 30px 50px rgba(139, 92, 246, 0.4)';
            }}
            onMouseOut={e => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 20px 40px rgba(139, 92, 246, 0.3)';
            }}
          >
            <RotateCcw size={20} /> Restart Assessment Flow
          </button>
        </motion.div>
      </div>
    </div>
  );
}

