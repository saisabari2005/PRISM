import NavBar from '../components/NavBar';
import * as XLSX from 'xlsx';
import { useAuth } from '../auth/AuthContext';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { createStudent, getStudentProfile } from '../api/hod';
import { getMyProfile } from '../api/student';
import { getConfig } from '../api/client';
import { getHodAnalytics, getHodStudents, deleteUser, getGlobalRankings, getPrismSessions } from '../api/admin';
import type { CreateStudentPayload } from '../api/hod';
import type { StudentProfile } from '../api/student';
import type { Analytics, StudentListItem, PrismSessionRecord } from '../api/admin';
import ScoreCard, { getInterpolatedScoreColor } from '../components/ScoreCard';
import FeedTab from '../components/admin/FeedTab';
import SettingsTab from '../components/SettingsTab';
import { getPeerProfile } from '../api/student';
import {
    X, MapPin, Mail, Link2, Globe, MessageSquare, Lightbulb,
    FileText, Users, Target, ArrowUp, Trophy, ClipboardList,
    Download, RefreshCw, AlertCircle, Trash2, Upload, CheckCircle2,
    AlertTriangle, BarChart2, Search, Plus, MoreVertical, LineChart,
    UserPlus, FileSpreadsheet, Info
} from 'lucide-react';
import IconMorphLoader from '../components/IconMorphLoader';
import UserAvatar from '../components/UserAvatar';
import AdminPerformanceTrend from '../components/admin/AdminPerformanceTrend';

type Tab = 'overview' | 'students' | 'trend' | 'create' | 'feed' | 'settings';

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

const scoreColor = (s: number) =>
    s >= 75 ? 'var(--color-success)' :
        s >= 50 ? 'var(--color-primary)' :
            s >= 35 ? 'var(--color-warning)' :
                'var(--color-error)';

const renderAiContent = (val: any): React.ReactNode => {
    if (!val) return null;
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) {
        return (
            <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
                {val.map((item, i) => <li key={i}>{renderAiContent(item)}</li>)}
            </ul>
        );
    }
    if (typeof val === 'object') {
        if (val.priority && val.area && val.action) {
            return (
                <div style={{ marginBottom: 4 }}>
                    <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: val.priority === 'High' ? '#fee2e2' : '#fef3c7', color: val.priority === 'High' ? '#b91c1c' : '#92400e', marginRight: 8, fontWeight: 700 }}>{val.priority}</span>
                    <strong>{val.area}</strong>: {val.action}
                </div>
            );
        }
        return JSON.stringify(val);
    }
    return String(val);
};

