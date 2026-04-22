/**
 * Resume Analyser API client
 * Calls the teammate's resume-analyzer backend at localhost:8000
 */

const ANALYSER_BASE = import.meta.env.VITE_RESUME_ANALYSER_API_URL || 'http://localhost:8000';

// ── Request types ──────────────────────────────────────────
export interface AnalyzeRequest {
    resume_text: string;
    job_description?: string | null;
    target_domain?: string;     // Added for PRISM assessment context
}

// ── Response types ─────────────────────────────────────────
export interface ScoreSummary {
    overall_score: number;          // 0-1000
    job_match_percentage: number;   // 0-100
    ats_score: number;              // 0-100
    score_interpretation?: string;
    pass_probability?: {
        estimate_percent: number;
        range_low: number;
        range_high: number;
        confidence: string;
    };
}

export interface SkillItem {
    name: string;
    category: string;    // "technical" | "soft" | "tools" | "languages"
    matched: boolean;
    priority?: string;   // "high" | "medium" | "low"
}

export interface SkillGapItem {
    category: string;
    matched_skills: string[];
    missing_skills: string[];
    priority: string;
}

export interface ExperienceGap {
    required: string;
    current: string;
    gap_description: string;
    recommendation: string;
}

export interface ImprovementItem {
    priority: string;    // "high" | "medium" | "low"
    issue: string;
    suggestion: string;
}

export interface CourseItem {
    title: string;
    platform: string;
    url: string;
    duration: string;
    level: string;
    rating?: number;
    skill: string;
}

export interface LearningPathItem {
    week: string;
    skill: string;
    duration: string;
    course: string;
    practice: string;
    outcome: string;
}

export interface DetailedSummary {
    verdict: string;
    strengths: string;
    critical_gaps: string;
    next_steps: string;
    bottom_line: string;
    ats_compatibility?: string;
    competition?: string;
    timeline?: string;
}

export interface AnalysisResult {
    scores: ScoreSummary;
    extracted_skills: SkillItem[];
    skill_gaps: SkillGapItem[];
    experience_gap?: ExperienceGap;
    improvements: ImprovementItem[];
    course_recommendations: CourseItem[];
    learning_path: LearningPathItem[];
    summary?: DetailedSummary;
    summary_text?: string;
    raw_text?: string;
}

export interface UploadResponse {
    filename: string;
    content_type: string;
    text_content: string;
    word_count: number;
}

// ── API calls ──────────────────────────────────────────────

/** Upload a resume file (PDF/DOCX/TXT) → extract text server-side */
export async function uploadResume(file: File): Promise<UploadResponse> {
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch(`${ANALYSER_BASE}/api/upload`, {
        method: 'POST',
        body: formData,
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Upload failed (HTTP ${res.status})`);
    }
    return res.json();
}

/** Analyse resume text + optional job description */
export async function analyzeResume(req: AnalyzeRequest): Promise<AnalysisResult> {
    const res = await fetch(`${ANALYSER_BASE}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Analysis failed (HTTP ${res.status})`);
    }
    return res.json();
}

/** Get course recommendations for a specific skill */
export async function getCoursesForSkill(skill: string): Promise<CourseItem[]> {
    try {
        const res = await fetch(`${ANALYSER_BASE}/api/courses/${encodeURIComponent(skill)}`);
        if (!res.ok) return [];
        return res.json();
    } catch {
        return [];
    }
}

/** Generate a learning path for multiple skills */
export async function generateLearningPath(skills: string[], maxWeeks: number = 8): Promise<LearningPathItem[]> {
    const res = await fetch(`${ANALYSER_BASE}/api/courses/learning-path?max_weeks=${maxWeeks}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(skills),
    });
    if (!res.ok) return [];
    return res.json();
}

/** Optimize resume for ATS systems (rewrites resume text) */
export async function optimizeResume(resumeText: string, jobDescription: string): Promise<{ optimized_text: string }> {
    const res = await fetch(`${ANALYSER_BASE}/api/optimize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            resume_text: resumeText,
            job_description: jobDescription,
        }),
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Optimization failed');
    }
    return res.json();
}
