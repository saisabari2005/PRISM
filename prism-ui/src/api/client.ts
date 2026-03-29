import axios from 'axios';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL,
});

// Attach access_token to every request
api.interceptors.request.use((config) => {
    const token = sessionStorage.getItem('access_token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

// On 401 (token expired / invalid) → back to login
api.interceptors.response.use(
    (r) => r,
    (err) => {
        if (err.response?.status === 401) {
            sessionStorage.clear();
            window.location.href = '/';
        }
        return Promise.reject(err);
    }
);

export default api;

export interface SystemConfig {
    departments: { id: string; name: string }[];
    domains: { id: string; name: string }[];
}

export async function getConfig(): Promise<SystemConfig> {
    const { data } = await api.get<SystemConfig>('/public/config');
    return data;
}

export interface Post {
    post_id: string;
    title: string;
    content: string;
    type: string;
    created_at: string;
    author: string;
    author_id?: string;
    target_dept: string;
    action_link?: string;
    media_url?: string;
    is_edited?: boolean;
}

export async function getPosts(dept: string = 'ALL'): Promise<Post[]> {
    const { data } = await api.get<Post[]>('/feed', { params: { dept } });
    return data;
}
