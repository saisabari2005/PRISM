/**
 * Interview Service API client
 * Calls the AWS Lambda Token Server (prism-interview-token)
 */

export const INTERVIEW_BASE = import.meta.env.VITE_INTERVIEW_API_URL || 'https://zoitk3usewy5dxxp7pmwsw3uwe0psigj.lambda-url.ap-south-1.on.aws';

export interface InterviewTokenResponse {
    token: string;
    livekit_url: string;
    room: string;
}

export async function getInterviewToken(params: {
    candidateName: string;
    jobTitle: string;
    resumeText?: string;
    duration?: string;
    difficulty?: string;
    interviewer?: string;
}): Promise<InterviewTokenResponse> {
    const body = {
        name: params.candidateName,
        identity: `candidate-${Math.random().toString(36).substr(2, 6)}`,
        job_title: params.jobTitle,
        resume_text: params.resumeText || '',
        duration: params.duration || '10min',
        difficulty: params.difficulty || 'intermediate',
        interviewer: params.interviewer || 'Walter White'
    };

    const res = await fetch(`${INTERVIEW_BASE}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });

    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || err.error || `Failed to get token (HTTP ${res.status})`);
    }
    return res.json();
}

/** Opens the interview UI in a new browser tab */
export function openInterviewInNewTab() {
    window.open(INTERVIEW_BASE, '_blank');
}
