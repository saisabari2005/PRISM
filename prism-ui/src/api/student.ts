import api from './client';

export interface StudentProfile {
    user_id: string;
    email: string;
    full_name: string;
    reg_no: string;
    department_id: string;
    role: string;
    profile_completed: boolean;
    profile_completion_percentage?: number;
    placement_willing: boolean;
    placement_status: string;
    resume_version: number;
    // Editable profile fields
    phone?: string;
    personal_email?: string;
    date_of_birth?: string;
    gender?: string;
    blood_group?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    father_name?: string;
    mother_name?: string;
    parent_phone?: string;
    year_of_study?: number;
    semester?: number;
    current_cgpa?: number;
    tenth_percentage?: number;
    twelfth_percentage?: number;
    diploma_percentage?: number;
    backlogs?: number;
    skills?: string;
    linkedin_url?: string;
    github_url?: string;
    portfolio_url?: string;
    bio?: string;
    avatar_url?: string;
    created_at?: string;
    updated_at?: string;
    coins?: number;           // real coin balance stored in DynamoDB
    game_xp?: number;         // cumulative game XP stored in DynamoDB
    streak_count?: number;    // current daily streak count
    rank?: number;            // global rank (optional)
    show_game_badge?: boolean; // user preference: show/hide game badge on avatar
}

export interface DomainScore {
    user_id: string;
    domain_id: string;
    prism_score: number;
    assessment_id: string;
    assessed_at: string;
}

export interface AssessmentResult {
    assessment_id: string;
    domain_id: string;
    prism_score: number;
    message: string;
}

export interface DomainScoresResponse {
    user_id: string;
    total_domains: number;
    domain_scores: DomainScore[];
}

export interface ProfileUpdatePayload {
    phone?: string;
    personal_email?: string;
    date_of_birth?: string;
    gender?: string;
    blood_group?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    father_name?: string;
    mother_name?: string;
    parent_phone?: string;
    year_of_study?: number;
    semester?: number;
    current_cgpa?: number;
    tenth_percentage?: number;
    twelfth_percentage?: number;
    diploma_percentage?: number;
    backlogs?: number;
    skills?: string;
    linkedin_url?: string;
    github_url?: string;
    portfolio_url?: string;
    bio?: string;
    placement_willing?: boolean;
    show_game_badge?: boolean;
    avatar_url?: string;
}

export async function getMyProfile(): Promise<StudentProfile> {
    const { data } = await api.get<StudentProfile>('/user/profile');
    return data;
}

export async function updateMyProfile(payload: ProfileUpdatePayload): Promise<{ message: string }> {
    const { data } = await api.put<{ message: string }>('/student/profile', payload);
    return data;
}

export async function startAssessment(domain_id: string): Promise<AssessmentResult> {
    const { data } = await api.post<AssessmentResult>('/student/assessment/start', { domain_id });
    return data;
}

export async function saveAssessmentScore(
    domain_id: string, 
    prism_score: number,
    breakdowns?: {
        resume_score?: number;
        aptitude_score?: number;
        technical_score?: number;
        interview_score?: number;
        integrity_score?: number;
        grade?: string;
        report?: any;
        session_id?: string;
    }
): Promise<{ message: string; prism_score: number }> {
    try {
        const { data } = await api.post<{ message: string; prism_score: number }>('/student/assessment/save', { 
            domain_id, 
            prism_score,
            ...breakdowns
        });
        return data;
    } catch (err: any) {
        console.error("PRISM Save Score Error:", err.response?.data || err.message);
        throw err;
    }
}

export interface PeerComparison {
    dept_id: string;
    overall: {
        my_score: number;
        dept_avg: number;
        system_avg: number;
    };
    domains: {
        domain_id: string;
        my_score: number;
        dept_avg: number;
        system_avg: number;
    }[];
}

export async function getMyDomainScores(): Promise<DomainScoresResponse> {
    const { data } = await api.get<DomainScoresResponse>('/student/domain-scores');
    return data;
}

export async function getPeerComparison(): Promise<PeerComparison> {
    const { data } = await api.get<PeerComparison>('/student/peer-comparison');
    return data;
}

