import axios from 'axios';

const ENGINE_URL = import.meta.env.VITE_PRISM_ENGINE_URL || 'http://localhost:9000';

const engineApi = axios.create({
    baseURL: ENGINE_URL,
    timeout: 60000,
    headers: {
        'Content-Type': 'application/json',
    },
});

export interface EngineSession {
    session_id: string;
    roll_no: string;
    domain: string;
    stage: string;
}

export interface EngineResult {
    session_id: string;
    prism_score: number;
    grade: {
        grade: string;
        label: string;
        color: string;
    };
    report: any;
    resume_score?: number;
    aptitude_score?: number;
    technical_score?: number;
    interview_score?: number;
    integrity_score: number;
    completed_at: string;
}

export const prismEngine = {
    /**
     * Start a new assessment session
     */
    startSession: async (rollNo: string, domain: string, userId?: string): Promise<string> => {
        const { data } = await engineApi.post('/api/session/start', { 
            roll_no: rollNo, 
            domain,
            user_id: userId
        });
        return data.session_id;
    },

    /**
     * Log a malpractice event (tab switch, exit fullscreen, etc.)
     */
    logProctorEvent: async (sessionId: string, eventType: string, metadata: any = {}): Promise<void> => {
        try {
            await engineApi.post('/api/proctor/log-event', {
                session_id: sessionId,
                event_type: eventType,
                metadata
            });
        } catch (e) {
            console.error("Failed to log proctoring event:", e);
        }
    },

    /**
     * Submit resume for analysis to the Engine Router
     */
    analyzeResume: async (sessionId: string, file: File): Promise<any> => {
        const formData = new FormData();
        formData.append('session_id', sessionId);
        formData.append('file', file);
        
        // Use standard fetch or engineApi backing
        const { data } = await engineApi.post('/api/resume/analyze', formData, {
            timeout: 120000,
            headers: {
                'Content-Type': 'multipart/form-data'
            }
        });
        return data;
    },

    /**
     * Submit a stage score to the engine
     */
    updateStageScore: async (sessionId: string, stage: 'resume' | 'aptitude' | 'technical' | 'interview', score: number, breakdown?: any): Promise<void> => {
        const numericScore = Number(score);
        if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 1000) {
            throw new Error(`Invalid ${stage} score: ${score}. Expected a finite value between 0 and 1000.`);
        }

        const endpoint = `/api/${stage}/${stage === 'interview' ? 'complete' : 'submit'}`;
        const payload: any = { session_id: sessionId };
        
        // Backend models for aptitude and technical expect 'score'
        // Backend model for interview expects 'interview_score'
        if (stage === 'interview') {
            payload.interview_score = Math.round(numericScore * 100) / 100;
            // Ensure mandatory fields for Pydantic model are present even if breakdown is missing
            payload.duration_seconds = breakdown?.duration || breakdown?.duration_seconds || 0;
            payload.questions_answered = breakdown?.questions || breakdown?.questions_answered || 0;
        } else {
            payload.score = Math.round(numericScore * 100) / 100;
            if (breakdown) payload.breakdown = breakdown;
        }
        
        await engineApi.post(endpoint, payload);
    },

    /**
     * Calculate final score and generate report
     */
    calculateFinalScore: async (sessionId: string): Promise<EngineResult> => {
        const { data } = await engineApi.post('/api/score/calculate', null, { 
            params: { session_id: sessionId } 
        });
        return data;
    },

    /**
     * Get existing result
     */
    getResult: async (sessionId: string): Promise<EngineResult> => {
        const { data } = await engineApi.get(`/api/score/result/${sessionId}`);
        return data;
    }
};
