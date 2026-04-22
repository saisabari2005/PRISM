import api from './client';
import type { StudentProfile } from './student';

export interface CreateStudentPayload {
    email: string;
    temp_password: string;
    full_name: string;
    reg_no: string;
}

export interface CreateStudentResponse {
    message: string;
    user_id: string;
    email: string;
    role: string;
    full_name: string;
    department_id: string;
}

export interface RankingStudent {
    rank: number;
    user_id: string;
    full_name: string;
    reg_no: string;
    domain_id: string;
    prism_score: number;
}

export interface RankingResponse {
    department_id: string;
    domain_filter: string;
    students: RankingStudent[];
    last_key?: string;
}

export async function createStudent(payload: CreateStudentPayload): Promise<CreateStudentResponse> {
    const { data } = await api.post<CreateStudentResponse>('/hod/create-student', payload);
    return data;
}

export async function getDepartmentRanking(params: {
    limit?: number;
    last_key?: string;
    domain?: string;
}): Promise<RankingResponse> {
    const { data } = await api.get<RankingResponse>('/hod/department/ranking', { params });
    return data;
}

export async function getStudentProfile(userId: string): Promise<StudentProfile> {
    const { data } = await api.get<StudentProfile>('/hod/student-profile', {
        params: { user_id: userId },
    });
    return data;
}
