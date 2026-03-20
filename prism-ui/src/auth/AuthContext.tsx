import React, { createContext, useContext, useEffect, useState } from 'react';

export interface UserInfo {
    user_id?: string;
    email?: string;
    full_name?: string;
    reg_no?: string;
    department_id?: string;
    domain_id?: string;
    current_prism_score?: number;
    resume_score?: number;
    latest_interview_score?: number;
    role?: string;
    avatar_url?: string;
    rank?: number;
    streak?: number;
}

interface AuthContextType {
    token: string | null;
    role: string | null;
    userInfo: UserInfo | null;
    setUserInfo: React.Dispatch<React.SetStateAction<UserInfo | null>>;
    setToken: (token: string) => void;
    logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
    token: null,
    role: null,
    userInfo: null,
    setUserInfo: () => { },
    setToken: () => { },
    logout: () => { },
});

function parseJwtPayload(token: string): Record<string, unknown> {
    try {
        const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(atob(base64));
    } catch {
        return {};
    }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [token, setTokenState] = useState<string | null>(sessionStorage.getItem('access_token'));
    
    // Compute initial role synchronously from initial token
    const getInitialRole = (t: string | null) => {
        if (!t) return null;
        const payload = parseJwtPayload(t);
        const groups = (payload['cognito:groups'] as string[]) || [];
        if (groups.includes('ADMIN')) return 'ADMIN';
        if (groups.includes('HOD')) return 'HOD';
        if (groups.includes('STUDENT')) return 'STUDENT';
        return null;
    };

    const getInitialUserInfo = (t: string | null): UserInfo | null => {
        if (!t) return null;
        const payload = parseJwtPayload(t);
        return {
            user_id: payload.sub as string,
            email: payload.email as string,
            full_name: payload.name as string,
            role: getInitialRole(t) || undefined
        };
    };

    const [role, setRole] = useState<string | null>(getInitialRole(token));
    const [userInfo, setUserInfo] = useState<UserInfo | null>(getInitialUserInfo(token));

    const setToken = (t: string) => {
        sessionStorage.setItem('access_token', t);
        setTokenState(t);
        // Also update role immediately when token is set
        setRole(getInitialRole(t));
    };

    // Keep useEffect for corner cases but it shouldn't be the primary source anymore
    useEffect(() => {
        setRole(getInitialRole(token));
    }, [token]);

    const logout = () => {
        sessionStorage.clear();
        setTokenState(null);
        setRole(null);
        setUserInfo(null);
        const domain = import.meta.env.VITE_COGNITO_DOMAIN;
        const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
        const logoutUri = encodeURIComponent(window.location.origin);
        window.location.href = `${domain}/logout?client_id=${clientId}&logout_uri=${logoutUri}`;
    };

    return (
        <AuthContext.Provider value={{ token, role, userInfo, setUserInfo, setToken, logout }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    return useContext(AuthContext);
}
