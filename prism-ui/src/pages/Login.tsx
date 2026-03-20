import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { initiateLogin } from '../auth/Callback';

export default function Login() {
    const { token, role } = useAuth();
    const navigate = useNavigate();

    useEffect(() => {
        if (token && role) {
            console.log(`[PRISM] Auto-redirecting already logged-in user to /${role.toLowerCase()}`);
            if (role === 'ADMIN') navigate('/admin');
            else if (role === 'HOD') navigate('/hod');
            else if (role === 'STUDENT') navigate('/student');
        }
    }, [token, role, navigate]);

    return (
        <div className="login-container">
            {/* Top Navigation / Header */}
            <header className="login-header-top">
                <div className="header-logo-group">
                    <img 
                        src="/logo.png" 
                        alt="PRISM" 
                        style={{ 
                            height: '40px', 
                            filter: 'drop-shadow(0 0 10px rgba(139, 92, 246, 0.4))' 
                        }} 
                    />
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span className="hero-logo" style={{ lineHeight: 1 }}>PRISM</span>
                        <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.6)', fontWeight: 600, letterSpacing: '0.5px' }}>INTELLIGENCE PLATFORM</span>
                    </div>
                </div>
                <button className="btn-primary login-btn-header" onClick={initiateLogin}>
                    🛡️ Sign in with SSO
                </button>
            </header>

            <main className="login-main-content">
                {/* Hero Section */}
                <div className="login-hero-full">
                    <div className="hero-content-centered">
                        <img 
                            src="/logo.png" 
                            alt="PRISM Logo" 
                            style={{ 
                                width: '120px', 
                                marginBottom: '24px', 
                                animation: 'float 6s ease-in-out infinite',
                                filter: 'drop-shadow(0 0 20px rgba(139, 92, 246, 0.5))'
                            }} 
                        />
                        <div className="intelligence-badge">Internal Placement Intelligence</div>
                        
                        <h1 className="hero-title">
                            Data-Driven <span>Placement</span> <br />
                            Intelligence Platform
                        </h1>

                        <p className="hero-subtitle-large">
                            Automating career readiness, skill mapping, and placement analytics for the next generation of professionals.
                        </p>

                        <div className="stat-strip centered">
                            <div className="stat-item">
                                <span className="stat-num">1000+</span>
                                <span className="stat-lbl">Active Students</span>
                            </div>
                            <div className="stat-item">
                                <span className="stat-num">100%</span>
                                <span className="stat-lbl">Secure Internal Data</span>
                            </div>
                        </div>
                        
                        <div className="hero-features-grid">
                            <div className="feature-card">
                                <div className="feature-icon">🔍</div>
                                <strong>Placement Mapping</strong>
                                <p>Deep analytics to match student skills with placement requirements.</p>
                            </div>
                            <div className="feature-card">
                                <div className="feature-icon">📈</div>
                                <strong>Readiness Score</strong>
                                <p>PRISM score indicating real-time profession readiness across domains.</p>
                            </div>
                            <div className="feature-card">
                                <div className="feature-icon">🛡️</div>
                                <strong>Secure Internal IP</strong>
                                <p>Private, role-based intelligence for students, HODs, and admins.</p>
                            </div>
                        </div>
                    </div>
                </div>
            </main>

            <footer className="login-footer-minimal">
                <p>Profession Readiness Intelligence Student Management • PRISM © 2026</p>
                <div className="footer-links">
                    <span>AWS Cloud Infrastructure</span>
                    <span>University Private Network</span>
                </div>
            </footer>
        </div>
    );
}
