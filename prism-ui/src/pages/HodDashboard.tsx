import NavBar from '../components/NavBar';
import { useAuth } from '../auth/AuthContext';
import { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { createStudent, getStudentProfile } from '../api/hod';
import { getMyProfile } from '../api/student';
import { getConfig } from '../api/client';
import { getHodAnalytics, getHodStudents, deleteUser, getGlobalRankings } from '../api/admin';
import type { CreateStudentPayload } from '../api/hod';
import type { StudentProfile } from '../api/student';
import type { Analytics, StudentListItem } from '../api/admin';
import ScoreCard from '../components/ScoreCard';
import FeedTab from '../components/admin/FeedTab';
import SettingsTab from '../components/SettingsTab';
import { getPeerProfile } from '../api/student';
import { X, MapPin, Mail, Link2, Globe, MessageSquare, Lightbulb } from 'lucide-react';
import IconMorphLoader from '../components/IconMorphLoader';
import UserAvatar from '../components/UserAvatar';

type Tab = 'overview' | 'students' | 'create' | 'feed' | 'settings';

const EMPTY_FORM: CreateStudentPayload = {
    email: '', temp_password: '', full_name: '', reg_no: '',
};

// Helper: bubbles searched items to the top
const bubbleSortSearch = <T extends { full_name: string; reg_no: string; email?: string, [key: string]: any }>(items: T[], query: string): T[] => {
    if (!query) return items;
    const q = query.toLowerCase();
    const matches: T[] = [];
    const nonMatches: T[] = [];
    items.forEach(item => {
        if (
            item.full_name.toLowerCase().includes(q) ||
            item.reg_no.toLowerCase().includes(q) ||
            (item.email && item.email.toLowerCase().includes(q))
        ) {
            matches.push(item);
        } else {
            nonMatches.push(item);
        }
    });
    return [...matches, ...nonMatches];
};

function scoreColor(s: number) {
    if (s >= 750) return '#16a34a';
    if (s >= 500) return '#eab308';
    if (s >= 350) return '#f97316';
    return '#dc2626';
}

export default function HodDashboard() {
    const { userInfo, setUserInfo } = useAuth();
    const [tab, setTab] = useState<Tab>('overview');
    const [hodDept, setHodDept] = useState('');
    const [domains, setDomains] = useState<{ id: string; name: string }[]>([]);

    // Analytics (Overview) State
    const [analytics, setAnalytics] = useState<Analytics | null>(null);
    const [globalAnalytics, setGlobalAnalytics] = useState<Analytics | null>(null);
    const [analyticsLoading, setAnalyticsLoading] = useState(false);

    // Overview Ranking State
    const [rankingSearch, setRankingSearch] = useState('');
    const [minScore, setMinScore] = useState('');
    const [domainFilter, setDomainFilter] = useState('');

    // Domains Section State
    const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
    const [domainSearch, setDomainSearch] = useState('');
    const [expandedDomains, setExpandedDomains] = useState<Record<string, boolean>>({});

    // All Students Tab State
    const [allStudents, setAllStudents] = useState<StudentListItem[]>([]);
    const [studentsLoading, setStudentsLoading] = useState(false);
    const [studentsSearch, setStudentsSearch] = useState('');

    const domainRef = useRef<HTMLDivElement>(null);

    // Create Student State
    const [form, setForm] = useState(EMPTY_FORM);
    const [creating, setCreating] = useState(false);
    const [createStatus, setCreateStatus] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

    // CSV Bulk Upload State
    const [bulkFile, setBulkFile] = useState<File | null>(null);
    const [bulkStatus, setBulkStatus] = useState<{ type: 'ok' | 'err' | 'progress'; msg: string } | null>(null);
    const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0, successes: 0, failures: 0 });
    const bulkInputRef = useRef<HTMLInputElement>(null);

    // View Profile State
    const [viewingProfile, setViewingProfile] = useState<StudentProfile | null>(null);
    const [profileLoading, setProfileLoading] = useState(false);
    const [error, setError] = useState('');



    // Delete Student State
    const [confirmingDeleteUser, setConfirmingDeleteUser] = useState(false);
    const [userDeleteChecks, setUserDeleteChecks] = useState({ c1: false, c2: false });
    const [deleteRegInput, setDeleteRegInput] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [deleteMsg, setDeleteMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

    // Peer Profile (Cross-Dept) State
    const [peerProfile, setPeerProfile] = useState<Partial<StudentProfile> | null>(null);
    const [peerLoading, setPeerLoading] = useState(false);
    const [peerErr, setPeerErr] = useState('');

    // Load HOD department and system config on mount
    useEffect(() => {
        Promise.all([
            getMyProfile(),
            getConfig()
        ]).then(([p, cfg]) => {
            setHodDept(p.department_id);
            setDomains(cfg.domains || []);
            setUserInfo(prev => ({
                ...(prev || {}),
                user_id: p.user_id,
                email: p.email,
                full_name: p.full_name,
                reg_no: p.reg_no,
                department_id: p.department_id,
            }));
        }).catch(err => {
            console.error("Failed to load HOD prep data:", err);
            setDomains([]);
        });
    }, [setUserInfo]);

    // ── Load Data ────────────────────────────────────────────────────────
    const loadAnalytics = useCallback(async () => {
        setAnalyticsLoading(true);
        setError('');
        
        // Load Dept Analytics
        try {
            const deptData = await getHodAnalytics({ domain: domainFilter });
            setAnalytics(deptData);
        } catch (err: any) {
            console.error("Dept Analytics Error:", err);
            // We only show error if dept data fails
            setError(err?.response?.data?.message ?? 'Failed to load department analytics.');
        }

        // Load Global Rankings Independently
        try {
            const globalData = await getGlobalRankings();
            setGlobalAnalytics(globalData);
        } catch (err: any) {
            console.error("Global Rankings Error (CORS or other):", err);
            // Don't set error banner for global rankings failure, just log it
        } finally {
            setAnalyticsLoading(false);
        }
    }, [domainFilter]);

    const loadAllStudents = useCallback(async () => {
        setStudentsLoading(true);
        try {
            const data = await getHodStudents();
            setAllStudents(data.students);
        } catch (err: any) {
            setAllStudents([]);
        } finally {
            setStudentsLoading(false);
        }
    }, []);





    useEffect(() => {
        if (hodDept) {
            loadAnalytics();
            loadAllStudents();
        }
    }, [hodDept, loadAnalytics, loadAllStudents]);

    // ── Create Student ──────────────────────────────────────────────────
    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        setCreateStatus(null);
        if (!form.email || !form.temp_password || !form.full_name || !form.reg_no) {
            setCreateStatus({ type: 'err', msg: 'All fields are required.' });
            return;
        }

        setCreating(true);
        try {
            const res = await createStudent(form);
            setCreateStatus({ type: 'ok', msg: `Student ${res.full_name} created successfully!` });
            setForm(EMPTY_FORM);
            setTimeout(() => setCreateStatus(null), 3000);
            await loadAllStudents();
        } catch (err: any) {
            setCreateStatus({ type: 'err', msg: err.response?.data?.message || 'Failed to create student.' });
        } finally {
            setCreating(false);
        }
    };

    const handleBulkUpload = async () => {
        if (!bulkFile) {
            setBulkStatus({ type: 'err', msg: 'Please select a CSV file first.' });
            return;
        }

        setBulkStatus({ type: 'progress', msg: 'Reading CSV file...' });

        const text = await bulkFile.text();
        const rows = text.split('\n').map(row => row.split(',').map(cell => cell.trim())).filter(row => row.length >= 4 && row[0]);

        // Assuming format: Email, TempPassword, FullName, RegNo (skip headers if present)
        let studentsToCreate: CreateStudentPayload[] = [];
        for (let i = 0; i < rows.length; i++) {
            const [email, temp_password, full_name, reg_no] = rows[i];
            if (email.toLowerCase() === 'email' || !email) continue; // Skip header or empty
            studentsToCreate.push({ email, temp_password, full_name, reg_no });
        }

        if (studentsToCreate.length === 0) {
            setBulkStatus({ type: 'err', msg: 'No valid student rows found in the CSV.' });
            return;
        }

        setBulkProgress({ current: 0, total: studentsToCreate.length, successes: 0, failures: 0 });
        setBulkStatus({ type: 'progress', msg: `Starting bulk creation of ${studentsToCreate.length} students...` });
        setCreating(true);

        let s = 0;
        let f = 0;

        for (let i = 0; i < studentsToCreate.length; i++) {
            setBulkProgress(prev => ({ ...prev, current: i + 1 }));
            try {
                await createStudent(studentsToCreate[i]);
                s++;
            } catch (err: any) {
                console.error(`Failed to create ${studentsToCreate[i].email}:`, err.response?.data?.message || err.message);
                f++;
            }
        }

        setBulkProgress(prev => ({ ...prev, successes: s, failures: f }));
        setCreating(false);
        setBulkStatus({
            type: f === 0 ? 'ok' : 'err',
            msg: `Finished! Successfully created ${s} students. ${f > 0 ? `Failed to create ${f} students (they may already exist or have invalid data).` : ''}`
        });

        setBulkFile(null);
        if (bulkInputRef.current) bulkInputRef.current.value = '';
        await loadAllStudents();
    };

    // ── View Student Profile ────────────────────────────────────────────
    async function openStudentProfile(userId: string) {
        setProfileLoading(true);
        setViewingProfile(null);
        setError('');
        try {
            const p = await getStudentProfile(userId);
            setViewingProfile(p);
        } catch (e: any) {
            setError(e?.response?.data?.message ?? 'Failed to load profile');
        } finally {
            setProfileLoading(false);
        }
    }

    // Limited Peer Profile (Cross-dept)
    async function openPeerProfile(userId: string) {
        setPeerLoading(true);
        setPeerProfile(null);
        setPeerErr('');
        try {
            const data = await getPeerProfile(userId);
            setPeerProfile(data);
        } catch (err: any) {
            setPeerErr(err.response?.data?.message || 'Failed to load peer profile.');
        } finally {
            setPeerLoading(false);
        }
    }

    const handleProfileClick = (student: { user_id: string, department_id?: string }) => {
        if (student.department_id === hodDept) {
            openStudentProfile(student.user_id);
        } else {
            openPeerProfile(student.user_id);
        }
    };

    // ── Delete Student ──────────────────────────────────────────────────
    async function handleDeleteUser() {
        if (!viewingProfile) return;
        setDeleting(true);
        setDeleteMsg(null);
        try {
            await deleteUser(viewingProfile.user_id, deleteRegInput);
            setDeleteMsg({ type: 'ok', msg: `Successfully deleted student ${viewingProfile.reg_no}` });
            setTimeout(() => {
                setConfirmingDeleteUser(false);
                setViewingProfile(null);
                setDeleteMsg(null);
                setDeleteRegInput('');
                setUserDeleteChecks({ c1: false, c2: false });
                loadAllStudents();
                loadAnalytics();
            }, 1000);
        } catch (e: any) {
            setDeleteMsg({ type: 'err', msg: e?.response?.data?.message || 'Failed to delete student' });
        } finally {
            setDeleting(false);
        }
    }

    function fc(name: keyof CreateStudentPayload, value: string) {
        setForm(f => ({ ...f, [name]: value }));
        setCreateStatus(null);
    }

    return (
        <>
            <NavBar />
            <main className="adm-main">
                {/* Hero */}
                <div className="adm-hero">
                    <div className="adm-hero-left">
                        <div className="adm-hero-icon">🏛️</div>
                        <div>
                            <h1 className="adm-title">Department Dashboard</h1>
                            <p className="adm-subtitle">
                                {userInfo?.full_name ? `Welcome, ${userInfo.full_name}` : 'Head of Department'}
                                {hodDept && ` · ${hodDept}`}
                            </p>
                        </div>
                    </div>
                    <span className="adm-badge">Head of Department</span>
                </div>

                {/* KPI strip */}
                {analytics && (
                    <div className="adm-kpi-row">
                        <div className="adm-kpi">
                            <span className="adm-kpi-val">{analytics.total_assessment_entries}</span>
                            <span className="adm-kpi-lbl">Assessment Entries</span>
                        </div>
                        <div className="adm-kpi">
                            <span className="adm-kpi-val" style={{ color: scoreColor(analytics.overall_average_prism) }}>
                                {analytics.overall_average_prism.toFixed(1)}
                            </span>
                            <span className="adm-kpi-lbl">Avg PRISM Score</span>
                        </div>
                        <div className="adm-kpi" style={{ cursor: 'pointer' }} onClick={() => setTab('students')}>
                            <span className="adm-kpi-val">{allStudents.length}</span>
                            <span className="adm-kpi-lbl">Total Students</span>
                        </div>
                        <div className="adm-kpi" style={{ cursor: 'pointer' }} onClick={() => domainRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                            <span className="adm-kpi-val">{analytics.available_domains.length}</span>
                            <span className="adm-kpi-lbl">Domains</span>
                        </div>
                    </div>
                )}

                {/* ── Tabs ── */}
                <div className="adm-tabs">
                    <button className={`adm-tab ${tab === 'overview' ? 'adm-tab--active' : ''}`} onClick={() => setTab('overview')}>📊 Overview</button>
                    <button className={`adm-tab ${tab === 'students' ? 'adm-tab--active' : ''}`} onClick={() => setTab('students')}>👥 Students</button>
                    <button className={`adm-tab ${tab === 'feed' ? 'adm-tab--active' : ''}`} onClick={() => setTab('feed')}>📢 Feed</button>
                    <button className={`adm-tab ${tab === 'create' ? 'adm-tab--active' : ''}`} onClick={() => setTab('create')}>➕ Create Student</button>
                </div>

                {/* ═══════ VISUAL ANALYTICS (Charts) REMOVED FROM HERE ═══════ */}

                {/* ═══════ OVERVIEW TAB ═══════ */}
                {tab === 'overview' && (
                    <div className="adm-panel">
                        {error && (
                            <div className="status-banner status-err" style={{ marginBottom: 20 }}>
                                ⚠️ {error}
                            </div>
                        )}

                        {analyticsLoading && !analytics && (
                            <div style={{ padding: '60px 0' }}>
                                <IconMorphLoader text="Loading dashboard analytics..." />
                            </div>
                        )}

                        {/* Global Top 10 Ranking */}
                        {globalAnalytics?.students && (
                             <div className="global-ranking-section" style={{ marginBottom: 48, background: 'rgba(255,255,255,0.3)', padding: '32px 20px', borderRadius: 24, border: '1px solid rgba(255,255,255,0.5)' }}>
                                <div className="ranking-podium-container" style={{ marginTop: 0 }}>
                                    <h3 className="podium-title" style={{ color: 'var(--color-primary)' }}>🏆 Global Top 10 Performance Leaders</h3>
                                    <div className="ranking-podium">
                                        {/* 2nd Place */}
                                        {globalAnalytics.students[1] && (
                                            <div className="podium-stand silver">
                                                <div className="podium-student-card" onClick={() => handleProfileClick(globalAnalytics.students[1])}>
                                                    <UserAvatar 
                                                        name={globalAnalytics.students[1].full_name} 
                                                        avatarUrl={globalAnalytics.students[1].avatar_url}
                                                        rank={2}
                                                        streak={globalAnalytics.students[1].streak_count}
                                                        showGameBadge={globalAnalytics.students[1].show_game_badge !== false}
                                                        size="lg"
                                                        style={{ margin: '0 auto 16px' }}
                                                    />
                                                    <div className="podium-name">{globalAnalytics.students[1].full_name}</div>
                                                    <div className="podium-score">{globalAnalytics.students[1].prism_score.toFixed(1)}</div>
                                                    <div className="podium-dept">{globalAnalytics.students[1].department_id}</div>
                                                    <div className="podium-dept" style={{ fontSize: 10, marginTop: 4, background: 'rgba(var(--color-primary-rgb), 0.1)', color: 'var(--color-primary)' }}>{globalAnalytics.students[1].domain_id}</div>
                                                </div>
                                                <div className="stand-pillar"></div>
                                            </div>
                                        )}
                                        {/* 1st Place */}
                                        {globalAnalytics.students[0] && (
                                            <div className="podium-stand gold">
                                                <div className="podium-student-card" onClick={() => handleProfileClick(globalAnalytics.students[0])}>
                                                    <UserAvatar 
                                                        name={globalAnalytics.students[0].full_name} 
                                                        avatarUrl={globalAnalytics.students[0].avatar_url}
                                                        rank={1}
                                                        streak={globalAnalytics.students[0].streak_count}
                                                        showGameBadge={globalAnalytics.students[0].show_game_badge !== false}
                                                        size="xl"
                                                        style={{ margin: '0 auto 16px' }}
                                                    />
                                                    <div className="podium-name" style={{ fontSize: 18 }}>{globalAnalytics.students[0].full_name}</div>
                                                    <div className="podium-score" style={{ fontSize: 40, color: 'var(--color-primary)' }}>{globalAnalytics.students[0].prism_score.toFixed(1)}</div>
                                                    <div className="podium-dept" style={{ padding: '4px 12px' }}>{globalAnalytics.students[0].department_id}</div>
                                                    <div className="podium-dept" style={{ fontSize: 11, marginTop: 6, background: 'var(--color-primary-bg)', color: 'var(--color-primary)', fontWeight: 700 }}>{globalAnalytics.students[0].domain_id}</div>
                                                </div>
                                                <div className="stand-pillar"></div>
                                            </div>
                                        )}
                                        {/* 3rd Place */}
                                        {globalAnalytics.students[2] && (
                                            <div className="podium-stand bronze">
                                                <div className="podium-student-card" onClick={() => handleProfileClick(globalAnalytics.students[2])}>
                                                    <UserAvatar 
                                                        name={globalAnalytics.students[2].full_name} 
                                                        avatarUrl={globalAnalytics.students[2].avatar_url}
                                                        rank={3}
                                                        size="lg"
                                                        streak={globalAnalytics.students[2].streak_count}
                                                        showGameBadge={globalAnalytics.students[2].show_game_badge !== false}
                                                        style={{ margin: '0 auto 16px' }}
                                                    />
                                                    <div className="podium-name">{globalAnalytics.students[2].full_name}</div>
                                                    <div className="podium-score">{globalAnalytics.students[2].prism_score.toFixed(1)}</div>
                                                    <div className="podium-dept">{globalAnalytics.students[2].department_id}</div>
                                                    <div className="podium-dept" style={{ fontSize: 10, marginTop: 4, background: 'rgba(var(--color-primary-rgb), 0.1)', color: 'var(--color-primary)' }}>{globalAnalytics.students[2].domain_id}</div>
                                                </div>
                                                <div className="stand-pillar"></div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                
                                <div className="card table-card adm-table-wrap" style={{ maxWidth: 800, margin: '0 auto', boxShadow: '0 10px 30px rgba(0,0,0,0.05)' }}>
                                    <table className="ranking-table min-table">
                                        <thead>
                                            <tr><th>#</th><th>Name</th><th>Dept</th><th>Domain</th><th>Score</th></tr>
                                        </thead>
                                        <tbody>
                                            {globalAnalytics.students.filter(s => s.rank > 3 && s.rank <= 10).map((s) => (
                                                <tr key={`${s.user_id}-${s.domain_id}`} onClick={() => handleProfileClick(s)} style={{ cursor: 'pointer' }}>
                                                    <td className="rank-col">{s.rank <= 3 ? ['🥇', '🥈', '🥉'][s.rank - 1] : s.rank}</td>
                                                    <td style={{ fontWeight: 600 }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                            <UserAvatar name={s.full_name} avatarUrl={s.avatar_url} rank={s.rank} streak={s.streak_count} showGameBadge={s.show_game_badge !== false} size="sm" />
                                                            {s.full_name}
                                                        </div>
                                                    </td>
                                                    <td className="mono" style={{ fontSize: 11 }}>{s.department_id}</td>
                                                    <td className="mono" style={{ fontSize: 11 }}>{s.domain_id}</td>
                                                    <td style={{ fontWeight: 700, color: 'var(--color-primary)' }}>{s.prism_score.toFixed(1)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {/* Filter bar */}
                        <div className="filter-bar" style={{ marginBottom: 20, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                            {/* Domain */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <label style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>Domain</label>
                                <select className="input" style={{ minWidth: 160 }} value={domainFilter}
                                    onChange={e => setDomainFilter(e.target.value)}>
                                    <option value="">All Domains</option>
                                    {(analytics?.available_domains ?? []).map(d => <option key={d} value={d}>{d}</option>)}
                                </select>
                            </div>
                            {/* Min Score */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <label style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>Min Score</label>
                                <input className="input" type="number" placeholder="e.g. 60" style={{ width: 100 }}
                                    value={minScore} onChange={e => setMinScore(e.target.value)} />
                            </div>
                            {/* Search */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 180 }}>
                                <label style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>Search (name / reg no)</label>
                                <input className="input" type="text" placeholder="Search by name or reg no…"
                                    value={rankingSearch} onChange={e => setRankingSearch(e.target.value)} />
                            </div>
                            {/* Apply + Reset */}
                            <button className="btn-primary btn-sm" style={{ height: 38 }} onClick={() => {
                                loadAnalytics();
                            }} disabled={analyticsLoading}>
                                {analyticsLoading ? <IconMorphLoader size="sm" inline /> : '🔍 Apply'}
                            </button>
                            {(domainFilter || minScore || rankingSearch) && (
                                <button className="btn-outline btn-sm" style={{ height: 38 }} onClick={() => {
                                    setDomainFilter(''); setMinScore(''); setRankingSearch('');
                                    setTimeout(() => loadAnalytics(), 0);
                                }}>✕ Reset</button>
                            )}
                        </div>

                        {analytics?.students && (
                            <>
                                {/* Student list */}
                                <div className="adm-section-header">
                                    <h2>📋 Top Department Students Rankings</h2>
                                    <button className="btn-outline btn-sm" onClick={loadAnalytics} disabled={analyticsLoading}>
                                        {analyticsLoading ? <IconMorphLoader size="sm" inline /> : '↻ Refresh'}
                                    </button>
                                </div>
                                <div className="card table-card adm-table-wrap">
                                    <div className="table-wrapper" style={{ maxHeight: 300, overflowY: 'auto' }}>
                                        <table className="ranking-table">
                                            <thead>
                                                <tr><th>#</th><th>Name</th><th>Reg No</th><th>Domain</th><th>PRISM Score</th></tr>
                                            </thead>
                                            <tbody>
                                                {(() => {
                                                    let filtered = analytics.students || [];
                                                    if (minScore) filtered = filtered.filter(s => s.prism_score >= Number(minScore));
                                                    if (rankingSearch) {
                                                        filtered = bubbleSortSearch(filtered, rankingSearch);
                                                    }
                                                    return filtered.length === 0 ? (
                                                        <tr><td colSpan={5} className="table-empty">No students found with current filters.</td></tr>
                                                    ) : filtered.slice(0, 100).map((s) => (
                                                        <tr key={`${s.user_id}-${s.domain_id}`} onClick={() => handleProfileClick(s)} style={{ cursor: 'pointer' }}>
                                                            <td className="rank-col">{s.rank <= 3 ? ['🥇', '🥈', '🥉'][s.rank - 1] : s.rank}</td>
                                                            <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                    <UserAvatar 
                                                                name={s.full_name} 
                                                                avatarUrl={s.avatar_url}
                                                                rank={s.rank} 
                                                                streak={s.streak_count} 
                                                                showGameBadge={s.show_game_badge !== false} 
                                                                size="sm" 
                                                            />
                                                                    {s.full_name}
                                                                </div>
                                                            </td>
                                                            <td className="mono">{s.reg_no}</td>
                                                            <td className="mono">{s.domain_id}</td>
                                                            <td>
                                                                <span className="adm-score-pill" style={{ background: `${scoreColor(s.prism_score)}18`, color: scoreColor(s.prism_score), border: `1.5px solid ${scoreColor(s.prism_score)}40` }}>
                                                                    {s.prism_score.toFixed(1)}
                                                                </span>
                                                            </td>
                                                        </tr>
                                                    ));
                                                })()}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                {/* ── Domains List ── */}
                                <div ref={domainRef} style={{ scrollMarginTop: 80 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 12 }}>
                                        <div>
                                            <h2 className="adm-section-h2" style={{ margin: 0 }}>🎯 Domains</h2>
                                            <p className="section-desc" style={{ margin: '4px 0 0 0' }}>Click a domain to view its top students within {hodDept}.</p>
                                        </div>
                                    </div>
                                    {/* Domain Performance Comparison Chart */}
                                    <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                                        <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16 }}>
                                            📊 Department Performance Across Domains
                                        </h3>
                                        <div style={{ height: 260, width: '100%' }}>
                                            <ResponsiveContainer width="100%" height="100%">
                                                <BarChart data={analytics.domain_wise_average_prism} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                    <XAxis dataKey="domain_id" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                    <YAxis domain={[0, 1000]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                    <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                    <Bar dataKey="average_prism" name="Avg PRISM" radius={[4, 4, 0, 0]}>
                                                        {analytics.domain_wise_average_prism.map((entry, index) => (
                                                            <Cell key={`cell-${index}`} fill={scoreColor(entry.average_prism)} />
                                                        ))}
                                                    </Bar>
                                                </BarChart>
                                            </ResponsiveContainer>
                                        </div>
                                    </div>

                                    <div className="dept-grid">
                                        {(analytics.available_domains ?? []).map(domainId => {
                                            const avg = analytics.domain_wise_average_prism?.find(d => d.domain_id === domainId);
                                            const fullDomain = domains.find(d => d.id === domainId);
                                            return (
                                                <div className="dept-card" key={domainId}
                                                    style={{ cursor: 'pointer', border: selectedDomain === domainId ? '2px solid var(--color-primary)' : undefined, position: 'relative' }}
                                                    onClick={() => setSelectedDomain(selectedDomain === domainId ? null : domainId)}
                                                >
                                                    <span className="dept-name" title={fullDomain?.name}>{domainId}</span>
                                                    {avg ? (
                                                        <>
                                                            <ScoreCard score={avg.average_prism} label="Avg PRISM" size="sm" />
                                                            <span className="dept-count">{avg.total_entries} entries</span>
                                                        </>
                                                    ) : (
                                                        <span style={{ fontSize: 12, color: '#94a3b8' }}>No assessments yet</span>
                                                    )}
                                                    <span style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>👥 View Students</span>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* Students list for selected domain */}
                                    {selectedDomain && (
                                        <div style={{ marginTop: 20, background: '#f8fafc', padding: '16px 20px', borderRadius: 12, border: '1px solid #e2e8f0' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                                                <div>
                                                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0f172a', marginBottom: 6 }}>
                                                        Students in {selectedDomain}
                                                    </h3>
                                                    <input
                                                        className="input"
                                                        type="text"
                                                        placeholder="Search name or reg no..."
                                                        value={domainSearch}
                                                        onChange={e => setDomainSearch(e.target.value)}
                                                        style={{ minWidth: 250, padding: '6px 10px', fontSize: 13 }}
                                                    />
                                                </div>
                                                <button className="btn-outline btn-sm" onClick={() => { setSelectedDomain(null); setDomainSearch(''); }}>✕ Close</button>
                                            </div>
                                            <div className="table-wrapper" style={{ maxHeight: 300, overflowY: 'auto' }}>
                                                <table className="adm-table" style={{ borderCollapse: 'collapse', width: '100%' }}>
                                                    <thead>
                                                        <tr><th>#</th><th>Name</th><th>Reg No</th><th>Dept</th><th>Score</th></tr>
                                                    </thead>
                                                    <tbody>
                                                        {(() => {
                                                            const avgStat = analytics.domain_wise_average_prism?.find(d => d.domain_id === selectedDomain);
                                                            const rawStudentsInDomain = avgStat?.top_students || [];
                                                            if (rawStudentsInDomain.length === 0) return <tr><td colSpan={5} className="table-empty">No students found with scores in this domain.</td></tr>;

                                                            const studentsInDomain = bubbleSortSearch(rawStudentsInDomain as any, domainSearch);
                                                            const isExpanded = expandedDomains[selectedDomain] || false;
                                                            const displayedStudents = isExpanded ? studentsInDomain : studentsInDomain.slice(0, 5);

                                                            return (
                                                                <>
                                                                    {(displayedStudents as any[]).map((s) => {
                                                                        const domainRank = rawStudentsInDomain.findIndex(rs => rs.user_id === s.user_id) + 1;
                                                                        return (
                                                                            <tr
                                                                                key={s.user_id}
                                                                                onClick={() => handleProfileClick(s)}
                                                                                style={{ cursor: 'pointer', transition: 'background 0.2s', borderBottom: '1px solid #e2e8f0' }}
                                                                                onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                                                                                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                                            >
                                                                                <td className="rank-col">{domainRank <= 3 ? ['🥇', '🥈', '🥉'][domainRank - 1] : domainRank}</td>
                                                                                <td style={{ fontWeight: 500, padding: '12px 16px' }}>
                                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                        <UserAvatar 
                                                                        name={s.full_name} 
                                                                        avatarUrl={s.avatar_url}
                                                                        rank={domainRank} 
                                                                        streak={s.streak_count} 
                                                                        showGameBadge={s.show_game_badge !== false} 
                                                                        size="sm" 
                                                                    />
                                                                                        {s.full_name}
                                                                                    </div>
                                                                                </td>
                                                                                <td className="mono" style={{ padding: '12px 16px' }}>{s.reg_no}</td>
                                                                                <td className="mono" style={{ padding: '12px 16px' }}>{s.department_id}</td>
                                                                                <td style={{ padding: '12px 16px' }}>
                                                                                    <span className="adm-score-pill" style={{ background: `${scoreColor(s.prism_score)}18`, color: scoreColor(s.prism_score), border: `1.5px solid ${scoreColor(s.prism_score)}40` }}>
                                                                                        {Number(s.prism_score).toFixed(1)}
                                                                                    </span>
                                                                                </td>
                                                                            </tr>
                                                                        )
                                                                    })}

                                                                    {studentsInDomain.length > 5 && (
                                                                        <tr>
                                                                            <td colSpan={5} style={{ textAlign: 'center', padding: '12px', borderTop: 'none' }}>
                                                                                <button
                                                                                    className="btn-outline btn-sm"
                                                                                    onClick={() => setExpandedDomains(prev => ({ ...prev, [selectedDomain]: !isExpanded }))}
                                                                                    style={{ fontSize: 13, padding: '6px 16px', borderRadius: 20 }}
                                                                                >
                                                                                    {isExpanded ? `Show Less` : `Show All (${studentsInDomain.length})`}
                                                                                </button>
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                </>
                                                            );
                                                        })()}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                )}

                {/* ═══════ STUDENTS TAB ═══════ */}
                {tab === 'students' && (
                    <div className="adm-panel">
                        <h2 className="adm-section-h2">👥 All Department Students</h2>
                        <p className="section-desc" style={{ marginBottom: 16 }}>
                            All students under your department, including those who have not yet taken an assessment.
                        </p>

                        <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
                            <input className="input" style={{ maxWidth: 320, flex: 1 }} placeholder="Search by name, reg no, or email…" value={studentsSearch} onChange={e => setStudentsSearch(e.target.value)} />
                            <button className="btn-outline btn-sm" onClick={loadAllStudents} disabled={studentsLoading}>
                                {studentsLoading ? 'Loading…' : '↻ Refresh'}
                            </button>
                        </div>

                        {studentsLoading && allStudents.length === 0 ?
                            <div className="adm-skeleton-wrap">{[1, 2, 3].map(i => <div key={i} className="adm-skeleton" />)}</div>
                            : (
                                <div className="card table-card adm-table-wrap">
                                    <table className="ranking-table">
                                        <thead>
                                            <tr><th>#</th><th>Name</th><th>Reg No</th><th>Email</th><th>Profile</th><th>Created</th></tr>
                                        </thead>
                                        <tbody>
                                            {(() => {
                                                const filtered = bubbleSortSearch(allStudents, studentsSearch);

                                                return filtered.length === 0
                                                    ? <tr><td colSpan={6} className="table-empty">No students found.</td></tr>
                                                    : filtered.map((s, i) => (
                                                        <tr key={s.user_id} onClick={() => handleProfileClick(s)} style={{ cursor: 'pointer' }}>
                                                            <td>{i + 1}</td>
                                                            <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                    <UserAvatar name={s.full_name} rank={i + 1} streak={s.streak_count} showGameBadge={s.show_game_badge !== false} size="sm" />
                                                                    {s.full_name}
                                                                </div>
                                                            </td>
                                                            <td className="mono">{s.reg_no}</td>
                                                            <td style={{ fontSize: 12, color: '#64748b' }}>{s.email}</td>
                                                            <td style={{ fontSize: 13 }}>
                                                                {s.profile_completed
                                                                    ? <span style={{ color: '#16a34a', fontWeight: 600 }}>100% ✓</span>
                                                                    : (s.profile_completion_percentage !== undefined
                                                                        ? <span style={{ color: '#d97706', fontWeight: 600 }}>{s.profile_completion_percentage}%</span>
                                                                        : <span style={{ color: '#94a3b8' }}>—</span>)
                                                                }
                                                            </td>
                                                            <td style={{ fontSize: 12, color: '#64748b' }}>{s.created_at?.split('T')[0] ?? '—'}</td>
                                                        </tr>
                                                    ));
                                            })()}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                    </div>
                )}

                {/* ═══════ FEED / ANNOUNCEMENTS TAB ═══════ */}
                {tab === 'feed' && <FeedTab userRole="hod" userDept={hodDept} />}

                {/* ═══════ SETTINGS TAB ═══════ */}
                {tab === 'settings' && <SettingsTab />}

                {/* ═══════ CREATE STUDENT TAB ═══════ */}
                {tab === 'create' && (
                    <div className="adm-panel">
                        <h2 className="adm-section-h2">Create Student Account</h2>
                        <p className="section-desc" style={{ marginBottom: 20 }}>
                            Creates a Cognito account for the student in your department ({hodDept}). The student will receive an email with login credentials and must change their password on first login.
                        </p>

                        <form className="adm-form" onSubmit={handleCreate} noValidate>
                            <div className="adm-form-row">
                                <div className="adm-field">
                                    <label className="adm-label">College Email <span className="req">*</span></label>
                                    <input className="input" type="email" placeholder="e.g. arjun@college.edu" value={form.email} onChange={e => fc('email', e.target.value)} />
                                    <span className="adm-hint">Student logs in with this email.</span>
                                </div>
                                <div className="adm-field">
                                    <label className="adm-label">Temporary Password <span className="req">*</span></label>
                                    <input className="input" type="text" placeholder="e.g. College@2024" value={form.temp_password} onChange={e => fc('temp_password', e.target.value)} />
                                    <span className="adm-hint">Min 8 chars, uppercase, number, symbol (Cognito policy).</span>
                                </div>
                            </div>
                            <div className="adm-form-row">
                                <div className="adm-field">
                                    <label className="adm-label">Full Name <span className="req">*</span></label>
                                    <input className="input" type="text" placeholder="e.g. Arjun Sharma" value={form.full_name} onChange={e => fc('full_name', e.target.value)} />
                                </div>
                                <div className="adm-field">
                                    <label className="adm-label">Registration Number <span className="req">*</span></label>
                                    <input className="input" type="text" placeholder="e.g. 21CS001" value={form.reg_no} onChange={e => fc('reg_no', e.target.value)} />
                                </div>
                            </div>

                            <div className="profile-readonly" style={{ marginTop: 12 }}>
                                <div className="profile-ro-item"><span className="profile-ro-label">Department</span><span className="chip chip--secondary">{hodDept || '—'}</span></div>
                            </div>

                            <div className="adm-form-actions">
                                <button className="btn-primary adm-submit" type="submit" disabled={creating}>
                                    {creating && !bulkFile ? (<><IconMorphLoader size="sm" inline /> Creating…</>) : '➕ Create Student'}
                                </button>
                                <button type="button" className="btn-outline" onClick={() => { setForm(EMPTY_FORM); setCreateStatus(null); }}>Reset</button>
                            </div>

                            {createStatus && (
                                <div className={`status-banner ${createStatus.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span>{createStatus.msg}</span>
                                    <button type="button" onClick={() => setCreateStatus(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                </div>
                            )}
                        </form>

                        {/* BULK CSV IMPORT DIVISION */}
                        <div style={{ marginTop: 40, paddingTop: 32, borderTop: '1px solid #e2e8f0' }}>
                            <h3 style={{ margin: 0, fontSize: 18, color: '#0f172a', marginBottom: 8 }}>📁 Bulk Import via CSV</h3>
                            <p style={{ margin: 0, fontSize: 14, color: '#64748b', marginBottom: 20 }}>
                                Upload a CSV file to create multiple students at once. The CSV must have exactly 4 columns in this order: <strong>Email, Temporary Password, Full Name, Registration Number</strong>.
                            </p>

                            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                                <input
                                    type="file"
                                    accept=".csv"
                                    className="input"
                                    style={{ padding: '8px 12px', flex: 1, minWidth: 250 }}
                                    ref={bulkInputRef}
                                    onChange={e => setBulkFile(e.target.files?.[0] || null)}
                                    disabled={creating}
                                />
                                <button
                                    className="btn-primary"
                                    style={{ background: '#0284c7', borderColor: '#0284c7', padding: '10px 24px' }}
                                    onClick={handleBulkUpload}
                                    disabled={creating || !bulkFile}
                                >
                                    {creating && bulkProgress.total > 0 ? (<><IconMorphLoader size="sm" inline /> Processing...</>) : 'Upload CSV'}
                                </button>
                            </div>

                            {bulkStatus && (
                                <div className={`status-banner ${bulkStatus.type === 'ok' ? 'status-ok' : bulkStatus.type === 'err' ? 'status-err' : ''}`} style={{ marginTop: 16, background: bulkStatus.type === 'progress' ? '#e0f2fe' : undefined, color: bulkStatus.type === 'progress' ? '#0369a1' : undefined, border: bulkStatus.type === 'progress' ? '1px solid #bae6fd' : undefined }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div style={{ fontWeight: 600 }}>{bulkStatus.msg}</div>
                                        <button type="button" onClick={() => setBulkStatus(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                    </div>

                                    {bulkProgress.total > 0 && (
                                        <div style={{ marginTop: 12 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                                                <span>Progress: {bulkProgress.current} / {bulkProgress.total}</span>
                                                <span>{Math.round((bulkProgress.current / bulkProgress.total) * 100)}%</span>
                                            </div>
                                            <div style={{ width: '100%', height: 8, background: '#cbd5e1', borderRadius: 4, overflow: 'hidden' }}>
                                                <div style={{ width: `${(bulkProgress.current / bulkProgress.total) * 100}%`, height: '100%', background: bulkStatus.type === 'err' ? '#ef4444' : '#0284c7', transition: 'width 0.2s' }}></div>
                                            </div>
                                            <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 13 }}>
                                                <span style={{ color: '#16a34a' }}>✅ {bulkProgress.successes} Success</span>
                                                <span style={{ color: '#dc2626' }}>❌ {bulkProgress.failures} Failed</span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </main>

            {/* ═══════ STUDENT PROFILE MODAL ═══════ */}
            {(viewingProfile || profileLoading) && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 1000,
                    background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
                }} onClick={() => { if (!profileLoading) setViewingProfile(null); }}>
                    <div style={{
                        background: 'var(--color-surface, #fff)', borderRadius: 16,
                        maxWidth: 720, width: '100%', maxHeight: '85vh', overflowY: 'auto',
                        padding: 28, boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
                    }} onClick={e => e.stopPropagation()}>

                        {profileLoading && (
                            <div style={{ textAlign: 'center', padding: 40 }}>
                                <IconMorphLoader text="Loading profile…" />
                            </div>
                        )}

                        {error && (
                            <div className="status-banner status-err" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                <span>{error}</span>
                                <button onClick={() => setError('')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                            </div>
                        )}

                        {viewingProfile && !profileLoading && (<>
                            {/* Header */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                                    <UserAvatar 
                                        name={viewingProfile.full_name} 
                                        avatarUrl={viewingProfile.avatar_url}
                                        rank={analytics?.students.find(s => s.user_id === viewingProfile.user_id)?.rank}
                                        streak={viewingProfile.streak_count}
                                        showGameBadge={viewingProfile.show_game_badge !== false}
                                        size="lg"
                                    />
                                    <div>
                                        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{viewingProfile.full_name}</h2>
                                        <p style={{ margin: '2px 0 0', color: '#64748b', fontSize: 13 }}>{viewingProfile.email} · {viewingProfile.reg_no}</p>
                                        <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                                            <span className="chip chip--secondary">{viewingProfile.department_id}</span>
                                            {viewingProfile.profile_completed
                                                ? <span className="chip" style={{ background: '#dbeafe', color: '#1e40af', borderColor: '#93c5fd' }}>Profile Complete (100%)</span>
                                                : (viewingProfile.profile_completion_percentage !== undefined
                                                    ? <span className="chip" style={{ background: '#fef3c7', color: '#b45309', borderColor: '#fde68a' }}>Profile {viewingProfile.profile_completion_percentage}%</span>
                                                    : null)
                                            }
                                            {viewingProfile.placement_willing && <span className="chip" style={{ background: '#dcfce7', color: '#166534', borderColor: '#bbf7d0' }}>Placement Ready</span>}
                                        </div>
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: 8 }}>
                                    <button
                                        className="btn-outline btn-sm"
                                        style={{ border: 'none', background: '#fee2e2', color: '#dc2626' }}
                                        onClick={() => setConfirmingDeleteUser(true)}
                                        title={`Delete Student`}
                                    >
                                        🗑️
                                    </button>
                                    <button className="btn-outline btn-sm" onClick={() => setViewingProfile(null)}>✕</button>
                                </div>
                            </div>

                            {/* Delete Confirmation Modal */}
                            {confirmingDeleteUser && (
                                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                                    <div className="card" style={{ width: 450, padding: 24 }}>
                                        <h2 style={{ marginTop: 0, color: '#dc2626' }}>⚠️ Delete Student</h2>
                                        <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
                                            Are you sure you want to permanently delete <strong>{viewingProfile.full_name}</strong>?
                                        </p>
                                        <p style={{ fontSize: 13, color: '#475569', marginTop: 16, marginBottom: 8, fontWeight: 600 }}>Please acknowledge the following:</p>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                                            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                <input type="checkbox" checked={userDeleteChecks.c1} onChange={e => setUserDeleteChecks(p => ({ ...p, c1: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                <span style={{ color: '#475569', lineHeight: 1.4 }}>
                                                    I understand that all assessment scores, interview sessions, and resumes for this student will be wiped.
                                                </span>
                                            </label>
                                            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                <input type="checkbox" checked={userDeleteChecks.c2} onChange={e => setUserDeleteChecks(p => ({ ...p, c2: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                <span style={{ color: '#475569', lineHeight: 1.4 }}>I understand this action cannot be undone.</span>
                                            </label>
                                        </div>

                                        <p style={{ fontSize: 13, color: '#64748b', marginBottom: 8 }}>
                                            Please type <strong>{viewingProfile.reg_no}</strong> to confirm.
                                        </p>
                                        <input
                                            type="text"
                                            className="input"
                                            style={{ width: '100%', marginBottom: 16 }}
                                            value={deleteRegInput}
                                            onChange={e => setDeleteRegInput(e.target.value)}
                                            placeholder={viewingProfile.reg_no}
                                            disabled={!(userDeleteChecks.c1 && userDeleteChecks.c2)}
                                        />

                                        {deleteMsg && (
                                            <div className={`status-banner ${deleteMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span>{deleteMsg.msg}</span>
                                                <button onClick={() => setDeleteMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                            </div>
                                        )}

                                        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
                                            <button className="btn-outline" onClick={() => { setConfirmingDeleteUser(false); setDeleteMsg(null); setDeleteRegInput(''); setUserDeleteChecks({ c1: false, c2: false }); }} disabled={deleting}>Cancel</button>
                                            <button className="btn-primary" style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={handleDeleteUser} disabled={deleting || deleteRegInput !== viewingProfile.reg_no || !userDeleteChecks.c1 || !userDeleteChecks.c2}>
                                                {deleting ? <IconMorphLoader size="sm" inline /> : 'Yes, Delete Permanently'}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ── Student Profile (full) ── */}
                            {/* Personal Info */}
                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Personal Information</h4>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                {([
                                    ['Phone', viewingProfile.phone],
                                    ['Personal Email', viewingProfile.personal_email],
                                    ['Date of Birth', viewingProfile.date_of_birth],
                                    ['Gender', viewingProfile.gender],
                                    ['Blood Group', viewingProfile.blood_group],
                                    ['Address', [viewingProfile.address, viewingProfile.city, viewingProfile.state, viewingProfile.pincode].filter(Boolean).join(', ')],
                                ] as [string, string | undefined][]).map(([label, value]) => (
                                    <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '—'}</span></div>
                                ))}
                            </div>

                            {/* Academic */}
                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Academic Details</h4>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                {([
                                    ['Year of Study', viewingProfile.year_of_study?.toString()],
                                    ['Semester', viewingProfile.semester?.toString()],
                                    ['Current CGPA', viewingProfile.current_cgpa?.toString()],
                                    ['10th %', viewingProfile.tenth_percentage?.toString()],
                                    ['12th %', viewingProfile.twelfth_percentage?.toString()],
                                    ['Diploma %', viewingProfile.diploma_percentage?.toString()],
                                    ['Backlogs', viewingProfile.backlogs?.toString() ?? '0'],
                                    ['Skills', viewingProfile.skills],
                                ] as [string, string | undefined][]).map(([label, value]) => (
                                    <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '—'}</span></div>
                                ))}
                            </div>

                            {/* Family */}
                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Family</h4>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                {([
                                    ['Father\'s Name', viewingProfile.father_name],
                                    ['Mother\'s Name', viewingProfile.mother_name],
                                    ['Parent Phone', viewingProfile.parent_phone],
                                ] as [string, string | undefined][]).map(([label, value]) => (
                                    <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '—'}</span></div>
                                ))}
                            </div>

                            {/* Links & Status */}
                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Links & Placement</h4>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                {([
                                    ['LinkedIn', viewingProfile.linkedin_url],
                                    ['GitHub', viewingProfile.github_url],
                                    ['Portfolio', viewingProfile.portfolio_url],
                                    ['Bio', viewingProfile.bio],
                                    ['Placement Status', viewingProfile.placement_status],
                                    ['Resume Version', viewingProfile.resume_version?.toString()],
                                ] as [string, string | undefined][]).map(([label, value]) => (
                                    <div key={label}>
                                        <span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br />
                                        {value && (label === 'LinkedIn' || label === 'GitHub' || label === 'Portfolio')
                                            ? <a href={value} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-primary)', fontWeight: 500 }}>{value}</a>
                                            : <span style={{ fontWeight: 500 }}>{value || '—'}</span>
                                        }
                                    </div>
                                ))}
                            </div>

                            <p style={{ marginTop: 16, fontSize: 12, color: '#94a3b8' }}>
                                Created: {viewingProfile.created_at ?? '—'} · Updated: {viewingProfile.updated_at ?? '—'}
                            </p>
                        </>)}
                    </div>
                </div>
            )}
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
                                    name={peerProfile.full_name || '?'} 
                                    rank={globalAnalytics?.students.find(s => s.user_id === peerProfile.user_id)?.rank}
                                    streak={peerProfile.streak_count}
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

            {/* Peer Loading Overlay */}
            {peerLoading && <IconMorphLoader overlay text="Fetching profile..." />}

            {/* Peer Error Banner */}
            {peerErr && (
                <div className="status-banner status-err" style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 10001 }}>
                    {peerErr} <button onClick={() => setPeerErr('')} style={{ color: 'inherit', background: 'none', border: 'none', marginLeft: 10, cursor: 'pointer' }}>✕</button>
                </div>
            )}
        </>
    );
}
