import { useState, useEffect } from 'react';
import { Settings, Sun, Moon } from 'lucide-react';

export default function SettingsTab() {
    const [isDark, setIsDark] = useState(() => {
        return localStorage.getItem('prism-theme') === 'dark';
    });

    useEffect(() => {
        if (isDark) {
            document.documentElement.classList.add('dark-theme');
            localStorage.setItem('prism-theme', 'dark');
        } else {
            document.documentElement.classList.remove('dark-theme');
            localStorage.setItem('prism-theme', 'light');
        }
    }, [isDark]);

    return (
        <div className="adm-panel" style={{ maxWidth: 600 }}>
            <div className="adm-section-header">
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Settings size={24} color="var(--color-primary)" /> Application Settings
                </h2>
                <p className="section-desc">Manage your preferences and interface options.</p>
            </div>

            <div className="card" style={{ padding: '24px', marginTop: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Appearance</h3>
                        <p style={{ margin: '4px 0 0 0', fontSize: '14px', color: 'var(--color-text-secondary)' }}>
                            Switch between light and dark themes.
                        </p>
                    </div>
                    
                    <div style={{ display: 'flex', background: 'var(--color-bg)', padding: '4px', borderRadius: '100px', border: '1px solid var(--color-border)' }}>
                        <button 
                            onClick={() => setIsDark(false)}
                            style={{
                                padding: '8px 20px',
                                borderRadius: '100px',
                                border: 'none',
                                background: !isDark ? 'var(--color-primary)' : 'transparent',
                                color: !isDark ? 'white' : 'var(--color-text-secondary)',
                                fontWeight: 600,
                                cursor: 'pointer',
                                transition: 'all 0.2s ease',
                                fontSize: '14px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}
                        >
                            <Sun size={16} /> Light
                        </button>
                        <button 
                            onClick={() => setIsDark(true)}
                            style={{
                                padding: '8px 20px',
                                borderRadius: '100px',
                                border: 'none',
                                background: isDark ? 'var(--color-primary)' : 'transparent',
                                color: isDark ? 'white' : 'var(--color-text-secondary)',
                                fontWeight: 600,
                                cursor: 'pointer',
                                transition: 'all 0.2s ease',
                                fontSize: '14px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}
                        >
                            <Moon size={16} /> Dark
                        </button>
                    </div>
                </div>

                <div style={{ marginTop: '32px', borderTop: '1px solid var(--color-border)', paddingTop: '24px' }}>
                    <h3 style={{ margin: '0 0 12px 0', fontSize: '16px', fontWeight: 600 }}>Display Mode Preview</h3>
                    <div style={{ 
                        padding: '20px', 
                        borderRadius: '12px', 
                        background: 'var(--color-bg)', 
                        border: '1px solid var(--color-border)',
                        textAlign: 'center'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '8px' }}>
                            {isDark ? <Moon size={32} color="var(--color-primary)" /> : <Sun size={32} color="var(--color-primary)" />}
                        </div>
                        <p style={{ margin: 0, fontSize: '14px', fontStyle: 'italic', color: 'var(--color-text-secondary)' }}>
                            Current mode: <strong>{isDark ? 'Dark Mode' : 'Light Mode'}</strong>
                        </p>
                    </div>
                </div>
            </div>

            <div className="card" style={{ padding: '24px', marginTop: '20px', opacity: 0.7 }}>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: 'var(--color-text-muted)' }}>Notification Settings</h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '14px', color: 'var(--color-text-muted)' }}>
                    Coming soon in the next update.
                </p>
            </div>
        </div>
    );
}
