import { useState, useRef, useEffect } from 'react';
import { 
    FileText, 
    UploadCloud, 
    Search, 
    AlertCircle, 
    ArrowRight, 
    Sparkles, 
    Target, 
    FileSearch, 
    CheckCircle2, 
    XCircle, 
    Lightbulb, 
    Calendar, 
    TrendingUp, 
    GraduationCap, 
    Clock, 
    ArrowUpRight,
    Cpu,
    Download,
    Scale,
    Bot,
    Zap,
    BarChart,
    AlertTriangle
} from 'lucide-react';
import IconMorphLoader from './IconMorphLoader';
import ScoreCard from './ScoreCard';
import { analyzeResume, uploadResume, type AnalysisResult } from '../api/resume-analyser';

export default function ResumeAnalyser() {
    // --- State ---
    const [resumeFile, setResumeFile] = useState<File | null>(null);
    const [resumeText, setResumeText] = useState('');
    const [jobDesc, setJobDesc] = useState('');
    const [uploading, setUploading] = useState(false);
    const [analysing, setAnalysing] = useState(false);
    const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
    const [analysisErr, setAnalysisErr] = useState('');
    const [hasStarted, setHasStarted] = useState(false);
    const resumeFileRef = useRef<HTMLInputElement>(null);

    // --- Effects ---
    useEffect(() => {
        if (!resumeFile) return;

        async function extractText() {
            setUploading(true);
            try {
                const data = await uploadResume(resumeFile!);
                setResumeText(data.text_content);
            } catch (err: any) {
                console.warn("Extraction failed:", err);
                setAnalysisErr("Failed to extract text from file. Please ensure it's a valid PDF, DOCX, or TXT.");
            } finally {
                setUploading(false);
            }
        }

        extractText();
    }, [resumeFile]);

    // --- Handlers ---
    async function handleAnalyse() {
        if (!resumeText.trim()) { setAnalysisErr('Please upload a resume file first.'); return; }
        setAnalysing(true);
        setAnalysisErr('');
        setAnalysisResult(null);
        try {
            const result = await analyzeResume({
                resume_text: resumeText,
                job_description: jobDesc || null,
            });
            setAnalysisResult(result);
        } catch (e: any) {
            setAnalysisErr(e.message || 'Analysis failed. Make sure the resume-analyzer is running on port 8000.');
        } finally {
            setAnalysing(false);
        }
    }

    const reset = () => {
        setAnalysisResult(null);
        setResumeFile(null);
        setResumeText('');
        setAnalysisErr('');
    };

    return (
        <div className="service-container">
            <div className="service-card-static" style={{ marginBottom: '24px' }}>
                <div className="service-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                        <div className="icon-box-primary premium-icon-box" style={{ width: 60, height: 60, borderRadius: '18px' }}>
                            <FileText size={28} />
                        </div>
                        <div>
                            <h2 className="service-title" style={{ margin: 0 }}>Intelligence Mapping</h2>
                            <p className="service-subtitle" style={{ margin: '4px 0 0' }}>
                                AI-driven professional profile alignment & gap analysis
                            </p>
                        </div>
                    </div>
                    {analysisResult && (
                        <div style={{ display: 'flex', gap: 12 }}>
                            <button
                                className="btn-primary-premium"
                                style={{ height: 36, fontSize: 11, paddingInline: 16, borderRadius: 10, gap: 8 }}
                                onClick={() => window.print()}
                            >
                                <Download size={14} /> DOWNLOAD REPORT
                            </button>
                            <button
                                className="btn-primary-premium"
                                style={{ height: 36, fontSize: 11, paddingInline: 16, borderRadius: 10, gap: 8 }}
                                onClick={reset}
                            >
                                <ArrowRight size={14} style={{ transform: 'rotate(180deg)' }} /> NEW SCAN
                            </button>
                        </div>
                    )}
                </div>

                {!hasStarted ? (
                    <div className="resume-intro-container" style={{ animation: 'slideUp 0.6s cubic-bezier(0.16, 1, 0.3, 1)' }}>
                        <div className="resume-intro-grid">
                            {/* Left Column - Content */}
                            <div className="resume-intro-content">
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 16px', background: 'rgba(139, 92, 246, 0.1)', borderRadius: 20, color: 'var(--color-primary)', fontWeight: 800, fontSize: 11, letterSpacing: 1, marginBottom: 24 }}>
                                    <Sparkles size={14} /> AI-POWERED ANALYSIS
                                </div>
                                
                                <h1 style={{ fontSize: 40, lineHeight: 1.1, fontWeight: 800, color: 'inherit', margin: '0 0 20px', letterSpacing: '-1px' }}>
                                    Intelligent Resume <span style={{ background: 'linear-gradient(135deg, var(--color-primary), var(--color-secondary))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Profiling Scanner</span>
                                </h1>
                                
                                <p style={{ fontSize: 15, color: 'var(--color-text-muted)', lineHeight: 1.6, marginBottom: 32, maxWidth: 480 }}>
                                    Elevate your career trajectory. Our proprietary semantic engine scans your professional profile against target enterprise roles, identifying critical skill gaps and guaranteeing ATS compliance before you apply.
                                </p>

                                <div className="intro-feature-list" style={{ display: 'flex', flexDirection: 'column', gap: 20, marginBottom: 40 }}>
                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#10B981', padding: 12, borderRadius: 14 }}>
                                            <FileSearch size={20} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>ATS Robustness Edge</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Evaluate layout compatibility and keyword density to ensure frictionless passage through modern enterprise applicant trackers.</p>
                                        </div>
                                    </div>
                                    
                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(139, 92, 246, 0.1)', color: 'var(--color-primary)', padding: 12, borderRadius: 14 }}>
                                            <Target size={20} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Semantic Skill Mapping</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Score your documented capabilities against target job descriptions to mathematically calculate your exact semantic fit.</p>
                                        </div>
                                    </div>

                                    <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                        <div className="feature-icon" style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--color-coral)', padding: 12, borderRadius: 14 }}>
                                            <TrendingUp size={20} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Actionable Upskilling Pathways</h4>
                                            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Generate dynamic learning roadmaps targeting specific weaknesses, converting rejection vectors into your strongest assets.</p>
                                        </div>
                                    </div>
                                </div>

                                <button 
                                    className="btn-primary-premium"
                                    onClick={() => setHasStarted(true)}
                                    style={{ padding: '0 32px', height: 50, fontSize: 14, fontWeight: 800, borderRadius: 14, display: 'inline-flex', alignItems: 'center', gap: 12, boxShadow: '0 10px 30px -10px var(--color-primary)', border: 'none', cursor: 'pointer', color: 'white', background: 'var(--color-primary)' }}
                                >
                                    INITIATE PROFILE SETUP <ArrowRight size={18} />
                                </button>
                            </div>

                            {/* Right Column - Image */}
                            <div className="resume-intro-visual" style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: 'auto' }}>
                                <div className="glow-orb" style={{ position: 'absolute', width: 300, height: 300, background: 'var(--color-primary)', filter: 'blur(80px)', opacity: 0.15, borderRadius: '50%', zIndex: 0 }} />
                                <img 
                                    src="/resume-hero.png" 
                                    alt="AI Resume Scanning Isometric Art" 
                                    style={{ 
                                        width: '100%', 
                                        maxWidth: 400, 
                                        height: 'auto', 
                                        zIndex: 1, 
                                        position: 'relative', 
                                        animation: 'float 6s ease-in-out infinite' 
                                    }} 
                                />
                            </div>
                        </div>
                    </div>
                ) : !analysisResult ? (
                    <div className="input-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: 32 }}>
                        {/* Drag & Drop Zone */}
                        <div className="service-card">
                            <label className="adm-label" style={{ marginBottom: 12, display: 'block', fontWeight: 700, fontSize: 13, textTransform: 'uppercase', color: 'var(--color-primary)' }}>
                                STEP 1: UPLOAD BLUEPRINT
                            </label>
                            <div 
                                className="upload-dropzone premium-zone" 
                                onClick={() => resumeFileRef.current?.click()}
                                style={{
                                    border: '2px dashed rgba(139, 92, 246, 0.3)',
                                    borderRadius: '24px',
                                    padding: '60px 20px',
                                    textAlign: 'center',
                                    cursor: 'pointer',
                                    background: 'rgba(139, 92, 246, 0.02)',
                                    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                    position: 'relative',
                                    overflow: 'hidden'
                                }}
                                onDragOver={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--color-primary)'; e.currentTarget.style.background = 'rgba(139, 92, 246, 0.08)'; }}
                                onDragLeave={e => { e.preventDefault(); e.currentTarget.style.borderColor = 'rgba(139, 92, 246, 0.3)'; e.currentTarget.style.background = 'rgba(139, 92, 246, 0.02)'; }}
                                onDrop={e => {
                                    e.preventDefault();
                                    const file = e.dataTransfer.files[0];
                                    if (file) setResumeFile(file);
                                }}
                            >
                                <input type="file" ref={resumeFileRef} style={{ display: 'none' }} accept=".pdf,.doc,.docx,.txt" onChange={e => setResumeFile(e.target.files?.[0] || null)} />
                                <div style={{ color: 'var(--color-primary)', marginBottom: 20 }} className="upload-icon-anim">
                                    <UploadCloud size={52} strokeWidth={1.5} />
                                </div>
                                <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700 }}>{resumeFile ? resumeFile.name : 'Select Professional Profile'}</h3>
                                <p style={{ margin: 0, fontSize: 14, color: 'var(--color-text-muted)', maxWidth: '200px', marginInline: 'auto' }}>
                                    PDF, DOCX, or TXT accepted for neural extraction
                                </p>
                                {uploading && (
                                    <div className="scan-overlay" style={{ position: 'absolute', inset: 0, background: 'rgba(15, 23, 42, 0.9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}>
                                        <div className="scan-line" />
                                        <p style={{ color: 'var(--color-primary)', fontWeight: 700, marginTop: 16 }}>SCANNING CONTENT...</p>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Job Description */}
                        <div className="service-card">
                            <label className="adm-label" style={{ marginBottom: 12, display: 'block', fontWeight: 700, fontSize: 13, textTransform: 'uppercase', color: 'var(--color-primary)' }}>
                                STEP 2: TARGET PARAMETERS (OPTIONAL)
                            </label>
                            <textarea 
                                className="glass-input" 
                                rows={8} 
                                style={{ 
                                    background: 'transparent', 
                                    borderRadius: '16px', 
                                    padding: '0',
                                    border: 'none',
                                    fontSize: 14,
                                    resize: 'none',
                                    height: '200px',
                                    width: '100%',
                                    outline: 'none',
                                    color: 'inherit'
                                }}
                                placeholder="Paste the target role description for neural alignment analytics..." 
                                value={jobDesc} 
                                onChange={e => setJobDesc(e.target.value)} 
                            />
                        </div>

                        {/* Action Button */}
                        <div style={{ gridColumn: 'span 2', marginTop: 8 }}>
                            <button 
                                className="btn-primary-premium" 
                                style={{ 
                                    width: '100%', 
                                    height: 56, 
                                    fontSize: 18, 
                                    fontWeight: 700,
                                    borderRadius: '16px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 12,
                                    boxShadow: '0 10px 30px -10px var(--color-primary)'
                                }} 
                                onClick={handleAnalyse} 
                                disabled={analysing || uploading || !resumeText.trim()}
                            >
                                {analysing ? (
                                    <>
                                        <IconMorphLoader size="sm" inline /> MAPPING DATA LATTICE...
                                    </>
                                ) : (
                                    <>
                                        <Search size={22} /> INITIATE INTELLIGENCE SCAN
                                    </>
                                )}
                            </button>
                            {analysisErr && (
                                <div className="status-banner status-err" style={{ marginTop: 20, borderRadius: 16, padding: '16px 20px' }}>
                                    <AlertCircle size={18} /> <strong>SCAN ERROR:</strong> {analysisErr}
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="analysis-results-area" style={{ animation: 'slideUp 0.6s cubic-bezier(0.16, 1, 0.3, 1)' }}>
                        {/* ── Dashboard Header Grid ── */}
                        <div className="results-hero-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 1fr) 1.5fr 1.5fr', gap: 20, marginBottom: 24 }}>
                            {/* Main Score - Circular Focus */}
                            <div className="glass-card hero-score-card" style={{ padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: 12 }}>
                                    <ScoreCard score={analysisResult!.scores.overall_score} size="lg" label="" />
                                </div>
                                <h4 style={{ margin: '12px 0 4px', fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, opacity: 0.6 }}>IQ SCORE</h4>
                                <div style={{ fontSize: 10, fontWeight: 800, padding: '2px 10px', borderRadius: 20, background: 'rgba(255,255,255,0.05)', color: 'var(--color-primary)' }}>
                                    ELITE
                                </div>
                            </div>

                            {/* Job Match Percentage */}
                            <div className="glass-card" style={{ padding: 24 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                                    <Target size={18} className="text-primary" />
                                    <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Compatibility</h4>
                                </div>
                                <div className="stat-progress-bar" style={{ height: 6, background: 'rgba(255,255,255,0.05)', borderRadius: 3, marginBottom: 12 }}>
                                    <div style={{ height: '100%', width: `${analysisResult.scores.job_match_percentage}%`, background: 'var(--color-primary)', borderRadius: 3, boxShadow: '0 0 10px var(--color-primary)' }} />
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                                    <span style={{ fontSize: 22, fontWeight: 800 }}>{analysisResult.scores.job_match_percentage}%</span>
                                    <span style={{ fontSize: 11, opacity: 0.5 }}>Semantic Fit</span>
                                </div>
                            </div>

                            {/* ATS Score */}
                            <div className="glass-card" style={{ padding: 24 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                                    <FileSearch size={18} style={{ color: '#10B981' }} />
                                    <h4 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>ATS Robustness</h4>
                                </div>
                                <div className="stat-progress-bar" style={{ height: 6, background: 'rgba(255,255,255,0.05)', borderRadius: 3, marginBottom: 12 }}>
                                    <div style={{ height: '100%', width: `${analysisResult.scores.ats_score}%`, background: '#10B981', borderRadius: 3, boxShadow: '0 0 10px #10B981' }} />
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                                    <span style={{ fontSize: 22, fontWeight: 800 }}>{analysisResult.scores.ats_score}/100</span>
                                    <span style={{ fontSize: 11, opacity: 0.5 }}>Robustness Score</span>
                                </div>
                            </div>
                        </div>


                        {/* ── Intelligence Grid ── */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginBottom: 24 }}>
                            {/* Skills Mapping Component */}
                            <div className="glass-card-premium" style={{ padding: 24 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
                                    <Sparkles size={18} className="text-primary" />
                                    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Neural Skill Mapping</h4>
                                </div>
                                
                                <div style={{ display: 'grid', gap: 20 }}>
                                    <div>
                                        <p style={{ fontSize: 10, fontWeight: 800, color: 'var(--color-mint)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'currentColor' }} /> Domain Strengths
                                        </p>
                                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                            {(() => {
                                                const matched = new Set<string>();
                                                analysisResult!.extracted_skills?.filter(s => s.matched).forEach(s => matched.add(s.name));
                                                return Array.from(matched).length > 0
                                                    ? Array.from(matched).map(s => <span key={s} className="premium-skill-chip positive" style={{ fontSize: 11, padding: '4px 10px' }}><CheckCircle2 size={10} /> {s}</span>)
                                                    : <span className="empty-text">No verified domain skills identified.</span>
                                            })()}
                                        </div>
                                    </div>

                                    <div>
                                        <p style={{ fontSize: 10, fontWeight: 800, color: 'var(--color-coral)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'currentColor' }} /> Requirement Gaps
                                        </p>
                                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                            {(() => {
                                                const missing = new Set<string>();
                                                analysisResult!.skill_gaps?.forEach(g => g.missing_skills?.forEach(s => missing.add(s)));
                                                return Array.from(missing).length > 0
                                                    ? Array.from(missing).map(s => <span key={s} className="premium-skill-chip negative" style={{ fontSize: 11, padding: '4px 10px' }}><XCircle size={10} /> {s}</span>)
                                                    : <span className="empty-text">No gaps detected.</span>
                                            })()}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Executive Summary optimized internal grid */}
                            <div className="glass-card-premium" style={{ padding: 24, height: '100%' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
                                    <TrendingUp size={18} className="text-primary" />
                                    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Intelligence Summary</h4>
                                </div>
                                
                                {(() => {
                                    const s = analysisResult!.summary;
                                    const isValid = (val: any) => val && val !== "None" && val !== "null";
                                    
                                    if (s && typeof s === 'object') {
                                        const fields = [
                                            { label: 'VERDICT', val: s.verdict, icon: <Scale size={14} />, color: 'var(--color-primary)' },
                                            { label: 'ATS', val: s.ats_compatibility, icon: <Bot size={14} />, color: '#10B981' },
                                            { label: 'STRENGTHS', val: s.strengths, icon: <Zap size={14} />, color: 'var(--color-mint)' },
                                            { label: 'GAPS', val: s.critical_gaps, icon: <AlertTriangle size={14} />, color: 'var(--color-coral)' },
                                            { label: 'COMPETITION', val: s.competition, icon: <BarChart size={14} />, color: '#8B5CF6' },
                                            { label: 'TIMELINE', val: s.timeline, icon: <Clock size={14} />, color: '#F59E0B' },
                                            { label: 'NEXT STEPS', val: s.next_steps, icon: <Target size={14} />, color: 'var(--color-secondary)' },
                                            { label: 'BOTTOM LINE', val: s.bottom_line, icon: <Lightbulb size={14} />, color: '#FBBF24', bold: true },
                                        ];

                                        const activeFields = fields.filter(f => isValid(f.val));

                                        return (
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, height: 'calc(100% - 40px)' }}>
                                                {activeFields.map((f, i) => (
                                                    <div key={i} style={{ 
                                                        background: 'rgba(255,255,255,0.02)', 
                                                        borderRadius: 12, 
                                                        padding: 12,
                                                        border: '1px solid rgba(255,255,255,0.05)',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        justifyContent: 'center',
                                                        gridColumn: f.bold ? 'span 2' : 'span 1'
                                                    }}>
                                                        <div style={{ fontSize: 9, fontWeight: 800, color: f.color, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                                                            <span>{f.icon}</span> {f.label}
                                                        </div>
                                                        <p style={{ margin: 0, fontSize: 11, lineHeight: 1.4, fontWeight: f.bold ? 700 : 400, opacity: 0.8 }}>
                                                            {f.val}
                                                        </p>
                                                    </div>
                                                ))}
                                            </div>
                                        );
                                    }
                                    
                                    return <p className="empty-text">Intelligence metrics in preparation.</p>;
                                })()}
                            </div>
                        </div>

                        {/* ── Bottom Section: Action Plan & Experience ── */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 24, marginBottom: 32 }}>
                            {/* Action Plan */}
                            <div className="glass-card-premium" style={{ padding: 24 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
                                    <Lightbulb size={18} style={{ color: '#FBBF24' }} />
                                    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Strategic Action Plan</h4>
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                    {analysisResult!.improvements && analysisResult!.improvements.length > 0 ? (
                                        analysisResult!.improvements.slice(0, 4).map((imp, i) => (
                                            <div key={i} className="improvement-card-premium" style={{ padding: '12px 16px', borderRadius: 14 }}>
                                                <div className={`priority-tag ${imp.priority}`} style={{ fontSize: 9 }}>
                                                    {imp.priority}
                                                </div>
                                                <div style={{ flex: 1 }}>
                                                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 2 }}>{imp.issue}</div>
                                                    <div style={{ opacity: 0.6, fontSize: 12 }}>{imp.suggestion}</div>
                                                </div>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="improvement-card-premium" style={{ justifyContent: 'center' }}>
                                            <p className="empty-text" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={16} /> Optimization complete. No critical issues detected.</p>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                                {(() => {
                                    const eg = analysisResult!.experience_gap;
                                    const isValid = (val: any) => val && val !== "None" && val !== "null";
                                    if (!eg || !isValid(eg.required)) return null;

                                    return (
                                        <div className="glass-card-premium" style={{ padding: 24 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                                                <Calendar size={18} className="text-primary" />
                                                <h4 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Experience Metric</h4>
                                            </div>
                                            <div className="experience-metric-box" style={{ background: 'rgba(255,255,255,0.02)', borderRadius: 12, padding: 12 }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                                    <div style={{ textAlign: 'center', flex: 1 }}>
                                                        <span style={{ display: 'block', fontSize: 9, opacity: 0.5, textTransform: 'uppercase' }}>Target</span>
                                                        <span style={{ fontSize: 16, fontWeight: 800 }}>{eg.required}</span>
                                                    </div>
                                                    <div style={{ width: 1, background: 'rgba(255,255,255,0.1)' }} />
                                                    <div style={{ textAlign: 'center', flex: 1 }}>
                                                        <span style={{ display: 'block', fontSize: 9, opacity: 0.5, textTransform: 'uppercase' }}>Current</span>
                                                        <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--color-coral)' }}>{eg.current}</span>
                                                    </div>
                                                </div>
                                                <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4 }}>{eg.gap_description}</p>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* Micro Analysis Placeholder or Extra Card */}
                                <div className="glass-card-premium" style={{ padding: 24, flex: 1, background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.05) 0%, rgba(139, 92, 246, 0) 100%)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                                        <Cpu size={16} className="text-secondary" />
                                        <h5 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Neural Diagnostics</h5>
                                    </div>
                                    <p style={{ margin: 0, fontSize: 12, opacity: 0.6, lineHeight: 1.5 }}>
                                        PRISM AI has calibrated your professional trajectory based on 50+ weighted industry vectors.
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* ── Learning Path Timeline ── */}
                        {analysisResult!.learning_path && analysisResult!.learning_path.length > 0 && (
                            <div className="glass-card-premium" style={{ padding: 32, marginBottom: 40 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 32 }}>
                                    <TrendingUp size={22} className="text-primary" />
                                    <h4 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Neural Skill Transition Path</h4>
                                </div>
                                <div className="premium-timeline">
                                    {analysisResult!.learning_path.map((path, idx) => (
                                        <div key={idx} className="timeline-node">
                                            <div className="node-marker">
                                                <div className="inner-dot" />
                                                {idx < analysisResult.learning_path.length - 1 && <div className="node-line" />}
                                            </div>
                                            <div className="node-content">
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                                    <span className="node-week">{path.week.toUpperCase()}</span>
                                                    <span className="node-badge"><Clock size={12} /> {path.duration}</span>
                                                </div>
                                                <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>{path.skill}</div>
                                                <div style={{ fontSize: 14, opacity: 0.6 }}>
                                                    <GraduationCap size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                                                    {path.course}
                                                </div>
                                                <div className="node-outcome">
                                                    <strong>EXPECTED OUTCOME:</strong> {path.outcome}
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* ── Resources Grid ── */}
                        {analysisResult!.course_recommendations && analysisResult!.course_recommendations.length > 0 && (
                            <div style={{ marginBottom: 40 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
                                    <GraduationCap size={22} className="text-secondary" />
                                    <h4 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Intelligence Resource Acquisition</h4>
                                </div>
                                <div className="premium-course-grid">
                                    {analysisResult!.course_recommendations.map((course, idx) => (
                                        <div key={idx} className="glass-card course-card-premium">
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                                <span className="platform-tag">{course.platform}</span>
                                                <span className="level-tag">{course.level}</span>
                                            </div>
                                            <h5 style={{ margin: '0 0 8px', fontSize: 16, lineHeight: 1.3, fontWeight: 700 }}>{course.title}</h5>
                                            <div style={{ fontSize: 12, opacity: 0.5, marginBottom: 20 }}>Vector Focus: {course.skill}</div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' }}>
                                                <span style={{ fontSize: 13, fontWeight: 600 }}><Clock size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} /> {course.duration}</span>
                                                <a href={course.url} target="_blank" rel="noopener noreferrer" className="btn-launch">
                                                    ACQUIRE <ArrowUpRight size={14} />
                                                </a>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        </div>
                )}
            </div>


            <style>{`
                .resume-intro-container {
                    padding: 20px 0;
                    color: inherit;
                }
                .resume-intro-grid {
                    display: grid;
                    grid-template-columns: 1.2fr 1fr;
                    gap: 40px;
                    align-items: center;
                }
                @media (max-width: 900px) {
                    .resume-intro-grid {
                        grid-template-columns: 1fr;
                        gap: 40px;
                    }
                    .resume-intro-visual { order: -1; }
                }
                .premium-zone:hover {
                    box-shadow: 0 0 30px rgba(139, 92, 246, 0.1);
                    transform: translateY(-2px);
                }
                .upload-icon-anim {
                    animation: float 3s ease-in-out infinite;
                }
                @keyframes float {
                    0%, 100% { transform: translateY(0); }
                    50% { transform: translateY(-10px); }
                }
                .scan-line {
                    width: 100%;
                    height: 2px;
                    background: linear-gradient(90deg, transparent, var(--color-primary), transparent);
                    position: absolute;
                    top: 0;
                    animation: scan 2s linear infinite;
                }
                @keyframes scan {
                    from { top: 0; }
                    to { top: 100%; }
                }
                .premium-skill-chip {
                    padding: 8px 16px;
                    border-radius: 12px;
                    font-size: 13px;
                    font-weight: 700;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    backdrop-filter: blur(8px);
                }
                .premium-skill-chip.positive {
                    background: rgba(16, 185, 129, 0.1);
                    color: #10B981;
                    border: 1px solid rgba(16, 185, 129, 0.2);
                }
                .premium-skill-chip.negative {
                    background: rgba(239, 68, 68, 0.1);
                    color: #EF4444;
                    border: 1px solid rgba(239, 68, 68, 0.2);
                }
                .improvement-card-premium {
                    background: rgba(255, 255, 255, 0.03);
                    border: 1px solid rgba(255, 255, 255, 0.05);
                    border-radius: 16px;
                    padding: 16px;
                    display: flex;
                    align-items: center;
                    gap: 16px;
                    transition: 0.2s;
                }
                .improvement-card-premium:hover {
                    border-color: rgba(255, 255, 255, 0.1);
                    background: rgba(255, 255, 255, 0.05);
                }
                .priority-tag {
                    padding: 4px 10px;
                    border-radius: 8px;
                    font-size: 10px;
                    font-weight: 800;
                }
                .priority-tag.high { background: rgba(239, 68, 68, 0.2); color: #EF4444; }
                .priority-tag.medium { background: rgba(245, 158, 11, 0.2); color: #F59E0B; }
                .priority-tag.low { background: rgba(59, 130, 246, 0.2); color: #3B82F6; }

                .premium-timeline {
                    position: relative;
                    padding-left: 20px;
                }
                .timeline-node {
                    position: relative;
                    padding-bottom: 32px;
                }
                .node-marker {
                    position: absolute;
                    left: -20px;
                    top: 5px;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    height: 100%;
                }
                .inner-dot {
                    width: 14px;
                    height: 14px;
                    border-radius: 50%;
                    background: var(--color-primary);
                    box-shadow: 0 0 10px var(--color-primary);
                    z-index: 2;
                }
                .node-line {
                    width: 2px;
                    flex: 1;
                    background: linear-gradient(to bottom, var(--color-primary), transparent);
                    margin-top: 4px;
                }
                .node-content {
                    background: rgba(255,255,255,0.02);
                    border: 1px solid rgba(255,255,255,0.05);
                    border-radius: 20px;
                    padding: 20px;
                    transition: 0.3s;
                }
                .node-content:hover {
                    transform: translateX(10px);
                    background: rgba(255,255,255,0.04);
                }
                .node-week { font-size: 12px; font-weight: 800; color: var(--color-primary); }
                .node-badge { background: rgba(255,255,255,0.05); padding: 4px 10px; border-radius: 10px; font-size: 11px; font-weight: 600; }
                .node-outcome {
                    margin-top: 16px;
                    padding: 10px 16px;
                    background: rgba(139, 92, 246, 0.1);
                    border-radius: 12px;
                    font-size: 12px;
                }

                .premium-course-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
                    gap: 20px;
                }
                .course-card-premium {
                    padding: 24px;
                    border-radius: 20px;
                    border: 1px solid rgba(255,255,255,0.05);
                    display: flex;
                    flex-direction: column;
                    transition: 0.3s;
                }
                .course-card-premium:hover {
                    transform: translateY(-5px);
                    background: rgba(255,255,255,0.04);
                    border-color: rgba(255,255,255,0.1);
                }
                .platform-tag { font-size: 11px; font-weight: 800; color: var(--color-primary); background: rgba(139, 92, 246, 0.1); padding: 4px 10px; border-radius: 8px; }
                .level-tag { font-size: 11px; opacity: 0.6; }
                .btn-launch {
                    background: var(--color-primary);
                    color: white;
                    padding: 8px 16px;
                    border-radius: 12px;
                    font-size: 12px;
                    font-weight: 800;
                    text-decoration: none;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    box-shadow: 0 4px 15px rgba(139, 92, 246, 0.3);
                }
                .btn-launch:hover {
                    transform: scale(1.05);
                    box-shadow: 0 6px 20px rgba(139, 92, 246, 0.4);
                }
            `}</style>
        </div>
    );
}
