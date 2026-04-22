import api from './client';
import type { StudentProfile } from './student';

export interface CreateHodPayload {
    email: string;
    temp_password: string;
    full_name: string;
    department_id: string;
}

export interface CreateHodResponse {
    message: string;
    user_id: string;
    email: string;
    role: string;
    full_name: string;
}

export interface RankedStudent {
    rank: number;
    user_id: string;
    full_name: string;
    reg_no: string;
    department_id: string;
    domain_id: string;
    prism_score: number;
    assessed_at: string;
    streak_count?: number;
    show_game_badge?: boolean;
    avatar_url?: string;
}

export interface DeptAvg {
    department_id: string;
    average_prism: number;
    total_entries: number;
}

export interface DomainAvg {
    domain_id: string;
    average_prism: number;
    total_entries: number;
    top_students?: RankedStudent[];
}

export interface Analytics {
    domain_filter: string;
    department_filter: string;
    total_assessment_entries: number;
    overall_average_prism: number;
    available_domains: string[];
    available_departments: string[];
    students: RankedStudent[];
    department_wise_average_prism: DeptAvg[];
    domain_wise_average_prism: DomainAvg[];
    dept_domain_averages: Record<string, DomainAvg[]>;
    domain_dept_averages: Record<string, DeptAvg[]>;
}

export interface AnalyticsFilters {
    domain?: string;
    department?: string;
    min_score?: string;
    search?: string;
    limit?: string;
}

export async function createHod(payload: CreateHodPayload): Promise<CreateHodResponse> {
    const { data } = await api.post<CreateHodResponse>('/admin/create-hod', payload);
    return data;
}

export async function getAnalytics(filters?: AnalyticsFilters): Promise<Analytics> {
    const params: Record<string, string> = {};
    if (filters?.domain) params.domain = filters.domain;
    if (filters?.department) params.department = filters.department;
    if (filters?.min_score) params.min_score = filters.min_score;
    if (filters?.search) params.search = filters.search;
    if (filters?.limit) params.limit = filters.limit;
    const { data } = await api.get<Analytics>('/admin/analytics/overview', { params });
    return data;
}

export async function getHodAnalytics(filters?: AnalyticsFilters): Promise<Analytics> {
    const params: Record<string, string> = {};
    if (filters?.domain) params.domain = filters.domain;
    if (filters?.search) params.search = filters.search;
    if (filters?.limit) params.limit = filters.limit;
    // Note: HOD endpoint ignores department filter
    const { data } = await api.get<Analytics>('/hod/analytics/overview', { params });
    return data;
}

export async function getStudentProfile(userId: string): Promise<StudentProfile> {
    const { data } = await api.get<StudentProfile>('/admin/student-profile', {
        params: { user_id: userId },
    });
    return data;
}

// ── All-Students list ─────────────────────────────────────────────────────────
export interface StudentListItem {
    user_id: string;
    email: string;
    full_name: string;
    reg_no: string;
    department_id: string;
    created_at: string;
    profile_completed?: boolean;
    profile_completion_percentage?: number;
    streak_count?: number;
    show_game_badge?: boolean;
    avatar_url?: string;
    // Additional profile fields for Database View
    phone?: string;
    personal_email?: string;
    year_of_study?: number;
    semester?: number;
    current_cgpa?: number;
    skills?: string;
    domain_id?: string;
    // Personal Information
    date_of_birth?: string;
    gender?: string;
    blood_group?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    // Family Information
    father_name?: string;
    mother_name?: string;
    parent_phone?: string;
    // Academic (More)
    tenth_percentage?: number;
    twelfth_percentage?: number;
    diploma_percentage?: number;
    backlogs?: number;
    // Professional (More)
    linkedin_url?: string;
    github_url?: string;
    portfolio_url?: string;
    bio?: string;
    // Placement
    placement_status?: string;
    placement_willing?: boolean;
    resume_version?: number;
}

export interface StudentListResponse {
    students: StudentListItem[];
    count: number;
}

export async function getAllStudents(): Promise<StudentListResponse> {
    const { data } = await api.get<StudentListResponse>('/admin/students');
    return data;
}

export async function getHodStudents(): Promise<StudentListResponse> {
    const { data } = await api.get<StudentListResponse>('/hod/students');
    return data;
}

// ── HOD list ──────────────────────────────────────────────────────────────────
export interface HodListItem {
    user_id: string;
    email: string;
    full_name: string;
    department_id: string;
    created_at: string;
}

