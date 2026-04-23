import axios from 'axios';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL,
});

// Attach access_token to every request
api.interceptors.request.use((config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

// On 401 (token expired / invalid) → attempt refresh or back to login
api.interceptors.response.use(
    (r) => r,
    async (err) => {
        const originalRequest = err.config;

        if (err.response?.status === 401 && !originalRequest._retry) {
            originalRequest._retry = true;
            const refreshToken = localStorage.getItem('refresh_token');

            if (refreshToken) {
                try {
                    const domain = import.meta.env.VITE_COGNITO_DOMAIN;
                    const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;

                    const body = new URLSearchParams({
                        grant_type: 'refresh_token',
                        client_id: clientId,
                        refresh_token: refreshToken,
                    });

                    const res = await axios.post(`${domain}/oauth2/token`, body, {
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    });

                    if (res.data.access_token) {
                        localStorage.setItem('access_token', res.data.access_token);
                        if (res.data.id_token) localStorage.setItem('id_token', res.data.id_token);
                        
                        // Retry the original request with the new token
                        originalRequest.headers.Authorization = `Bearer ${res.data.access_token}`;
                        return api(originalRequest);
                    }
                } catch (refreshErr) {
                    console.error('[PRISM] Automatic token refresh failed:', refreshErr);
                }
            }

            // If no refresh token or refresh failed → force logout
            localStorage.clear();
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
