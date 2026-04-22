import NavBar from '../components/NavBar';
import ScoreCard, { getInterpolatedScoreColor } from '../components/ScoreCard';
import { useAuth } from '../auth/AuthContext';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { getMyProfile, updateMyProfile, saveAssessmentScore, getMyDomainScores, getPeerComparison, getPeerProfile, getGameActivity, getAvatarUploadUrl } from '../api/student';
import { prismEngine } from '../api/prism_engine';
import type { StudentProfile, ProfileUpdatePayload, DomainScore, PeerComparison, StreakData } from '../api/student';
import { getGlobalRankings } from '../api/admin';
import type { Analytics } from '../api/admin';
import { getConfig } from '../api/client';
import SettingsTab from '../components/SettingsTab';
import ResumeAnalyser from '../components/ResumeAnalyser';
import FeedTab from '../components/admin/FeedTab';
import GamesTab from '../components/GamesTab';
import AptitudePractice from '../components/AptitudePractice';
import PromotionCarousel from '../components/PromotionCarousel';
import AIInterview from '../components/AIInterview';
import AssessmentResumeStage from '../components/AssessmentResumeStage';
import AssessmentTechnicalStage from '../components/AssessmentTechnicalStage';
import AssessmentResultPage from '../components/AssessmentResultPage';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList } from 'recharts';
import illustrationAnalytics from '../assets/illustration-analytics.png';
import {
    Target,
    FileText,
    Mic,
    Brain,
    Flame,
    Gamepad2,
    Trophy,
    BarChart3,
    Award,
    ArrowRight,
    Sparkles,
    TrendingUp,
    MapPin,
    Mail,
    Link2,
    Globe,
    X,
    MessageSquare,
    Lightbulb,
    Camera,
    Save,
    UserCircle2,
    Users,
    GraduationCap,
    Briefcase,
    Building2,
    User,
    ArrowUp,
    Cpu,
    ShieldAlert,
    AlertCircle,
    ChevronDown,
    Loader2
} from 'lucide-react';
import IconMorphLoader from '../components/IconMorphLoader';
import UserAvatar from '../components/UserAvatar';

type Tab = 'dashboard' | 'profile' | 'assessment' | 'resume-analyser' | 'interview' | 'feed' | 'games' | 'settings' | 'aptitude' | 'rankings' | 'insights' | 'domain-expertise';

const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const DOMAIN_METADATA: Record<string, { desc: string; icon: React.ReactNode }> = {
    'da': {
        desc: 'Insights, statistics, and pattern recognition.',
        icon: <BarChart3 size={24} />
    },
    'aiml': {
        desc: 'Neural networks, predictive models, and LLMs.',
        icon: <Brain size={24} />
    },
    'cloud': {
        desc: 'AWS, Azure, and distributed cloud computing.',
        icon: <Cpu size={24} />
    },
    'devops': {
        desc: 'CI/CD, automation, and infrastructure as code.',
        icon: <Target size={24} />
    },
    'cbs': {
        desc: 'Security audits, network defense, and ethical hacking.',
        icon: <ShieldAlert size={24} />
    },
    'fullstack': {
        desc: 'Web development and full-stack architecture.',
        icon: <Globe size={24} />
    }
};

const DEFAULT_METADATA = {
    desc: 'Professional assessment pipeline.',
    icon: <Briefcase size={24} />
};

