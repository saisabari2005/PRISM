import NavBar from '../components/NavBar';
import ScoreCard, { getInterpolatedScoreColor } from '../components/ScoreCard';
import { useAuth } from '../auth/AuthContext';
import { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { getMyProfile, updateMyProfile, startAssessment, getMyDomainScores, getPeerComparison, getPeerProfile, getGameActivity, getAvatarUploadUrl } from '../api/student';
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
    Loader2,
    AlertCircle,
    Save,
    UserCircle2,
    Users,
    GraduationCap,
    Briefcase,
    Building2,
    User,
    ArrowUp
} from 'lucide-react';
import IconMorphLoader from '../components/IconMorphLoader';
import UserAvatar from '../components/UserAvatar';

type Tab = 'dashboard' | 'profile' | 'assessment' | 'resume-analyser' | 'interview' | 'feed' | 'games' | 'settings' | 'aptitude' | 'rankings' | 'insights' | 'domain-expertise';

const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

function scoreColor(s: number) {
    if (s >= 750) return 'var(--color-mint, #6EE7B7)';
    if (s >= 500) return 'var(--color-primary, #8B5CF6)';
    if (s >= 350) return 'var(--color-peach, #FBBF24)';
    return 'var(--color-coral, #FB7185)';
}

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

    const [assessDomain, setAssessDomain] = useState('');
    const [assessing, setAssessing] = useState(false);
    const [assessMsg, setAssessMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

    // Interview state

    // Streak state for dashboard widget
    const [streak, setStreak] = useState<StreakData | null>(null);
    const [streakLoading, setStreakLoading] = useState(true);
    const [showScrollTop, setShowScrollTop] = useState(false);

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



    useEffect(() => {
        loadProfile();
        loadDomainScores();
        loadConfig();
        loadPeerComparison();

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
            e.target.value = '';
        }
    }

    // ── Start assessment ────────────────────────────────────────────────────
    async function handleAssessment(e: React.FormEvent) {
        e.preventDefault();
        if (!assessDomain) { setAssessMsg({ type: 'err', msg: 'Please select a domain' }); return; }
        setAssessing(true);
        setAssessMsg(null);
        try {
            const res = await startAssessment(assessDomain);
            setAssessMsg({
                type: 'ok',
                msg: `✓ Assessment complete! Domain: ${assessDomain} · PRISM Score: ${res.prism_score}`,
            });
            loadDomainScores();
        } catch (e: any) {
            setAssessMsg({ type: 'err', msg: `Error: ${e?.response?.data?.message ?? e.message}` });
        } finally {
            setAssessing(false);
        }
    }

    function pf(field: keyof ProfileUpdatePayload, value: string | number | boolean) {
        setProfileForm(f => ({ ...f, [field]: value }));
        setProfileMsg(null);
    }

    // Find best domain score for display
    const bestScore = domainScores.length > 0
        ? domainScores.reduce((a, b) => a.prism_score > b.prism_score ? a : b)
        : null;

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
                                                    <Target size={48} color="var(--color-primary)" />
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
                        </div>
                    )}

                    {/* ═══════ ASSESSMENT TAB ═══════ */}
                    {tab === 'assessment' && (
                        <div className="adm-panel">
                            <h2 className="adm-section-h2" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <Target size={24} color="var(--color-primary)" /> Domain Assessment
                            </h2>
                            <p className="section-desc" style={{ marginBottom: 20 }}>
                                Choose a domain to assess yourself. The assessment analyzes your resume and conducts an interview simulation for the selected domain, producing a PRISM score.
                            </p>
                            {!profile?.resume_version || profile.resume_version === 0 ? (
                                <div className="status-banner status-info" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <FileText size={18} /> You need to upload a resume first. Go to the <span style={{ textDecoration: 'underline', cursor: 'pointer' }} onClick={() => setTab('dashboard')}>Dashboard</span> tab to upload.
                                </div>
                            ) : (
                                <form onSubmit={handleAssessment} noValidate>
                                    <div className="adm-form-row">
                                        <div className="adm-field">
                                            <label className="adm-label">Select Domain <span className="req">*</span></label>
                                            <select className="input" value={assessDomain} onChange={e => { setAssessDomain(e.target.value); setAssessMsg(null); }}>
                                                <option value="">— Choose a Domain —</option>
                                                {domains.map(d => (
                                                    <option key={d.id} value={d.id}>{d.name}</option>
                                                ))}
                                            </select>
                                            <span className="adm-hint">
                                                You can take assessments in multiple domains. Your latest score per domain is used for ranking.
                                            </span>
                                        </div>
                                        <div className="adm-field" style={{ display: 'flex', alignItems: 'flex-end' }}>
                                            <button className="btn-accent" type="submit" disabled={assessing} style={{ width: '100%' }}>
                                                {assessing ? <><IconMorphLoader size="sm" inline /> Assessing…</> : <><Target size={18} /> Start Assessment</>}
                                            </button>
                                        </div>
                                    </div>

                                    {assessMsg && (
                                        <div className={`status-banner ${assessMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <span>{assessMsg.msg}</span>
                                            <button
                                                type="button"
                                                onClick={() => setAssessMsg(null)}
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
                                                        <span style={{ fontWeight: 700, color: scoreColor(ds.prism_score) }}>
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
                    {tab === 'resume-analyser' && <ResumeAnalyser />}


                    {/* ═══════ INTERVIEW TAB ═══════ */}
                    {tab === 'interview' && (
                        <div className="panel animate-fadeIn" style={{ background: 'transparent', boxShadow: 'none', padding: 0 }}>
                            <AIInterview />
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

                    {/* ═══════ APTITUDE TAB ═══════ */}
                    {tab === 'aptitude' && (
                        <AptitudePractice />
                    )}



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
                </div>
            </main>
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
