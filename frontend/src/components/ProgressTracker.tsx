import { motion } from 'framer-motion';
import { FileText, Brain, Mic, Award, RotateCcw, CheckCircle2, Cpu } from 'lucide-react';
import { useSession, type Stage } from '../context/SessionContext';

interface Step {
  id: Stage;
  label: string;
  icon: React.ReactNode;
  // stages that map to this step
  aliases: Stage[];
}

const STEPS: Step[] = [
  { id: 'resume',    label: 'Resume',      icon: <FileText size={18} />, aliases: ['resume'] },
  { id: 'aptitude',  label: 'Aptitude',    icon: <Brain size={18} />,    aliases: ['aptitude_intro', 'aptitude'] },
  { id: 'technical', label: 'Technical',   icon: <Cpu size={18} />,      aliases: ['technical_intro', 'technical'] },
  { id: 'interview', label: 'Interview',   icon: <Mic size={18} />,      aliases: ['interview_intro', 'interview'] },
  { id: 'score',     label: 'Prism Score', icon: <Award size={18} />,    aliases: ['score'] },
];

// Ordered list for progress calculation (intro pages count as their respective stage)
const STAGE_ORDER: Stage[] = ['start', 'resume', 'aptitude_intro', 'aptitude', 'technical_intro', 'technical', 'interview_intro', 'interview', 'score'];

interface Props {
  currentStage: Stage;
}

export default function ProgressTracker({ currentStage }: Props) {
  const { reset } = useSession();

  // Map intro stages to their main stage for comparison
  const currentIdx = STAGE_ORDER.indexOf(currentStage);

  return (
    <div style={{
      background: 'rgba(255, 255, 255, 0.85)',
      borderBottom: '1px solid var(--border)',
      padding: '16px 32px',
      backdropFilter: 'blur(20px)',
      position: 'sticky',
      top: 0,
      zIndex: 100,
      boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)',
    }}>
      <div style={{
        maxWidth: 800,
        margin: '0 auto',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        {STEPS.map((step, i) => {
          // A step is active if the current stage is the main stage or any alias
          const isActive = step.aliases.includes(currentStage);
          // A step is complete if ALL alias stages come before the current stage in STAGE_ORDER
          const maxAliasIdx = Math.max(...step.aliases.map(a => STAGE_ORDER.indexOf(a)));
          const isCompleted = currentIdx > maxAliasIdx && !isActive;

          return (
            <div key={step.id} style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, flex: 1 }}>
                <motion.div
                  animate={{
                    scale: isActive ? 1.1 : 1,
                    backgroundColor: isCompleted ? 'var(--success)' : isActive ? 'var(--primary)' : 'var(--surface-2)',
                    borderColor: isCompleted ? 'var(--success)' : isActive ? 'var(--primary)' : 'var(--border)',
                  }}
                  transition={{ duration: 0.3 }}
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: '50%',
                    border: '2px solid',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isCompleted || isActive ? 'white' : 'var(--muted)',
                  }}
                >
                  {isCompleted ? <CheckCircle2 size={24} /> : step.icon}
                </motion.div>
                <span style={{
                  fontSize: 13,
                  fontWeight: isActive ? 700 : 500,
                  color: isCompleted ? 'var(--success)' : isActive ? 'var(--primary)' : 'var(--muted)',
                }}>
                  {step.label}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div style={{
                  height: 2,
                  flex: 1,
                  maxWidth: 60,
                  borderRadius: 2,
                  background: isCompleted ? 'var(--success)' : 'var(--border)',
                  transition: 'background 0.3s',
                }} />
              )}
            </div>
          );
        })}

        {/* Start over button */}
        <div style={{ marginLeft: 32, borderLeft: '1px solid var(--border)', paddingLeft: 24 }}>
          <button
            onClick={() => { if (window.confirm('This will end your current session. Start a new assessment?')) reset(); }}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: 'rgba(251, 113, 133, 0.05)',
              border: '1px solid rgba(251, 113, 133, 0.2)',
              borderRadius: 10, padding: '8px 14px',
              color: 'var(--danger)', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', transition: 'all 0.2s',
            }}
            onMouseOver={e => (e.currentTarget.style.background = 'rgba(251, 113, 133, 0.1)')}
            onMouseOut={e => (e.currentTarget.style.background = 'rgba(251, 113, 133, 0.05)')}
          >
            <RotateCcw size={14} /> Start Over
          </button>
        </div>
      </div>
    </div>
  );
}
