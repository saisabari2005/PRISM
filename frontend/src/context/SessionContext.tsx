import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { ResumeResult, PrismScoreResult } from '../api/api';

export type Stage =
  | 'welcome'       // PRISM intro page
  | 'start'         // registration / domain selection
  | 'resume'
  | 'aptitude_intro' // round intro before aptitude
  | 'aptitude'
  | 'technical_intro' // NEW: round intro before technical
  | 'technical'       // NEW: technical assessment
  | 'interview_intro' // round intro before interview
  | 'interview'
  | 'score';

const STORAGE_KEY = 'prism_session';

export interface SessionState {
  sessionId: string | null;
  studentName: string;
  domain: string;
  stage: Stage;
  resumeResult: ResumeResult | null;
  aptitudeScore: number | null;
  aptitudeCompleted: boolean;
  technicalScore: number | null; // NEW
  technicalCompleted: boolean; // NEW
  interviewScore: number | null;
  prismResult: PrismScoreResult | null;
}

interface SessionContextValue extends SessionState {
  setSessionId: (id: string) => void;
  setStudentName: (n: string) => void;
  setDomain: (d: string) => void;
  setStage: (s: Stage) => void;
  setResumeResult: (r: ResumeResult) => void;
  setAptitudeScore: (s: number) => void;
  setAptitudeCompleted: () => void;
  setTechnicalScore: (s: number) => void;   // NEW
  setTechnicalCompleted: () => void;     // NEW
  setInterviewScore: (s: number) => void;
  setPrismResult: (r: PrismScoreResult) => void;
  reset: () => void;
}

const initialState: SessionState = {
  sessionId: null,
  studentName: '',
  domain: '',
  stage: 'welcome',
  resumeResult: null,
  aptitudeScore: null,
  aptitudeCompleted: false,
  technicalScore: null,   // NEW
  technicalCompleted: false, // NEW
  interviewScore: null,
  prismResult: null,
};

function loadFromStorage(): Partial<SessionState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      sessionId:        parsed.sessionId        ?? null,
      studentName:      parsed.studentName       ?? '',
      domain:           parsed.domain            ?? '',
      stage:            (parsed.stage as Stage)  ?? 'welcome',
      aptitudeCompleted: parsed.aptitudeCompleted ?? false,
      technicalCompleted: parsed.technicalCompleted ?? false,
      aptitudeScore:    parsed.aptitudeScore     ?? null,
      technicalScore:   parsed.technicalScore    ?? null,
      interviewScore:   parsed.interviewScore    ?? null,
    };
  } catch {
    return {};
  }
}

function saveToStorage(state: SessionState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      sessionId:        state.sessionId,
      studentName:      state.studentName,
      domain:           state.domain,
      stage:            state.stage,
      aptitudeCompleted: state.aptitudeCompleted,
      technicalCompleted: state.technicalCompleted,
      aptitudeScore:    state.aptitudeScore,
      technicalScore:   state.technicalScore,
      interviewScore:   state.interviewScore,
    }));
  } catch { /* ignore storage quota errors */ }
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>(() => ({
    ...initialState,
    ...loadFromStorage(),
  }));

  useEffect(() => { saveToStorage(state); }, [state]);

  const update = (patch: Partial<SessionState>) =>
    setState(prev => ({ ...prev, ...patch }));

  const reset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState(initialState);
  };

  return (
    <SessionContext.Provider
      value={{
        ...state,
        setSessionId:       (id) => update({ sessionId: id }),
        setStudentName:     (n)  => update({ studentName: n }),
        setDomain:          (d)  => update({ domain: d }),
        setStage:           (s)  => update({ stage: s }),
        setResumeResult:    (r)  => update({ resumeResult: r }),
        setAptitudeScore:   (s)  => update({ aptitudeScore: s }),
        setAptitudeCompleted: () => update({ aptitudeCompleted: true }),
        setTechnicalScore:  (s)  => update({ technicalScore: s }),
        setTechnicalCompleted: () => update({ technicalCompleted: true }),
        setInterviewScore:  (s)  => update({ interviewScore: s }),
        setPrismResult:     (r)  => update({ prismResult: r }),
        reset,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
