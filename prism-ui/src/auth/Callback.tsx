import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import IconMorphLoader from '../components/IconMorphLoader';

function generateRandomString(length: number) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(plain: string) {
    const encoder = new TextEncoder();
    const data = encoder.encode(plain);
    return crypto.subtle.digest('SHA-256', data);
}

function base64UrlEncode(buffer: ArrayBuffer) {
    const bytes = new Uint8Array(buffer);
    let str = '';
    for (const b of bytes) str += String.fromCharCode(b);
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

export async function initiateLogin() {
    const verifier = generateRandomString(32);
    const hash = await sha256(verifier);
    const challenge = base64UrlEncode(hash);
    sessionStorage.setItem('pkce_verifier', verifier);

    const domain = import.meta.env.VITE_COGNITO_DOMAIN;
    const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
    const redirectUri = import.meta.env.VITE_REDIRECT_URI;
    // Use + for scope separator — Cognito Hosted UI prefers this format
    const scope = 'openid+email';

    const url =
        `${domain}/oauth2/authorize` +
        `?response_type=code` +
        `&client_id=${clientId}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&scope=${scope}` +
        `&code_challenge=${challenge}` +
        `&code_challenge_method=S256`;

    console.log('[PRISM] redirect_uri being sent:', redirectUri);
    console.log('[PRISM] Full auth URL:', url);
    window.location.href = url;
}

export default function Callback() {
    const navigate = useNavigate();
    const { setUserInfo, setToken } = useAuth();
    const exchanged = useRef(false);

    useEffect(() => {
        if (exchanged.current) return;
        exchanged.current = true;

        const params = new URLSearchParams(window.location.search);
        const code = params.get('code');
        const verifier = sessionStorage.getItem('pkce_verifier');

        if (!code || !verifier) {
            navigate('/');
            return;
        }

        const domain = import.meta.env.VITE_COGNITO_DOMAIN;
        const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
        const redirectUri = import.meta.env.VITE_REDIRECT_URI;

        const body = new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: clientId,
            code,
            redirect_uri: redirectUri,
            code_verifier: verifier,
        });

        fetch(`${domain}/oauth2/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
        })
            .then((res) => res.json())
            .then((data) => {
                if (data.access_token) {
                    // Use setToken from context to ensure state synchronizes immediately
                    setToken(data.access_token);
                    
                    if (data.id_token) localStorage.setItem('id_token', data.id_token);
                    if (data.refresh_token) localStorage.setItem('refresh_token', data.refresh_token);
                    sessionStorage.removeItem('pkce_verifier');

                    // Decode access_token for groups + sub
                    const accessPayload = JSON.parse(atob(data.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
                    const groups: string[] = accessPayload['cognito:groups'] || [];

                    // Decode id_token for user attributes (name, email)
                    let fullName: string | undefined;
                    let email: string | undefined;
                    if (data.id_token) {
                        try {
                            const idPayload = JSON.parse(atob(data.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
                            fullName = idPayload['name'] as string | undefined;
                            email = idPayload['email'] as string | undefined;
                        } catch { /* ignore */ }
                    }

                    setUserInfo({
                        user_id: accessPayload['sub'] as string,
                        full_name: fullName,
                        email: email,
                    });

                    console.log('[PRISM] Callback successful, navigating to role-specific dashboard');
                    if (groups.includes('ADMIN')) navigate('/admin');
                    else if (groups.includes('HOD')) navigate('/hod');
                    else navigate('/student');
                } else {
                    navigate('/');
                }
            })
            .catch(() => navigate('/'));
    }, [navigate]);

    return (
        <IconMorphLoader overlay text="Signing you in..." />
    );
}