export async function getPeerProfile(userId: string): Promise<Partial<StudentProfile>> {
    const { data } = await api.get<Partial<StudentProfile>>(`/student/peer-profile?user_id=${userId}`);
    return data;
}

// ── Streak API ────────────────────────────────────────────────────────────────

export interface StreakData {
    streak_count: number;
    last_activity_date: string;
    streak_start_date: string;
    already_checked_in?: boolean;
}

// Removed obsolete streak endpoints

// ── Game Score API ────────────────────────────────────────────────────────────

export interface GameLeaderboardEntry {
    rank: number;
    global_rank?: number;        // Student's actual PRISM global rank (null if not in top 10)
    user_id: string;
    full_name: string;
    department_id: string;
    score: number;
    time_seconds: number;
    is_me: boolean;
    streak_count?: number;
    show_game_badge?: boolean;
    avatar_url?: string;
    metadata?: any;
}

export interface GameLeaderboardResponse {
    game_id: string;
    date: string;
    leaderboard: GameLeaderboardEntry[];
    my_entry: GameLeaderboardEntry | null;
    total_players: number;
}

export async function submitGameScore(
    game_id: string,
    time_seconds: number,
    correct?: boolean,          // Bug game: false = wrong answer (0 pts)
    metadata?: any              // ZIP path or Bug choice
): Promise<{ message: string; score?: number; coins_earned?: number; xp_earned?: number; total_coins?: number; total_xp?: number; already_submitted?: boolean; existing_score?: number; streak_count?: number; last_activity_date?: string; streak_start_date?: string }> {
    try {
        const body: Record<string, unknown> = { game_id, time_seconds };
        if (correct !== undefined) body.correct = correct;
        if (metadata !== undefined) body.metadata = metadata;
        const { data } = await api.post('/student/game/submit-score', body);
        return data;
    } catch (err: any) {
        if (err?.response?.status === 409) return err.response.data;
        throw err;
    }
}

export async function getGameLeaderboard(game_id: string): Promise<GameLeaderboardResponse> {
    const { data } = await api.get<GameLeaderboardResponse>(`/student/game/leaderboard?game_id=${game_id}`);
    return data;
}

export async function getGameActivity(): Promise<{ dates: string[]; streak?: StreakData }> {
    const { data } = await api.get<{ dates: string[]; streak?: StreakData }>('/student/game/activity');
    return data;
}

export async function getAvatarUploadUrl(): Promise<{ upload_url: string; object_key: string; expires_in: number }> {
    const { data } = await api.post<{ upload_url: string; object_key: string; expires_in: number }>('/student/avatar/upload-url');
    return data;
}

export interface AptitudeQuestion {
    id: number;
    text: string;
    options: { [key: string]: string };
    answer: string;
    explanations?: { [key: string]: string };
}

export async function generateAptitudeQuestions(category: string, topic: string, level: string, limit: number = 10, needs_explanation: boolean = true): Promise<AptitudeQuestion[]> {
    try {
        const { data } = await api.post<AptitudeQuestion[]>('/student/aptitude/generate', {
            category,
            topic,
            level,
            limit: limit,
            needs_explanation,
            batch_number: 1,
            total_batches: 1,
            exclude_topics: []
        });

        return data.map((q, i) => ({ ...q, id: i }));
    } catch (e: any) {
        console.error("Aptitude Backend Error Details:", e.response?.data || e.message);
        throw e;
    }
}

export async function generateTechnicalQuestions(domain: string, resume_text?: string, limit: number = 10, needs_explanation: boolean = false): Promise<AptitudeQuestion[]> {
    try {
        const { data } = await api.post<AptitudeQuestion[]>('/student/technical/generate', {
            domain,
            resume_text,
            limit: limit,
            needs_explanation,
            batch_number: 1,
            total_batches: 1,
            exclude_topics: []
        });

        return data.map((q, i) => ({ ...q, id: i }));
    } catch (e: any) {
        console.error("Technical Backend Error Details:", e.response?.data || e.message);
        throw e;
    }
}
