import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Award, ChevronDown, RotateCcw, CheckCircle, Target, Star } from 'lucide-react';
import ScoreCard from './ScoreCard';

// --- Types ---
interface PrismReport {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  recommendations: Array<{
    priority: 'High' | 'Medium' | 'Low';
    area: string;
    action: string;
  }>;
  placement_readiness: string;
}

function normalizeTextList(value: unknown, fallback: string[]): string[] {
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => String(item ?? '').trim())
      .filter(Boolean);
    return cleaned.length ? cleaned : fallback;
  }

  if (typeof value === 'string') {
    const cleaned = value
      .split('.')
      .map((item) => item.trim())
      .filter(Boolean);
    return cleaned.length ? cleaned : fallback;
  }

  return fallback;
}

function normalizeRecommendations(value: unknown): PrismReport['recommendations'] {
  if (!Array.isArray(value)) {
    return [];
  }

  const cleaned = value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const entry = item as { priority?: unknown; area?: unknown; action?: unknown };
      const priority = String(entry.priority ?? 'Medium').trim();
      const safePriority: 'High' | 'Medium' | 'Low' =
        priority === 'High' || priority === 'Low' ? priority : 'Medium';

      const area = String(entry.area ?? '').trim();
      const action = String(entry.action ?? '').trim();
      if (!area || !action) return null;

      return {
        priority: safePriority,
        area,
        action,
      };
    })
    .filter(Boolean) as PrismReport['recommendations'];

  return cleaned;
}

interface AssessmentResultPageProps {
  scores: {
    resume?: any;
    aptitude?: number;
    technical?: number;
    interview?: number;
    resumeText?: string;
  };
  userName: string;
  domain: string;
  sessionId?: string | null;
  onReset: () => void;
}

// --- Helper Components ---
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





function CollapsibleSection({ title, icon, children, defaultOpen = false }: any) {
  const [open, setOpen] = useState<boolean>(defaultOpen ?? false);
  return (
    <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 24, overflow: 'hidden', marginBottom: 20 }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width: '100%', padding: '24px', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: 'var(--color-text)', fontFamily: "var(--font-heading)" }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 18, fontWeight: 900 }}>
          <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</span> {title}
        </span>
        <motion.div animate={{ rotate: open ? 180 : 0 }}>
          <ChevronDown size={24} color="var(--color-text-muted)" />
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

