// Prism Engine — API Client
// All calls go through Vite's /api proxy → http://localhost:9000 (no CORS issues)

const BASE_URL = '';   // Use Vite proxy: /api/* → localhost:9000/api/*

export interface SessionData {
  session_id: string;
  roll_no: string;        // backend stores name here for compat
  student_name: string;
  domain: string;
  message: string;
}

export interface ResumeResult {
  session_id: string;
  resume_score: number;
  breakdown: {
    overall_score_raw: number;
    overall_score_normalized: number;
    job_match_percentage: number;
    ats_score: number;
    domain: string;
  };
  skill_gaps: any[];
  extracted_skills: any[];
  improvements: any[];
  summary_text: string;
  next_stage: string;
}

export interface AptitudeResult {
  session_id: string;
  aptitude_score: number;
  next_stage: string;
  message: string;
}

export interface InterviewStartResult {
  session_id: string;
  token: string;
  livekit_url: string;
  room: string;
  difficulty: string;
  domain: string;
}

export interface InterviewCompleteResult {
  session_id: string;
  interview_score: number;
  next_stage: string;
  message: string;
}

export interface GradeInfo {
  grade: string;
  label: string;
  color: string;
}

export interface PrismReport {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  recommendations: Array<{
    priority: string;
    area: string;
    action: string;
  }>;
  improvement_plan: Array<{
    week: string;
    focus: string;
    tasks: string[];
  }>;
  placement_readiness: string;
}

export interface TechnicalResult {
  session_id: string;
  technical_score: number;
  next_stage: string;
  message: string;
}

export interface PrismScoreResult {
  session_id: string;
  roll_no: string;
  domain: string;
  prism_score: number;
  grade: GradeInfo;
  integrity_score: number;
  integrity_label: { label: string; color: string; icon: string };
  malpractice_events: number;
  score_breakdown: {
    resume: { score: number; weight: string; weighted: number };
    aptitude: { score: number; weight: string; weighted: number };
    technical: { score: number; weight: string; weighted: number };
    interview: { score: number; weight: string; weighted: number };
  };
  report: PrismReport;
  completed_at: string;
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (HTTP ${res.status})`;
    try {
      const err = await res.json();
      if (typeof err.detail === 'string') {
        message = err.detail;
      } else if (Array.isArray(err.detail)) {
        // FastAPI / Pydantic validation error — detail is an array of {loc, msg, type}
        message = err.detail.map((d: any) => {
          const loc = d.loc ? d.loc.join('.') : '';
          return loc ? `${loc}: ${d.msg}` : d.msg;
        }).join('; ');
      } else if (err.detail) {
        message = JSON.stringify(err.detail);
      } else if (err.message) {
        message = err.message;
      }
    } catch { /* JSON parse failed – keep default message */ }
    throw new Error(message);
  }
  return res.json();
}

export const api = {
  getDomains: async (): Promise<{ domains: string[] }> => {
    const res = await fetch(`${BASE_URL}/api/session/domains`);
    return handleResponse(res);
  },

  startSession: async (student_name: string, domain: string): Promise<SessionData> => {
    // We send BOTH fields to ensure it works with any running version of the backend.
    const payload = { student_name, roll_no: student_name, domain };
    console.log('[DEBUG] startSession payload:', payload);
    const res = await fetch(`${BASE_URL}/api/session/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleResponse(res);
  },

  analyzeResume: async (session_id: string, file: File): Promise<ResumeResult> => {
    console.log('[DEBUG] analyzeResume: session_id=', session_id, 'file=', file.name);
    const formData = new FormData();
    formData.append('session_id', session_id);
    formData.append('file', file);
    const res = await fetch(`${BASE_URL}/api/resume/analyze`, {
      method: 'POST',
      body: formData,
    });
    return handleResponse(res);
  },

  submitAptitude: async (
    session_id: string,
    score: number,
    correct: number,
    total: number,
    time_taken: string
  ): Promise<AptitudeResult> => {
    const res = await fetch(`${BASE_URL}/api/aptitude/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id, score, correct, total, time_taken }),
    });
    return handleResponse(res);
  },

  submitTechnical: async (
    session_id: string,
    score: number,
    correct: number,
    total: number,
    time_taken: string,
    breakdown: any
  ): Promise<TechnicalResult> => {
    const res = await fetch(`${BASE_URL}/api/technical/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id, score, correct, total, time_taken, breakdown }),
    });
    return handleResponse(res);
  },

  startInterview: async (session_id: string): Promise<InterviewStartResult> => {
    const res = await fetch(`${BASE_URL}/api/interview/start?session_id=${encodeURIComponent(session_id)}`, {
      method: 'POST',
    });
    return handleResponse(res);
  },

  completeInterview: async (
    session_id: string,
    interview_score: number,
    duration_seconds: number,
    questions_answered: number
  ): Promise<InterviewCompleteResult> => {
    const res = await fetch(`${BASE_URL}/api/interview/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id, interview_score, duration_seconds, questions_answered }),
    });
    return handleResponse(res);
  },

  calculateScore: async (session_id: string): Promise<PrismScoreResult> => {
    const res = await fetch(`${BASE_URL}/api/score/calculate?session_id=${encodeURIComponent(session_id)}`, {
      method: 'POST',
    });
    return handleResponse(res);
  },
};
