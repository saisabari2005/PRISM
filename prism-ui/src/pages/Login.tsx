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
            {/* Left Column: Brand & Light Showcase */}
            <div className="login-brand-panel">
                <div className="brand-content-wrapper">
                    <div className="brand-header-logo">
                        <img src="/logo.png" alt="PRISM Logo" />
                        <div className="brand-header-text">
                            <span className="hero-logo">PRISM</span>
                            <span className="hero-sub">Intelligence Platform</span>
                        </div>
                    </div>

                    <h1 className="hero-title">
                        Professional Readiness and <br />
                        Intelligence Student Management
                    </h1>

                    <div className="feature-chips-container">
                        <div className="feature-chip-light">
                            <div className="chip-icon">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                                    <circle cx="9" cy="7" r="4"></circle>
                                    <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                                    <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                                </svg>
                            </div>
                            <div className="chip-text">
                                <strong>Top-Tier Placement Access</strong>
                                <span>Fast-track your career with direct visibility to enterprise recruiters.</span>
                            </div>
                        </div>

                        <div className="feature-chip-light">
                            <div className="chip-icon">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 15V3"></path>
                                    <path d="m8 7 4-4 4 4"></path>
                                    <path d="M20 21H4"></path>
                                </svg>
                            </div>
                            <div className="chip-text">
                                <strong>Verified Skill Profiling</strong>
                                <span>Prove your expertise through quantifiable, AI-backed performance metrics.</span>
                            </div>
                        </div>

                        <div className="feature-chip-light">
                            <div className="chip-icon">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 20V10"></path>
                                    <path d="M18 20V4"></path>
                                    <path d="M6 20v-4"></path>
                                </svg>
                            </div>
                            <div className="chip-text">
                                <strong>Competitive Cohort Benchmarking</strong>
                                <span>See exactly where you stand within your institution with real-time peer comparisons and dynamic leaderboards.</span>
                            </div>
                        </div>
                    </div>

                    {/* Extended Benefit Section */}
                    <div className="enterprise-stack-section">
                        <h2 className="enterprise-section-title">Elevate Your Career Trajectory</h2>
                        
                        <div className="tech-card-grid">
                            <div className="tech-card">
                                <div className="tech-card-header">
                                    <svg className="tech-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"></path>
                                        <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                                        <line x1="12" y1="19" x2="12" y2="22"></line>
                                    </svg>
                                    <h3>Voice-Activated AI Interviews</h3>
                                </div>
                                <p>Practice under pressure with our <strong>interactive AI recruiter</strong>. Experience real-time, dynamic voice conversations that adapt to your resume and provide instant, actionable feedback.</p>
                                <div className="tech-tags">
                                    <span className="tech-tag">Real-Time Voice</span>
                                    <span className="tech-tag">Adaptive Questions</span>
                                    <span className="tech-tag">Instant Feedback</span>
                                </div>
                            </div>

                            <div className="tech-card">
                                <div className="tech-card-header">
                                    <svg className="tech-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                        <polyline points="14 2 14 8 20 8"></polyline>
                                        <line x1="16" y1="13" x2="8" y2="13"></line>
                                        <line x1="16" y1="17" x2="8" y2="17"></line>
                                        <polyline points="10 9 9 9 8 9"></polyline>
                                    </svg>
                                    <h3>Intelligent Resume Optimization</h3>
                                </div>
                                <p>Ensure your profile passes the ATS screening. PRISM deeply analyzes your resume structure, computes keyword density against targeted job roles, and highlights exactly what to improve.</p>
                                <div className="tech-tags">
                                    <span className="tech-tag">ATS Profiling</span>
                                    <span className="tech-tag">Keyword Analysis</span>
                                    <span className="tech-tag">Role Matching</span>
                                </div>
                            </div>

                            <div className="tech-card">
                                <div className="tech-card-header">
                                    <svg className="tech-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                                    </svg>
                                    <h3>Daily Aptitude Challenges</h3>
                                </div>
                                <p>Sharpen your logical reasoning and quantitative skills with adaptive daily puzzles. Regular practice ensures you are fully prepared for rigorous preliminary vendor screening rounds.</p>
                                <div className="tech-tags">
                                    <span className="tech-tag">Logical Reasoning</span>
                                    <span className="tech-tag">Quantitative</span>
                                    <span className="tech-tag">Daily Puzzles</span>
                                </div>
                            </div>

                            <div className="tech-card">
                                <div className="tech-card-header">
                                    <svg className="tech-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                                    </svg>
                                    <h3>The PRISM Engine</h3>
                                </div>
                                <p>Our proprietary engine continuously evaluates your platform progression to compute your institutional <strong>PRISM Score</strong>. High scores guarantee direct visibility to top enterprise recruiters.</p>
                                <div className="tech-tags">
                                    <span className="tech-tag">Core Evaluation</span>
                                    <span className="tech-tag">PRISM Score</span>
                                    <span className="tech-tag">Recruiter Visibility</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Right Column: Clean Auth */}
            <div className="login-auth-panel">
                <div className="auth-container-glass">
                    <div className="auth-header">
                        <h2>Welcome to PRISM</h2>
                        <p>Authenticate securely to access your workspace</p>
                    </div>

                    <button className="btn-enterprise-auth" onClick={initiateLogin}>
                        Continue to PRISM
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12h14"></path>
                            <path d="m12 5 7 7-7 7"></path>
                        </svg>
                    </button>
                </div>

                <div className="auth-footer-text">
                    Protected by AWS Cognito · <a href="#privacy">Privacy</a> · <a href="#terms">Terms</a>
                </div>
            </div>
        </div>
    );
}