// --- Main Component ---
export default function AssessmentResultPage({ scores, userName, domain, sessionId, onReset }: AssessmentResultPageProps) {
  const [loading, setLoading] = useState(true);
  const [backendResult, setBackendResult] = useState<any | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function fetchResult() {
      if (sessionId && !sessionId.startsWith('local-')) {
        try {
          const res = await import('../api/prism_engine').then(m => m.prismEngine.getResult(sessionId));
          if (isMounted) setBackendResult(res);
        } catch (e) {
          console.error("Failed to fetch engine result:", e);
        }
      }
      if (isMounted) setLoading(false);
    }

    fetchResult();
    return () => {
      isMounted = false;
    };
  }, [sessionId]);

  // Calculate prism score (0-1000)
  // Weights: Resume (25%), Aptitude (20%), Technical (25%), Interview (30%)
  // All scores are on a 0-1000 scale
  const resumeRaw = scores.resume?.scores?.overall_score || 0; // 0-1000 scale
  const aptRaw    = scores.aptitude  || 0;                     // 0-1000 scale
  const techRaw   = scores.technical || 0;                     // 0-1000 scale
  const intRaw    = scores.interview || 0;                     // 0-1000 scale (already normalized)

  // Weighted sum — each component is already 0-1000, weights must sum to 1.0
  const localScore = Math.round(
    (resumeRaw * 0.25) +
    (aptRaw    * 0.20) +
    (techRaw   * 0.25) +
    (intRaw    * 0.30)
  );

  const prism_score = backendResult?.prism_score ?? localScore;

  const getGrade = (s: number) => {
    if (backendResult?.grade) return backendResult.grade;
    if (s >= 850) return { grade: 'A+', label: 'OUTSTANDING', color: '#7c3aed' };
    if (s >= 750) return { grade: 'A', label: 'EXCELLENT', color: '#8b5cf6' };
    if (s >= 650) return { grade: 'B+', label: 'VERY GOOD', color: '#d946ef' };
    if (s >= 550) return { grade: 'B', label: 'GOOD', color: '#db2777' };
    return { grade: 'D', label: 'DEVELOPING', color: '#ec4899' };
  };

  const grade = getGrade(prism_score);

  const fallbackRecommendations: PrismReport['recommendations'] = [
    { area: 'Technical Proficiency', priority: 'High', action: 'Deep-dive into advanced architecture patterns and system design principles.' },
    { area: 'Logic & Reasoning', priority: 'Medium', action: 'Practice complex algorithmic puzzles to improve problem-solving velocity.' },
    { area: 'Communication', priority: 'Low', action: 'Join collaborative open-source projects to refine peer-level communication.' }
  ];

  const backendReport = backendResult?.report;
  const normalizedRecommendations = normalizeRecommendations(backendReport?.recommendations);
  const report: PrismReport = {
    summary:
      String(backendReport?.summary ?? '').trim() ||
      scores.resume?.summary?.verdict ||
      'Assessment completed successfully. The candidate shows potential in their core domain with identified areas for specialized growth.',
    strengths: normalizeTextList(
      backendReport?.strengths,
      normalizeTextList(scores.resume?.summary?.strengths, ['Strong technical foundation', 'Analytical thinking', 'Effective communication'])
    ),
    weaknesses: normalizeTextList(
      backendReport?.weaknesses,
      normalizeTextList(scores.resume?.summary?.critical_gaps, ['Scenario-based application', 'Advanced logic precision'])
    ),
    recommendations: normalizedRecommendations.length
      ? normalizedRecommendations
      : fallbackRecommendations,
    placement_readiness:
      String(backendReport?.placement_readiness ?? '').trim() ||
      (prism_score >= 700 ? 'Highly Ready for Placement' : 'Foundational Readiness in Progress'),
  };

  const showReportDetails = true;

  if (loading) {
    return (
      <div style={{
        minHeight: '80vh', background: 'transparent',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: 32, fontFamily: "'Inter', sans-serif", position: 'relative', overflow: 'hidden'
      }}>
        <FloatingBlob color="#8b5cf6" size={400} top="-100px" left="-100px" delay={0} />
        <FloatingBlob color="#3b82f6" size={300} top="60%" left="80%" delay={1} />

        <motion.div
          animate={{ y: [0, -12, 0], scale: [1, 1.08, 1] }}
          transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
          style={{ position: 'relative', zIndex: 1 }}
        >
          <Award size={100} color="var(--color-primary)" style={{ filter: 'drop-shadow(0 0 20px var(--color-primary-light))' }} />
        </motion.div>
        <div style={{ textAlign: 'center', zIndex: 1 }}>
          <h2 style={{ color: 'var(--color-text)', fontSize: 32, fontWeight: 900, fontFamily: "var(--font-heading)", marginBottom: 12 }}>Preparing Your PRISM Score</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 16, fontWeight: 500 }}>Correlating assessment data and moving to the final score page...</p>
        </div>

        <div style={{ display: 'flex', gap: 12, zIndex: 1 }}>
          {[0, 1, 2, 3].map(i => (
            <motion.div key={i}
              animate={{ opacity: [0.3, 1, 0.3], y: [0, -10, 0] }}
              transition={{ duration: 1.5, repeat: Infinity, delay: i * 0.2 }}
              style={{ width: 12, height: 12, borderRadius: '50%', background: 'var(--color-primary)' }}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh', background: 'transparent',
      padding: '40px 20px 120px', fontFamily: "'Inter', sans-serif",
      position: 'relative', overflowX: 'hidden'
    }}>
      <FloatingBlob color="#8b5cf6" size={500} top="-200px" left="-100px" delay={0} />
      <FloatingBlob color="#ec4899" size={400} top="40%" left="85%" delay={2} />

      <div style={{ maxWidth: 1000, margin: '0 auto', position: 'relative', zIndex: 1 }}>
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            background: 'var(--color-surface)',
            boxShadow: 'var(--shadow-lg)',
            border: '1px solid var(--color-border)',
            borderRadius: 40, padding: '80px 40px', marginBottom: 48, textAlign: 'center',
            position: 'relative', overflow: 'hidden'
          }}
        >
          <div style={{
            position: 'absolute', top: 0, left: 0, width: '100%', height: 4,
            background: `linear-gradient(90deg, transparent, ${grade.color}, transparent)`,
            filter: 'blur(2px)'
          }} />

          <motion.div
            initial={{ letterSpacing: '0px', opacity: 0 }}
            animate={{ letterSpacing: '4px', opacity: 1 }}
            transition={{ duration: 1 }}
            style={{ fontSize: 13, fontWeight: 900, color: 'var(--color-primary)', marginBottom: 40, textTransform: 'uppercase' }}
          >
            Prism Assessment Outcome
          </motion.div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32 }}>
            <ScoreCard score={prism_score} size="lg" />

            <div style={{ textAlign: 'center' }}>
              <motion.h1
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.8 }}
                style={{ fontSize: 56, fontWeight: 950, fontFamily: "var(--font-heading)", margin: '0 0 8px', color: 'var(--color-text)' }}
              >
                <span style={{
                  background: `linear-gradient(135deg, ${grade.color}, var(--color-text))`,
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
                style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-text-secondary)', letterSpacing: '0.5px' }}
              >
                {grade.label}
              </motion.div>
            </div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.2 }}
              style={{ padding: '16px 32px', borderRadius: 24, background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)', fontSize: 16, fontWeight: 600, color: 'var(--color-text)' }}
            >
              Candidate: <span style={{ color: 'var(--color-primary)', fontWeight: 800 }}>{userName}</span> &nbsp;|&nbsp; <span style={{ color: 'var(--color-text-secondary)' }}>{domain} Domain</span>
            </motion.div>
          </div>
        </motion.div>

        {showReportDetails && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 32, padding: '0 10px' }}>
              <h2 style={{ fontSize: 24, fontWeight: 900, color: 'var(--color-text)', margin: 0, fontFamily: "var(--font-heading)" }}>Competency Insights</h2>
              <div style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, var(--color-border), transparent)' }} />
            </div>

            <div style={{ position: 'relative' }}>
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                style={{
                  background: 'linear-gradient(135deg, var(--color-primary-bg), var(--color-sky-bg))',
                  border: '1px solid var(--color-border)',
                  borderRadius: 24, padding: 32, marginBottom: 32,
                  fontSize: 16, color: 'var(--color-text)', lineHeight: 1.8, fontWeight: 400,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                  <Star size={20} color="var(--color-primary)" fill="var(--color-primary)" />
                  <span style={{ fontSize: 18, fontWeight: 900, fontFamily: "var(--font-heading)" }}>Executive Summary</span>
                </div>
                {report.summary}
              </motion.div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>
                <CollapsibleSection title="Key Strengths" icon={<Award size={24} color="#10b981" />} defaultOpen={true}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {report.strengths.map((s, i) => (
                      <div key={i} style={{ padding: '14px 18px', background: 'var(--color-mint-bg)', border: '1px solid var(--color-border)', borderRadius: 16, color: 'var(--color-text-secondary)', fontSize: 14, fontWeight: 600, display: 'flex', gap: 12, alignItems: 'center' }}>
                        <CheckCircle size={18} color="var(--color-success)" /> {s}
                      </div>
                    ))}
                  </div>
                </CollapsibleSection>

                <CollapsibleSection title="Growth Areas" icon={<Target size={24} color="#ef4444" />} defaultOpen={true}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {report.weaknesses.map((w, i) => (
                      <div key={i} style={{ padding: '14px 18px', background: 'var(--color-coral-bg)', border: '1px solid var(--color-border)', borderRadius: 16, color: 'var(--color-text-secondary)', fontSize: 14, fontWeight: 600, display: 'flex', gap: 12, alignItems: 'center' }}>
                        <Target size={18} color="var(--color-danger)" /> {w}
                      </div>
                    ))}
                  </div>
                </CollapsibleSection>
              </div>

              <CollapsibleSection title="Strategic Recommendations" icon={<Star size={24} color="#f59e0b" />} defaultOpen={false}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
                  {report.recommendations.map((r, i) => (
                    <div key={i} style={{
                      background: 'var(--color-surface)', border: '1px solid var(--color-border)',
                      borderRadius: 20, padding: 24,
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                        <div style={{ fontSize: 14, fontWeight: 900, color: 'var(--color-primary)', textTransform: 'uppercase', letterSpacing: 1 }}>{r.area}</div>
                        <span style={{
                          fontSize: 10, fontWeight: 800, padding: '4px 10px', borderRadius: 100,
                          background: r.priority === 'High' ? 'var(--color-coral-bg)' : r.priority === 'Medium' ? 'var(--color-peach-bg)' : 'var(--color-mint-bg)',
                          color: r.priority === 'High' ? 'var(--color-danger)' : r.priority === 'Medium' ? 'var(--color-warn)' : 'var(--color-success)',
                          border: '1px solid currentColor'
                        }}>{r.priority} PRIORITY</span>
                      </div>
                      <div style={{ fontSize: 14, color: 'var(--color-text-secondary)', lineHeight: 1.6, fontWeight: 500 }}>{r.action}</div>
                    </div>
                  ))}
                </div>
              </CollapsibleSection>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  background: 'linear-gradient(90deg, var(--color-mint-bg), transparent)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 24, padding: 32, marginTop: 32,
                  display: 'flex', alignItems: 'center', gap: 24
                }}
              >
                <div style={{
                  width: 64, height: 64, borderRadius: 20, background: 'var(--color-surface)', border: '1px solid var(--color-border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                }}>
                  <Star size={32} color="var(--color-success)" />
                </div>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: 'var(--color-success)', marginBottom: 4 }}>Placement Readiness</div>
                  <div style={{ fontSize: 15, color: 'var(--color-text)', fontWeight: 600, lineHeight: 1.6 }}>{report.placement_readiness}</div>
                </div>
              </motion.div>
            </div>
          </div>
        )}

        <motion.div
          style={{ textAlign: 'center', marginTop: 80 }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 2 }}
        >
          <button
            onClick={onReset}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 12,
              padding: '20px 48px', background: 'var(--color-primary)',
              border: 'none', borderRadius: 100,
              color: 'white', fontSize: 18, fontWeight: 900, cursor: 'pointer',
              fontFamily: "'Outfit', sans-serif",
              boxShadow: '0 20px 40px rgba(139, 92, 246, 0.3)',
              transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          >
            <RotateCcw size={20} /> Restart Assessment Flow
          </button>
        </motion.div>
      </div>
    </div>
  );
}
