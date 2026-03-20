import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import NavBar from '../components/NavBar';
import ScoreCard from '../components/ScoreCard';
import { useAuth } from '../auth/AuthContext';
import { getAnalytics, getStudentProfile, getAllStudents, deleteUser, getAllHods } from '../api/admin';
import { getConfig } from '../api/client';
import type { Analytics, AnalyticsFilters, StudentListItem, HodListItem, RankedStudent } from '../api/admin';
import type { StudentProfile } from '../api/student';

import AdminCreateHodTab from '../components/admin/AdminCreateHodTab';
import FeedTab from '../components/admin/FeedTab';
import SettingsTab from '../components/SettingsTab';
import IconMorphLoader from '../components/IconMorphLoader';
import UserAvatar from '../components/UserAvatar';

type Tab = 'overview' | 'students' | 'feed' | 'create' | 'settings';

function scoreColor(s: number) {
    if (s >= 750) return '#16a34a';
    if (s >= 500) return '#eab308';
    if (s >= 350) return '#f97316';
    return '#dc2626';
}

export default function AdminDashboard() {
    const { userInfo } = useAuth();
    const [tab, setTab] = useState<Tab>('overview');
    const [analytics, setAnalytics] = useState<Analytics | null>(null);
    const [analyticsErr, setAnalyticsErr] = useState('');
    const [analyticsLoading, setAnalyticsLoading] = useState(true);

    const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
    const [domains, setDomains] = useState<{ id: string; name: string }[]>([]);

    // Section Refs
    const deptRef = useRef<HTMLDivElement>(null);
    const domainRef = useRef<HTMLDivElement>(null);

    // Filters
    const [domainFilter, setDomainFilter] = useState('');
    const [deptFilter, setDeptFilter] = useState('');
    const [minScore, setMinScore] = useState('');
    const [searchQuery, setSearchQuery] = useState('');



    // Department Management State
    const [showAddDept, setShowAddDept] = useState(false);
    const [newDeptForm, setNewDeptForm] = useState({ id: '', name: '' });
    const [isAddingDept, setIsAddingDept] = useState(false);
    const [deptMsg, setDeptMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

    const [deptToDelete, setDeptToDelete] = useState<string | null>(null);
    const [isDeletingDept, setIsDeletingDept] = useState(false);
    const [deptDeleteConfirm, setDeptDeleteConfirm] = useState('');
    const [deptDeleteChecks, setDeptDeleteChecks] = useState({ c1: false, c2: false, c3: false });

    // Domain Management State
    const [showAddDomain, setShowAddDomain] = useState(false);
    const [newDomainForm, setNewDomainForm] = useState({ id: '', name: '' });
    const [isAddingDomain, setIsAddingDomain] = useState(false);
    const [domainMsg, setDomainMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

    const [domainToDelete, setDomainToDelete] = useState<string | null>(null);
    const [isDeletingDomain, setIsDeletingDomain] = useState(false);
    const [domainDeleteConfirm, setDomainDeleteConfirm] = useState('');
    const [domainDeleteChecks, setDomainDeleteChecks] = useState({ c1: false, c2: false });

    // ── Load analytics ──────────────────────────────────────────────────
    const loadAnalytics = useCallback(async (filters?: AnalyticsFilters) => {
        setAnalyticsLoading(true);
        setAnalyticsErr('');
        try {
            const [analyticsData, configData] = await Promise.all([
                getAnalytics(filters),
                getConfig()
            ]);
            setAnalytics(analyticsData);
            setDepartments(configData.departments || []);
            setDomains(configData.domains || []);
            
            if (Object.keys(filters || {}).length === 0 && !globalTop3.length) {
                setGlobalTop3(analyticsData.students.slice(0, 3));
            }
        } catch (e: any) {
            setAnalyticsErr(e?.response?.data?.message ?? e?.message ?? 'Failed to load analytics.');
        } finally {
            setAnalyticsLoading(false);
        }
    }, []);

    useEffect(() => {
        const filters: AnalyticsFilters = {};
        if (domainFilter) filters.domain = domainFilter;
        if (deptFilter) filters.department = deptFilter;
        if (minScore) filters.min_score = minScore;
        if (searchQuery) filters.search = searchQuery;
        loadAnalytics(Object.keys(filters).length > 0 ? filters : undefined);
    }, [loadAnalytics, domainFilter, deptFilter]);



    // ── Student profile (inline in overview) ───────────────────────────
    const [selectedProfile, setSelectedProfile] = useState<StudentProfile | null>(null);
    const [profileLoading, setProfileLoading] = useState(false);
    const [profileErr, setProfileErr] = useState('');

    // All-students list
    const [allStudents, setAllStudents] = useState<StudentListItem[]>([]);
    const [globalTop3, setGlobalTop3] = useState<RankedStudent[]>([]);
    const [studentsLoading, setStudentsLoading] = useState(false);
    const [studentsSearch, setStudentsSearch] = useState('');

    const [confirmingDeleteUser, setConfirmingDeleteUser] = useState(false);
    const [deleteRegInput, setDeleteRegInput] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [deleteMsg, setDeleteMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
    const [userDeleteChecks, setUserDeleteChecks] = useState({ c1: false, c2: false });

    // HOD list
    const [hodList, setHodList] = useState<HodListItem[]>([]);
    const [selectedDept, setSelectedDept] = useState<string | null>(null);
    const [selectedDomain, setSelectedDomain] = useState<string | null>(null);

    // Filter and Pagination states
    const [studentsDeptFilter, setStudentsDeptFilter] = useState('');
    const [domainSearch, setDomainSearch] = useState('');
    const [expandedDomains, setExpandedDomains] = useState<Record<string, boolean>>({});

    // Helper: bubbles searched items to the top, keeping rest of items below.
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

    const viewStudentProfile = useCallback(async (userId: string) => {
        setProfileLoading(true);
        setSelectedProfile(null);
        setProfileErr('');
        setConfirmingDeleteUser(false);
        setDeleteRegInput('');
        setDeleteMsg(null);
        setUserDeleteChecks({ c1: false, c2: false });
        try {
            setSelectedProfile(await getStudentProfile(userId));
        } catch (e: any) {
            setProfileErr(e?.response?.data?.message ?? 'Failed to load profile');
        } finally {
            setProfileLoading(false);
        }
    }, []);

    async function loadAllStudents() {
        setStudentsLoading(true);
        try {
            const res = await getAllStudents();
            setAllStudents(res.students);
        } catch (e: any) {
            setAllStudents([]);
        } finally {
            setStudentsLoading(false);
        }
    }

    async function loadHods() {
        try {
            const res = await getAllHods();
            console.log('[HODs] API response:', res);
            setHodList(res.hods ?? []);
        } catch (e: any) {
            console.error('[HODs] Error:', e?.response?.status, e?.response?.data ?? e?.message);
            setHodList([]);
        }
    }

    // ── Config Management: Departments ──────────────────────────────────
    async function handleAddDepartment(e: React.FormEvent) {
        e.preventDefault();
        if (!newDeptForm.id.trim() || !newDeptForm.name.trim()) {
            setDeptMsg({ type: 'err', msg: 'ID and Name are required.' });
            return;
        }
        setIsAddingDept(true);
        setDeptMsg(null);
        try {
            const { addDepartment } = await import('../api/admin');
            const res = await addDepartment(newDeptForm.id, newDeptForm.name);
            setDeptMsg({ type: 'ok', msg: res.message });
            setNewDeptForm({ id: '', name: '' });
            setTimeout(() => {
                setShowAddDept(false);
                setDeptMsg(null);
                loadAnalytics();
            }, 1000);
        } catch (err: any) {
            setDeptMsg({ type: 'err', msg: err?.response?.data?.message || err.message });
        } finally {
            setIsAddingDept(false);
        }
    }

    async function handleDeleteDepartment() {
        if (!deptToDelete) return;
        setIsDeletingDept(true);
        setDeptMsg(null);
        try {
            const { deleteDepartment } = await import('../api/admin');
            const res = await deleteDepartment(deptToDelete);

            let txt = res.message;
            if (res.deleted_users_count) txt += ` (${res.deleted_users_count} users deleted). `;
            if (res.errors?.length) txt += ` Errors: ${res.errors.join(', ')}`;

            setDeptMsg({ type: res.errors?.length ? 'err' : 'ok', msg: txt });
            setTimeout(() => {
                setDeptToDelete(null);
                setDeptMsg(null);
                loadAnalytics();
            }, 2000);
        } catch (err: any) {
            setDeptMsg({ type: 'err', msg: err?.response?.data?.message || err.message });
        } finally {
            setIsDeletingDept(false);
        }
    }

    // ── Config Management: Domains ──────────────────────────────────────
    async function handleAddDomain(e: React.FormEvent) {
        e.preventDefault();
        if (!newDomainForm.id.trim() || !newDomainForm.name.trim()) {
            setDomainMsg({ type: 'err', msg: 'ID and Name are required.' });
            return;
        }
        setIsAddingDomain(true);
        setDomainMsg(null);
        try {
            const { addDomain } = await import('../api/admin');
            const res = await addDomain(newDomainForm.id, newDomainForm.name);
            setDomainMsg({ type: 'ok', msg: res.message });
            setNewDomainForm({ id: '', name: '' });
            setTimeout(() => {
                setShowAddDomain(false);
                setDomainMsg(null);
                loadAnalytics();
            }, 1000);
        } catch (err: any) {
            setDomainMsg({ type: 'err', msg: err?.response?.data?.message || err.message });
        } finally {
            setIsAddingDomain(false);
        }
    }

    async function handleDeleteDomain() {
        if (!domainToDelete) return;
        setIsDeletingDomain(true);
        setDomainMsg(null);
        try {
            const { deleteDomain } = await import('../api/admin');
            const res = await deleteDomain(domainToDelete);
            setDomainMsg({ type: 'ok', msg: res.message });
            setTimeout(() => {
                setDomainToDelete(null);
                setDomainMsg(null);
                loadAnalytics();
            }, 1000);
        } catch (err: any) {
            setDomainMsg({ type: 'err', msg: err?.response?.data?.message || err.message });
        } finally {
            setIsDeletingDomain(false);
        }
    }

    // ── User Management (Delete HOD/Student) ─────────────────────────
    const handleDeleteUser = useCallback(async () => {
        if (!selectedProfile) return;
        setDeleting(true);
        setDeleteMsg(null);
        try {
            await deleteUser(selectedProfile.user_id, deleteRegInput);
            setDeleteMsg({ type: 'ok', msg: `${selectedProfile.role} deleted successfully.` });
            setTimeout(() => {
                setConfirmingDeleteUser(false);
                setSelectedProfile(null);
                setDeleteMsg(null);
                setDeleteRegInput('');
                // refresh lists based on current tab
                if (tab === 'students') loadAllStudents();
                if (tab === 'overview') {
                    if (selectedDept) loadHods();
                    loadAnalytics();
                }
            }, 1000);
        } catch (err: any) {
            setDeleteMsg({ type: 'err', msg: err?.response?.data?.message || err.message });
        } finally {
            setDeleting(false);
        }
    }, [selectedProfile, tab, loadAllStudents, loadHods, loadAnalytics, selectedDept]);

    // ── Client-side search filter ────────────────────────────────────────
    const displayedRankingStr = useMemo(() => {
        if (!analytics?.students) return [];
        return bubbleSortSearch(analytics.students, searchQuery);
    }, [analytics?.students, searchQuery]);

    return (
        <>
            <NavBar />
            <main className="adm-main">
                {/* Hero */}
                <div className="adm-hero">
                    <div className="adm-hero-left">
                        <div className="adm-hero-icon">⚙️</div>
                        <div>
                            <h1 className="adm-title">Admin Dashboard</h1>
                            <p className="adm-subtitle">
                                {userInfo?.full_name ? `Welcome back, ${userInfo.full_name}` : 'University Placement Intelligence Platform'}
                            </p>
                        </div>
                    </div>
                    <span className="adm-badge">Administrator</span>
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
                        <div className="adm-kpi" style={{ cursor: 'pointer' }} onClick={() => deptRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                            <span className="adm-kpi-val">{analytics.available_departments?.length ?? analytics.department_wise_average_prism.length}</span>
                            <span className="adm-kpi-lbl">Departments</span>
                        </div>
                        <div className="adm-kpi" style={{ cursor: 'pointer' }} onClick={() => domainRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                            <span className="adm-kpi-val">{analytics.available_domains.length}</span>
                            <span className="adm-kpi-lbl">Domains</span>
                        </div>
                    </div>
                )}

                {/* ═══════ SETTINGS TAB ═══════ */}
                {tab === 'settings' && <SettingsTab />}

                {/* ═══════ VISUAL ANALYTICS (Charts) REMOVED FROM HERE ═══════ */}

                <div className="adm-tabs">
                    <button className={`adm-tab ${tab === 'overview' ? 'adm-tab--active' : ''}`} onClick={() => setTab('overview')}>📊 Overview</button>
                    <button className={`adm-tab ${tab === 'students' ? 'adm-tab--active' : ''}`} onClick={() => { setTab('students'); if (allStudents.length === 0) loadAllStudents(); }}>👥 Students</button>
                    <button className={`adm-tab ${tab === 'feed' ? 'adm-tab--active' : ''}`} onClick={() => setTab('feed')}>📢 Feed</button>
                    <button className={`adm-tab ${tab === 'create' ? 'adm-tab--active' : ''}`} onClick={() => setTab('create')}>➕ Create HOD</button>
                </div>

                {/* ═══════ OVERVIEW TAB ═══════ */}
                {tab === 'overview' && (
                    <div className="adm-panel">
                        {analyticsErr && (
                            <div className="status-banner status-err" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                <span>{analyticsErr}</span>
                                <button onClick={() => setAnalyticsErr('')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                            </div>
                        )}

                        {/* Olympic Podium (Global Overall) */}
                        {globalTop3.length > 0 && (
                            <div className="ranking-podium-container" style={{ marginBottom: 64 }}>
                                <h3 className="podium-title">🏆 Global Performance Leaders</h3>
                                <div className="ranking-podium">
                                    {/* 2nd Place */}
                                    {globalTop3[1] && (
                                        <div className="podium-stand silver">
                                            <div className="podium-student-card" onClick={() => viewStudentProfile(globalTop3[1].user_id)}>
                                                <UserAvatar 
                                                    name={globalTop3[1].full_name} 
                                                    avatarUrl={globalTop3[1].avatar_url}
                                                    rank={2}
                                                    streak={globalTop3[1].streak_count}
                                                    showGameBadge={globalTop3[1].show_game_badge !== false}
                                                    size="md" 
                                                    style={{ margin: '0 auto 16px' }}
                                                />
                                                <div className="podium-name">{globalTop3[1].full_name}</div>
                                                <div className="podium-score">{globalTop3[1].prism_score.toFixed(1)}</div>
                                                <div className="podium-dept">{globalTop3[1].department_id}</div>
                                                <div className="podium-dept" style={{ fontSize: 10, marginTop: 4, background: 'rgba(var(--color-primary-rgb), 0.1)', color: 'var(--color-primary)' }}>{globalTop3[1].domain_id}</div>
                                            </div>
                                            <div className="stand-pillar"></div>
                                        </div>
                                    )}
                                    {/* 1st Place */}
                                    {globalTop3[0] && (
                                        <div className="podium-stand gold">
                                            <div className="podium-student-card" onClick={() => viewStudentProfile(globalTop3[0].user_id)}>
                                                <UserAvatar 
                                                    name={globalTop3[0].full_name} 
                                                    avatarUrl={globalTop3[0].avatar_url}
                                                    rank={1}
                                                    streak={globalTop3[0].streak_count}
                                                    showGameBadge={globalTop3[0].show_game_badge !== false}
                                                    size="xl"
                                                    style={{ margin: '0 auto 16px' }}
                                                />
                                                <div className="podium-name" style={{ fontSize: 18 }}>{globalTop3[0].full_name}</div>
                                                <div className="podium-score" style={{ fontSize: 40, color: 'var(--color-primary)' }}>{globalTop3[0].prism_score.toFixed(1)}</div>
                                                <div className="podium-dept" style={{ padding: '4px 12px' }}>{globalTop3[0].department_id}</div>
                                                <div className="podium-dept" style={{ fontSize: 11, marginTop: 6, background: 'var(--color-primary-bg)', color: 'var(--color-primary)', fontWeight: 700 }}>{globalTop3[0].domain_id}</div>
                                            </div>
                                            <div className="stand-pillar"></div>
                                        </div>
                                    )}
                                    {/* 3rd Place */}
                                    {globalTop3[2] && (
                                        <div className="podium-stand bronze">
                                            <div className="podium-student-card" onClick={() => viewStudentProfile(globalTop3[2].user_id)}>
                                                <UserAvatar 
                                                    name={globalTop3[2].full_name} 
                                                    avatarUrl={globalTop3[2].avatar_url}
                                                    rank={3}
                                                    streak={globalTop3[2].streak_count}
                                                    showGameBadge={globalTop3[2].show_game_badge !== false}
                                                    size="lg"
                                                    style={{ margin: '0 auto 16px' }}
                                                />
                                                <div className="podium-name">{globalTop3[2].full_name}</div>
                                                <div className="podium-score">{globalTop3[2].prism_score.toFixed(1)}</div>
                                                <div className="podium-dept">{globalTop3[2].department_id}</div>
                                                <div className="podium-dept" style={{ fontSize: 10, marginTop: 4, background: 'rgba(var(--color-primary-rgb), 0.1)', color: 'var(--color-primary)' }}>{globalTop3[2].domain_id}</div>
                                            </div>
                                            <div className="stand-pillar"></div>
                                        </div>
                                    )}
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
                            {/* Department */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <label style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>Department</label>
                                <select className="input" style={{ minWidth: 160 }} value={deptFilter}
                                    onChange={e => setDeptFilter(e.target.value)}>
                                    <option value="">All Departments</option>
                                    {(analytics?.available_departments ?? []).map(d => <option key={d} value={d}>{d}</option>)}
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
                                    value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
                            </div>
                            {/* Apply + Reset */}
                            <button className="btn-primary btn-sm" style={{ height: 38 }} onClick={() => {
                                const filters: AnalyticsFilters = {};
                                if (domainFilter) filters.domain = domainFilter;
                                if (deptFilter) filters.department = deptFilter;
                                if (minScore) filters.min_score = minScore;
                                if (searchQuery) filters.search = searchQuery;
                                loadAnalytics(Object.keys(filters).length > 0 ? filters : undefined);
                            }} disabled={analyticsLoading}>
                                {analyticsLoading ? <IconMorphLoader size="sm" inline /> : '🔍 Apply'}
                            </button>
                            {(domainFilter || deptFilter || minScore || searchQuery) && (
                                <button className="btn-outline btn-sm" style={{ height: 38 }} onClick={() => {
                                    setDomainFilter(''); setDeptFilter(''); setMinScore(''); setSearchQuery('');
                                    loadAnalytics();
                                }}>✕ Reset</button>
                            )}
                        </div>

                        {analyticsLoading && !analytics && (
                            <div style={{ padding: '60px 0' }}>
                                <IconMorphLoader text="Loading university analytics..." />
                            </div>
                        )}

                        {analytics && (
                            <>
                                {/* Student list */}
                                <div className="adm-section-header">
                                    <h2>📋 Students Ranking ({analytics.students.length} results)</h2>
                                    <button className="btn-outline btn-sm" onClick={() => {
                                        const filters: AnalyticsFilters = {};
                                        if (domainFilter) filters.domain = domainFilter;
                                        if (deptFilter) filters.department = deptFilter;
                                        if (minScore) filters.min_score = minScore;
                                        if (searchQuery) filters.search = searchQuery;
                                        loadAnalytics(Object.keys(filters).length > 0 ? filters : undefined);
                                    }} disabled={analyticsLoading}>
                                        {analyticsLoading ? <IconMorphLoader size="sm" inline /> : '↻ Refresh'}
                                    </button>
                                </div>
                                <div className="leaderboard-table-wrap">
                                    <div className="table-wrapper" style={{ maxHeight: 400, overflowY: 'auto' }}>
                                        <table className="leaderboard-table">
                                            <thead>
                                                <tr>
                                                    <th style={{ width: 80 }}>Rank</th>
                                                    <th>Candidate</th>
                                                    <th>Reg No</th>
                                                    <th>Stream</th>
                                                    <th>Main Domain</th>
                                                    <th style={{ textAlign: 'right' }}>PRISM Index</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {displayedRankingStr.length === 0 ? (
                                                    <tr><td colSpan={6} className="table-empty">No students found with current filters.</td></tr>
                                                ) : displayedRankingStr.slice(0, 10).map((s) => (
                                                    <tr key={`${s.user_id}-${s.domain_id}`} onClick={() => viewStudentProfile(s.user_id)} style={{ cursor: 'pointer' }}>
                                                        <td>
                                                            <div className="rank-badge">{s.rank}</div>
                                                        </td>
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
                                                        <td className="mono" style={{ fontSize: 12 }}>{s.reg_no}</td>
                                                        <td className="mono" style={{ fontSize: 12 }}>{s.department_id}</td>
                                                        <td>
                                                            <span className="podium-dept" style={{ fontSize: 10 }}>{s.domain_id}</span>
                                                        </td>
                                                        <td style={{ textAlign: 'right' }}>
                                                            <span className="adm-score-pill" style={{ background: `${scoreColor(s.prism_score)}15`, color: scoreColor(s.prism_score), border: `1.5px solid ${scoreColor(s.prism_score)}30`, padding: '6px 12px', borderRadius: '10px', fontWeight: 800 }}>
                                                                {s.prism_score.toFixed(1)}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>


                                {/* Dept + HOD management */}
                                <div ref={deptRef} style={{ scrollMarginTop: 80 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 12 }}>
                                        <div>
                                            <h2 className="adm-section-h2" style={{ margin: 0 }}>🏛️ Departments & HODs</h2>
                                            <p className="section-desc" style={{ margin: '4px 0 0 0' }}>Click a department to view its HODs.</p>
                                        </div>
                                        <button className="btn-primary btn-sm" onClick={() => setShowAddDept(true)}>➕ Add Department</button>
                                    </div>

                                    {/* Global Department Performance Comparison Chart */}
                                    <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                                        <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16 }}>
                                            📊 Department Performance Comparison
                                        </h3>
                                        <div style={{ height: 260, width: '100%' }}>
                                            <ResponsiveContainer width="100%" height="100%">
                                                <BarChart data={analytics.department_wise_average_prism} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                    <XAxis dataKey="department_id" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                    <YAxis domain={[0, 1000]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                    <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                    <Bar dataKey="average_prism" name="Avg PRISM" radius={[4, 4, 0, 0]}>
                                                        {analytics.department_wise_average_prism.map((entry, index) => (
                                                            <Cell key={`cell-${index}`} fill={scoreColor(entry.average_prism)} />
                                                        ))}
                                                    </Bar>
                                                </BarChart>
                                            </ResponsiveContainer>
                                        </div>
                                    </div>

                                    <div className="dept-grid">
                                        {(analytics.available_departments ?? []).map(deptId => {
                                            const avg = analytics.department_wise_average_prism.find(d => d.department_id === deptId);
                                            const fullDept = departments.find(d => d.id === deptId);
                                            return (
                                                <div className="dept-card" key={deptId}
                                                    style={{ cursor: 'pointer', border: selectedDept === deptId ? '2px solid var(--color-primary)' : undefined, position: 'relative' }}
                                                    onClick={() => { const next = selectedDept === deptId ? null : deptId; setSelectedDept(next); if (next) loadHods(); }}
                                                >
                                                    <button
                                                        className="btn-outline btn-sm"
                                                        style={{ position: 'absolute', top: 12, right: 12, padding: '2px 6px', fontSize: 11, border: 'none', background: '#fee2e2', color: '#dc2626' }}
                                                        onClick={(e) => { e.stopPropagation(); setDeptToDelete(deptId); setDeptDeleteConfirm(''); }}
                                                    >
                                                        🗑️
                                                    </button>
                                                    <span className="dept-name" title={fullDept?.name}>{deptId}</span>
                                                    {avg ? (
                                                        <>
                                                            <ScoreCard score={avg.average_prism} label="Avg PRISM" size="sm" />
                                                            <span className="dept-count">{avg.total_entries} entries</span>
                                                        </>
                                                    ) : (
                                                        <span style={{ fontSize: 12, color: '#94a3b8' }}>No assessments yet</span>
                                                    )}
                                                    <span style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>👤 View HODs</span>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* Add Department Inline Form */}
                                    {showAddDept && (
                                        <div className="card" style={{ padding: 20, marginTop: 16, border: '2px solid var(--color-primary)' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                                <h3 style={{ margin: 0, fontSize: 16 }}>➕ Add New Department</h3>
                                                <button className="btn-outline btn-sm" onClick={() => { setShowAddDept(false); setDeptMsg(null); }}>✕ Cancel</button>
                                            </div>
                                            <form onSubmit={handleAddDepartment} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                                                <div style={{ flex: 1, minWidth: 150 }}>
                                                    <label className="adm-label">Dept ID / Code (e.g. CSE)</label>
                                                    <input className="input" value={newDeptForm.id} onChange={e => setNewDeptForm({ ...newDeptForm, id: e.target.value.toUpperCase() })} placeholder="CSE" />
                                                </div>
                                                <div style={{ flex: 2, minWidth: 250 }}>
                                                    <label className="adm-label">Full Name</label>
                                                    <input className="input" value={newDeptForm.name} onChange={e => setNewDeptForm({ ...newDeptForm, name: e.target.value })} placeholder="Computer Science and Engineering" />
                                                </div>
                                                <button className="btn-primary" type="submit" disabled={isAddingDept} style={{ height: 42 }}>
                                                    {isAddingDept ? 'Saving...' : 'Save Department'}
                                                </button>
                                            </form>
                                            {deptMsg && showAddDept && (
                                                <div className={`status-banner ${deptMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <span>{deptMsg.msg}</span>
                                                    <button onClick={() => setDeptMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Delete Department Confirmation */}
                                    {deptToDelete && (
                                        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 20 }}>
                                            <div className="card" style={{ width: 450, padding: 24 }}>
                                                <h2 style={{ marginTop: 0, color: '#dc2626' }}>⚠️ Delete Department ({deptToDelete})</h2>
                                                <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
                                                    Are you absolutely sure you want to delete the <strong>{deptToDelete}</strong> department?
                                                </p>
                                                <p style={{ fontSize: 14, color: '#dc2626', fontWeight: 600 }}>
                                                    This will CASCADE DELETE all HODs and Students associated with this department, wiping their cognition logins, profiles, and assessment scores. **All department announcements/posts will also be permanently deleted.**
                                                </p>

                                                <p style={{ fontSize: 13, color: '#475569', marginTop: 16, marginBottom: 8, fontWeight: 600 }}>Please acknowledge the following:</p>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                                                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                        <input type="checkbox" checked={deptDeleteChecks.c1} onChange={e => setDeptDeleteChecks(p => ({ ...p, c1: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                        <span style={{ color: '#475569', lineHeight: 1.4 }}>I understand that all HODs linked to this department will be permanently deleted.</span>
                                                    </label>
                                                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                        <input type="checkbox" checked={deptDeleteChecks.c2} onChange={e => setDeptDeleteChecks(p => ({ ...p, c2: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                        <span style={{ color: '#475569', lineHeight: 1.4 }}>I understand that all Students linked to this department and ALL their assessments will be wiped.</span>
                                                    </label>
                                                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                        <input type="checkbox" checked={deptDeleteChecks.c3} onChange={e => setDeptDeleteChecks(p => ({ ...p, c3: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                        <span style={{ color: '#475569', lineHeight: 1.4 }}>I understand this action cannot be undone.</span>
                                                    </label>
                                                </div>

                                                <p style={{ fontSize: 13, color: '#475569', marginBottom: 8 }}>
                                                    Please type <strong>{deptToDelete}</strong> to confirm.
                                                </p>
                                                <input
                                                    type="text"
                                                    className="input"
                                                    style={{ width: '100%', marginBottom: 16 }}
                                                    value={deptDeleteConfirm}
                                                    onChange={e => setDeptDeleteConfirm(e.target.value)}
                                                    placeholder={deptToDelete}
                                                    disabled={!(deptDeleteChecks.c1 && deptDeleteChecks.c2 && deptDeleteChecks.c3)}
                                                />

                                                {deptMsg && (
                                                    <div className={`status-banner ${deptMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <span>{deptMsg.msg}</span>
                                                        <button onClick={() => setDeptMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                                    </div>
                                                )}

                                                <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
                                                    <button className="btn-outline" onClick={() => { setDeptToDelete(null); setDeptMsg(null); setDeptDeleteConfirm(''); setDeptDeleteChecks({ c1: false, c2: false, c3: false }); }} disabled={isDeletingDept}>Cancel</button>
                                                    <button className="btn-primary" style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={handleDeleteDepartment} disabled={isDeletingDept || deptDeleteConfirm !== deptToDelete || !deptDeleteChecks.c1 || !deptDeleteChecks.c2 || !deptDeleteChecks.c3}>
                                                        {isDeletingDept ? 'Deleting...' : 'Yes, Delete Everything'}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Domain averages specific to the selected department */}
                                    {selectedDept && analytics.dept_domain_averages?.[selectedDept] && (
                                        <div className="card" style={{ padding: 20, marginTop: 16 }}>
                                            <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16 }}>
                                                📊 {selectedDept} Performance Across Domains
                                            </h3>
                                            <div style={{ height: 260, width: '100%' }}>
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={analytics.dept_domain_averages[selectedDept]} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                        <XAxis dataKey="domain_id" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                        <YAxis domain={[0, 1000]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                        <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                        <Bar dataKey="average_prism" name="Avg PRISM" radius={[4, 4, 0, 0]}>
                                                            {analytics.dept_domain_averages[selectedDept].map((entry, index) => (
                                                                <Cell key={`cell-${index}`} fill={scoreColor(entry.average_prism)} />
                                                            ))}
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            </div>
                                        </div>
                                    )}

                                    {/* HOD list for selected department */}
                                    {selectedDept && (
                                        <div className="card" style={{ padding: 20, marginTop: 16 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                                <h3 style={{ margin: 0, fontSize: 16 }}>👤 HODs — {selectedDept}</h3>
                                                <button className="btn-outline btn-sm" onClick={() => setSelectedDept(null)}>✕ Close</button>
                                            </div>
                                            {(() => {
                                                const deptHods = hodList.filter(h => h.department_id === selectedDept);
                                                return deptHods.length === 0
                                                    ? <p style={{ color: '#94a3b8', fontSize: 14 }}>No HODs found for this department.</p>
                                                    : (
                                                        <table className="ranking-table">
                                                            <thead><tr><th>Name</th><th>Email</th><th>Created</th><th></th></tr></thead>
                                                            <tbody>
                                                                {deptHods.map(h => (
                                                                    <tr key={h.user_id}>
                                                                        <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                <UserAvatar name={h.full_name} size="sm" />
                                                                                {h.full_name}
                                                                            </div>
                                                                        </td>
                                                                        <td style={{ fontSize: 13, color: '#64748b' }}>{h.email}</td>
                                                                        <td style={{ fontSize: 12, color: '#94a3b8' }}>{h.created_at?.split('T')[0] ?? '—'}</td>
                                                                        <td>
                                                                            <div style={{ display: 'flex', gap: 6 }}>
                                                                                <button className="btn-outline btn-sm" onClick={() => viewStudentProfile(h.user_id)}>👁 View</button>
                                                                                <button 
                                                                                    className="btn-outline btn-sm" 
                                                                                    style={{ border: 'none', background: '#fee2e2', color: '#dc2626' }}
                                                                                    onClick={() => {
                                                                                        viewStudentProfile(h.user_id).then(() => setConfirmingDeleteUser(true));
                                                                                    }}
                                                                                    title="Delete HOD"
                                                                                >
                                                                                    🗑️
                                                                                </button>
                                                                            </div>
                                                                        </td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    );
                                            })()}
                                        </div>
                                    )}
                                </div> {/* Close deptRef div */}

                                {/* ── Domains List ── */}
                                <div ref={domainRef} style={{ scrollMarginTop: 80 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 12 }}>
                                        <div>
                                            <h2 className="adm-section-h2" style={{ margin: 0 }}>🎯 Domains</h2>
                                            <p className="section-desc" style={{ margin: '4px 0 0 0' }}>Click a domain to view its top students.</p>
                                        </div>
                                        <button className="btn-primary btn-sm" onClick={() => setShowAddDomain(true)}>➕ Add Domain</button>
                                    </div>
                                    {/* Global Domain Performance Comparison Chart */}
                                    <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                                        <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16 }}>
                                            📊 Domain Performance Comparison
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
                                                    <button
                                                        className="btn-outline btn-sm"
                                                        style={{ position: 'absolute', top: 12, right: 12, padding: '2px 6px', fontSize: 11, border: 'none', background: '#fee2e2', color: '#dc2626' }}
                                                        onClick={(e) => { e.stopPropagation(); setDomainToDelete(domainId); setDomainDeleteConfirm(''); }}
                                                    >
                                                        🗑️
                                                    </button>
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

                                    {/* Add Domain Inline Form */}
                                    {showAddDomain && (
                                        <div className="card" style={{ padding: 20, marginTop: 16, border: '2px solid var(--color-primary)' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                                <h3 style={{ margin: 0, fontSize: 16 }}>➕ Add New Domain</h3>
                                                <button className="btn-outline btn-sm" onClick={() => { setShowAddDomain(false); setDomainMsg(null); }}>✕ Cancel</button>
                                            </div>
                                            <form onSubmit={handleAddDomain} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                                                <div style={{ flex: 1, minWidth: 150 }}>
                                                    <label className="adm-label">Domain ID (e.g. da)</label>
                                                    <input className="input" value={newDomainForm.id} onChange={e => setNewDomainForm({ ...newDomainForm, id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} placeholder="da" />
                                                </div>
                                                <div style={{ flex: 2, minWidth: 250 }}>
                                                    <label className="adm-label">Full Name</label>
                                                    <input className="input" value={newDomainForm.name} onChange={e => setNewDomainForm({ ...newDomainForm, name: e.target.value })} placeholder="Data Analytics" />
                                                </div>
                                                <button className="btn-primary" type="submit" disabled={isAddingDomain} style={{ height: 42 }}>
                                                    {isAddingDomain ? 'Saving...' : 'Save Domain'}
                                                </button>
                                            </form>
                                            {domainMsg && showAddDomain && (
                                                <div className={`status-banner ${domainMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <span>{domainMsg.msg}</span>
                                                    <button onClick={() => setDomainMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Delete Domain Confirmation */}
                                    {domainToDelete && (
                                        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 20 }}>
                                            <div className="card" style={{ width: 450, padding: 24 }}>
                                                <h2 style={{ marginTop: 0, color: '#dc2626' }}>⚠️ Delete Domain ({domainToDelete})</h2>
                                                <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
                                                    Are you sure you want to delete the <strong>{domainToDelete}</strong> domain?
                                                </p>
                                                <p style={{ fontSize: 14, color: '#dc2626', fontWeight: 600 }}>
                                                    This will CASCADE DELETE all user assessment scores associated with this domain. This cannot be undone.
                                                </p>

                                                <p style={{ fontSize: 13, color: '#475569', marginTop: 16, marginBottom: 8, fontWeight: 600 }}>Please acknowledge the following:</p>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                                                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                        <input type="checkbox" checked={domainDeleteChecks.c1} onChange={e => setDomainDeleteChecks(p => ({ ...p, c1: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                        <span style={{ color: '#475569', lineHeight: 1.4 }}>I understand that all user assessment scores for this domain will be permanently wiped.</span>
                                                    </label>
                                                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                        <input type="checkbox" checked={domainDeleteChecks.c2} onChange={e => setDomainDeleteChecks(p => ({ ...p, c2: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                        <span style={{ color: '#475569', lineHeight: 1.4 }}>I understand this action cannot be undone.</span>
                                                    </label>
                                                </div>

                                                <p style={{ fontSize: 13, color: '#475569', marginBottom: 8 }}>
                                                    Please type <strong>{domainToDelete}</strong> to confirm.
                                                </p>
                                                <input
                                                    type="text"
                                                    className="input"
                                                    style={{ width: '100%', marginBottom: 16 }}
                                                    value={domainDeleteConfirm}
                                                    onChange={e => setDomainDeleteConfirm(e.target.value)}
                                                    placeholder={domainToDelete}
                                                    disabled={!(domainDeleteChecks.c1 && domainDeleteChecks.c2)}
                                                />

                                                {domainMsg && (
                                                    <div className={`status-banner ${domainMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <span>{domainMsg.msg}</span>
                                                        <button onClick={() => setDomainMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                                    </div>
                                                )}

                                                <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
                                                    <button className="btn-outline" onClick={() => { setDomainToDelete(null); setDomainMsg(null); setDomainDeleteConfirm(''); setDomainDeleteChecks({ c1: false, c2: false }); }} disabled={isDeletingDomain}>Cancel</button>
                                                    <button className="btn-primary" style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={handleDeleteDomain} disabled={isDeletingDomain || domainDeleteConfirm !== domainToDelete || !domainDeleteChecks.c1 || !domainDeleteChecks.c2}>
                                                        {isDeletingDomain ? 'Deleting...' : 'Yes, Delete Everything'}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Department averages specific to the selected domain */}
                                    {selectedDomain && analytics.domain_dept_averages?.[selectedDomain] && (
                                        <div className="card" style={{ padding: 20, marginTop: 16 }}>
                                            <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16 }}>
                                                📊 Department Comparison for {selectedDomain} Domain
                                            </h3>
                                            <div style={{ height: 260, width: '100%' }}>
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={analytics.domain_dept_averages[selectedDomain]} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                        <XAxis dataKey="department_id" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                        <YAxis domain={[0, 1000]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                        <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                        <Bar dataKey="average_prism" name="Avg PRISM" radius={[4, 4, 0, 0]}>
                                                            {analytics.domain_dept_averages[selectedDomain].map((entry, index) => (
                                                                <Cell key={`cell-${index}`} fill={scoreColor(entry.average_prism)} />
                                                            ))}
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            </div>
                                        </div>
                                    )}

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
                                                            if (rawStudentsInDomain.length === 0) return <tr><td colSpan={4} className="table-empty">No students found with scores in this domain.</td></tr>;

                                                            // Bubble sort based on domain search
                                                            const studentsInDomain = bubbleSortSearch(rawStudentsInDomain as any, domainSearch);

                                                            const isExpanded = expandedDomains[selectedDomain] || false;
                                                            const displayedStudents = isExpanded ? studentsInDomain : studentsInDomain.slice(0, 5);

                                                            return (
                                                                <>
                                                                    {(displayedStudents as any[]).map((s) => {
                                                                        // Get actual domain rank. Since students are pre-sorted from backend, their index in raw array is their rank.
                                                                        const domainRank = rawStudentsInDomain.findIndex(rs => rs.user_id === s.user_id) + 1;
                                                                        return (
                                                                            <tr
                                                                                key={s.user_id}
                                                                                onClick={() => viewStudentProfile(s.user_id)}
                                                                                style={{ cursor: 'pointer', transition: 'background 0.2s', borderBottom: '1px solid #e2e8f0' }}
                                                                                onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                                                                                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                                            >
                                                                                <td className="rank-col">{domainRank <= 3 ? ['🥇', '🥈', '🥉'][domainRank - 1] : domainRank}</td>
                                                                                <td style={{ fontWeight: 500, padding: '12px 16px' }}>
                                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                        <UserAvatar name={s.full_name} rank={domainRank} streak={s.streak_count} showGameBadge={s.show_game_badge !== false} size="sm" />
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

                {/* ═══════ CREATE HOD TAB ═══════ */}
                {tab === 'create' && <AdminCreateHodTab availableDepartments={analytics?.available_departments || []} />}

                {/* ═══════ FEED / ANNOUNCEMENTS TAB ═══════ */}
                {tab === 'feed' && <FeedTab userRole="admin" />}

                {/* ═══════ STUDENTS TAB ═══════ */}
                            {tab === 'students' && (
                                <div className="adm-panel">
                                    <h2 className="adm-section-h2">👥 All Registered Students</h2>
                                    <p className="section-desc" style={{ marginBottom: 16 }}>
                                        All students created by HODs, including those without assessment scores.
                                    </p>

                                    <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
                                        <input className="input" style={{ maxWidth: 320, flex: 1 }} placeholder="Search by name, reg no, or email…" value={studentsSearch} onChange={e => setStudentsSearch(e.target.value)} />
                                        <select className="input" style={{ width: 'auto' }} value={studentsDeptFilter} onChange={e => setStudentsDeptFilter(e.target.value)}>
                                            <option value="">All Departments</option>
                                            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                                        </select>
                                        <button className="btn-outline btn-sm" onClick={loadAllStudents} disabled={studentsLoading}>
                                            {studentsLoading ? <IconMorphLoader size="sm" inline /> : '↻ Refresh'}
                                        </button>
                                    </div>

                                    {studentsLoading && allStudents.length === 0 ?
                                        <div style={{ padding: '40px 0' }}>
                                            <IconMorphLoader text="Fetching student records..." />
                                        </div>
                                        : (
                                            <div className="card table-card adm-table-wrap">
                                                <table className="ranking-table">
                                                    <thead>
                                                        <tr><th>#</th><th>Name</th><th>Reg No</th><th>Email</th><th>Dept</th><th>Profile</th><th>Created</th></tr>
                                                    </thead>
                                                    <tbody>
                                                        {(() => {
                                                            // 1. Filter by Department first (hard filter)
                                                            const deptFiltered = studentsDeptFilter
                                                                ? allStudents.filter(s => s.department_id === studentsDeptFilter)
                                                                : allStudents;

                                                            // 2. Bubble Sort by search query
                                                            const filtered = bubbleSortSearch(deptFiltered, studentsSearch);

                                                            return filtered.length === 0
                                                                ? <tr><td colSpan={7} className="table-empty">No students found.</td></tr>
                                                                : filtered.map((s, i) => (
                                                                    <tr key={s.user_id} onClick={() => viewStudentProfile(s.user_id)} style={{ cursor: 'pointer' }}>
                                                                        <td>{i + 1}</td>
                                                                        <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                <UserAvatar name={s.full_name} streak={s.streak_count} showGameBadge={s.show_game_badge !== false} size="sm" />
                                                                                {s.full_name}
                                                                            </div>
                                                                        </td>
                                                                        <td className="mono">{s.reg_no}</td>
                                                                        <td style={{ fontSize: 12, color: '#64748b' }}>{s.email}</td>
                                                                        <td className="mono">{s.department_id}</td>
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

                        {/* ═══════ STUDENT PROFILE MODAL ═══════ */}
                        {(selectedProfile || profileLoading) && (
                            <div style={{
                                position: 'fixed', inset: 0, zIndex: 1000,
                                background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
                            }} onClick={() => { if (!profileLoading) setSelectedProfile(null); }}>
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

                                    {profileErr && (
                                        <div className="status-banner status-err" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                            <span>{profileErr}</span>
                                            <button onClick={() => setProfileErr('')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                                        </div>
                                    )}

                                    {selectedProfile && !profileLoading && (<>
                                        {/* Header */}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                                            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                                                <UserAvatar 
                                                    name={selectedProfile.full_name} 
                                                    avatarUrl={selectedProfile.avatar_url}
                                                    rank={analytics?.students.find(s => s.user_id === selectedProfile.user_id)?.rank}
                                                    streak={selectedProfile.streak_count}
                                                    showGameBadge={selectedProfile.show_game_badge !== false}
                                                    size="lg"
                                                />
                                                <div>
                                                    <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{selectedProfile.full_name}</h2>
                                                    <p style={{ margin: '2px 0 0', color: '#64748b', fontSize: 13 }}>{selectedProfile.email} · {selectedProfile.reg_no}</p>
                                                    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                                                        <span className="chip chip--secondary">{selectedProfile.department_id}</span>
                                                        <span className="chip" style={{ background: '#f0fdf4', color: '#166534', borderColor: '#bbf7d0' }}>{selectedProfile.role}</span>
                                                        {selectedProfile.profile_completed
                                                            ? <span className="chip" style={{ background: '#dbeafe', color: '#1e40af', borderColor: '#93c5fd' }}>Profile Complete (100%)</span>
                                                            : (selectedProfile.profile_completion_percentage !== undefined
                                                                ? <span className="chip" style={{ background: '#fef3c7', color: '#b45309', borderColor: '#fde68a' }}>Profile {selectedProfile.profile_completion_percentage}%</span>
                                                                : null)
                                                        }
                                                        {selectedProfile.placement_willing && <span className="chip" style={{ background: '#dcfce7', color: '#166534', borderColor: '#bbf7d0' }}>Placement Ready</span>}
                                                    </div>
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', gap: 8 }}>
                                                <button
                                                    className="btn-outline btn-sm"
                                                    style={{ border: 'none', background: '#fee2e2', color: '#dc2626' }}
                                                    onClick={() => setConfirmingDeleteUser(true)}
                                                    title={`Delete ${selectedProfile.role}`}
                                                >
                                                    🗑️
                                                </button>
                                                <button className="btn-outline btn-sm" onClick={() => setSelectedProfile(null)}>✕</button>
                                            </div>
                                        </div>

                                        {/* Delete Confirmation Modal */}
                                        {confirmingDeleteUser && (
                                            <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                                                <div className="card" style={{ width: 450, padding: 24 }}>
                                                    <h2 style={{ marginTop: 0, color: '#dc2626' }}>⚠️ Delete {selectedProfile.role}</h2>
                                                    <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
                                                        Are you sure you want to permanently delete <strong>{selectedProfile.full_name}</strong>?
                                                    </p>
                                                    <p style={{ fontSize: 13, color: '#475569', marginTop: 16, marginBottom: 8, fontWeight: 600 }}>Please acknowledge the following:</p>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                                                        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                            <input type="checkbox" checked={userDeleteChecks.c1} onChange={e => setUserDeleteChecks(p => ({ ...p, c1: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                            <span style={{ color: '#475569', lineHeight: 1.4 }}>
                                                                {selectedProfile.role === 'HOD'
                                                                    ? 'I understand that this HOD account will be permanently deleted. Students and department data will be preserved.'
                                                                    : 'I understand that all assessment scores, interview sessions, and resumes for this student will be wiped.'}
                                                            </span>
                                                        </label>
                                                        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                                                            <input type="checkbox" checked={userDeleteChecks.c2} onChange={e => setUserDeleteChecks(p => ({ ...p, c2: e.target.checked }))} style={{ marginTop: 2, transform: 'scale(1.1)' }} />
                                                            <span style={{ color: '#475569', lineHeight: 1.4 }}>I understand this action cannot be undone.</span>
                                                        </label>
                                                    </div>

                                                    <p style={{ fontSize: 13, color: '#64748b', marginBottom: 8 }}>
                                                        Please type <strong>{selectedProfile.role === 'HOD' ? selectedProfile.email : selectedProfile.reg_no}</strong> to confirm.
                                                    </p>
                                                    <input
                                                        type="text"
                                                        className="input"
                                                        style={{ width: '100%', marginBottom: 16 }}
                                                        value={deleteRegInput}
                                                        onChange={e => setDeleteRegInput(e.target.value)}
                                                        placeholder={selectedProfile.role === 'HOD' ? selectedProfile.email : selectedProfile.reg_no}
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
                                                        <button className="btn-primary" style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={handleDeleteUser} disabled={deleting || deleteRegInput !== (selectedProfile.role === 'HOD' ? selectedProfile.email : selectedProfile.reg_no) || !userDeleteChecks.c1 || !userDeleteChecks.c2}>
                                                            {deleting ? <IconMorphLoader size="sm" inline /> : 'Yes, Delete Permanently'}
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* ── HOD Profile (simplified) ── */}
                                        {selectedProfile.role === 'HOD' && (<>
                                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>HOD Information</h4>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                                {([
                                                    ['Email', selectedProfile.email],
                                                    ['Department', selectedProfile.department_id],
                                                    ['Phone', selectedProfile.phone],
                                                    ['Personal Email', selectedProfile.personal_email],
                                                ] as [string, string | undefined][]).map(([label, value]) => (
                                                    <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '—'}</span></div>
                                                ))}
                                            </div>

                                            <p style={{ marginTop: 16, fontSize: 12, color: '#94a3b8' }}>
                                                Created: {selectedProfile.created_at ?? '—'} · Updated: {selectedProfile.updated_at ?? '—'}
                                            </p>
                                        </>)}

                                        {/* ── Student Profile (full) ── */}
                                        {selectedProfile.role !== 'HOD' && (<>
                                            {/* Personal Info */}
                                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Personal Information</h4>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                                {([
                                                    ['Phone', selectedProfile.phone],
                                                    ['Personal Email', selectedProfile.personal_email],
                                                    ['Date of Birth', selectedProfile.date_of_birth],
                                                    ['Gender', selectedProfile.gender],
                                                    ['Blood Group', selectedProfile.blood_group],
                                                    ['Address', [selectedProfile.address, selectedProfile.city, selectedProfile.state, selectedProfile.pincode].filter(Boolean).join(', ')],
                                                ] as [string, string | undefined][]).map(([label, value]) => (
                                                    <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '—'}</span></div>
                                                ))}
                                            </div>

                                            {/* Academic */}
                                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Academic Details</h4>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                                {([
                                                    ['Year of Study', selectedProfile.year_of_study?.toString()],
                                                    ['Semester', selectedProfile.semester?.toString()],
                                                    ['Current CGPA', selectedProfile.current_cgpa?.toString()],
                                                    ['10th %', selectedProfile.tenth_percentage?.toString()],
                                                    ['12th %', selectedProfile.twelfth_percentage?.toString()],
                                                    ['Diploma %', selectedProfile.diploma_percentage?.toString()],
                                                    ['Backlogs', selectedProfile.backlogs?.toString() ?? '0'],
                                                    ['Skills', selectedProfile.skills],
                                                ] as [string, string | undefined][]).map(([label, value]) => (
                                                    <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '—'}</span></div>
                                                ))}
                                            </div>

                                            {/* Family */}
                                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Family</h4>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                                {([
                                                    ['Father\'s Name', selectedProfile.father_name],
                                                    ['Mother\'s Name', selectedProfile.mother_name],
                                                    ['Parent Phone', selectedProfile.parent_phone],
                                                ] as [string, string | undefined][]).map(([label, value]) => (
                                                    <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '—'}</span></div>
                                                ))}
                                            </div>

                                            {/* Links & Status */}
                                            <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>Links & Placement</h4>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                                {([
                                                    ['LinkedIn', selectedProfile.linkedin_url],
                                                    ['GitHub', selectedProfile.github_url],
                                                    ['Portfolio', selectedProfile.portfolio_url],
                                                    ['Bio', selectedProfile.bio],
                                                    ['Placement Status', selectedProfile.placement_status],
                                                    ['Resume Version', selectedProfile.resume_version?.toString()],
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
                                                Created: {selectedProfile.created_at ?? '—'} · Updated: {selectedProfile.updated_at ?? '—'}
                                            </p>
                                        </>)}
                                    </>)}
                                </div>
                            </div>
                        )}
            </main>
        </>
    );
}