export default function StudentDashboard() {
    const { setUserInfo } = useAuth();
    const [tab, setTab] = useState<Tab>('dashboard');
    const [profile, setProfile] = useState<StudentProfile | null>(null);
    const [profileForm, setProfileForm] = useState<ProfileUpdatePayload>({});
    const [profileLoading, setProfileLoading] = useState(true);
    const [profileSaving, setProfileSaving] = useState(false);
    const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
    const [uploadingAvatar, setUploadingAvatar] = useState(false);

    // Dynamic System Config
    // Start mapping configs
    const [domains, setDomains] = useState<{ id: string; name: string }[]>([]);
    const [peerComparison, setPeerComparison] = useState<PeerComparison | null>(null);
    const [globalAnalytics, setGlobalAnalytics] = useState<Analytics | null>(null);

    const [domainScores, setDomainScores] = useState<DomainScore[]>([]);
    const [scoresLoading, setScoresLoading] = useState(false);

    // Peer Profile View State
    const [peerProfile, setPeerProfile] = useState<Partial<StudentProfile> | null>(null);
    const [peerLoading, setPeerLoading] = useState(false);
    const [peerErr, setPeerErr] = useState('');
    const [globalPeerRank, setGlobalPeerRank] = useState<number | undefined>(undefined);

    // Interview state

    // Streak state for dashboard widget
    const [streak, setStreak] = useState<StreakData | null>(null);
    const [streakLoading, setStreakLoading] = useState(true);
    const [showScrollTop, setShowScrollTop] = useState(false);

    // Reset to top whenever a new sidebar tab is selected.
    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        document
            .querySelectorAll<HTMLElement>('.content-area, .adm-main, .adm-page-content')
            .forEach((el) => el.scrollTo({ top: 0, left: 0, behavior: 'auto' }));
    }, [tab]);

    // --- Smooth Scroll Logic for Sidebar Anchor Links ---
    useEffect(() => {
        if (tab === 'rankings' || tab === 'insights' || tab === 'domain-expertise') {
            const targetId = tab === 'rankings' ? 'rankings-section' :
                tab === 'insights' ? 'insights-section' :
                    'expertise-section';

            // Switch back to dashboard tab first
            setTab('dashboard');

            // Small timeout to ensure DOM is ready if we weren't already on dashboard
            setTimeout(() => {
                const element = document.getElementById(targetId);
                if (element) {
                    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }, 100);
        }
    }, [tab]);

    const [assessmentScores, setAssessmentScores] = useState<{
        resume?: any;
        aptitude?: number;
        technical?: number;
        interview?: number;
        resumeText?: string;
    }>({});
    const [assessmentStep, setAssessmentStep] = useState<'landing' | 'intro' | 'resume' | 'aptitude' | 'technical' | 'interview' | 'result'>('landing');
    const [interviewPhase, setInterviewPhase] = useState<string>('intro'); // Internal tracking of the AIInterview state
    const interviewPhaseRef = useRef<string>('intro');
    const [assessmentDomain, setAssessmentDomain] = useState<string>('General Programming');
    const [assessmentDomainId, setAssessmentDomainId] = useState<string>('');
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [isDisqualified, setIsDisqualified] = useState(false);
    const [activationTimer, setActivationTimer] = useState(false);

    // ── Proctoring: 2-warning system ──────────────────────────────────────
    const MAX_WARNINGS = 2;
    const [warningCount, setWarningCount] = useState(0);
    const [showWarningModal, setShowWarningModal] = useState<string | null>(null); // violation type or null
    const [showFullscreenReturnModal, setShowFullscreenReturnModal] = useState(false);
    const [showFullscreenGuidanceOnly, setShowFullscreenGuidanceOnly] = useState(false);
    const [showExitConfirmModal, setShowExitConfirmModal] = useState(false);
    const warningsRef = useRef(0);
    const lastMalpracticeTime = useRef<Record<string, number>>({});
    const COOLDOWN_MS = 5000;

    // Reset proctoring state on tab/user change
    useEffect(() => {
        setIsDisqualified(false);
        setActivationTimer(false);
        setWarningCount(0);
        warningsRef.current = 0;
        setShowWarningModal(null);
        setShowFullscreenReturnModal(false);
        setShowFullscreenGuidanceOnly(false);
        lastMalpracticeTime.current = {};
    }, [tab, profile?.user_id]);

    // ── Load profile & config ───────────────────────────────────────────────
    const loadProfile = useCallback(async () => {
        setProfileLoading(true);
        try {
            const p = await getMyProfile();
            setProfile(p);
            setUserInfo(prev => ({
                ...(prev || {}),
                user_id: p.user_id,
                email: p.email,
                full_name: p.full_name,
                reg_no: p.reg_no,
                department_id: p.department_id,
                avatar_url: p.avatar_url,
            }));
            setProfileForm({
                phone: p.phone || '',
                personal_email: p.personal_email || '',
                date_of_birth: p.date_of_birth || '',
                gender: p.gender || '',
                blood_group: p.blood_group || '',
                address: p.address || '',
                city: p.city || '',
                state: p.state || '',
                pincode: p.pincode || '',
                father_name: p.father_name || '',
                mother_name: p.mother_name || '',
                parent_phone: p.parent_phone || '',
                year_of_study: p.year_of_study || undefined,
                semester: p.semester || undefined,
                current_cgpa: p.current_cgpa || undefined,
                tenth_percentage: p.tenth_percentage || undefined,
                twelfth_percentage: p.twelfth_percentage || undefined,
                diploma_percentage: p.diploma_percentage || undefined,
                backlogs: p.backlogs || 0,
                skills: p.skills || '',
                linkedin_url: p.linkedin_url || '',
                github_url: p.github_url || '',
                portfolio_url: p.portfolio_url || '',
                bio: p.bio || '',
                placement_willing: p.placement_willing || false,
                show_game_badge: p.show_game_badge !== false, // default true
                avatar_url: p.avatar_url || '',
            });
            // Pre-populate streak from stored profile value so it doesn't flicker to 0 on login.
            // getGameActivity() below will overwrite this with a freshly calculated value.
            if (p.streak_count !== undefined) {
                setStreak(prev => prev ?? {
                    streak_count: p.streak_count ?? 0,
                    last_activity_date: '',
                    streak_start_date: '',
                });
            }
        } catch {
            // Profile may not exist yet for newly created users
        } finally {
            setProfileLoading(false);
        }
    }, [setUserInfo]);

    const openPeerProfile = async (userId: string) => {
        setPeerLoading(true);
        setPeerErr('');
        setGlobalPeerRank(undefined);
        try {
            const [p, ranking] = await Promise.all([
                getPeerProfile(userId),
                getGlobalRankings().catch(() => null),
            ]);
            setPeerProfile(p);
            if (ranking) {
                const r = ranking.students.find(s => s.user_id === userId)?.rank;
                setGlobalPeerRank(r);
            }
        } catch (err: any) {
            setPeerErr(err?.response?.data?.message || "Failed to load peer profile.");
        } finally {
            setPeerLoading(false);
        }
    };

    const loadDomainScores = useCallback(async () => {
        setScoresLoading(true);
        try {
            const res = await getMyDomainScores();
            setDomainScores(res.domain_scores);
        } catch {
            setDomainScores([]);
        } finally {
            setScoresLoading(false);
        }
    }, []);

    const loadConfig = useCallback(async () => {
        try {
            const cfg = await getConfig();
            setDomains(cfg.domains || []);
        } catch (err) {
            console.error("Failed to load system config:", err);
            setDomains([]);
        }
    }, []);

    const loadPeerComparison = useCallback(async () => {
        // Load Peer Comparison
        try {
            const peers = await getPeerComparison();
            setPeerComparison(peers);
        } catch (err: any) {
            console.error("Peer Comparison Error:", err);
            const msg = err?.response?.data?.message || err.message;
            setPeerComparison({ message: msg } as any);
        }

        // Load Global Rankings Independently
        try {
            const global = await getGlobalRankings();
            setGlobalAnalytics(global);
        } catch (err: any) {
            console.error("Global Rankings Error:", err);
        }
    }, []);

    const fetchDashboardData = () => {
        loadProfile();
        loadDomainScores();
        loadConfig();
        loadPeerComparison();
    };

    useEffect(() => {
        fetchDashboardData();

        // Load streak for dashboard widget.
        // Profile will set an initial value from stored streak_count first,
        // then this live calculation will overwrite it with the accurate current streak.
        getGameActivity()
            .then(res => {
                if (res.streak) {
                    setStreak(res.streak);
                    setUserInfo(prev => prev ? { ...prev, streak: res.streak?.streak_count } : null);
                }
            })
            .catch(() => { /* silently ignore; profile.streak_count is the fallback */ })
            .finally(() => setStreakLoading(false));
    }, [loadProfile, loadDomainScores, loadConfig, loadPeerComparison, setUserInfo]);

    useEffect(() => {
        const handleScroll = () => {
            if (window.scrollY > 400) {
                setShowScrollTop(true);
            } else {
                setShowScrollTop(false);
            }
        };
        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    // Sync rank into userInfo when globalAnalytics is loaded
    useEffect(() => {
        if (globalAnalytics && profile?.user_id) {
            const myRank = globalAnalytics.students.find(s => s.user_id === profile.user_id)?.rank;
            if (myRank) {
                setUserInfo(prev => prev ? { ...prev, rank: myRank } : null);
                setProfile(prev => prev ? { ...prev, rank: myRank } : null);
            }
        }
    }, [globalAnalytics, profile?.user_id, setUserInfo]);

    // ── Proctoring Logic: 2-warning system with persistent modals ─────────
    // Grace period before proctoring activates.
    // NOTE: 'resume' stage is intentionally EXCLUDED — file upload dialogs force
    // fullscreen exit (browser behaviour, not user malpractice). Proctoring resumes
    // from aptitude onwards.
    useEffect(() => {
        const exemptFromProctoring =
            assessmentStep === 'intro' ||
            assessmentStep === 'result' ||
            assessmentStep === 'resume' ||
            (assessmentStep === 'interview' && interviewPhase !== 'live');

        if (!exemptFromProctoring && !isDisqualified) {
            const timer = setTimeout(() => {
                setActivationTimer(true);
            }, 5000); // 5-second grace per stage transition
            return () => clearTimeout(timer);
        } else {
            setActivationTimer(false);
        }
    }, [assessmentStep, interviewPhase, isDisqualified]);

    // Core proctoring handler — counts warnings, shows modals, disqualifies at MAX_WARNINGS
    const handleProctorViolation = useCallback((type: string) => {
        const isInterviewLive = assessmentStep !== 'interview' || interviewPhaseRef.current === 'live';

        // Only active during proctored stages (not intro, result, or resume)
        if (
            assessmentStep === 'intro' ||
            assessmentStep === 'result' ||
            assessmentStep === 'resume' || // resume stage: file upload exits fullscreen by design
            !isInterviewLive ||
            isDisqualified ||
            !activationTimer
        ) return;

        // Cooldown: ignore same-type events within 5 seconds
        const now = Date.now();
        const last = lastMalpracticeTime.current[type] || 0;
        if (now - last < COOLDOWN_MS) return;
        lastMalpracticeTime.current[type] = now;

        // Deduplicate: visibilitychange + blur fire simultaneously on tab switch.
        // Only count ONE of them per switch — prefer tab_switch over focus_lost.
        if (type === 'focus_lost') {
            const lastTabSwitch = lastMalpracticeTime.current['tab_switch'] || 0;
            if (now - lastTabSwitch < 3000) {
                console.log('[PRISM-PROCTOR] Skipped focus_lost (already counted as tab_switch)');
                return;
            }
        }
        if (type === 'tab_switch') {
            const lastFocusLost = lastMalpracticeTime.current['focus_lost'] || 0;
            if (now - lastFocusLost < 3000) {
                // Already recorded as focus_lost — overwrite timestamp so tab_switch is canonical
                lastMalpracticeTime.current['focus_lost'] = 0;
            }
        }

        // Increment warning
        warningsRef.current += 1;
        const currentWarnings = warningsRef.current;
        setWarningCount(currentWarnings);
        console.log(`[PRISM-PROCTOR] ⚠️ ${type} — warning ${currentWarnings}/${MAX_WARNINGS}`);

        // Log to backend
        if (sessionId) {
            prismEngine.logProctorEvent(sessionId, type, { timestamp: new Date().toISOString() });
        }

        if (currentWarnings >= MAX_WARNINGS) {
            // DISQUALIFY
            setIsDisqualified(true);
            setShowFullscreenReturnModal(false);
            setShowWarningModal(null);
            if (sessionId) {
                prismEngine.logProctorEvent(sessionId, 'disqualified', {
                    timestamp: new Date().toISOString(),
                    reason: type,
                    total_violations: currentWarnings
                });
            }
            // Exit fullscreen on disqualification
            if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
        } else {
            // Show persistent warning modal
            setShowWarningModal(type);
        }
    }, [assessmentStep, isDisqualified, activationTimer, sessionId]);

    useEffect(() => {
        // Guard: don't listen at all on non-proctored stages
        if (
            assessmentStep === 'intro' ||
            assessmentStep === 'result' ||
            assessmentStep === 'resume' ||
            (assessmentStep === 'interview' && interviewPhase !== 'live')
        ) return;

        const handleFullscreenChange = () => {
            if (isDisqualified || !activationTimer) return;
            if (assessmentStep === 'interview' && interviewPhaseRef.current !== 'live') return;
            if (!document.fullscreenElement) {
                setShowFullscreenGuidanceOnly(false);
                setShowFullscreenReturnModal(true);
                handleProctorViolation('fullscreen_exit');
            }
        };

        const handleVisibilityChange = () => {
            if (isDisqualified || !activationTimer) return;
            if (assessmentStep === 'interview' && interviewPhaseRef.current !== 'live') return;
            if (document.visibilityState === 'hidden') {
                handleProctorViolation('tab_switch');
            }
        };

        const handleBlur = () => {
            if (isDisqualified || !activationTimer) return;
            if (assessmentStep === 'interview' && interviewPhaseRef.current !== 'live') return;
            handleProctorViolation('focus_lost');
        };

        const handleKeydown = (e: KeyboardEvent) => {
            if (isDisqualified || !activationTimer) return;
            if (assessmentStep === 'interview' && interviewPhaseRef.current !== 'live') return;
            const blocked = (
                (e.ctrlKey && ['a', 'c', 'v', 'u', 's', 'p'].includes(e.key.toLowerCase())) ||
                e.key === 'PrintScreen' || e.key === 'F12'
            );
            if (blocked) {
                e.preventDefault();
                handleProctorViolation('keyboard_shortcut');
            }
        };

        const handleCopy = (e: ClipboardEvent) => {
            if (isDisqualified || !activationTimer) return;
            if (assessmentStep === 'interview' && interviewPhaseRef.current !== 'live') return;
            e.preventDefault();
            handleProctorViolation('copy_paste');
        };

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('blur', handleBlur);
        document.addEventListener('keydown', handleKeydown);
        document.addEventListener('copy', handleCopy);
        document.addEventListener('paste', handleCopy);

        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('blur', handleBlur);
            document.removeEventListener('keydown', handleKeydown);
            document.removeEventListener('copy', handleCopy);
            document.removeEventListener('paste', handleCopy);
        };
    }, [assessmentStep, interviewPhase, isDisqualified, activationTimer, handleProctorViolation]);

    const returnToFullscreenFromModal = async () => {
        try { await document.documentElement.requestFullscreen(); } catch { }
        setShowFullscreenGuidanceOnly(false);
        setShowFullscreenReturnModal(false);
    };

    const [isStartingSession, setIsStartingSession] = useState(false);

    const handleStartAssessment = async (domainFromDb: { id: string; name: string }) => {
        try { await document.documentElement.requestFullscreen(); } catch { }
        setIsStartingSession(true);

        // domain.id IS the canonical identifier used everywhere (DynamoDB, Engine, UI)
        const domainId = domainFromDb.id;
        let createdSessionId: string | null = null;

        // Must be triggered by user gesture
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(err => {
                console.warn("Fullscreen manually rejected:", err);
            });
        }

        try {
            // Start engine session with the domain ID directly
            createdSessionId = await prismEngine.startSession(profile?.reg_no || 'STUDENT', domainId, profile?.user_id);
        } catch (err) {
            console.error("PRISM Engine not reachable. Assessment start aborted.", err);
            alert('Unable to start PRISM session. Please verify PRISM Engine URL/reachability and try again.');
        } finally {
            setIsStartingSession(false);
        }

        // Do not proceed unless the engine has created a real session.
        if (!createdSessionId) {
            return;
        }

        setSessionId(createdSessionId);
        setAssessmentDomainId(domainId);           // The DB-consistent key
        setAssessmentDomain(domainFromDb.name);    // Human-readable name for UI display only
        setAssessmentStep('resume');
    };

    const exitAssessment = () => {
        setTab('dashboard');
        setAssessmentStep('landing');
        setAssessmentScores({});
        setSessionId(null);
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => { });
        }
    };


    // ── Profile save ────────────────────────────────────────────────────────
    async function handleProfileSave(e?: React.SyntheticEvent) {
        if (e) e.preventDefault();
        setProfileSaving(true);
        setProfileMsg(null);
        try {
            await updateMyProfile(profileForm);
            setProfileMsg({ type: 'ok', msg: '✓ Profile updated successfully' });
            loadProfile();
        } catch (err: any) {
            setProfileMsg({ type: 'err', msg: `Error: ${err?.response?.data?.message ?? err.message}` });
        } finally {
            setProfileSaving(false);
        }
    }

    async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;

        // Basic validation
        if (!file.type.startsWith('image/')) {
            setProfileMsg({ type: 'err', msg: 'Please select an image file.' });
            return;
        }
        if (file.size > 2 * 1024 * 1024) { // 2MB limit
            setProfileMsg({ type: 'err', msg: 'Image size should be less than 2MB.' });
            return;
        }

        setUploadingAvatar(true);
        setProfileMsg(null);

        try {
            // 1. Get pre-signed URL
            const { upload_url, object_key } = await getAvatarUploadUrl();

            // 2. Upload to S3
            // We use fetch(PUT) for pre-signed URLs
            const uploadResp = await fetch(upload_url, {
                method: 'PUT',
                body: file,
                headers: {
                    'Content-Type': file.type,
                },
            });

            if (!uploadResp.ok) throw new Error('S3 Upload failed');

            // 3. Construct public URL (assuming bucket is configured for it or we use the key)
            // For PRISM, we'll store the object key or the full URL. 
            // The user-service will handle this. We'll send the URL back to profile.
            const avatarUrl = `https://prism-profile-pics.s3.ap-south-1.amazonaws.com/${object_key}`;

            // 4. Update Profile
            await updateMyProfile({ avatar_url: avatarUrl });

            // 5. Success
            setProfileForm(prev => ({ ...prev, avatar_url: avatarUrl }));
            setProfile(prev => prev ? ({ ...prev, avatar_url: avatarUrl }) : null);
            setProfileMsg({ type: 'ok', msg: '✓ Profile picture updated!' });
            loadProfile(); // Refresh everything
        } catch (err: any) {
            console.error("Avatar Upload Error:", err);
            setProfileMsg({ type: 'err', msg: 'Failed to upload image.' });
        } finally {
            setUploadingAvatar(false);
            // Clear input
            if (e.target) e.target.value = '';
        }
    }

    const renderAssessmentContent = () => {
        switch (assessmentStep) {
            case 'landing':
                return (
                    <div className="service-container">
                        <div className="service-card-static">
                            {/* Header */}
                            <div className="service-header" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '24px', marginBottom: '32px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                                    <div className="icon-box-primary premium-icon-box" style={{ width: 60, height: 60, borderRadius: '18px' }}>
                                        <Award size={28} />
                                    </div>
                                    <div>
                                        <h2 className="service-title" style={{ margin: 0, background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-light))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>PRISM Intelligence Engine</h2>
                                        <p className="service-subtitle" style={{ margin: '4px 0 0' }}>
                                            Multidimensional candidate evaluation &amp; unified intelligence profiling
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Hero Section — same grid pattern as Aptitude */}
                            <div className="intro-container" style={{
                                display: 'grid',
                                gridTemplateColumns: 'minmax(400px, 1.2fr) 0.8fr',
                                gap: '60px',
                                padding: '20px 0',
                                animation: 'fadeIn 0.8s ease-out'
                            }}>
                                <div className="intro-content">
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 16px', background: 'rgba(139, 92, 246, 0.1)', borderRadius: 20, color: 'var(--color-primary)', fontWeight: 800, fontSize: 11, letterSpacing: 1, marginBottom: 24, textTransform: 'uppercase' }}>
                                        <Award size={14} /> Multidimensional Evaluation
                                    </div>

                                    <h1 style={{ fontSize: 40, lineHeight: 1.1, fontWeight: 800, color: 'inherit', margin: '0 0 24px', letterSpacing: '-1px' }}>
                                        The <span style={{ background: 'linear-gradient(135deg, var(--color-primary), var(--color-secondary))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>PRISM Engine</span>
                                    </h1>

                                    <p style={{ fontSize: 16, color: 'var(--color-text-muted)', lineHeight: 1.6, marginBottom: 40, maxWidth: 520 }}>
                                        The industry's most advanced candidate evaluation pipeline. PRISM synthesizes your performance across four critical dimensions to generate a unified intelligence profile.
                                    </p>

                                    <div className="intro-feature-list" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '20px', marginBottom: '40px' }}>
                                        <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                            <div className="feature-icon" style={{ background: 'rgba(139, 92, 246, 0.1)', color: 'var(--color-primary)', padding: 12, borderRadius: 14 }}>
                                                <FileText size={22} />
                                            </div>
                                            <div>
                                                <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Resume AI Analysis</h4>
                                                <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Semantic mapping of your profile against domain benchmarks to identify strengths and skill gaps.</p>
                                            </div>
                                        </div>

                                        <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                            <div className="feature-icon" style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#10B981', padding: 12, borderRadius: 14 }}>
                                                <Brain size={22} />
                                            </div>
                                            <div>
                                                <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Aptitude Pipeline</h4>
                                                <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>AI-generated cognitive benchmarking spanning quantitative, logical, and verbal domains.</p>
                                            </div>
                                        </div>

                                        <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                            <div className="feature-icon" style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#3B82F6', padding: 12, borderRadius: 14 }}>
                                                <Cpu size={22} />
                                            </div>
                                            <div>
                                                <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Technical Synthesis</h4>
                                                <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Domain-specific adaptive testing to validate your technical depth and precision.</p>
                                            </div>
                                        </div>

                                        <div className="intro-feature-item" style={{ display: 'flex', gap: 16 }}>
                                            <div className="feature-icon" style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#EF4444', padding: 12, borderRadius: 14 }}>
                                                <Mic size={22} />
                                            </div>
                                            <div>
                                                <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>AI Interview</h4>
                                                <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }}>Real-time behavioral and communication analysis with AI-powered interview avatars.</p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* ── Proctoring Dropdown Box ── */}
                                    <style>{`
                                        details.proctoring-box > summary { list-style: none; outline: none; }
                                        details.proctoring-box > summary::-webkit-details-marker { display: none; }
                                        details.proctoring-box[open] .chevron { transform: rotate(180deg); }
                                        details.proctoring-box .chevron { transition: transform 0.3s; }
                                    `}</style>
                                    <details className="proctoring-box" style={{ width: '100%', marginBottom: 32, background: 'rgba(239, 68, 68, 0.05)', border: '1px dashed rgba(239, 68, 68, 0.3)', borderRadius: 16 }}>
                                        <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', cursor: 'pointer', userSelect: 'none', transition: 'background 0.2s' }} onMouseEnter={e => e.currentTarget.style.background = 'rgba(239,68,68,0.05)'} onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--color-danger, #ef4444)', fontWeight: 800, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                <ShieldAlert size={18} /> STRICT PROCTORING IN EFFECT
                                            </div>
                                            <ChevronDown size={18} color="var(--color-danger, #ef4444)" className="chevron" />
                                        </summary>
                                        <div style={{ padding: '0 20px 20px', fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                                            <div style={{ marginBottom: 16, fontWeight: 600, color: 'var(--color-text)' }}>Violating academic integrity protocols will void your assessment. Please review:</div>
                                            <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
                                                <li><strong>No Tab Switching:</strong> Navigating away from the active assessment tab is prohibited.</li>
                                                <li><strong>Fullscreen Lock:</strong> Leaving fullscreen mode midway triggers an automatic malpractice alert.</li>
                                                <li><strong>Surroundings:</strong> Video and audio are continuously monitored during the AI Interview stage.</li>
                                                <li><strong>Termination Policy:</strong> Accruing more than 2 warnings will result in immediate voiding of the session.</li>
                                            </ul>
                                        </div>
                                    </details>

                                    <button
                                        className="btn-primary-premium"
                                        onClick={() => setAssessmentStep('intro')}
                                        style={{
                                            padding: '16px 40px',
                                            fontSize: '13px',
                                            fontWeight: 800,
                                            borderRadius: '16px',
                                            background: 'var(--color-primary)',
                                            color: 'white',
                                            border: 'none',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '12px',
                                            boxShadow: '0 10px 30px rgba(124, 58, 237, 0.2)',
                                            transition: 'all 0.3s ease'
                                        }}
                                    >
                                        INITIALIZE PRISM ENGINE <ArrowRight size={18} />
                                    </button>
                                </div>

                                {/* Right Column - Image */}
                                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <div className="glow-orb" style={{ position: 'absolute', width: 350, height: 350, background: 'var(--color-primary)', filter: 'blur(100px)', opacity: 0.1, borderRadius: '50%', zIndex: 0 }} />
                                    <img
                                        src="/prism-engine-hero.png"
                                        alt="PRISM Engine Assessment Pipeline"
                                        style={{
                                            width: '120%',
                                            maxWidth: '520px',
                                            height: 'auto',
                                            zIndex: 1,
                                            filter: 'drop-shadow(0 20px 50px rgba(0,0,0,0.1))',
                                            animation: 'float 6s ease-in-out infinite'
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                );


            case 'intro':
                return (
                    <div className="service-container">
                        <div className="service-card-static">
                            {/* Header */}
                            <div className="service-header" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '24px', marginBottom: '32px', position: 'relative' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
                                    <button
                                        onClick={() => setAssessmentStep('landing')}
                                        className="btn-icon-hover"
                                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--color-border)', borderRadius: 12, width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text)', cursor: 'pointer' }}
                                    >
                                        <ArrowRight size={20} style={{ transform: 'rotate(180deg)' }} />
                                    </button>
                                    <div>
                                        <h2 className="service-title" style={{ margin: 0, fontSize: 24, fontWeight: 900 }}>Configure Pipeline</h2>
                                        <p className="service-subtitle" style={{ margin: '4px 0 0' }}>Select your target domain to initialize evaluation parameters.</p>
                                    </div>
                                </div>
                            </div>

                            {isStartingSession && (
                                <div style={{
                                    position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', 
                                    background: 'var(--color-bg)',
                                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                    zIndex: 9999
                                }}>
                                    <IconMorphLoader text="Initializing Core Engine..." />
                                    <p style={{ color: 'var(--color-text-secondary)', marginTop: 12, fontSize: 13 }}>Establishing secure neural link to assessment cloud</p>
                                </div>
                            )}

                            <div className="domain-selection-grid" style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                                gap: '24px',
                                padding: '10px 0'
                            }}>
                                {domains.length === 0 ? (
                                    <div style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'center', gridColumn: '1/-1', padding: '80px 0' }}>
                                        <IconMorphLoader />
                                        <p style={{ marginTop: 20, fontSize: 13, fontWeight: 600 }}>Syncing assessment nodes...</p>
                                    </div>
                                ) : domains.map((domain, idx) => {
                                    const meta = DOMAIN_METADATA[domain.id] || DEFAULT_METADATA;
                                    return (
                                        <div
                                            key={domain.id}
                                            className="domain-card-premium"
                                            style={{
                                                animation: `slideUp 0.5s ease-out forwards`,
                                                animationDelay: `${idx * 0.08}s`,
                                                opacity: 0,
                                                transform: 'translateY(20px)'
                                            }}
                                            onClick={() => handleStartAssessment(domain)}
                                        >
                                            <div className="card-pattern" />
                                            <div className="domain-card-icon-box">
                                                {meta.icon}
                                            </div>
                                            <h3 className="domain-card-title">{domain.name}</h3>
                                            <p className="domain-card-desc">{meta.desc}</p>
                                            <div className="domain-card-footer">
                                                <span className="launch-text">INITIALIZE ENGINE</span>
                                                <Sparkles size={16} />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                );
            case 'resume':
                return (
                    <div style={{ position: 'relative' }}>
                        <AssessmentResumeStage
                            domain={assessmentDomain!}
                            sessionId={sessionId || undefined}
                            onComplete={async (res: any) => {
                                setAssessmentScores(prev => ({
                                    ...prev,
                                    resume: res,
                                    resumeText: res.raw_text || res.summary_text
                                }));
                                // Fullscreen API requires user gesture; prompt user via modal if needed.
                                if (!document.fullscreenElement) {
                                    setShowFullscreenGuidanceOnly(true);
                                    setShowFullscreenReturnModal(true);
                                }
                                // Push score to PRISM Engine
                                // Push score to PRISM Engine - Resume endpoint ALREADY updates the session via analyzeResume, 
                                // but we keep this here just in case they used local fallback.
                                if (sessionId && !sessionId.startsWith('local-') && !res.session_id) {
                                    try {
                                        await prismEngine.updateStageScore(sessionId, 'resume', res.score || res.resume_score || 85, res);
                                    } catch (err) {
                                        console.error("Failed to sync resume score", err);
                                    }
                                }

                                // Reset cooldown timestamps so fresh start for aptitude
                                lastMalpracticeTime.current = {};
                                setAssessmentStep('aptitude');
                            }}
                        />
                    </div>
                );

            case 'aptitude':
                return (
                    <AptitudePractice
                        isAssessmentMode={true}
                        onPipelineComplete={async (score: number) => {
                            setAssessmentScores(prev => ({ ...prev, aptitude: score }));
                            // Sync with Engine
                            if (sessionId && !sessionId.startsWith('local-')) {
                                try {
                                    await prismEngine.updateStageScore(sessionId, 'aptitude', score);
                                } catch (err) {
                                    console.error("Failed to sync aptitude score", err);
                                }
                            }
                            setAssessmentStep('technical');
                        }}
                    />
                );

            case 'technical':
                return (
                    <AssessmentTechnicalStage
                        domain={assessmentDomain!}
                        resumeText={assessmentScores.resumeText}
                        onComplete={async (score: number) => {
                            setAssessmentScores(prev => ({ ...prev, technical: score }));
                            // Sync with Engine
                            if (sessionId && !sessionId.startsWith('local-')) {
                                try {
                                    await prismEngine.updateStageScore(sessionId, 'technical', score);
                                } catch (err) {
                                    console.error("Failed to sync technical score", err);
                                }
                            }
                            setAssessmentStep('interview');
                        }}
                    />
                );

            case 'interview':
                return (
                    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                        <AIInterview
                            isAssessmentMode={true}
                            onInterviewStateChange={(phase) => {
                                interviewPhaseRef.current = phase;
                                setInterviewPhase(phase);

                                if (phase !== 'live') {
                                    setActivationTimer(false);
                                    setShowWarningModal(null);
                                    setShowFullscreenReturnModal(false);
                                    setShowFullscreenGuidanceOnly(false);
                                }

                                // Re-enter fullscreen once the interview actually starts
                                if (phase === 'live') {
                                    lastMalpracticeTime.current = {}; // Reset cooldowns
                                    if (!document.fullscreenElement) {
                                        // Fullscreen API requires user gesture; show modal instead of forced call.
                                        setShowFullscreenReturnModal(true);
                                    }
                                }
                            }}
                            userName={profile?.full_name || 'Candidate'}
                            jobTitle={assessmentDomain!}
                            resumeContent={assessmentScores.resumeText}
                            onExit={exitAssessment}
                            onPipelineComplete={async (score: number) => {
                                setAssessmentScores(prev => ({ ...prev, interview: score }));

                                const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

                                const isRetryableError = (err: any): boolean => {
                                    const status = err?.response?.status;
                                    const code = err?.code;
                                    if (status === 429 || (typeof status === 'number' && status >= 500)) return true;
                                    if (!status && (code === 'ECONNABORTED' || code === 'ERR_NETWORK' || code === 'ETIMEDOUT')) return true;
                                    if (!status && !code) return true;
                                    return false;
                                };

                                const runWithRetry = async <T,>(
                                    label: string,
                                    operation: () => Promise<T>,
                                    retries: number = 2
                                ): Promise<T> => {
                                    let lastErr: any;
                                    for (let attempt = 1; attempt <= retries + 1; attempt++) {
                                        try {
                                            return await operation();
                                        } catch (err: any) {
                                            lastErr = err;
                                            const status = err?.response?.status;
                                            const code = err?.code;
                                            console.warn(`[PRISM] ${label} failed (attempt ${attempt}/${retries + 1})`, {
                                                status,
                                                code,
                                                message: err?.message || String(err),
                                            });

                                            if (attempt <= retries && isRetryableError(err)) {
                                                const delayMs = Math.min(5000, 700 * Math.pow(2, attempt - 1));
                                                await sleep(delayMs);
                                                continue;
                                            }
                                            break;
                                        }
                                    }
                                    throw lastErr;
                                };

                                // 1. Submit final stage to engine & calculate report
                                const finalSync = async () => {
                                    // ── DIAGNOSTIC: log everything we have at this moment ──
                                    const _snapSessionId = sessionId;
                                    const _snapDomainId  = assessmentDomainId || assessmentDomain;
                                    const _snapToken     = !!sessionStorage.getItem('access_token');
                                    console.log('[PRISM] finalSync entered', {
                                        sessionId:   _snapSessionId,
                                        domainId:    _snapDomainId,
                                        hasToken:    _snapToken,
                                        interviewScore: score,
                                        localScores: assessmentScores,
                                    });

                                    const isLocalSession = !_snapSessionId || _snapSessionId.startsWith('local-');
                                    let engineResult: any = null;

                                    if (!isLocalSession) {
                                        // A. Sync interview score to engine (required)
                                        await runWithRetry(
                                            'updateStageScore(interview)',
                                            () => prismEngine.updateStageScore(_snapSessionId, 'interview', score, {
                                                duration: 600,
                                                questions: 5
                                            }),
                                            2
                                        );

                                        // B. Trigger engine final calculation (required)
                                        await runWithRetry(
                                            'calculateFinalScore',
                                            () => prismEngine.calculateFinalScore(_snapSessionId),
                                            2
                                        );

                                        // C. Fetch engine result (required)
                                        engineResult = await runWithRetry(
                                            'getResult',
                                            () => prismEngine.getResult(_snapSessionId),
                                            2
                                        );
                                    }

                                    if (isLocalSession) {
                                        console.warn('[PRISM] Local session detected; skipping assessment score persistence because engine result is required.');
                                    } else {
                                        if (!engineResult || typeof engineResult.prism_score !== 'number') {
                                            throw new Error('Engine result missing prism_score. Aborting persistence.');
                                        }
                                        const gradeValue = typeof engineResult.grade === 'string'
                                            ? engineResult.grade
                                            : engineResult?.grade?.grade;

                                        // D. Save to DynamoDB only from engine-computed result
                                        console.log('[PRISM] Calling saveAssessmentScore with domain:', _snapDomainId, 'score:', engineResult.prism_score);
                                        try {
                                            await runWithRetry(
                                                'saveAssessmentScore',
                                                () => saveAssessmentScore(_snapDomainId, engineResult.prism_score, {
                                                    resume_score: engineResult.resume_score,
                                                    aptitude_score: engineResult.aptitude_score,
                                                    technical_score: engineResult.technical_score,
                                                    interview_score: engineResult.interview_score,
                                                    integrity_score: engineResult.integrity_score,
                                                    grade: gradeValue,
                                                    report: engineResult.report,
                                                    session_id: _snapSessionId
                                                }),
                                                2
                                            );
                                            console.log('[PRISM] ✅ Score saved to DynamoDB:', engineResult.prism_score);
                                        } catch (e: any) {
                                            // Log prominently — score was NOT persisted
                                            console.error('[PRISM] ❌ CRITICAL: saveAssessmentScore failed:', e?.response?.data || e?.message || e);
                                        }
                                    }

                                    setAssessmentStep('result');
                                };

                                // Run final sync and wait before transitioning
                                try {
                                    await finalSync();
                                } catch (err: any) {
                                    console.error('[PRISM] ❌ finalSync failed after retries:', err?.response?.data || err?.message || err);
                                    // Avoid leaving interview UI stuck after a valid evaluation payload.
                                    setAssessmentStep('result');
                                }
                            }}
                        />
                    </div>
                );

            case 'result':
                return (
                    <AssessmentResultPage
                        scores={assessmentScores}
                        userName={profile?.full_name || 'Candidate'}
                        domain={assessmentDomain!}
                        sessionId={sessionId}
                        onReset={exitAssessment}
                    />
                );

            default:
                return null;
        }
    };

    function pf(field: keyof ProfileUpdatePayload, value: string | number | boolean) {
        setProfileForm(f => ({ ...f, [field]: value }));
        setProfileMsg(null);
    }

    // Find best domain score for display
    const bestScore = domainScores.length > 0
        ? domainScores.reduce((a, b) => a.prism_score > b.prism_score ? a : b)
        : null;

    if (tab === 'assessment' && !['landing', 'intro'].includes(assessmentStep)) {
        return (
            <div className="assessment-mode-overlay">
                <style>{`
                    .terminate-engine-btn {
                        position: fixed;
                        top: 32px;
                        right: 32px;
                        z-index: 2000;
                        background: #ffffff;
                        border: 1px solid #e2e8f0;
                        border-radius: 100px;
                        display: flex;
                        align-items: center;
                        color: #64748b;
                        cursor: pointer;
                        font-weight: 600;
                        font-size: 13px;
                        box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);
                        transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
                        width: 40px;
                        height: 40px;
                        padding: 0 11px;
                        overflow: hidden;
                        white-space: nowrap;
                        box-sizing: border-box;
                    }
                    .terminate-engine-btn .icon-wrap {
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        width: 16px;
                        height: 16px;
                        flex-shrink: 0;
                    }
                    .terminate-engine-btn:hover {
                        width: 162px;
                        background: #fff1f2;
                        border-color: #fda4af;
                        color: #e11d48;
                    }
                    .terminate-engine-btn span.lbl {
                        opacity: 0;
                        transform: translateX(5px);
                        transition: all 0.3s ease;
                    }
                    .terminate-engine-btn:hover span.lbl {
                        opacity: 1;
                        transform: translateX(0);
                        margin-left: 6px;
                    }
                `}</style>
                {assessmentStep !== 'result' && (
                    <button
                        className="terminate-engine-btn"
                        onClick={() => setShowExitConfirmModal(true)}
                        title="Exit Assessment"
                    >
                        <div className="icon-wrap"><X size={16} /></div>
                        <span className="lbl">Terminate engine</span>
                    </button>
                )}

                {/* ── Exit Confirmation Modal ─────────────────────────────── */}
                {showExitConfirmModal && (
                    <div style={{
                        position: 'fixed', inset: 0, zIndex: 10000,
                        background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(12px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
                    }}>
                        <div style={{
                            maxWidth: 400, width: '100%', background: 'var(--color-surface)',
                            border: '1px solid var(--color-border, #333)', borderRadius: 24,
                            padding: '40px', textAlign: 'center',
                            boxShadow: '0 25px 60px rgba(0,0,0,0.5)'
                        }}>
                            <div style={{
                                width: 64, height: 64, borderRadius: '50%',
                                background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239,68,68,0.3)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                margin: '0 auto 20px'
                            }}>
                                <AlertCircle size={32} color="var(--color-danger)" />
                            </div>
                            <h3 style={{ fontSize: 22, fontWeight: 900, marginBottom: 12, color: 'var(--color-text)' }}>
                                Terminate Engine?
                            </h3>
                            <p style={{ color: 'var(--color-text-secondary)', fontSize: 14, lineHeight: 1.5, marginBottom: 24 }}>
                                Are you sure you want to terminate the assessment engine? Your session will be aborted and progress may be lost.
                            </p>
                            <div style={{ display: 'flex', gap: 12 }}>
                                <button
                                    onClick={() => setShowExitConfirmModal(false)}
                                    style={{
                                        flex: 1, padding: '12px', background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)',
                                        borderRadius: 12, color: 'var(--color-text)', fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s'
                                    }}
                                    onMouseEnter={e => e.currentTarget.style.background = 'var(--color-border-light)'}
                                    onMouseLeave={e => e.currentTarget.style.background = 'var(--color-surface-alt)'}
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={() => { setShowExitConfirmModal(false); exitAssessment(); }}
                                    style={{
                                        flex: 1, padding: '12px', background: 'var(--color-danger)', border: 'none',
                                        borderRadius: 12, color: '#fff', fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s'
                                    }}
                                    onMouseEnter={e => e.currentTarget.style.background = '#dc2626'}
                                    onMouseLeave={e => e.currentTarget.style.background = 'var(--color-danger)'}
                                >
                                    Terminate
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* ── Fullscreen Return Modal ─────────────────────────────── */}
                {showFullscreenReturnModal && !isDisqualified && (
                    <div style={{
                        position: 'fixed', inset: 0, zIndex: 10000,
                        background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(12px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
                    }}>
                        <div style={{
                            maxWidth: 480, width: '100%', background: 'var(--color-surface)',
                            border: '1px solid var(--color-border, #333)', borderRadius: 24,
                            padding: '48px 40px', textAlign: 'center',
                            boxShadow: '0 25px 60px rgba(0,0,0,0.5)'
                        }}>
                            <div style={{
                                width: 72, height: 72, borderRadius: '50%',
                                background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239,68,68,0.3)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                margin: '0 auto 24px'
                            }}>
                                <ShieldAlert size={36} color="var(--color-danger)" />
                            </div>
                            <h3 style={{ fontSize: 24, fontWeight: 900, marginBottom: 12, color: 'var(--color-text)' }}>
                                {showFullscreenGuidanceOnly ? 'Return to Fullscreen' : 'Fullscreen Exited!'}
                            </h3>
                            <p style={{ color: 'var(--color-text-secondary)', fontSize: 15, lineHeight: 1.6, marginBottom: 24 }}>
                                {showFullscreenGuidanceOnly
                                    ? 'The assessment requires fullscreen mode. Please return to fullscreen to continue.'
                                    : 'The assessment requires fullscreen mode. This violation has been logged.'}
                            </p>
                            {!showFullscreenGuidanceOnly && (
                                <div style={{
                                    background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)',
                                    borderRadius: 14, padding: '14px 20px', marginBottom: 32,
                                    color: 'var(--color-danger)', fontWeight: 800, fontSize: 15
                                }}>
                                    Warning {warningCount} / {MAX_WARNINGS} — {MAX_WARNINGS - warningCount} remaining before termination
                                </div>
                            )}
                            <button
                                onClick={returnToFullscreenFromModal}
                                className="btn-primary-premium"
                                style={{
                                    width: '100%', height: 56, fontSize: 16, fontWeight: 800,
                                    borderRadius: 16, display: 'flex', alignItems: 'center',
                                    justifyContent: 'center', gap: 10
                                }}
                            >
                                <ShieldAlert size={18} /> Return to Fullscreen
                            </button>
                        </div>
                    </div>
                )}

                {/* ── Malpractice Warning Modal (persistent – must click to dismiss) ── */}
                {showWarningModal && !isDisqualified && !showFullscreenReturnModal && (
                    <div style={{
                        position: 'fixed', inset: 0, zIndex: 10001,
                        background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(10px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
                    }}>
                        <div style={{
                            maxWidth: 460, width: '100%', background: 'var(--color-surface)',
                            border: '1px solid var(--color-border, #333)', borderRadius: 28,
                            padding: '48px 40px', textAlign: 'center',
                            boxShadow: '0 25px 60px rgba(0,0,0,0.5)',
                            animation: 'slideUp 0.3s ease-out'
                        }}>
                            <div style={{
                                width: 72, height: 72, borderRadius: '50%',
                                background: 'rgba(251, 191, 36, 0.12)', border: '1px solid rgba(251,191,36,0.3)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                margin: '0 auto 24px'
                            }}>
                                <AlertCircle size={36} color="#FBBF24" />
                            </div>
                            <h3 style={{ fontSize: 24, fontWeight: 900, marginBottom: 8, color: 'var(--color-text)' }}>
                                Malpractice Warning
                            </h3>
                            <div style={{ color: 'var(--color-text-secondary)', fontSize: 15, fontWeight: 600, marginBottom: 24, lineHeight: 1.5 }}>
                                <strong style={{ color: 'var(--color-text)' }}>
                                    {showWarningModal === 'tab_switch' ? 'Tab / App Switch Detected' :
                                        showWarningModal === 'focus_lost' ? 'Window Focus Lost' :
                                            showWarningModal === 'fullscreen_exit' ? 'Fullscreen Mode Exited' :
                                                showWarningModal === 'copy_paste' ? 'Copy/Paste Detected' :
                                                    showWarningModal === 'keyboard_shortcut' ? 'Blocked Keyboard Shortcut' :
                                                        showWarningModal}
                                </strong>
                                <br />This incident has been permanently logged.
                            </div>
                            <div style={{
                                background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)',
                                borderRadius: 14, padding: '16px 20px', marginBottom: 32
                            }}>
                                <div style={{ color: 'var(--color-danger)', fontSize: 20, fontWeight: 900, marginBottom: 4 }}>
                                    Warning {warningCount} / {MAX_WARNINGS}
                                </div>
                                <div style={{ color: 'var(--color-danger)', fontSize: 13, fontWeight: 700 }}>
                                    {MAX_WARNINGS - warningCount} more violation{MAX_WARNINGS - warningCount !== 1 ? 's' : ''} will permanently terminate your assessment!
                                </div>
                            </div>
                            <button
                                onClick={() => {
                                    setShowWarningModal(null);
                                    // Re-enter fullscreen if they left it
                                    if (!document.fullscreenElement) {
                                        document.documentElement.requestFullscreen().catch(() => { });
                                    }
                                }}
                                className="btn-primary-premium"
                                style={{
                                    width: '100%', height: 56, fontSize: 17, fontWeight: 800,
                                    borderRadius: 16
                                }}
                            >
                                I Understand — Continue Assessment
                            </button>
                        </div>
                    </div>
                )}

                <div className="assessment-container">
                    {isDisqualified ? (
                        <div className="service-card-static" style={{ maxWidth: 600, margin: '100px auto', textAlign: 'center', border: '2px solid var(--color-danger)', background: 'var(--color-surface)', animation: 'slideUp 0.5s ease-out' }}>
                            <ShieldAlert size={80} color="var(--color-danger)" style={{ margin: '0 auto 24px' }} />
                            <h2 style={{ fontSize: '32px', fontWeight: 900, marginBottom: 16 }}>ASSESSMENT TERMINATED</h2>
                            <p style={{ color: 'var(--color-text-secondary)', marginBottom: 32, fontSize: '18px', lineHeight: 1.6 }}>
                                You exceeded the maximum allowed violations ({MAX_WARNINGS}). To maintain evaluation integrity, your session has been invalidated.
                            </p>
                            <div style={{ padding: '20px', background: 'rgba(239, 68, 68, 0.05)', borderRadius: '16px', border: '1px dashed var(--color-danger)', textAlign: 'left', marginBottom: 32 }}>
                                <h4 style={{ color: 'var(--color-danger)', marginBottom: 8, fontSize: '14px', fontWeight: 800 }}>PROCTORING LOG:</h4>
                                <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                                    <li>Total Violations: {warningCount}</li>
                                    <li>Terminated at {new Date().toLocaleTimeString()}</li>
                                    <li>Session ID: {sessionId || 'N/A'}</li>
                                </ul>
                            </div>
                            <button
                                onClick={() => {
                                    setIsDisqualified(false);
                                    setAssessmentStep('intro');
                                    setAssessmentScores({});
                                    setTab('dashboard');
                                }}
                                className="btn-primary-premium"
                                style={{ background: 'var(--color-danger)', width: '100%', height: '60px', fontSize: '16px', fontWeight: 800 }}
                            >
                                EXIT TO DASHBOARD
                            </button>
                        </div>
                    ) : renderAssessmentContent()}
                </div>
            </div>
        );
    }

    return (
        <div className="app-shell">
            <NavBar activeTab={tab} onTabChange={(t) => setTab(t as Tab)} />
            <main className="content-area">
                <div className="dashboard-main">
                    <div className="page-header">
                        {profile?.reg_no && <span className="chip">{profile.reg_no}</span>}
                        {profile?.department_id && <span className="chip chip--secondary">{profile.department_id}</span>}
                        {profile && (
                            profile.profile_completed ? null : (
                                <span className="chip" style={{ background: '#fef3c7', color: '#92400e', borderColor: '#fde68a', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <AlertCircle size={14} /> Complete Profile {profile.profile_completion_percentage !== undefined ? `(${profile.profile_completion_percentage}%)` : ''}
                                </span>
                            )
                        )}
                    </div>

                    {/* ═══════ DASHBOARD TAB ═══════ */}
                    {tab === 'dashboard' && (
                        <>
                            {/* ── Welcome Hero (Carousel) ── */}
                            <PromotionCarousel
                                studentName={profile?.full_name?.split(' ')[0]}
                                prismScore={bestScore?.prism_score}
                            />

                            <div className="dashboard-grid">
                                {/* Best PRISM Score */}
                                <section className="card score-section" style={{
                                    background: 'linear-gradient(135deg, var(--color-primary-light), #fff)',
                                    color: 'var(--color-text)',
                                    border: '1px solid var(--color-primary-light)',
                                    position: 'relative',
                                    overflow: 'hidden'
                                }}>
                                    <div style={{ position: 'relative', zIndex: 1 }}>
                                        <h2 style={{ color: 'var(--color-primary)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <Award size={24} /> Best PRISM Score
                                        </h2>
                                        {bestScore ? (
                                            <>
                                                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px', padding: '16px 0' }}>
                                                    <ScoreCard score={bestScore.prism_score} />
                                                </div>
                                                <p className="score-formula" style={{ marginTop: 12, color: 'var(--color-text-secondary)' }}>
                                                    Domain: <strong style={{ color: 'var(--color-text)' }}>{domains.find(d => d.id === bestScore.domain_id)?.name ?? bestScore.domain_id}</strong>
                                                </p>
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '24px 16px', background: 'rgba(255,255,255,0.5)', borderRadius: '16px', border: '1px dashed var(--color-primary-light)' }}>
                                                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px', opacity: 0.9 }}>
                                                    <Award size={48} color="var(--color-primary)" />
                                                </div>
                                                <h3 style={{ color: 'var(--color-primary)', fontSize: '18px', marginBottom: '8px' }}>Unlock Your Potential</h3>
                                                <p style={{ color: 'var(--color-text-secondary)', marginBottom: '20px', fontSize: '14px', lineHeight: 1.5 }}>
                                                    Take your first domain assessment in the PRISM Engine to get your score and rank globally.
                                                </p>
                                                <button className="btn-primary" onClick={() => setTab('assessment')} style={{ padding: '10px 24px', borderRadius: '100px', fontSize: '14px', fontWeight: 600 }}>
                                                    Launch PRISM Engine
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                    {/* Decorative elements */}
                                    <div style={{ position: 'absolute', top: '-20%', right: '-5%', width: '200px', height: '200px', background: 'var(--color-primary-light)', borderRadius: '50%', filter: 'blur(40px)', opacity: 0.5, pointerEvents: 'none' }} />
                                    <div style={{ position: 'absolute', bottom: '-20%', left: '-5%', width: '150px', height: '150px', background: 'var(--color-secondary-light, #FCE7F3)', borderRadius: '50%', filter: 'blur(40px)', opacity: 0.5, pointerEvents: 'none' }} />
                                </section>

                                {/* Column 2: Career Readiness (Resume & Interview) */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', height: '100%' }}>
                                    <div className="qa-card qa-card-primary" onClick={() => setTab('resume-analyser')}>
                                        <div className="qa-content">
                                            <h3 className="qa-title"><FileText size={18} color="var(--color-primary)" /> Analyse Resume</h3>
                                            <p className="qa-subtitle">Get AI feedback on your CV</p>
                                        </div>
                                        <div className="qa-icon-wrapper">
                                            <ArrowRight size={18} className="qa-arrow" />
                                        </div>
                                    </div>

                                    <div className="qa-card qa-card-secondary" onClick={() => setTab('interview')}>
                                        <div className="qa-content">
                                            <h3 className="qa-title"><Mic size={18} color="var(--color-secondary)" /> Mock Interview</h3>
                                            <p className="qa-subtitle">Practice with AI feedback</p>
                                        </div>
                                        <div className="qa-icon-wrapper">
                                            <ArrowRight size={18} className="qa-arrow" />
                                        </div>
                                    </div>
                                </div>

                                {/* Column 3: Skill Mastery & Engagement (Aptitude & Games) */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', height: '100%' }}>
                                    <div className="qa-card qa-card-purple" onClick={() => setTab('aptitude')}>
                                        <div className="qa-content">
                                            <h3 className="qa-title"><Brain size={18} color="#8B5CF6" /> Aptitude Mastery</h3>
                                            <p className="qa-subtitle">AI-driven cognitive benchmarking & assessment</p>
                                        </div>
                                        <div className="qa-icon-wrapper">
                                            <ArrowRight size={18} className="qa-arrow" />
                                        </div>
                                    </div>

                                    <div className="qa-card qa-card-amber" onClick={() => setTab('games')}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }} className="qa-content">
                                            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '44px', height: '44px', background: 'rgba(245, 158, 11, 0.15)', borderRadius: '12px' }}>
                                                <Flame size={24} color="#F59E0B" fill="#F59E0B" />
                                            </span>
                                            <div>
                                                <h3 style={{ margin: 0, fontSize: '16px', color: '#92400E', fontWeight: 700 }}>{streakLoading ? <IconMorphLoader size="sm" inline /> : (streak?.streak_count || 0)} Day Streak</h3>
                                                <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#B45309', fontWeight: 500 }}>Play daily to earn badges!</p>
                                            </div>
                                        </div>
                                        <div className="qa-icon-wrapper">
                                            <Gamepad2 size={20} className="qa-arrow" />
                                        </div>
                                    </div>
                                </div>



                                {/* Performance Sections (Moved back from tabs) */}
                                {globalAnalytics && (
                                    <section id="rankings-section" className="service-card-static" style={{ gridColumn: '1 / -1', marginTop: 32, padding: '48px 32px' }}>
                                        <div className="ranking-podium-container" style={{ marginTop: 0 }}>
                                            <h2 className="podium-title">
                                                <Trophy size={32} color="var(--color-primary)" style={{ verticalAlign: 'middle', marginRight: 16 }} />
                                                Global Performance Leaders
                                            </h2>
                                            <div className="ranking-podium">
                                                {/* 2nd Place */}
                                                {globalAnalytics.students[1] && (
                                                    <div className="podium-stand silver">
                                                        <div className="podium-student-card" onClick={() => openPeerProfile(globalAnalytics.students[1].user_id)}>
                                                            <UserAvatar
                                                                name={globalAnalytics.students[1].full_name}
                                                                avatarUrl={globalAnalytics.students[1].avatar_url}
                                                                rank={2}
                                                                streak={globalAnalytics.students[1].streak_count}
                                                                showGameBadge={globalAnalytics.students[1].show_game_badge !== false}
                                                                size="md"
                                                                className="podium-avatar"
                                                            />
                                                            <div className="podium-name">{globalAnalytics.students[1].full_name}</div>
                                                            <div className="podium-score" style={{ color: '#94a3b8' }}>{globalAnalytics.students[1].prism_score.toFixed(1)}</div>
                                                            <div className="podium-dept">{globalAnalytics.students[1].department_id}</div>
                                                            <div className="podium-dept" style={{ fontSize: 10, marginTop: 4, background: 'rgba(var(--color-primary-rgb), 0.1)', color: 'var(--color-primary)' }}>{globalAnalytics.students[1].domain_id}</div>
                                                        </div>
                                                        <div className="stand-pillar"></div>
                                                    </div>
                                                )}
                                                {/* 1st Place */}
                                                {globalAnalytics.students[0] && (
                                                    <div className="podium-stand gold">
                                                        <div className="podium-student-card" onClick={() => openPeerProfile(globalAnalytics.students[0].user_id)}>
                                                            <UserAvatar
                                                                name={globalAnalytics.students[0].full_name}
                                                                avatarUrl={globalAnalytics.students[0].avatar_url}
                                                                rank={1}
                                                                streak={globalAnalytics.students[0].streak_count}
                                                                showGameBadge={globalAnalytics.students[0].show_game_badge !== false}
                                                                size="lg"
                                                                className="podium-avatar"
                                                            />
                                                            <div className="podium-name" style={{ fontSize: 18 }}>{globalAnalytics.students[0].full_name}</div>
                                                            <div className="podium-score" style={{ fontSize: 40, color: '#f59e0b' }}>{globalAnalytics.students[0].prism_score.toFixed(1)}</div>
                                                            <div className="podium-dept">{globalAnalytics.students[0].department_id}</div>
                                                            <div className="podium-dept" style={{ fontSize: 11, marginTop: 6, background: 'var(--color-primary-bg)', color: 'var(--color-primary)', fontWeight: 700 }}>{globalAnalytics.students[0].domain_id}</div>
                                                        </div>
                                                        <div className="stand-pillar"></div>
                                                    </div>
                                                )}
                                                {/* 3rd Place */}
                                                {globalAnalytics.students[2] && (
                                                    <div className="podium-stand bronze">
                                                        <div className="podium-student-card" onClick={() => openPeerProfile(globalAnalytics.students[2].user_id)}>
                                                            <UserAvatar
                                                                name={globalAnalytics.students[2].full_name}
                                                                avatarUrl={globalAnalytics.students[2].avatar_url}
                                                                rank={3}
                                                                streak={globalAnalytics.students[2].streak_count}
                                                                showGameBadge={globalAnalytics.students[2].show_game_badge !== false}
                                                                size="md"
                                                                className="podium-avatar"
                                                            />
                                                            <div className="podium-name">{globalAnalytics.students[2].full_name}</div>
                                                            <div className="podium-score" style={{ color: '#92400e' }}>{globalAnalytics.students[2].prism_score.toFixed(1)}</div>
                                                            <div className="podium-dept">{globalAnalytics.students[2].department_id}</div>
                                                            <div className="podium-dept" style={{ fontSize: 10, marginTop: 4, background: 'rgba(var(--color-primary-rgb), 0.1)', color: 'var(--color-primary)' }}>{globalAnalytics.students[2].domain_id}</div>
                                                        </div>
                                                        <div className="stand-pillar"></div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="leaderboard-table-wrap" style={{ maxWidth: 900, margin: '40px auto 0' }}>
                                            <table className="leaderboard-table">
                                                <thead>
                                                    <tr>
                                                        <th style={{ width: 80 }}>Rank</th>
                                                        <th>Candidate</th>
                                                        <th>Stream</th>
                                                        <th>Domain</th>
                                                        <th style={{ textAlign: 'right' }}>PRISM Index</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {globalAnalytics.students.filter(s => s.rank > 3 && s.rank <= 10).map((s) => (
                                                        <tr key={`${s.user_id}-${s.domain_id}`} onClick={() => openPeerProfile(s.user_id)} style={{ cursor: 'pointer' }}>
                                                            <td><div className="rank-badge">{s.rank}</div></td>
                                                            <td>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                                                    <UserAvatar
                                                                        name={s.full_name}
                                                                        avatarUrl={s.avatar_url}
                                                                        rank={s.rank}
                                                                        streak={s.streak_count}
                                                                        showGameBadge={s.show_game_badge !== false}
                                                                        size="sm"
                                                                    />
                                                                    <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{s.full_name}</span>
                                                                </div>
                                                            </td>
                                                            <td className="mono" style={{ fontSize: 12 }}>{s.department_id}</td>
                                                            <td>
                                                                <span className="podium-dept" style={{ fontSize: 10 }}>{s.domain_id}</span>
                                                            </td>
                                                            <td style={{ textAlign: 'right', fontWeight: 800, color: 'var(--color-primary)', fontSize: 16 }}>
                                                                {s.prism_score.toFixed(1)}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </section>
                                )}

                                <section id="insights-section" className="card comparison-section-enhanced" style={{ gridColumn: '1 / -1', marginTop: 32 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                                        <div>
                                            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                <BarChart3 size={24} color="var(--color-primary)" /> Performance Insights
                                            </h2>
                                            <p className="section-desc">See how you stand against your peers and the overall system.</p>
                                        </div>
                                        {peerComparison?.overall && (
                                            <span className="comparison-badge" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <Sparkles size={14} />
                                                {peerComparison.overall.my_score > peerComparison.overall.dept_avg
                                                    ? `Leading Dept by ${Math.round((peerComparison.overall.my_score / peerComparison.overall.dept_avg - 1) * 100)}%`
                                                    : `Goal: Beat ${Math.round(peerComparison.overall.dept_avg)} Dept Avg`
                                                }
                                            </span>
                                        )}
                                    </div>

                                    <div className="comparison-insights-grid">
                                        {/* Insight Cards */}
                                        <div className="insight-card-compact">
                                            <span className="insight-label">Global Standing</span>
                                            <div className="insight-value">
                                                {Math.round(((peerComparison?.overall?.my_score ?? 0) / 1000) * 100)}%
                                                <span className="insight-sub">of max score</span>
                                            </div>
                                            <div className="insight-progress-bar">
                                                <div className="insight-progress-fill" style={{ width: `${(peerComparison?.overall?.my_score || 0) / 10}%` }}></div>
                                            </div>
                                        </div>
                                        <div className="insight-card-compact">
                                            <span className="insight-label">Dept Rank Estimate</span>
                                            <div className="insight-value">
                                                {(peerComparison?.overall?.my_score ?? 0) > (peerComparison?.overall?.dept_avg ?? 0) ? 'Top 10%' : 'Top 40%'}
                                                <span className="insight-sub">in {profile?.department_id}</span>
                                            </div>
                                            <div className="insight-trend positive" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <TrendingUp size={14} /> Improving
                                            </div>
                                        </div>
                                    </div>

                                    <div className="comparison-chart-wrap">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart
                                                data={[
                                                    { name: 'My Performance', score: peerComparison?.overall?.my_score ?? 0 },
                                                    { name: 'Dept Average', score: peerComparison?.overall?.dept_avg ?? 0 },
                                                    { name: 'Institute Average', score: peerComparison?.overall?.system_avg ?? 0 }
                                                ]}
                                                margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
                                                barSize={60}
                                            >
                                                <defs>
                                                    {[
                                                        peerComparison?.overall?.my_score ?? 0,
                                                        peerComparison?.overall?.dept_avg ?? 0,
                                                        peerComparison?.overall?.system_avg ?? 0
                                                    ].map((score, idx) => {
                                                        const colorStyle = getInterpolatedScoreColor(score);
                                                        return (
                                                            <linearGradient key={`grad-${idx}`} id={`colorScore-${idx}`} x1="0" y1="1" x2="0" y2="0">
                                                                <stop offset="0%" stopColor={colorStyle.start} />
                                                                <stop offset="100%" stopColor={colorStyle.end} />
                                                            </linearGradient>
                                                        );
                                                    })}
                                                </defs>
                                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.03)" />
                                                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: 'var(--color-text-secondary)', fontSize: 12, fontWeight: 500 }} dy={10} />
                                                <YAxis hide domain={[0, 1000]} />
                                                <Tooltip
                                                    cursor={{ fill: 'rgba(var(--color-primary-rgb), 0.04)' }}
                                                    contentStyle={{ borderRadius: 12, border: 'none', boxShadow: 'var(--shadow-lg)', fontWeight: 600 }}
                                                />
                                                <Bar dataKey="score" radius={[12, 12, 12, 12]}>
                                                    {[0, 1, 2].map((_, idx) => (
                                                        <Cell key={idx} fill={`url(#colorScore-${idx})`} />
                                                    ))}
                                                    <LabelList dataKey="score" position="top" fill="var(--color-text)" fontSize={14} fontWeight={800} offset={12} formatter={(v: any) => Number(v).toFixed(0)} />
                                                </Bar>
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                </section>

                                {bestScore && (
                                    <section id="expertise-section" className="card" style={{ gridColumn: '1 / -1', padding: '40px', overflow: 'hidden', position: 'relative', marginTop: 32 }}>
                                        {/* Background Decor */}
                                        <div style={{ position: 'absolute', top: '-10%', right: '-5%', width: '300px', height: '300px', background: 'radial-gradient(circle, rgba(var(--color-primary-rgb), 0.05) 0%, transparent 70%)', pointerEvents: 'none' }} />

                                        <div style={{ display: 'flex', gap: '48px', alignItems: 'center', flexWrap: 'wrap', position: 'relative', zIndex: 1 }}>
                                            {/* Left: Illustration */}
                                            <div style={{ flex: '0 0 auto', width: '240px', textAlign: 'center', display: 'flex', justifyContent: 'center' }}>
                                                <img
                                                    src={illustrationAnalytics}
                                                    alt="Analytics"
                                                    style={{
                                                        width: '100%',
                                                        maxWidth: '220px',
                                                        filter: 'drop-shadow(0 20px 40px rgba(0,0,0,0.12))',
                                                        animation: 'float 6s ease-in-out infinite'
                                                    }}
                                                />
                                            </div>

                                            {/* Right: Content */}
                                            <div style={{ flex: '1 1 400px' }}>
                                                <header style={{ marginBottom: '32px' }}>
                                                    <h2 style={{ fontSize: '26px', fontWeight: 800, margin: '0 0 8px', color: 'var(--color-text)', letterSpacing: '-0.5px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                        <Award size={32} color="var(--color-primary)" /> My Domain Expertise
                                                    </h2>
                                                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '15px', margin: 0, opacity: 0.8, lineHeight: 1.5 }}>
                                                        A breakdown of your PRISM scores across specialized professional competencies.
                                                    </p>
                                                </header>

                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '20px' }}>
                                                    {domainScores.map(ds => (
                                                        <div
                                                            key={ds.domain_id}
                                                            style={{
                                                                background: 'var(--color-surface-alt)',
                                                                borderRadius: '24px',
                                                                padding: '24px',
                                                                border: '1px solid var(--color-border-light)',
                                                                textAlign: 'center',
                                                                display: 'flex',
                                                                flexDirection: 'column',
                                                                alignItems: 'center',
                                                                gap: '16px',
                                                                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                                                cursor: 'default'
                                                            }}
                                                            onMouseEnter={e => {
                                                                e.currentTarget.style.transform = 'translateY(-5px)';
                                                                e.currentTarget.style.boxShadow = '0 12px 24px rgba(0,0,0,0.06)';
                                                                e.currentTarget.style.borderColor = 'rgba(var(--color-primary-rgb), 0.2)';
                                                            }}
                                                            onMouseLeave={e => {
                                                                e.currentTarget.style.transform = 'translateY(0)';
                                                                e.currentTarget.style.boxShadow = 'none';
                                                                e.currentTarget.style.borderColor = 'var(--color-border-light)';
                                                            }}
                                                        >
                                                            <h3 style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--color-text)', minHeight: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                                {domains.find(d => d.id === ds.domain_id)?.name ?? ds.domain_id}
                                                            </h3>
                                                            <ScoreCard score={ds.prism_score} label="PRISM" size="sm" />
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    </section>
                                )}
                            </div>
                        </>
                    )}

                    {/* ═══════ GAMES TAB ═══════ */}
                    {tab === 'games' && (
                        <div className="adm-panel" style={{ padding: 0, background: 'transparent' }}>
                            <GamesTab profile={profile} />
                        </div>
                    )}

                    {/* ═══════ PROFILE TAB ═══════ */}
                    {tab === 'profile' && (
                        <div className="adm-panel" style={{ padding: 0, background: 'transparent', boxShadow: 'none' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                                <div>
                                    <h2 className="adm-section-h2" style={{ margin: 0, fontSize: '24px' }}>My Profile Details</h2>
                                    <p className="section-desc" style={{ marginTop: 4 }}>Manage your personal, academic, and professional information.</p>
                                </div>
                                <button className="btn-primary" onClick={handleProfileSave}><Save size={18} /> Save Changes</button>
                            </div>

                            {profileLoading ? (
                                <div className="adm-skeleton-wrap">
                                    {[1, 2, 3].map(i => <div key={i} className="adm-skeleton" style={{ height: 100 }} />)}
                                </div>
                            ) : (
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '24px', alignItems: 'start' }}>
                                    {/* Left Column: Read-only summary card */}
                                    <div className="card" style={{ position: 'sticky', top: '90px' }}>
                                        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                                            <div style={{ position: 'relative', display: 'inline-block', marginBottom: '12px' }}>
                                                <UserAvatar
                                                    name={profile?.full_name || ''}
                                                    avatarUrl={profileForm.avatar_url}
                                                    rank={globalAnalytics?.students.find(s => s.user_id === profile?.user_id)?.rank}
                                                    streak={streak?.streak_count || 0}
                                                    showGameBadge={profile?.show_game_badge !== false}
                                                    size="lg"
                                                    className="profile-tab-avatar"
                                                />
                                                <label
                                                    className="avatar-upload-overlay"
                                                    style={{
                                                        position: 'absolute',
                                                        bottom: 4,
                                                        right: 4,
                                                        background: 'var(--color-primary)',
                                                        color: '#fff',
                                                        width: 32,
                                                        height: 32,
                                                        borderRadius: '50%',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        cursor: 'pointer',
                                                        border: '3px solid #fff',
                                                        boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                                                        transition: 'all 0.2s'
                                                    }}
                                                >
                                                    {uploadingAvatar ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        style={{ display: 'none' }}
                                                        onChange={handleAvatarUpload}
                                                        disabled={uploadingAvatar}
                                                    />
                                                </label>
                                            </div>
                                            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--color-text)' }}>{profile?.full_name}</h3>
                                            <p style={{ margin: '4px 0 0', fontSize: '14px', color: 'var(--color-text-secondary)' }}>{profile?.role}</p>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', borderTop: '1px solid var(--color-border-light)', paddingTop: '20px' }}>
                                            <div><span style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.05em', marginBottom: '4px' }}>Email</span><span className="mono" style={{ fontSize: '13px' }}>{profile?.email}</span></div>
                                            <div><span style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.05em', marginBottom: '4px' }}>Reg No</span><span className="mono" style={{ fontSize: '13px' }}>{profile?.reg_no}</span></div>
                                            <div><span style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.05em', marginBottom: '4px' }}>Department</span><span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-primary)' }}>{profile?.department_id}</span></div>
                                        </div>
                                    </div>

                                    {/* Right Column: Form */}
                                    <div className="card" style={{ padding: '32px' }}>
                                        <form className="adm-form" onSubmit={(e) => { e.preventDefault(); handleProfileSave(); }} noValidate>

                                            {/* Personal Information */}
                                            <h3 className="profile-section-title" style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <User size={20} color="var(--color-primary)" /> Personal Information
                                            </h3>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Phone *</label>
                                                    <input className="input" type="tel" placeholder="e.g. 9876543210" value={profileForm.phone ?? ''} onChange={e => pf('phone', e.target.value)} />
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">Personal Email</label>
                                                    <input className="input" type="email" placeholder="e.g. arjun@gmail.com" value={profileForm.personal_email ?? ''} onChange={e => pf('personal_email', e.target.value)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Date of Birth</label>
                                                    <input className="input" type="date" value={profileForm.date_of_birth ?? ''} onChange={e => pf('date_of_birth', e.target.value)} />
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">Gender</label>
                                                    <select className="input" value={profileForm.gender ?? ''} onChange={e => pf('gender', e.target.value)}>
                                                        <option value="">— Select —</option>
                                                        {GENDERS.map(g => <option key={g} value={g}>{g}</option>)}
                                                    </select>
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Blood Group</label>
                                                    <select className="input" value={profileForm.blood_group ?? ''} onChange={e => pf('blood_group', e.target.value)}>
                                                        <option value="">— Select —</option>
                                                        {BLOOD_GROUPS.map(b => <option key={b} value={b}>{b}</option>)}
                                                    </select>
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">Address</label>
                                                    <input className="input" placeholder="Street address" value={profileForm.address ?? ''} onChange={e => pf('address', e.target.value)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">City</label>
                                                    <input className="input" placeholder="City" value={profileForm.city ?? ''} onChange={e => pf('city', e.target.value)} />
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">State</label>
                                                    <input className="input" placeholder="State" value={profileForm.state ?? ''} onChange={e => pf('state', e.target.value)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Pincode</label>
                                                    <input className="input" placeholder="e.g. 600001" value={profileForm.pincode ?? ''} onChange={e => pf('pincode', e.target.value)} />
                                                </div>
                                                <div className="adm-field" />
                                            </div>

                                            {/* Family Information */}
                                            <h3 className="profile-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <Users size={20} color="var(--color-primary)" /> Family Information
                                            </h3>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Father's Name</label>
                                                    <input className="input" placeholder="Father's full name" value={profileForm.father_name ?? ''} onChange={e => pf('father_name', e.target.value)} />
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">Mother's Name</label>
                                                    <input className="input" placeholder="Mother's full name" value={profileForm.mother_name ?? ''} onChange={e => pf('mother_name', e.target.value)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Parent Phone</label>
                                                    <input className="input" type="tel" placeholder="e.g. 9876543210" value={profileForm.parent_phone ?? ''} onChange={e => pf('parent_phone', e.target.value)} />
                                                </div>
                                                <div className="adm-field" />
                                            </div>

                                            {/* Academic Information */}
                                            <h3 className="profile-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <GraduationCap size={20} color="var(--color-primary)" /> Academic Information
                                            </h3>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Year of Study</label>
                                                    <select className="input" value={profileForm.year_of_study ?? ''} onChange={e => pf('year_of_study', Number(e.target.value))}>
                                                        <option value="">— Select —</option>
                                                        {[1, 2, 3, 4].map(y => <option key={y} value={y}>{y}</option>)}
                                                    </select>
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">Current Semester</label>
                                                    <select className="input" value={profileForm.semester ?? ''} onChange={e => pf('semester', Number(e.target.value))}>
                                                        <option value="">— Select —</option>
                                                        {[1, 2, 3, 4, 5, 6, 7, 8].map(s => <option key={s} value={s}>{s}</option>)}
                                                    </select>
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Current CGPA</label>
                                                    <input className="input" type="number" step="0.01" min="0" max="10" placeholder="e.g. 8.5" value={profileForm.current_cgpa ?? ''} onChange={e => pf('current_cgpa', parseFloat(e.target.value) || 0)} />
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">Backlogs</label>
                                                    <input className="input" type="number" min="0" placeholder="0" value={profileForm.backlogs ?? 0} onChange={e => pf('backlogs', parseInt(e.target.value) || 0)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">10th Percentage</label>
                                                    <input className="input" type="number" step="0.1" min="0" max="100" placeholder="e.g. 92.5" value={profileForm.tenth_percentage ?? ''} onChange={e => pf('tenth_percentage', parseFloat(e.target.value) || 0)} />
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">12th Percentage</label>
                                                    <input className="input" type="number" step="0.1" min="0" max="100" placeholder="e.g. 88.0" value={profileForm.twelfth_percentage ?? ''} onChange={e => pf('twelfth_percentage', parseFloat(e.target.value) || 0)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Diploma Percentage (if applicable)</label>
                                                    <input className="input" type="number" step="0.1" min="0" max="100" placeholder="e.g. 85.0" value={profileForm.diploma_percentage ?? ''} onChange={e => pf('diploma_percentage', parseFloat(e.target.value) || 0)} />
                                                </div>
                                                <div className="adm-field" />
                                            </div>

                                            {/* Professional Information */}
                                            <h3 className="profile-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <Briefcase size={20} color="var(--color-primary)" /> Professional Information
                                            </h3>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">Skills</label>
                                                    <input className="input" placeholder="e.g. Python, React, AWS, Machine Learning" value={profileForm.skills ?? ''} onChange={e => pf('skills', e.target.value)} />
                                                    <span className="adm-hint">Comma-separated list of your key skills</span>
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">LinkedIn URL</label>
                                                    <input className="input" type="url" placeholder="https://linkedin.com/in/..." value={profileForm.linkedin_url ?? ''} onChange={e => pf('linkedin_url', e.target.value)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field">
                                                    <label className="adm-label">GitHub URL</label>
                                                    <input className="input" type="url" placeholder="https://github.com/..." value={profileForm.github_url ?? ''} onChange={e => pf('github_url', e.target.value)} />
                                                </div>
                                                <div className="adm-field">
                                                    <label className="adm-label">Portfolio URL</label>
                                                    <input className="input" type="url" placeholder="https://..." value={profileForm.portfolio_url ?? ''} onChange={e => pf('portfolio_url', e.target.value)} />
                                                </div>
                                            </div>
                                            <div className="adm-form-row">
                                                <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                                                    <label className="adm-label">Bio / About</label>
                                                    <textarea className="input" rows={3} placeholder="Brief description about yourself, career goals…" value={profileForm.bio ?? ''} onChange={e => pf('bio', e.target.value)} style={{ resize: 'vertical' }} />
                                                </div>
                                            </div>

                                            {/* Placement */}
                                            <h3 className="profile-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <Building2 size={20} color="var(--color-primary)" /> Placement Preference
                                            </h3>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                                                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, fontWeight: 500 }}>
                                                    <input type="checkbox" checked={profileForm.placement_willing ?? false} onChange={e => pf('placement_willing', e.target.checked)} style={{ width: 18, height: 18 }} />
                                                    I am willing and available for placement
                                                </label>
                                            </div>

                                            {/* Game Badge Toggle */}
                                            <h3 className="profile-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <UserCircle2 size={20} color="var(--color-primary)" /> Avatar Preferences
                                            </h3>
                                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16, padding: '12px 16px', background: 'var(--color-surface-alt)', borderRadius: 10, border: '1.5px solid var(--color-border)' }}>
                                                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
                                                    <input
                                                        type="checkbox"
                                                        checked={profileForm.show_game_badge !== false}
                                                        onChange={e => pf('show_game_badge', e.target.checked)}
                                                        style={{ width: 18, height: 18, marginTop: 2, accentColor: 'var(--color-primary)' }}
                                                    />
                                                    <span>
                                                        <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--color-text)' }}>Show game streak badge on my avatar</span>
                                                        <span style={{ display: 'block', fontSize: 12, color: 'var(--color-text-muted)', marginTop: 2 }}>When enabled, your <Flame size={12} color="#f59e0b" style={{ display: 'inline', verticalAlign: 'middle' }} /> streak badge appears on your avatar across leaderboards and peer profiles.</span>
                                                    </span>
                                                </label>
                                            </div>

                                            <div className="adm-form-actions">
                                                <button className="btn-primary-premium adm-submit" type="submit" disabled={profileSaving} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 24px', borderRadius: '12px' }}>
                                                    {profileSaving ? (<><IconMorphLoader size="sm" inline /> Saving…</>) : (<><Save size={18} /> Save Profile</>)}
                                                </button>
                                            </div>

                                            {profileMsg && (
                                                <div className={`status-banner ${profileMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <span>{profileMsg.msg}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setProfileMsg(null)}
                                                        style={{
                                                            background: 'none',
                                                            border: 'none',
                                                            color: 'inherit',
                                                            cursor: 'pointer',
                                                            padding: '4px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            opacity: 0.7
                                                        }}
                                                        title="Dismiss"
                                                    >
                                                        <X size={16} />
                                                    </button>
                                                </div>
                                            )}
                                        </form>
                                    </div>
                                </div>
                            )}

                            {/* Previous assessments */}
                            <h3 className="profile-section-title" style={{ marginTop: 32, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <BarChart3 size={20} color="var(--color-primary)" /> My Domain Scores
                            </h3>
                            {scoresLoading ? (
                                <div style={{ padding: '24px 0', display: 'flex', justifyContent: 'center' }}>
                                    <IconMorphLoader text="Loading your scores..." />
                                </div>
                            ) : domainScores.length === 0 ? (
                                <p className="section-desc">No domain assessments completed yet.</p>
                            ) : (
                                <div className="card table-card" style={{ marginTop: 12 }}>
                                    <table className="ranking-table">
                                        <thead>
                                            <tr>
                                                <th>Domain</th>
                                                <th>PRISM Score</th>
                                                <th>Assessed</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {domainScores.map(ds => (
                                                <tr key={ds.domain_id}>
                                                    <td style={{ fontWeight: 600 }}>{domains.find(d => d.id === ds.domain_id)?.name ?? ds.domain_id}</td>
                                                    <td>
                                                        <span style={{ fontWeight: 700, color: getInterpolatedScoreColor(ds.prism_score).hex }}>
                                                            {ds.prism_score.toFixed(1)}
                                                        </span>
                                                    </td>
                                                    <td className="mono" style={{ fontSize: 12 }}>{ds.assessed_at?.slice(0, 10) ?? '—'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ═══════ RESUME ANALYSER TAB ═══════ */}
                    {tab === 'resume-analyser' && (
                        <div className="panel animate-fadeIn" style={{ background: 'transparent', boxShadow: 'none', padding: 0 }}>
                            <ResumeAnalyser />
                        </div>
                    )}

                    {/* ═══════ INTERVIEW TAB ═══════ */}
                    {tab === 'interview' && (
                        <div className="panel animate-fadeIn" style={{ background: 'transparent', boxShadow: 'none', padding: 0 }}>
                            <AIInterview onExit={() => setTab('dashboard')} />
                        </div>
                    )}

                    {/* ═══════ FEED TAB ═══════ */}
                    {tab === 'feed' && (
                        <div className="adm-panel" style={{ padding: 0, background: 'transparent', boxShadow: 'none' }}>
                            <FeedTab
                                userRole="student"
                                userDept={profile?.department_id}
                                statsData={{
                                    prismScore: peerComparison?.overall?.system_avg || 0,
                                    streak: streak?.streak_count || 0,
                                    topDomain: domains.find(d => d.id === domainScores.reduce((prev, curr) => (prev.prism_score > curr.prism_score) ? prev : curr, domainScores[0])?.domain_id)?.name || 'No Assessments'
                                }}
                            />
                        </div>
                    )}

                    {/* ═══════ SETTINGS TAB ═══════ */}
                    {tab === 'settings' && (
                        <SettingsTab />
                    )}

                    {/* ═══════ PRISM ENGINE TAB (Landing/Intro) ═══════ */}
                    {tab === 'assessment' && (['landing', 'intro'].includes(assessmentStep)) && (
                        <div className="panel animate-fadeIn" style={{ background: 'transparent', boxShadow: 'none', padding: 0 }}>
                            {renderAssessmentContent()}
                        </div>
                    )}

                    {/* ═══════ APTITUDE TAB ═══════ */}
                    {tab === 'aptitude' && (
                        <div className="panel animate-fadeIn" style={{ background: 'transparent', boxShadow: 'none', padding: 0 }}>
                            <AptitudePractice />
                        </div>
                    )}
                </div> {/* dashboard-main */}
            </main> {/* content-area */}

            {/* ── Peer Profile Modal ── */}
            {peerProfile && createPortal(
                <div className="modal-overlay" onClick={() => setPeerProfile(null)}>
                    <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
                        <div className="modal-header" style={{ paddingBottom: 0 }}>
                            <h1 className="modal-title">Student Profile</h1>
                            <button className="modal-close" onClick={() => setPeerProfile(null)} aria-label="Close">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="modal-body">
                            <div className="peer-header">
                                <UserAvatar
                                    name={peerProfile.full_name || ''}
                                    avatarUrl={peerProfile.avatar_url}
                                    rank={globalPeerRank}
                                    streak={peerProfile.streak_count}
                                    showGameBadge={peerProfile.show_game_badge !== false}
                                    size="lg"
                                />
                                <div className="peer-info">
                                    <h2 className="peer-name">{peerProfile.full_name}</h2>
                                    <div className="peer-dept" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <MapPin size={14} /> {peerProfile.department_id}
                                    </div>
                                </div>
                            </div>

                            <div className="peer-stats-row">
                                <div className="peer-stat-card">
                                    <span className="peer-stat-label">Academic Year</span>
                                    <span className="peer-stat-value">{peerProfile.year_of_study || 'N/A'} Year</span>
                                </div>
                                <div className="peer-stat-card" style={{ borderLeft: '4px solid var(--color-primary)' }}>
                                    <span className="peer-stat-label">Current CGPA</span>
                                    <span className="peer-stat-value" style={{ color: 'var(--color-primary)' }}>
                                        {peerProfile.current_cgpa ? Number(peerProfile.current_cgpa).toFixed(2) : 'N/A'}
                                    </span>
                                </div>
                            </div>

                            {peerProfile.skills && (
                                <>
                                    <h3 className="peer-section-title">
                                        <Lightbulb size={16} /> Skills & Expertise
                                    </h3>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '20px' }}>
                                        {peerProfile.skills.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8).map(s => (
                                            <span key={s} className="chip" style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border-light)' }}>
                                                {s}
                                            </span>
                                        ))}
                                    </div>
                                </>
                            )}

                            <h3 className="peer-section-title">
                                <Mail size={16} /> Contact & Links
                            </h3>
                            <div className="peer-contact-grid">
                                <div className="peer-contact-item">
                                    <span className="peer-contact-icon"><Mail size={14} /></span>
                                    <span className="peer-contact-text">{peerProfile.personal_email || 'No email provided'}</span>
                                </div>
                                {peerProfile.linkedin_url && peerProfile.linkedin_url.trim() !== "" && (
                                    <a href={peerProfile.linkedin_url} target="_blank" rel="noopener noreferrer" className="peer-contact-item">
                                        <span className="peer-contact-icon"><Link2 size={14} /></span>
                                        <span className="peer-contact-text" style={{ color: 'var(--color-primary)' }}>LinkedIn Profile</span>
                                    </a>
                                )}
                                {peerProfile.portfolio_url && peerProfile.portfolio_url.trim() !== "" && (
                                    <a href={peerProfile.portfolio_url} target="_blank" rel="noopener noreferrer" className="peer-contact-item">
                                        <span className="peer-contact-icon"><Globe size={14} /></span>
                                        <span className="peer-contact-text" style={{ color: 'var(--color-primary)' }}>Portfolio / Resume</span>
                                    </a>
                                )}
                            </div>

                            <h3 className="peer-section-title">
                                <MessageSquare size={16} /> About
                            </h3>
                            <div className="peer-bio-box">
                                {peerProfile.bio || 'This student hasn\'t added a bio yet.'}
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Loading Overlay */}
            {peerLoading && <IconMorphLoader overlay text="Fetching profile..." />}

            {/* Error Banner */}
            {peerErr && (
                <div className="status-banner status-err" style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 10001 }}>
                    {peerErr} <button onClick={() => setPeerErr('')} style={{ color: 'inherit', background: 'none', border: 'none', marginLeft: 10, cursor: 'pointer' }}>✕</button>
                </div>
            )}

            {tab === 'dashboard' && showScrollTop && (
                <button
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    style={{
                        position: 'fixed',
                        top: 100,
                        right: 30,
                        width: 44,
                        height: 44,
                        borderRadius: '12px',
                        background: 'rgba(255, 255, 255, 0.9)',
                        backdropFilter: 'blur(8px)',
                        color: 'var(--color-primary)',
                        border: '1px solid rgba(59, 130, 246, 0.2)',
                        boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        zIndex: 1000,
                        transition: 'all 0.3s ease'
                    }}
                    onMouseEnter={e => {
                        e.currentTarget.style.transform = 'translateY(-2px)';
                        e.currentTarget.style.boxShadow = '0 20px 25px -5px rgba(0, 0, 0, 0.1)';
                        e.currentTarget.style.background = '#fff';
                    }}
                    onMouseLeave={e => {
                        e.currentTarget.style.transform = 'translateY(0)';
                        e.currentTarget.style.boxShadow = '0 10px 15px -3px rgba(0, 0, 0, 0.1)';
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.9)';
                    }}
                    title="Back to Top"
                >
                    <ArrowUp size={20} />
                </button>
            )}
        </div>
    );
}
