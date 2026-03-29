import { SessionProvider, useSession } from './context/SessionContext';
import ProgressTracker from './components/ProgressTracker';
import WelcomePage from './pages/WelcomePage';
import StartPage from './pages/StartPage';
import ResumeStage from './pages/ResumeStage';
import AptitudeStage from './pages/AptitudeStage';
import InterviewStage from './pages/InterviewStage';
import TechnicalStage from './pages/TechnicalStage';
import PrismScorePage from './pages/PrismScorePage';
import ProctorDashboard from './pages/ProctorDashboard';
import RoundIntro from './components/RoundIntro';
import { Brain, Mic, Cpu } from 'lucide-react';

// ── Round Intro wrappers ─────────────────────────────────────────────────────
function AptitudeIntroPage() {
  const { setStage } = useSession();
  return (
    <RoundIntro
      roundNumber={2}
      roundName="Aptitude Assessment"
      icon={<Brain size={32} color="var(--primary)" />}
      evaluates="Tests your core cognitive ability across Quantitative, Logical Reasoning, and Verbal Ability — simulating real placement examination standards."
      details={[
        { label: 'Questions', value: '20 MCQs' },
        { label: 'Time per Q', value: '60 seconds' },
        { label: 'Total time', value: '20 minutes' },
        { label: 'Difficulty', value: 'Elite / Tricky' },
      ]}
      tips={[
        'Read each question carefully — options are deliberately tricky.',
        'Do not switch tabs or exit fullscreen; each violation is logged.',
        'The test will auto-submit when time runs out — answer what you can.',
        'Copy-paste and keyboard shortcuts (F12, Ctrl+C) are disabled.',
        'Two violations result in immediate termination with a score of 0.',
      ]}
      ctaLabel="Start Aptitude Test"
      onStart={() => setStage('aptitude')}
    />
  );
}

function TechnicalIntroPage() {
  const { domain, setStage } = useSession();
  return (
    <RoundIntro
      roundNumber={3}
      roundName="Technical Assessment"
      icon={<Cpu size={32} color="var(--primary)" />}
      evaluates={`${domain || 'Domain-specific'} technical questions tailored to your field. Testing core concepts, application, and real-world scenarios.`}
      details={[
        { label: 'Questions', value: '20 domain MCQs' },
        { label: 'Domain', value: domain || 'Technical' },
        { label: 'Estim. Time', value: '~15 minutes' },
        { label: 'Level', value: 'Fresher / Adaptive' },
      ]}
      tips={[
        'Questions are generated based on your resume and selected domain.',
        'Distribution: Core Concepts (6), Application (8), Best Practices (4), Scenario (2).',
        'Strict proctoring is enabled — any tab switch will be logged.',
        'Difficulty levels: Easy (4), Medium (10), Hard (6).',
        'Your responses are evaluated by AI to determine your technical score.',
      ]}
      ctaLabel="Start Technical Round"
      onStart={() => setStage('technical')}
    />
  );
}

function InterviewIntroPage() {
  const { setStage } = useSession();
  return (
    <RoundIntro
      roundNumber={4}
      roundName="AI Behavioral Interview"
      icon={<Mic size={32} color="var(--primary)" />}
      evaluates="An AI-conducted live voice interview exploring your domain knowledge, problem-solving approach, and behavioral competencies using the STAR framework."
      details={[
        { label: 'Duration', value: '~10 minutes' },
        { label: 'Questions', value: '5–8 adaptive' },
        { label: 'Proctoring', value: 'Camera always on' },
      ]}
      tips={[
        'Speak clearly at a natural pace — the AI transcribes in real time.',
        'Structure answers with STAR: Situation → Task → Action → Result.',
        'Find a quiet space; background noise reduces transcription accuracy.',
        'Think out loud — your reasoning matters as much as the final answer.',
        'Take 2–3 seconds to gather your thoughts; the agent waits patiently.',
      ]}
      ctaLabel="Start AI Interview"
      onStart={() => setStage('interview')}
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function AppContent() {
  const { stage } = useSession();

  const renderStage = () => {
    switch (stage) {
      case 'welcome':          return <WelcomePage />;
      case 'start':            return <StartPage />;
      case 'resume':           return <ResumeStage />;
      case 'aptitude_intro':   return <AptitudeIntroPage />;
      case 'aptitude':         return <AptitudeStage />;
      case 'technical_intro':  return <TechnicalIntroPage />;
      case 'technical':        return <TechnicalStage />;
      case 'interview_intro':  return <InterviewIntroPage />;
      case 'interview':        return <InterviewStage />;
      case 'score':            return <PrismScorePage />;
      default:                 return <WelcomePage />;
    }
  };

  const isProctor = window.location.pathname === '/proctor';
  if (isProctor) return <ProctorDashboard />;

  // Don't show the progress tracker on the welcome/register screens
  const showTracker = !['welcome', 'start'].includes(stage);

  return (
    <div style={{ minHeight: '100vh', fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif" }}>
      {showTracker && <ProgressTracker currentStage={stage} />}
      {renderStage()}
    </div>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <AppContent />
    </SessionProvider>
  );
}