export default function HodDashboard() {
    const { setUserInfo } = useAuth();
    const [tab, setTab] = useState<Tab>('overview');
    const [hodDept, setHodDept] = useState('');
    const [domains, setDomains] = useState<{ id: string; name: string }[]>([]);

    // Reset to top whenever a new sidebar tab is selected.
    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        document
            .querySelectorAll<HTMLElement>('.content-area, .adm-main, .adm-page-content')
            .forEach((el) => el.scrollTo({ top: 0, left: 0, behavior: 'auto' }));
    }, [tab]);

    // Analytics (Overview) State
    const [analytics, setAnalytics] = useState<Analytics | null>(null);
    const [globalAnalytics, setGlobalAnalytics] = useState<Analytics | null>(null);
    const [analyticsLoading, setAnalyticsLoading] = useState(false);

    const [globalRankMap, setGlobalRankMap] = useState<Record<string, number>>({});
    const [globalAvatarMap, setGlobalAvatarMap] = useState<Record<string, string>>({});
    const [globalStreakMap, setGlobalStreakMap] = useState<Record<string, number>>({});
    const [globalShowBadgeMap, setGlobalShowBadgeMap] = useState<Record<string, boolean>>({});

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
    const [showScrollTop, setShowScrollTop] = useState(false);
    const bulkInputRef = useRef<HTMLInputElement>(null);

    // View Profile State
    const [viewingProfile, setViewingProfile] = useState<StudentProfile | null>(null);
    const [profileLoading, setProfileLoading] = useState(false);
    const [showProfileMenu, setShowProfileMenu] = useState(false);
    const [error, setError] = useState('');
    const [prismSessions, setPrismSessions] = useState<PrismSessionRecord[]>([]);
    const [sessionsLoading, setSessionsLoading] = useState(false);



    // Delete Student State
    const [confirmingDeleteUser, setConfirmingDeleteUser] = useState(false);
    const [userDeleteChecks, setUserDeleteChecks] = useState({ c1: false, c2: false });
    const [deleteRegInput, setDeleteRegInput] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [deleteMsg, setDeleteMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
    const [showExportConfirm, setShowExportConfirm] = useState(false);
    const [showDomainExportConfirm, setShowDomainExportConfirm] = useState(false);
    const [showDatabaseExportConfirm, setShowDatabaseExportConfirm] = useState(false);
    const [studentsViewMode, setStudentsViewMode] = useState<'student' | 'database'>('student');
    const [globalScoreMap, setGlobalScoreMap] = useState<Record<string, string>>({});
    const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

    const recentSessionsByDomain = useMemo(() => {
        const map: Record<string, PrismSessionRecord> = {};
        [...prismSessions]
            .sort((a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime())
            .forEach((s: PrismSessionRecord) => {
                if (!map[s.domain]) map[s.domain] = s;
            });
        return Object.values(map);
    }, [prismSessions]);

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

    // ── Export Logic ───────────────────────────────────────────────────
    const handleExportExcel = () => {
        if (!analytics?.students || analytics.students.length === 0) return;
        setShowExportConfirm(true);
    };

    const performExport = () => {
        if (!analytics?.students) return;

        // Apply current filters to export data
        let filtered = analytics.students || [];
        if (minScore) filtered = filtered.filter(s => s.prism_score >= Number(minScore));
        if (rankingSearch) {
            filtered = bubbleSortSearch(filtered, rankingSearch);
        }

        const exportData = filtered.map(student => ({
            'Rank': student.rank,
            'Name': student.full_name,
            'Reg No': student.reg_no,
            'Department': student.department_id,
            'Domain': student.domain_id,
            'PRISM Score': student.prism_score.toFixed(1)
        }));

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'PRISM Rankings');

        const dateStr = new Date().toISOString().split('T')[0];
        const fileName = `PRISM_${hodDept || 'Dept'}_Rankings_${dateStr}.xlsx`;

        XLSX.writeFile(wb, fileName);
        setShowExportConfirm(false);
    };

    const handleDomainExportExcel = () => {
        if (!selectedDomain) return;
        setShowDomainExportConfirm(true);
    };

    const performDomainExport = () => {
        if (!selectedDomain || !analytics) return;
        const avgStat = analytics.domain_wise_average_prism?.find(d => d.domain_id === selectedDomain);
        const rawStudentsInDomain = avgStat?.top_students || [];
        const studentsInDomain = bubbleSortSearch(rawStudentsInDomain as any, domainSearch);
        if (studentsInDomain.length === 0) return;

        const exportData = studentsInDomain.map((student: any, idx: number) => ({
            'Rank': idx + 1,
            'Name': student.full_name,
            'Reg No': student.reg_no,
            'Department': student.department_id,
            'PRISM Score': Number(student.prism_score).toFixed(1)
        }));

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, `${selectedDomain} Students`);

        const fileName = `PRISM_${hodDept || 'Dept'}_${selectedDomain}_${new Date().toISOString().split('T')[0]}.xlsx`;
        XLSX.writeFile(wb, fileName);
        setShowDomainExportConfirm(false);
    };

    const performDatabaseExport = () => {
        if (allStudents.length === 0) return;

        // Filter by current search query
        const filtered = bubbleSortSearch(allStudents, studentsSearch);
        if (filtered.length === 0) return;

        // Prepare data for Excel with all columns
        const exportData = filtered.map((s, idx) => {
            const pScores = globalScoreMap[s.user_id] || '—';
            return {
                'S.No': idx + 1,
                'Full Name': s.full_name,
                'Registration No': s.reg_no,
                'Email Address': s.email,
                'Phone Number': s.phone || '—',
                'Date of Birth': s.date_of_birth || '—',
                'Gender': s.gender || '—',
                'Blood Group': s.blood_group || '—',
                'Address': s.address || '—',
                'City': s.city || '—',
                'State': s.state || '—',
                'Pincode': s.pincode || '—',
                'Father Name': s.father_name || '—',
                'Mother Name': s.mother_name || '—',
                'Parent Phone': s.parent_phone || '—',
                'Department': s.department_id,
                'Year': s.year_of_study || '—',
                'Semester': s.semester || '—',
                'Current CGPA': s.current_cgpa || '—',
                'PRISM Score': pScores, // Ensure it's explicitly included
                '10th %': s.tenth_percentage || '—',
                '12th %': s.twelfth_percentage || '—',
                'Diploma %': s.diploma_percentage || '—',
                'Backlogs': s.backlogs ?? '0',
                'Skills': s.skills || '—',
                'LinkedIn': s.linkedin_url || '—',
                'GitHub': s.github_url || '—',
                'Portfolio': s.portfolio_url || '—',
                'Bio': s.bio || '—',
                'Placement Status': s.placement_status || 'Unplaced',
                'Willing for Placement': s.placement_willing ? 'YES' : 'NO',
                'Created At': s.created_at?.split('T')[0] ?? '—'
            };
        });

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Database View');

        const fileName = `PRISM_HOD_Database_${hodDept}_${new Date().toISOString().split('T')[0]}.xlsx`;
        XLSX.writeFile(wb, fileName);
        setShowDatabaseExportConfirm(false);
    };

    const handleDatabaseExportExcel = () => {
        if (allStudents.length === 0) return;
        setShowDatabaseExportConfirm(true);
    };

    // ── Handlers ────────────────────────────────────────────────────────
    const loadAnalytics = useCallback(async () => {
        setAnalyticsLoading(true);
        setError('');

        try {
            const [deptData, globalData] = await Promise.all([
                getHodAnalytics({ domain: domainFilter }),
                getGlobalRankings()
            ]);

            setAnalytics(deptData);
            setGlobalAnalytics(globalData);

            // Populate global maps
            const rMap: Record<string, number> = {};
            const aMap: Record<string, string> = {};
            const sMap: Record<string, number> = {};
            const bMap: Record<string, boolean> = {};
            const scoreMap: Record<string, string[]> = {};

            const processList = (list: any[], isGlobal: boolean, domainId?: string) => {
                if (!list || !Array.isArray(list)) return;
                list.forEach(s => {
                    if (!s.user_id) return;
                    if (isGlobal && s.rank !== undefined) {
                        if (rMap[s.user_id] === undefined || s.rank < rMap[s.user_id]) rMap[s.user_id] = s.rank;
                    }
                    if (s.avatar_url) aMap[s.user_id] = s.avatar_url;
                    if (s.streak_count !== undefined) sMap[s.user_id] = s.streak_count;
                    if (s.show_game_badge !== undefined) bMap[s.user_id] = s.show_game_badge;

                    if (s.prism_score !== undefined && s.prism_score !== null) {
                        const dName = domainId || s.domain_id || 'Global';
                        const scoreVal = Number(s.prism_score);
                        if (!isNaN(scoreVal)) {
                            const scoreStr = `${dName}: ${scoreVal.toFixed(0)}`;
                            if (!scoreMap[s.user_id]) scoreMap[s.user_id] = [];
                            if (!scoreMap[s.user_id].some(str => str.startsWith(dName + ":"))) {
                                scoreMap[s.user_id].push(scoreStr);
                            }
                        }
                    }
                });
            };

            processList(globalData.students || [], true);
            processList(deptData.students || [], false);

            // Aggregate from all domains' top students to get comprehensive score map
            deptData.domain_wise_average_prism?.forEach((d: any) => {
                processList(d.top_students || [], false, d.domain_id);
            });

            const finalScoreMap: Record<string, string> = {};
            Object.keys(scoreMap).forEach(uid => {
                finalScoreMap[uid] = scoreMap[uid].join(', ');
            });

            setGlobalRankMap(rMap);
            setGlobalAvatarMap(aMap);
            setGlobalStreakMap(sMap);
            setGlobalShowBadgeMap(bMap);
            setGlobalScoreMap(finalScoreMap);

        } catch (err: any) {
            console.error("Load Analytics Error:", err);
            setError(err?.response?.data?.message ?? 'Failed to load analytics data.');
        } finally {
            setAnalyticsLoading(false);
        }
    }, [domainFilter]);

    const loadAllStudents = useCallback(async () => {
        setStudentsLoading(true);
        try {
            const data = await getHodStudents();
            const sortedStudents = (data.students || []).sort((a: any, b: any) =>
                (a.full_name || '').localeCompare(b.full_name || '')
            );
            setAllStudents(sortedStudents);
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

            // Fetch PRISM session history (HOD only for their own dept students)
            if (p.reg_no) {
                setSessionsLoading(true);
                try {
                    const sessions = await getPrismSessions(p.reg_no, true); // isHod = true
                    setPrismSessions(sessions);
                } catch (err: any) {
                    console.error("Failed to fetch PRISM sessions:", err);
                    setError(err.response?.data?.message || "Failed to fetch assessment history. Check AWS Lambda logs.");
                } finally {
                    setSessionsLoading(false);
                }
            } else {
                setPrismSessions([]);
            }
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
        <div className="app-shell">
            <main className="adm-main">
                <div className="dashboard-main">
                    <NavBar
                        activeTab={tab}
                        onTabChange={(t) => {
                            if (t === 'trend' || t === 'dept-ranking' || t === 'domain-menu') {
                                setTab('overview');
                                const targetMap: Record<string, string> = {
                                    'trend': 'performance-trend',
                                    'dept-ranking': 'dept-ranking',
                                    'domain-menu': 'domain-menu'
                                };
                                setTimeout(() => {
                                    document.getElementById(targetMap[t])?.scrollIntoView({ behavior: 'smooth' });
                                }, 100);
                                return;
                            }
                            setTab(t as Tab);
                            if (t === 'students' && allStudents.length === 0) loadAllStudents();
                        }}
                        pageTitle="Head of Department"
                    />

                    {/* KPI strip (Only on Overview) */}
                    {tab === 'overview' && analytics && (
                        <div className="kpi-grid">
                            <div className="kpi-card-premium">
                                <div className="kpi-icon-box" style={{ background: 'rgba(59,130,246,0.1)', color: '#2563eb' }}>
                                    <FileText size={28} />
                                </div>
                                <div className="kpi-content">
                                    <span className="kpi-value">{analytics.total_assessment_entries}</span>
                                    <span className="kpi-label">Assessment Entries</span>
                                </div>
                            </div>
                            <div className="kpi-card-premium">
                                <div className="kpi-icon-box" style={{ background: 'rgba(192, 38, 211, 0.1)', color: '#c026d3' }}>
                                    <LineChart size={28} />
                                </div>
                                <div className="kpi-content">
                                    <span className="kpi-value" style={{
                                        background: `linear-gradient(135deg, ${getInterpolatedScoreColor(analytics.overall_average_prism).start}, ${getInterpolatedScoreColor(analytics.overall_average_prism).end})`,
                                        WebkitBackgroundClip: 'text',
                                        WebkitTextFillColor: 'transparent'
                                    }}>
                                        {analytics.overall_average_prism.toFixed(1)}
                                    </span>
                                    <span className="kpi-label">Avg PRISM Score</span>
                                </div>
                            </div>
                            <div className="kpi-card-premium" style={{ cursor: 'pointer' }} onClick={() => setTab('students')}>
                                <div className="kpi-icon-box" style={{ background: 'rgba(139,92,246,0.1)', color: 'var(--color-primary)' }}>
                                    <Users size={28} />
                                </div>
                                <div className="kpi-content">
                                    <span className="kpi-value">{allStudents.length}</span>
                                    <span className="kpi-label">Total Students</span>
                                </div>
                            </div>
                            <div className="kpi-card-premium" style={{ cursor: 'pointer' }} onClick={() => domainRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                                <div className="kpi-icon-box" style={{ background: 'rgba(var(--color-primary-rgb), 0.1)', color: 'var(--color-primary)' }}>
                                    <Target size={28} />
                                </div>
                                <div className="kpi-content">
                                    <span className="kpi-value">{analytics.available_domains.length}</span>
                                    <span className="kpi-label">Domains Active</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ═══════ VISUAL ANALYTICS (Charts) REMOVED FROM HERE ═══════ */}

                    {/* ═══════ OVERVIEW TAB ═══════ */}
                    {tab === 'overview' && (
                        <div className="adm-panel">
                            {error && (
                                <div className="status-banner status-err" style={{ marginBottom: 20, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <AlertCircle size={18} /> {error}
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
                                        <h2 className="podium-title" style={{ color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px' }}>
                                            <Trophy size={32} color="var(--color-primary)" /> Global Performance Leaders
                                        </h2>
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

                                    <div className="leaderboard-table-wrap" style={{ maxWidth: 1000, margin: '0 auto' }}>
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
                                                    <tr key={`${s.user_id}-${s.domain_id}`} onClick={() => handleProfileClick(s)} style={{ cursor: 'pointer' }}>
                                                        <td><div className="rank-badge">{s.rank}</div></td>
                                                        <td>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                                                <UserAvatar
                                                                    name={s.full_name}
                                                                    avatarUrl={s.avatar_url || globalAvatarMap[s.user_id]}
                                                                    rank={s.rank}
                                                                    streak={s.streak_count ?? globalStreakMap[s.user_id]}
                                                                    showGameBadge={(s.show_game_badge ?? globalShowBadgeMap[s.user_id]) !== false}
                                                                    size="sm"
                                                                />
                                                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{s.full_name}</span>
                                                            </div>
                                                        </td>
                                                        <td className="mono" style={{ fontSize: 12 }}>{s.department_id}</td>
                                                        <td>
                                                            <span className="podium-dept" style={{ fontSize: 10 }}>{s.domain_id}</span>
                                                        </td>
                                                        <td style={{ textAlign: 'right' }}>
                                                            <span style={{
                                                                fontSize: '15px',
                                                                fontWeight: 900,
                                                                color: getInterpolatedScoreColor(s.prism_score).hex,
                                                                display: 'inline-block'
                                                            }}>
                                                                {s.prism_score.toFixed(1)}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {analytics && (
                                <>
                                    <div id="performance-trend" className="adm-section-header" style={{ marginTop: 20, scrollMarginTop: 80 }}>
                                        <h2><LineChart size={22} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> Performance Trend</h2>
                                    </div>
                                    <AdminPerformanceTrend
                                        lockedDepartment={hodDept}
                                        availableDomains={analytics.available_domains}
                                        currentAverage={analytics.overall_average_prism}
                                        students={analytics.students}
                                    />
                                </>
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
                                <button className="btn-primary btn-sm" style={{ height: 38, display: 'flex', alignItems: 'center', gap: '6px' }} onClick={() => {
                                    loadAnalytics();
                                }} disabled={analyticsLoading}>
                                    {analyticsLoading ? <IconMorphLoader size="sm" inline /> : <><Search size={16} /> Apply</>}
                                </button>
                                {(domainFilter || minScore || rankingSearch) && (
                                    <button className="btn-outline btn-sm" style={{ height: 38, display: 'flex', alignItems: 'center', gap: '6px' }} onClick={() => {
                                        setDomainFilter(''); setMinScore(''); setRankingSearch('');
                                        setTimeout(() => loadAnalytics(), 0);
                                    }}><X size={16} /> Reset</button>
                                )}
                            </div>

                            {analytics?.students && (
                                <>
                                    {/* Student list */}
                                    <div id="dept-ranking" className="adm-section-header" style={{ scrollMarginTop: 80 }}>
                                        <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><ClipboardList size={22} color="var(--color-primary)" /> Top Department Students Rankings</h2>
                                        <div style={{ display: 'flex', gap: 8 }}>
                                            <button
                                                className="btn-outline btn-sm"
                                                onClick={handleExportExcel}
                                                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                                                title="Export to Excel"
                                            >
                                                <Download size={14} /> Export
                                            </button>
                                            <button className="btn-outline btn-sm" style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={loadAnalytics} disabled={analyticsLoading}>
                                                {analyticsLoading ? <IconMorphLoader size="sm" inline /> : <><RefreshCw size={14} /> Refresh</>}
                                            </button>
                                        </div>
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
                                                                <td><div className="rank-badge">{s.rank}</div></td>
                                                                <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                        <UserAvatar
                                                                            name={s.full_name}
                                                                            avatarUrl={s.avatar_url || globalAvatarMap[s.user_id]}
                                                                            rank={globalRankMap[s.user_id]}
                                                                            streak={s.streak_count ?? globalStreakMap[s.user_id]}
                                                                            showGameBadge={(s.show_game_badge ?? globalShowBadgeMap[s.user_id]) !== false}
                                                                            size="sm"
                                                                        />
                                                                        {s.full_name}
                                                                    </div>
                                                                </td>
                                                                <td className="mono">{s.reg_no}</td>
                                                                <td className="mono">{s.domain_id}</td>
                                                                <td>
                                                                    <span style={{
                                                                        fontSize: '15px',
                                                                        fontWeight: 900,
                                                                        color: getInterpolatedScoreColor(s.prism_score).hex,
                                                                        display: 'inline-block'
                                                                    }}>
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
                                    <div id="domain-menu" ref={domainRef} style={{ scrollMarginTop: 80 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 12 }}>
                                            <div>
                                                <h2 className="adm-section-h2" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <Target size={22} color="var(--color-primary)" /> Domains
                                                </h2>
                                                <p className="section-desc" style={{ margin: '4px 0 0 0' }}>Click a domain to view its top students within {hodDept}.</p>
                                            </div>
                                        </div>
                                        {/* Domain Performance Comparison Chart */}
                                        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                                            <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <BarChart2 size={18} /> Department Performance Across Domains
                                            </h3>
                                            <div style={{ height: 260, width: '100%' }}>
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={analytics.domain_wise_average_prism} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                        <defs>
                                                            {analytics.domain_wise_average_prism.map((entry, index) => {
                                                                const colorStyle = getInterpolatedScoreColor(entry.average_prism);
                                                                return (
                                                                    <linearGradient key={`grad-${index}`} id={`colorDomain-${index}`} x1="0" y1="1" x2="0" y2="0">
                                                                        <stop offset="0%" stopColor={colorStyle.start} />
                                                                        <stop offset="100%" stopColor={colorStyle.end} />
                                                                    </linearGradient>
                                                                );
                                                            })}
                                                        </defs>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                        <XAxis dataKey="domain_id" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                        <YAxis domain={[0, 1000]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} hide />
                                                        <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                        <Bar dataKey="average_prism" name="Avg PRISM" radius={[12, 12, 12, 12]}>
                                                            {analytics.domain_wise_average_prism.map((_, index) => (
                                                                <Cell key={`cell-${index}`} fill={`url(#colorDomain-${index})`} />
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
                                                        <span style={{ fontSize: 11, color: '#64748b', marginTop: 4, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                            <Users size={12} color="var(--color-primary)" /> View Students
                                                        </span>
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
                                                    <div style={{ display: 'flex', gap: 8 }}>
                                                        <button
                                                            className="btn-outline btn-sm"
                                                            onClick={handleDomainExportExcel}
                                                            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                                                            title="Export to Excel"
                                                        >
                                                            <Download size={14} /> Export
                                                        </button>
                                                        <button className="btn-outline btn-sm" style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={() => { setSelectedDomain(null); setDomainSearch(''); }}><X size={14} /> Close</button>
                                                    </div>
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
                                                                                    <td><div className="rank-badge">{domainRank}</div></td>
                                                                                    <td style={{ fontWeight: 500, padding: '12px 16px' }}>
                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                            <UserAvatar
                                                                                                name={s.full_name}
                                                                                                avatarUrl={s.avatar_url || globalAvatarMap[s.user_id]}
                                                                                                rank={globalRankMap[s.user_id]}
                                                                                                streak={s.streak_count ?? globalStreakMap[s.user_id]}
                                                                                                showGameBadge={(s.show_game_badge ?? globalShowBadgeMap[s.user_id]) !== false}
                                                                                                size="sm"
                                                                                            />
                                                                                            {s.full_name}
                                                                                        </div>
                                                                                    </td>
                                                                                    <td className="mono" style={{ padding: '12px 16px' }}>{s.reg_no}</td>
                                                                                    <td className="mono" style={{ padding: '12px 16px' }}>{s.department_id}</td>
                                                                                    <td style={{ padding: '12px 16px' }}>
                                                                                        <span style={{
                                                                                            fontSize: '15px',
                                                                                            fontWeight: 900,
                                                                                            color: getInterpolatedScoreColor(s.prism_score).hex,
                                                                                            display: 'inline-block'
                                                                                        }}>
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
                            <h2 className="adm-section-h2" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <Users size={24} color="var(--color-primary)" /> Student Directory
                            </h2>
                            <p className="section-desc" style={{ marginBottom: 16 }}>
                                All students under your department, including those who have not yet taken an assessment.
                            </p>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 16 }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minWidth: 320 }}>
                                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                                        <input className="input" style={{ maxWidth: 320, flex: 1 }} placeholder="Search by name, reg no, or email…" value={studentsSearch} onChange={e => setStudentsSearch(e.target.value)} />
                                        <button className="btn-outline btn-sm" style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={loadAllStudents} disabled={studentsLoading}>
                                            {studentsLoading ? 'Loading…' : <><RefreshCw size={14} /> Refresh</>}
                                        </button>
                                        {studentsViewMode === 'database' && (
                                            <button className="btn-outline btn-sm" onClick={handleDatabaseExportExcel} style={{ padding: '6px 16px' }}>
                                                <Download size={14} style={{ marginRight: 6 }} /> Export to Excel
                                            </button>
                                        )}
                                    </div>

                                    <div style={{ display: 'flex', gap: 8, background: 'rgba(0,0,0,0.03)', padding: '3px', borderRadius: '10px', width: 'fit-content', border: '1px solid rgba(0,0,0,0.05)' }}>
                                        {[
                                            { id: 'student', label: 'Students List' },
                                            { id: 'database', label: 'Database View' }
                                        ].map(m => (
                                            <div
                                                key={m.id}
                                                onClick={() => setStudentsViewMode(m.id as any)}
                                                style={{
                                                    padding: '6px 14px',
                                                    borderRadius: '8px',
                                                    cursor: 'pointer',
                                                    fontSize: '12px',
                                                    fontWeight: 600,
                                                    color: studentsViewMode === m.id ? 'var(--color-primary)' : '#64748b',
                                                    background: studentsViewMode === m.id ? '#fff' : 'transparent',
                                                    boxShadow: studentsViewMode === m.id ? '0 2px 6px rgba(0,0,0,0.1)' : 'none',
                                                    transition: 'all 0.2s ease'
                                                }}
                                            >
                                                {m.label}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {studentsLoading && allStudents.length === 0 ?
                                <div className="adm-skeleton-wrap">{[1, 2, 3].map(i => <div key={i} className="adm-skeleton" />)}</div>
                                : (
                                    <div className="card table-card adm-table-wrap" style={{ overflowX: 'auto' }}>
                                        <table className="ranking-table" style={{ minWidth: studentsViewMode === 'database' ? '3200px' : 'auto' }}>
                                            <thead>
                                                {studentsViewMode === 'student' ? (
                                                    <tr><th>Name</th><th>Reg No</th><th>Email</th><th>Profile</th><th>Created</th></tr>
                                                ) : (
                                                    <tr>
                                                        <th>Student</th>
                                                        <th>Reg No</th>
                                                        <th>Email</th>
                                                        <th>Phone</th>
                                                        {/* Personal */}
                                                        <th>DOB</th>
                                                        <th>Gender</th>
                                                        <th>Blood</th>
                                                        <th>Address</th>
                                                        <th>City</th>
                                                        <th>State</th>
                                                        <th>Pin</th>
                                                        {/* Family */}
                                                        <th>Father</th>
                                                        <th>Mother</th>
                                                        <th>Parent Phone</th>
                                                        {/* Academic */}
                                                        <th>Dept</th>
                                                        <th>Year</th>
                                                        <th>Sem</th>
                                                        <th>CGPA</th>
                                                        <th>PRISM Scores</th>
                                                        <th>10th%</th>
                                                        <th>12th%</th>
                                                        <th>Dip%</th>
                                                        <th>Backlogs</th>
                                                        {/* Professional */}
                                                        <th>Skills</th>
                                                        <th>LinkedIn</th>
                                                        <th>GitHub</th>
                                                        <th>Portfolio</th>
                                                        <th>Bio</th>
                                                        {/* Placement */}
                                                        <th>Status</th>
                                                        <th>Willing</th>
                                                        <th>Created</th>
                                                    </tr>
                                                )}
                                            </thead>
                                            <tbody>
                                                {(() => {
                                                    const filtered = studentsSearch.trim()
                                                        ? allStudents.filter(s =>
                                                            (s.full_name || '').toLowerCase().includes(studentsSearch.toLowerCase()) ||
                                                            (s.reg_no || '').toLowerCase().includes(studentsSearch.toLowerCase()) ||
                                                            (s.email || '').toLowerCase().includes(studentsSearch.toLowerCase())
                                                        )
                                                        : allStudents;

                                                    if (filtered.length === 0) return <tr><td colSpan={studentsViewMode === 'student' ? 5 : 31} className="table-empty">No students found.</td></tr>;

                                                    return filtered.map((s) => {
                                                        const pScores = globalScoreMap[s.user_id] || '—';
                                                        const gRank = globalRankMap[s.user_id];
                                                        const gAvatar = s.avatar_url || globalAvatarMap[s.user_id];
                                                        const gStreak = s.streak_count ?? globalStreakMap[s.user_id];
                                                        const gBadge = s.show_game_badge ?? globalShowBadgeMap[s.user_id];

                                                        if (studentsViewMode === 'student') {
                                                            return (
                                                                <tr key={s.user_id} onClick={() => handleProfileClick(s)} style={{ cursor: 'pointer' }}>
                                                                    <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                            <UserAvatar name={s.full_name} avatarUrl={gAvatar} rank={gRank} streak={gStreak} showGameBadge={gBadge !== false} size="sm" />
                                                                            {s.full_name}
                                                                        </div>
                                                                    </td>
                                                                    <td className="mono">{s.reg_no}</td>
                                                                    <td style={{ fontSize: 12, color: '#64748b' }}>{s.email}</td>
                                                                    <td style={{ fontSize: 13 }}>
                                                                        {s.profile_completed
                                                                            ? <span style={{ color: '#16a34a', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}><CheckCircle2 size={14} /> 100%</span>
                                                                            : (s.profile_completion_percentage !== undefined
                                                                                ? <span style={{ color: '#d97706', fontWeight: 600 }}>{s.profile_completion_percentage}%</span>
                                                                                : <span style={{ color: '#94a3b8' }}>—</span>)
                                                                        }
                                                                    </td>
                                                                    <td style={{ fontSize: 12, color: '#64748b' }}>{s.created_at?.split('T')[0] ?? '—'}</td>
                                                                </tr>
                                                            );
                                                        } else {
                                                            return (
                                                                <tr key={s.user_id} onClick={() => handleProfileClick(s)} style={{ cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap' }}>
                                                                    <td style={{ minWidth: '200px' }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                            <UserAvatar name={s.full_name} avatarUrl={gAvatar} rank={gRank} streak={gStreak} showGameBadge={gBadge !== false} size="sm" />
                                                                            <div style={{ fontWeight: 600 }}>{s.full_name}</div>
                                                                        </div>
                                                                    </td>
                                                                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{s.reg_no}</td>
                                                                    <td style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>{s.email}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.phone || '—'}</td>
                                                                    {/* Personal */}
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.date_of_birth || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.gender || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.blood_group || '—'}</td>
                                                                    <td style={{ minWidth: '200px', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.address || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.city || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.state || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.pincode || '—'}</td>
                                                                    {/* Family */}
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.father_name || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.mother_name || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.parent_phone || '—'}</td>
                                                                    {/* Academic */}
                                                                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{s.department_id}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.year_of_study || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.semester || '—'}</td>
                                                                    <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{s.current_cgpa || '—'}</td>
                                                                    <td className="mono" style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>
                                                                        {pScores}
                                                                    </td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.tenth_percentage || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.twelfth_percentage || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.diploma_percentage || '—'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.backlogs ?? '0'}</td>
                                                                    {/* Professional */}
                                                                    <td style={{ minWidth: '200px', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.skills || '—'}</td>
                                                                    <td style={{ fontSize: 11, color: 'var(--color-primary)', whiteSpace: 'nowrap' }}>{s.linkedin_url || '—'}</td>
                                                                    <td style={{ fontSize: 11, color: 'var(--color-primary)', whiteSpace: 'nowrap' }}>{s.github_url || '—'}</td>
                                                                    <td style={{ fontSize: 11, color: 'var(--color-primary)', whiteSpace: 'nowrap' }}>{s.portfolio_url || '—'}</td>
                                                                    <td style={{ minWidth: '300px', maxWidth: '400px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.bio || '—'}</td>
                                                                    {/* Placement */}
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.placement_status || 'Unplaced'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.placement_willing ? 'YES' : 'NO'}</td>
                                                                    <td style={{ whiteSpace: 'nowrap' }}>{s.created_at?.split('T')[0] ?? '—'}</td>
                                                                </tr>
                                                            );
                                                        }
                                                    });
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
                            <h2 className="adm-section-h2" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <UserPlus size={28} color="var(--color-primary)" /> Register a new student
                            </h2>
                            <p className="section-desc" style={{ marginBottom: 20 }}>
                                <Info size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Creates a Cognito account for the student in your department ({hodDept}). The student will receive an email with login credentials and must change their password on first login.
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
                                    <button className="btn-primary adm-submit" type="submit" style={{ display: 'flex', alignItems: 'center', gap: '8px' }} disabled={creating}>
                                        {creating && !bulkFile ? (<><IconMorphLoader size="sm" inline /> Creating…</>) : <><Plus size={18} /> Create Student</>}
                                    </button>
                                    <button type="button" className="btn-outline" onClick={() => { setForm(EMPTY_FORM); setCreateStatus(null); }}>Reset</button>
                                </div>

                                {createStatus && (
                                    <div className={`status-banner ${createStatus.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <span>{createStatus.msg}</span>
                                        <button type="button" onClick={() => setCreateStatus(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4, display: 'flex' }}><X size={16} /></button>
                                    </div>
                                )}
                            </form>

                            {/* BULK CSV IMPORT DIVISION - PREMIUM REDESIGN */}
                            <div className="card" style={{ marginTop: 40, padding: 32, background: 'rgba(var(--color-primary-rgb), 0.02)', border: '1px solid rgba(var(--color-primary-rgb), 0.1)' }}>
                                <div style={{ marginBottom: 24 }}>
                                    <h3 style={{ margin: 0, fontSize: 20, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                        <FileSpreadsheet size={24} color="var(--color-primary)" /> Bulk Import Students
                                    </h3>
                                    <p style={{ margin: '8px 0 0 0', fontSize: 14, color: '#64748b', maxWidth: 600 }}>
                                        Save time by uploading multiple students at once. Ensure your file follows the exact format below.
                                    </p>
                                </div>

                                {/* Instructions Card */}
                                <div style={{ background: '#fff', borderRadius: '12px', padding: '16px 20px', marginBottom: 20, border: '1px solid rgba(0,0,0,0.05)', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}>
                                    <h4 style={{ margin: 0, fontSize: 13, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <Info size={14} /> File Structure Requirements
                                    </h4>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                                        {[
                                            { label: 'Column 1', val: 'College Email' },
                                            { label: 'Column 2', val: 'Temp Password' },
                                            { label: 'Column 3', val: 'Full Name' },
                                            { label: 'Column 4', val: 'Registration No' }
                                        ].map((item, idx) => (
                                            <div key={idx} style={{ padding: '10px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #f1f5f9' }}>
                                                <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, marginBottom: 2 }}>{item.label}</div>
                                                <div style={{ fontSize: 12, color: '#1e293b', fontWeight: 600 }}>{item.val}</div>
                                            </div>
                                        ))}
                                    </div>
                                    <p style={{ margin: '12px 0 0 0', fontSize: 12, color: '#64748b', fontStyle: 'italic', display: 'flex', gap: '6px', alignItems: 'center' }}>
                                        <AlertCircle size={12} color="#f59e0b" /> Note: File must be a valid .csv format with exactly 4 columns.
                                    </p>
                                </div>

                                <div
                                    style={{
                                        border: '2px dashed rgba(var(--color-primary-rgb), 0.2)',
                                        borderRadius: '16px',
                                        padding: '40px',
                                        textAlign: 'center',
                                        background: bulkFile ? 'rgba(var(--color-primary-rgb), 0.05)' : '#fff',
                                        transition: 'all 0.3s ease'
                                    }}
                                >
                                    <div style={{ marginBottom: 20 }}>
                                        <div style={{ width: 64, height: 64, background: 'var(--color-primary-bg)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                                            <Upload size={32} color="var(--color-primary)" />
                                        </div>
                                        <h4 style={{ margin: 0, fontSize: 16, color: '#1e293b', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                                            {bulkFile ? (
                                                <>
                                                    {bulkFile.name}
                                                    <button
                                                        onClick={(e) => {
                                                            e.preventDefault();
                                                            setBulkFile(null);
                                                            if (bulkInputRef.current) bulkInputRef.current.value = '';
                                                        }}
                                                        style={{ background: '#fee2e2', color: '#ef4444', border: 'none', borderRadius: '50%', width: 20, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 10 }}
                                                        title="Remove File"
                                                    >
                                                        <X size={12} />
                                                    </button>
                                                </>
                                            ) : 'Select or drop your CSV file here'}
                                        </h4>
                                        <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#94a3b8' }}>
                                            Allowed format: Email, Password, Name, Registration
                                        </p>
                                    </div>

                                    <div style={{ display: 'flex', justifyContent: 'center', gap: 12, alignItems: 'center' }}>
                                        <label className="btn-outline btn-sm" style={{ cursor: 'pointer', padding: '10px 24px', borderRadius: '12px' }}>
                                            <input
                                                type="file"
                                                accept=".csv"
                                                style={{ display: 'none' }}
                                                ref={bulkInputRef}
                                                onChange={e => setBulkFile(e.target.files?.[0] || null)}
                                                disabled={creating}
                                            />
                                            {bulkFile ? 'Change File' : 'Browse Files'}
                                        </label>

                                        {bulkFile && (
                                            <button
                                                className="btn-primary"
                                                style={{ padding: '10px 32px', borderRadius: '12px', boxShadow: '0 4px 12px rgba(var(--color-primary-rgb), 0.2)' }}
                                                onClick={handleBulkUpload}
                                                disabled={creating}
                                            >
                                                {creating && bulkProgress.total > 0 ? (<><IconMorphLoader size="sm" inline /> Processing...</>) : 'Start Import'}
                                            </button>
                                        )}
                                    </div>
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
                </div>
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
                                <button onClick={() => setError('')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4, display: 'flex' }}><X size={16} /></button>
                            </div>
                        )}

                        {viewingProfile && !profileLoading && (<>
                            {/* Header */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                                    <UserAvatar
                                        name={viewingProfile.full_name}
                                        avatarUrl={viewingProfile.avatar_url || globalAvatarMap[viewingProfile.user_id]}
                                        rank={globalRankMap[viewingProfile.user_id] || analytics?.students.find(s => s.user_id === viewingProfile.user_id)?.rank}
                                        streak={viewingProfile.streak_count ?? globalStreakMap[viewingProfile.user_id]}
                                        showGameBadge={(viewingProfile.show_game_badge ?? globalShowBadgeMap[viewingProfile.user_id]) !== false}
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
                                <div style={{ display: 'flex', gap: 8, position: 'relative' }}>
                                    <button
                                        className="btn-outline btn-sm"
                                        style={{ border: 'none', background: 'transparent', color: '#64748b', padding: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                        onClick={() => setShowProfileMenu(!showProfileMenu)}
                                        title="Options"
                                    >
                                        <MoreVertical size={20} />
                                    </button>

                                    {showProfileMenu && (
                                        <div style={{
                                            position: 'absolute', top: 32, right: 0,
                                            background: '#fff', border: '1px solid #e2e8f0',
                                            borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                                            zIndex: 10, minWidth: 120, overflow: 'hidden'
                                        }}>
                                            <button
                                                style={{
                                                    display: 'flex', alignItems: 'center', gap: 8,
                                                    padding: '10px 14px', background: 'transparent',
                                                    border: 'none', cursor: 'pointer', color: '#dc2626',
                                                    width: '100%', fontSize: 13, fontWeight: 500,
                                                    textAlign: 'left'
                                                }}
                                                onClick={(e) => { e.stopPropagation(); setShowProfileMenu(false); setConfirmingDeleteUser(true); }}
                                                onMouseEnter={(e) => e.currentTarget.style.background = '#fef2f2'}
                                                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                            >
                                                <Trash2 size={14} /> Delete
                                            </button>
                                        </div>
                                    )}

                                    <button className="btn-outline btn-sm" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => { setViewingProfile(null); setShowProfileMenu(false); }}><X size={16} /></button>
                                </div>
                            </div>

                            {/* Delete Confirmation Modal */}
                            {confirmingDeleteUser && (
                                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                                    <div className="card" style={{ width: 450, padding: 24 }}>
                                        <h2 style={{ marginTop: 0, color: '#dc2626', display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <AlertTriangle size={24} /> Delete Student
                                        </h2>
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
                                                <button onClick={() => setDeleteMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4, display: 'flex' }}><X size={16} /></button>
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

                            {/* PRISM Assessment History */}
                            <h4 style={{ margin: '32px 0 16px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1, display: 'flex', alignItems: 'center', gap: 8 }}>
                                <ClipboardList size={16} /> PRISM SCORES
                            </h4>

                            {sessionsLoading ? (
                                <div style={{ padding: '20px 0', display: 'flex', justifyContent: 'center' }}>
                                    <IconMorphLoader size="md" />
                                </div>
                            ) : recentSessionsByDomain.length > 0 ? (
                                <div style={{ marginBottom: 32 }}>
                                    {/* Horizontal Belt of Domains */}
                                    <div style={{
                                        display: 'flex',
                                        overflowX: 'auto',
                                        gap: 12,
                                        paddingBottom: 8,
                                        marginBottom: 16,
                                        scrollbarWidth: 'none',
                                        msOverflowStyle: 'none'
                                    }} className="no-scrollbar">
                                        {recentSessionsByDomain.map((sess: PrismSessionRecord) => (
                                            <div
                                                key={sess.session_id}
                                                onClick={(e) => { e.stopPropagation(); setExpandedSessionId(expandedSessionId === sess.session_id ? null : sess.session_id); }}
                                                style={{
                                                    flex: '0 0 auto',
                                                    width: 140,
                                                    padding: '12px 16px',
                                                    borderRadius: 16,
                                                    border: expandedSessionId === sess.session_id ? '2px solid var(--color-primary)' : '1px solid #e2e8f0',
                                                    background: expandedSessionId === sess.session_id ? '#f5f3ff' : '#fff',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                                                    textAlign: 'center',
                                                    boxShadow: expandedSessionId === sess.session_id ? '0 4px 12px rgba(124, 58, 237, 0.1)' : 'none'
                                                }}
                                            >
                                                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sess.domain || 'General'}</div>
                                                <div style={{
                                                    fontSize: 18,
                                                    fontWeight: 900,
                                                    background: `linear-gradient(135deg, ${getInterpolatedScoreColor(sess.prism_score ?? 0).start}, ${getInterpolatedScoreColor(sess.prism_score ?? 0).end})`,
                                                    WebkitBackgroundClip: 'text',
                                                    WebkitTextFillColor: 'transparent'
                                                }}>
                                                    {(sess.prism_score ?? 0).toFixed(0)}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Accordion Expansion Detail Panel */}
                                    {expandedSessionId && (() => {
                                        const sess = recentSessionsByDomain.find(s => s.session_id === expandedSessionId);
                                        if (!sess) return null;
                                        return (
                                            <div className="card" onClick={e => e.stopPropagation()} style={{ padding: 24, border: '1px solid #e2e8f0', background: '#f8fafc', animation: 'slideDown 0.3s ease-out' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                                                    <div>
                                                        <h5 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#1e293b' }}>{sess.domain} Latest Assessment</h5>
                                                        <p style={{ margin: '2px 0 0', fontSize: 11, color: '#64748b' }}>Completed {new Date(sess.completed_at).toLocaleDateString()}</p>
                                                    </div>
                                                    <div style={{ textAlign: 'right' }}>
                                                        <div style={{ fontSize: 11, fontWeight: 900, color: sess.grade?.color || '#64748b', textTransform: 'uppercase', border: `1px solid ${sess.grade?.color || '#e2e8f0'}`, padding: '2px 8px', borderRadius: 6 }}>
                                                            Grade {sess.grade?.grade || '—'}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
                                                    {[
                                                        { label: 'Resume', val: sess.resume_score, max: 1000 },
                                                        { label: 'Aptitude', val: sess.aptitude_score, max: 1000 },
                                                        { label: 'Technical', val: sess.technical_score, max: 1000 },
                                                        { label: 'Interview', val: sess.interview_score, max: 1000 },
                                                    ].map(round => (
                                                        <div key={round.label} style={{ background: '#fff', padding: '12px 8px', borderRadius: 12, border: '1px solid #f1f5f9', textAlign: 'center' }}>
                                                            <div style={{ fontSize: 9, color: '#94a3b8', textTransform: 'uppercase', marginBottom: 4, fontWeight: 700 }}>{round.label}</div>
                                                            <div style={{ fontSize: 14, fontWeight: 800 }}>
                                                                <span style={{ color: scoreColor(round.val ?? 0) }}>{(round.val ?? 0).toFixed(0)}</span>
                                                                <span style={{ color: '#cbd5e1', fontSize: 11, fontWeight: 400 }}> / {round.max}</span>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>

                                                {(sess.report as any)?.summary && (
                                                    <div style={{ marginBottom: 20 }}>
                                                        <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 8, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6 }}>
                                                            <Target size={12} /> Domain Summary
                                                        </div>
                                                        <div style={{
                                                            fontSize: 13,
                                                            color: '#334155',
                                                            lineHeight: 1.6,
                                                            background: '#fff',
                                                            padding: 16,
                                                            borderRadius: 12,
                                                            border: '1px solid #f1f5f9'
                                                        }}>
                                                            {renderAiContent((sess.report as any).summary)}
                                                        </div>
                                                    </div>
                                                )}

                                                <div style={{ display: 'flex', gap: 12 }}>
                                                    {sess.resume_url && (
                                                        <a
                                                            href={sess.resume_url}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="btn-outline btn-sm"
                                                            style={{ display: 'flex', flex: 1, alignItems: 'center', gap: 8, justifyContent: 'center', background: '#fff', fontSize: 12 }}
                                                        >
                                                            <FileText size={14} /> Full PDF Resume
                                                        </a>
                                                    )}
                                                    <button onClick={(e) => { e.stopPropagation(); setExpandedSessionId(null); }} className="btn-outline btn-sm" style={{ flex: 0.3, background: 'transparent', fontSize: 12 }}>Close</button>
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            ) : (
                                <div style={{ textAlign: 'center', padding: '40px 20px', background: '#f8fafc', borderRadius: 16, border: '1px dashed #e2e8f0', marginBottom: 32 }}>
                                    <ClipboardList size={32} style={{ color: '#cbd5e1', marginBottom: 12 }} />
                                    <p style={{ margin: 0, color: '#64748b', fontSize: 14 }}>No completed PRISM assessments found for this student.</p>
                                </div>
                            )}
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
                                    avatarUrl={peerProfile.avatar_url || globalAvatarMap[peerProfile.user_id || '']}
                                    rank={globalRankMap[peerProfile.user_id || ''] || globalAnalytics?.students.find(s => s.user_id === peerProfile.user_id)?.rank}
                                    streak={peerProfile.streak_count ?? globalStreakMap[peerProfile.user_id || '']}
                                    showGameBadge={(peerProfile.show_game_badge ?? globalShowBadgeMap[peerProfile.user_id || '']) !== false}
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

            {showExportConfirm && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 450, padding: 32, border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
                        <div style={{ textAlign: 'center', marginBottom: 24 }}>
                            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(59, 130, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                                <Download size={32} style={{ color: 'var(--color-primary)' }} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--color-text)' }}>Confirm Export</h3>
                            <p style={{ color: '#94a3b8', marginTop: 8, fontSize: 14 }}>Exporting the department ranking list for <strong>{hodDept}</strong>.</p>
                        </div>

                        <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: 16, marginBottom: 24, border: '1px solid rgba(255,255,255,0.05)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Department:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{hodDept}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Students Count:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>
                                    {(() => {
                                        let filtered = analytics?.students || [];
                                        if (minScore) filtered = filtered.filter(s => s.prism_score >= Number(minScore));
                                        if (rankingSearch) filtered = bubbleSortSearch(filtered, rankingSearch);
                                        return filtered.length;
                                    })()}
                                </span>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: 12 }}>
                            <button className="btn-outline" style={{ flex: 1, height: 48 }} onClick={() => setShowExportConfirm(false)}>
                                Cancel
                            </button>
                            <button className="btn-primary" style={{ flex: 1, height: 48, fontWeight: 700 }} onClick={performExport}>
                                Export Excel
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showDomainExportConfirm && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 450, padding: 32, border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
                        <div style={{ textAlign: 'center', marginBottom: 24 }}>
                            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(59, 130, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                                <Download size={32} style={{ color: 'var(--color-primary)' }} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--color-text)' }}>Export Domain List</h3>
                            <p style={{ color: '#94a3b8', marginTop: 8, fontSize: 14 }}>Exporting student list for <strong>{selectedDomain}</strong>.</p>
                        </div>

                        <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: 16, marginBottom: 24, border: '1px solid rgba(255,255,255,0.05)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Domain:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{selectedDomain}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Students Count:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>
                                    {(() => {
                                        const avgStat = analytics?.domain_wise_average_prism?.find(d => d.domain_id === selectedDomain);
                                        const rawStudentsInDomain = avgStat?.top_students || [];
                                        return bubbleSortSearch(rawStudentsInDomain as any, domainSearch).length;
                                    })()}
                                </span>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: 12 }}>
                            <button className="btn-outline" style={{ flex: 1, height: 48 }} onClick={() => setShowDomainExportConfirm(false)}>
                                Cancel
                            </button>
                            <button className="btn-primary" style={{ flex: 1, height: 48, fontWeight: 700 }} onClick={performDomainExport}>
                                Export Excel
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {showDatabaseExportConfirm && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 450, padding: 32, border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
                        <div style={{ textAlign: 'center', marginBottom: 24 }}>
                            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(59, 130, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                                <Download size={32} style={{ color: 'var(--color-primary)' }} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--color-text)' }}>Export Database</h3>
                            <p style={{ color: '#94a3b8', marginTop: 8, fontSize: 14 }}>Exporting comprehensive student database for <strong>{hodDept}</strong>.</p>
                        </div>

                        <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: 16, marginBottom: 24, border: '1px solid rgba(255,255,255,0.05)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Department:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{hodDept}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Total Records:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>
                                    {(() => {
                                        const filtered = bubbleSortSearch(allStudents, studentsSearch);
                                        return filtered.length;
                                    })()}
                                </span>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: 12 }}>
                            <button className="btn-outline" style={{ flex: 1, height: 48 }} onClick={() => setShowDatabaseExportConfirm(false)}>
                                Cancel
                            </button>
                            <button className="btn-primary" style={{ flex: 1, height: 48, fontWeight: 700 }} onClick={performDatabaseExport}>
                                Export Excel
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {(tab === 'students' || tab === 'overview') && showScrollTop && (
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