export interface HodListResponse {
    hods: HodListItem[];
    count: number;
}

export async function getAllHods(): Promise<HodListResponse> {
    const { data } = await api.get<HodListResponse>('/admin/hods');
    return data;
}

// ── Delete user (cascading) ───────────────────────────────────────────────────
export interface DeleteUserResponse {
    message: string;
    user_id: string;
    email: string;
    deleted_from: string[];
    errors: string[];
}

export async function deleteUser(userId: string, regNo: string): Promise<DeleteUserResponse> {
    const { data } = await api.delete<DeleteUserResponse>('/admin/delete-user', {
        params: { user_id: userId, reg_no: regNo },
    });
    return data;
}

// ── System Configuration Management ───────────────────────────────────────────
export interface CreateConfigResponse {
    message: string;
    department_id?: string;
    domain_id?: string;
}

export interface DeleteConfigResponse {
    message: string;
    deleted_users_count?: number;
    deleted_assessments_count?: number;
    errors?: string[];
}

export async function addDepartment(departmentId: string, departmentName: string): Promise<CreateConfigResponse> {
    const { data } = await api.post<CreateConfigResponse>('/admin/departments', {
        department_id: departmentId,
        department_name: departmentName
    });
    return data;
}

export async function deleteDepartment(departmentId: string): Promise<DeleteConfigResponse> {
    const { data } = await api.delete<DeleteConfigResponse>('/admin/departments', {
        params: { department_id: departmentId }
    });
    return data;
}

export async function addDomain(domainId: string, domainName: string): Promise<CreateConfigResponse> {
    const { data } = await api.post<CreateConfigResponse>('/admin/domains', {
        domain_id: domainId,
        domain_name: domainName
    });
    return data;
}

export async function deleteDomain(domainId: string): Promise<DeleteConfigResponse> {
    const { data } = await api.delete<DeleteConfigResponse>('/admin/domains', {
        params: { domain_id: domainId }
    });
    return data;
}

// ── Announcements Feed Management ───────────────────────────────────────────
export interface CreatePostPayload {
    title: string;
    content: string;
    type: string;
    target_dept: string;
    author?: string;
    author_id: string;
    media_url?: string;
    action_link?: string;
}

export async function createPost(payload: CreatePostPayload): Promise<{ message: string; post_id: string }> {
    const { data } = await api.post('/feed', payload);
    return data;
}

export async function deletePost(postId: string, requestorId: string, requestorRole: string): Promise<{ message: string }> {
    const { data } = await api.delete(`/feed/${postId}`, {
        data: { requestor_id: requestorId, requestor_role: requestorRole }
    });
    return data;
}

export async function updatePost(postId: string, payload: Partial<CreatePostPayload>): Promise<{ message: string }> {
    const { data } = await api.put(`/feed/${postId}`, payload);
    return data;
}

export async function getS3UploadUrl(fileName: string, contentType: string): Promise<{ upload_url: string; file_url: string }> {
    const { data } = await api.get('/feed/upload', {
        params: { file_name: fileName, content_type: contentType }
    });
    return data;
}

export async function getGlobalRankings(): Promise<Analytics> {
    const { data } = await api.get<Analytics>('/analytics/global-rankings');
    return data;
}

export interface TrendDataPoint {
    date: string;
    score: number;
    timestamp?: number;
}

export async function getPerformanceTrend(timeframe: string, department?: string, domain?: string): Promise<TrendDataPoint[]> {
    const params: Record<string, string> = { timeframe };
    if (department) params.department = department;
    if (domain) params.domain = domain;
    
    const { data } = await api.get<TrendDataPoint[]>('/admin/analytics/trend', { params });
    return data;
}

export interface PrismSessionRecord {
    session_id: string;
    domain: string;
    completed_at: string;
    prism_score: number;
    grade: {
        grade: string;
        color: string;
        label: string;
    };
    resume_score: number;
    aptitude_score: number;
    technical_score: number;
    interview_score: number;
    report: string;
    resume_url: string | null;
}

export async function getPrismSessions(rollNo: string, isHod = false): Promise<PrismSessionRecord[]> {
    const path = isHod ? '/hod/student-prism-sessions' : '/admin/student-prism-sessions';
    const { data } = await api.get<PrismSessionRecord[]>(path, {
        params: { roll_no: rollNo }
    });
    return data;
}

