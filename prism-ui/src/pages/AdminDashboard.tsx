import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList } from 'recharts';
import {
    FileText,
    Building,
    LineChart,
    Trophy,
    ClipboardList,
    RotateCw,
    Search,
    Plus,
    X,

    Users,
    User,
    Trash2,
    Eye,
    EyeOff,
    Target,
    AlertTriangle,
    PlusCircle,
    MoreVertical,
    Download,
    ArrowUp
} from 'lucide-react';
import * as XLSX from 'xlsx';
import NavBar from '../components/NavBar';
import ScoreCard, { getInterpolatedScoreColor } from '../components/ScoreCard';

import { getAnalytics, getStudentProfile, getAllStudents, deleteUser, getAllHods, getGlobalRankings, createHod, getPrismSessions } from '../api/admin';
import type { PrismSessionRecord } from '../api/admin';
import { getConfig } from '../api/client';
import type { Analytics, AnalyticsFilters, StudentListItem, HodListItem, RankedStudent } from '../api/admin';
import type { StudentProfile } from '../api/student';

// AdminCreateHodTab removed, logic merged into Dashboard as modal
import AdminPerformanceTrend from '../components/admin/AdminPerformanceTrend';
import AdminStrategyMatrix from '../components/admin/AdminStrategyMatrix';
import FeedTab from '../components/admin/FeedTab';
import SettingsTab from '../components/SettingsTab';
import IconMorphLoader from '../components/IconMorphLoader';
import UserAvatar from '../components/UserAvatar';

type Tab = 'overview' | 'students' | 'hods' | 'feed' | 'settings' | 'analytics' | 'departments' | 'domains';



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
        // Handle specific action/plan objects
        if (val.priority && val.area && val.action) {
            return (
                <div style={{ marginBottom: 4 }}>
                    <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: val.priority === 'High' ? '#fee2e2' : '#fef3c7', color: val.priority === 'High' ? '#b91c1c' : '#92400e', marginRight: 8, fontWeight: 700 }}>{val.priority}</span>
                    <strong>{val.area}</strong>: {val.action}
                </div>
            );
        }
        // Fallback for other objects
        return JSON.stringify(val);
    }
    return String(val);
};

export default function AdminDashboard() {

    const [tab, setTab] = useState<Tab>('overview');
    const [analytics, setAnalytics] = useState<Analytics | null>(null);
    const [analyticsErr, setAnalyticsErr] = useState('');
    const [analyticsLoading, setAnalyticsLoading] = useState(true);

    // Reset to top whenever a new sidebar tab is selected.
    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        document
            .querySelectorAll<HTMLElement>('.content-area, .adm-main, .adm-page-content')
            .forEach((el) => el.scrollTo({ top: 0, left: 0, behavior: 'auto' }));
    }, [tab]);

    const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
    const [domains, setDomains] = useState<{ id: string; name: string }[]>([]);
    const [globalRankMap, setGlobalRankMap] = useState<Record<string, number>>({});
    const [globalAvatarMap, setGlobalAvatarMap] = useState<Record<string, string>>({});
    const [globalStreakMap, setGlobalStreakMap] = useState<Record<string, number>>({});
    const [globalShowBadgeMap, setGlobalShowBadgeMap] = useState<Record<string, boolean>>({}); // New state for overall scores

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

    // HOD Management State
    const [showAddHod, setShowAddHod] = useState(false);
    const [targetDeptForHod, setTargetDeptForHod] = useState('');
    const [newHodForm, setNewHodForm] = useState({ email: '', temp_password: '', full_name: '' });
    const [isAddingHod, setIsAddingHod] = useState(false);
    const [hodMsg, setHodMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
    const [showNewHodPassword, setShowNewHodPassword] = useState(false);
    const [showExportConfirm, setShowExportConfirm] = useState(false);
    const [showDeptExportConfirm, setShowDeptExportConfirm] = useState(false);
    const [showDomainExportConfirm, setShowDomainExportConfirm] = useState(false);
    const [showDatabaseExportConfirm, setShowDatabaseExportConfirm] = useState(false);
    const [showScrollTop, setShowScrollTop] = useState(false);
    const [studentsViewMode, setStudentsViewMode] = useState<'student' | 'database'>('student');
    const [globalScoreMap, setGlobalScoreMap] = useState<Record<string, string>>({});
    const [, setGlobalDomainMap] = useState<Record<string, string>>({});
    const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

    const [prismSessions, setPrismSessions] = useState<PrismSessionRecord[]>([]);
    const [sessionsLoading, setSessionsLoading] = useState(false);

    const recentSessionsByDomain = useMemo(() => {
        const map: Record<string, PrismSessionRecord> = {};
        [...prismSessions]
            .sort((a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime())
            .forEach(s => {
                if (!map[s.domain]) map[s.domain] = s;
            });
        return Object.values(map);
    }, [prismSessions]);

    // Always reset HOD form when modal is opened
    useEffect(() => {
        if (showAddHod) {
            setNewHodForm({ email: '', temp_password: '', full_name: '' });
            setShowNewHodPassword(false);
            setHodMsg(null);
        }
    }, [showAddHod]);

    // â”€â”€ Load analytics â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

            try {
                const globalData = await getGlobalRankings();
                const rMap: Record<string, number> = {};
                const aMap: Record<string, string> = {};
                const sMap: Record<string, number> = {};
                const bMap: Record<string, boolean> = {};
                const scoreMap: Record<string, string[]> = {};
                const domainMap: Record<string, string> = {};

                const processList = (list: any[], domainId?: string) => {
                    if (!list || !Array.isArray(list)) return;
                    list.forEach(s => {
                        if (!s.user_id) return;
                        if (s.rank !== undefined) {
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

                        if (s.domain_id && !domainMap[s.user_id]) {
                            domainMap[s.user_id] = s.domain_id;
                        }
                    });
                };

                processList(globalData.students || []);
                processList(analyticsData.students || []);

                // Aggregate from all domains' top students to get comprehensive score map
                analyticsData.domain_wise_average_prism?.forEach((d: any) => {
                    processList(d.top_students || [], d.domain_id);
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
                setGlobalDomainMap(domainMap);
            } catch (err) {
                console.error("Failed to fetch global rankings for mapping.", err);
            }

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

    useEffect(() => {
        const filters: AnalyticsFilters = {};
        if (domainFilter) filters.domain = domainFilter;
        if (deptFilter) filters.department = deptFilter;
        if (minScore) filters.min_score = minScore;
        if (searchQuery) filters.search = searchQuery;
        loadAnalytics(Object.keys(filters).length > 0 ? filters : undefined);
    }, [loadAnalytics, domainFilter, deptFilter]);



    // â”€â”€ Student profile (inline in overview) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
    const [hodsLoading, setHodsLoading] = useState(false);
    const [hodsSearch, setHodsSearch] = useState('');
    const [selectedDept, setSelectedDept] = useState<string | null>(null);
    const [deptStudents, setDeptStudents] = useState<RankedStudent[]>([]);
    const [deptStudentsLoading, setDeptStudentsLoading] = useState(false);
    const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
    const [activeHeaderDropdown, setActiveHeaderDropdown] = useState<string | null>(null);

    // Filter and Pagination states
    const [studentsDeptFilter, setStudentsDeptFilter] = useState('');
    const [domainSearch, setDomainSearch] = useState('');
    const [expandedDomains, setExpandedDomains] = useState<Record<string, boolean>>({});

    const [deptSearch, setDeptSearch] = useState('');
    const [expandedDepts, setExpandedDepts] = useState<Record<string, boolean>>({});
    const [activeDropdown, setActiveDropdown] = useState<string | null>(null);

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
            const profile = await getStudentProfile(userId);
            setSelectedProfile(profile);

            // Fetch PRISM session history if it's a student
            if (profile.role === 'STUDENT' && profile.reg_no) {
                setSessionsLoading(true);
                try {
                    const sessions = await getPrismSessions(profile.reg_no, false);
                    setPrismSessions(sessions);
                } catch (err: any) {
                    console.error("Failed to fetch PRISM sessions:", err);
                    setProfileErr(err.response?.data?.message || "Failed to fetch assessment history. Check AWS Lambda logs.");
                } finally {
                    setSessionsLoading(false);
                }
            } else {
                setPrismSessions([]);
            }
        } catch (e: any) {
            setProfileErr(e?.response?.data?.message ?? 'Failed to load profile');
        } finally {
            setProfileLoading(false);
        }
    }, []);

    const loadAllStudents = useCallback(async () => {
        setStudentsLoading(true);
        try {
            const data = await getAllStudents();
            const sortedStudents = [...(data.students || [])].sort((a: any, b: any) =>
                (a.full_name || '').localeCompare(b.full_name || '')
            );
            setAllStudents(sortedStudents);
        } catch (err: any) {
            console.error(err);
        } finally {
            setStudentsLoading(false);
        }
    }, []);

    const loadAllHods = useCallback(async () => {
        setHodsLoading(true);
        try {
            const data = await getAllHods();
            setHodList(data.hods);
        } catch (err: any) {
            console.error(err);
        } finally {
            setHodsLoading(false);
        }
    }, []);

    useEffect(() => {
        if (tab === 'students' && allStudents.length === 0 && !studentsLoading) {
            loadAllStudents();
        }
    }, [allStudents.length, studentsLoading, tab, loadAllStudents]);

    useEffect(() => {
        if (tab === 'hods' && hodList.length === 0 && !hodsLoading) {
            loadAllHods();
        }
    }, [hodList.length, hodsLoading, tab, loadAllHods]);

    async function loadDeptStudents(deptId: string) {
        setDeptStudentsLoading(true);
        setDeptStudents([]);
        try {
            const data = await getAnalytics({ department: deptId, limit: '2000' });
            // The analytics service already filters by department on the backend
            setDeptStudents(data.students || []);
        } catch (e) {
            console.error("Failed to load department students:", e);
        } finally {
            setDeptStudentsLoading(false);
        }
    }



    // â”€â”€ Config Management: Departments â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

    // â”€â”€ Config Management: Domains â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

    // â”€â”€ Create HOD â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const handleAddHod = async (e: React.FormEvent) => {
        e.preventDefault();
        setHodMsg(null);
        if (!newHodForm.email.trim() || !newHodForm.temp_password.trim() || !newHodForm.full_name.trim()) {
            setHodMsg({ type: 'err', msg: 'Please fill all fields' });
            return;
        }
        setIsAddingHod(true);
        try {
            const res = await createHod({
                email: newHodForm.email.trim(),
                temp_password: newHodForm.temp_password.trim(),
                full_name: newHodForm.full_name.trim(),
                department_id: targetDeptForHod
            });
            setHodMsg({ type: 'ok', msg: `HOD ${res.full_name} created successfully` });
            setNewHodForm({ email: '', temp_password: '', full_name: '' });
            loadAllHods(); // Refresh HOD list
            setTimeout(() => { setShowAddHod(false); setHodMsg(null); }, 1500);
        } catch (err: any) {
            setHodMsg({ type: 'err', msg: err.response?.data?.message || err.message || 'Failed to create HOD' });
        } finally {
            setIsAddingHod(false);
        }
    };


    // â”€â”€ User Management (Delete HOD/Student) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
                if (tab === 'hods') loadAllHods();
                if (tab === 'overview') {
                    if (selectedDept) loadAllHods();
                    loadAnalytics();
                }
            }, 1000);
        } catch (err: any) {
            setDeleteMsg({ type: 'err', msg: err?.response?.data?.message || err.message });
        } finally {
            setDeleting(false);
        }
    }, [selectedProfile, tab, loadAllStudents, loadAllHods, loadAnalytics, selectedDept]);

    const displayedRankingStr = useMemo(() => {
        if (!analytics?.students) return [];
        return bubbleSortSearch(analytics.students, searchQuery);
    }, [analytics?.students, searchQuery]);

    const handleExportExcel = () => {
        if (!displayedRankingStr || displayedRankingStr.length === 0) return;
        setShowExportConfirm(true);
    };

    const performExport = () => {
        if (!displayedRankingStr || displayedRankingStr.length === 0) return;

        // Prepare data for Excel
        const exportData = displayedRankingStr.map(student => ({
            'Rank': student.rank,
            'Name': student.full_name,
            'Reg No': student.reg_no,
            'Department': student.department_id,
            'Domain': student.domain_id,
            'PRISM Score': student.prism_score.toFixed(1)
        }));

        // Create workbook and worksheet
        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'PRISM Rankings');

        // Generate filename with current date
        const dateStr = new Date().toISOString().split('T')[0];
        const fileName = `PRISM_Rankings_Export_${dateStr}.xlsx`;

        // Save file
        XLSX.writeFile(wb, fileName);
        setShowExportConfirm(false);
    };

    const handleDeptExportExcel = () => {
        if (!selectedDept || deptStudents.length === 0) return;
        setShowDeptExportConfirm(true);
    };

    const performDeptExport = () => {
        if (!selectedDept) return;
        const studentsInDept = bubbleSortSearch(deptStudents, deptSearch);
        if (studentsInDept.length === 0) return;

        const exportData = studentsInDept.map((student, idx) => ({
            'Rank': idx + 1,
            'Name': student.full_name,
            'Reg No': student.reg_no,
            'Domain': student.domain_id,
            'PRISM Score': student.prism_score.toFixed(1)
        }));

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, `${selectedDept} Students`);

        const fileName = `PRISM_${selectedDept}_Students_${new Date().toISOString().split('T')[0]}.xlsx`;
        XLSX.writeFile(wb, fileName);
        setShowDeptExportConfirm(false);
    };

    const handleDomainExportExcel = () => {
        if (!selectedDomain) return;
        setShowDomainExportConfirm(true);
    };

    const performDomainExport = () => {
        if (!selectedDomain) return;
        const avgStat = analytics?.domain_wise_average_prism?.find(d => d.domain_id === selectedDomain);
        const rawStudentsInDomain = avgStat?.top_students || [];
        const studentsInDomain = bubbleSortSearch(rawStudentsInDomain as any, domainSearch);
        if (studentsInDomain.length === 0) return;

        const exportData = studentsInDomain.map((student: any, idx: number) => ({
            'Rank': idx + 1,
            'Name': student.full_name,
            'Reg No': student.reg_no,
            'Department': student.department_id,
            'PRISM Score': student.prism_score.toFixed(1)
        }));

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, `${selectedDomain} Students`);

        const fileName = `PRISM_${selectedDomain}_Students_${new Date().toISOString().split('T')[0]}.xlsx`;
        XLSX.writeFile(wb, fileName);
        setShowDomainExportConfirm(false);
    };

    const handleDatabaseExportExcel = () => {
        if (allStudents.length === 0) return;
        setShowDatabaseExportConfirm(true);
    };

    const performDatabaseExport = () => {
        // 1. Filter by Department first (hard filter)
        const deptFiltered = studentsDeptFilter
            ? allStudents.filter(s => s.department_id === studentsDeptFilter)
            : allStudents;

        // 2. Filter by search query and enforce alphabetical sort
        const filtered = (studentsSearch.trim()
            ? deptFiltered.filter(s =>
                (s.full_name || '').toLowerCase().includes(studentsSearch.toLowerCase()) ||
                (s.reg_no || '').toLowerCase().includes(studentsSearch.toLowerCase()) ||
                (s.email || '').toLowerCase().includes(studentsSearch.toLowerCase())
            )
            : deptFiltered).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
        if (filtered.length === 0) return;

        // Prepare data for Excel with all 30+ columns
        const exportData = filtered.map((s, idx) => {
            const pScores = globalScoreMap[s.user_id] || '---';
            return {
                'S.No': idx + 1,
                'Full Name': s.full_name,
                'Registration No': s.reg_no,
                'Email Address': s.email,
                'Phone Number': s.phone || '---',
                'Date of Birth': s.date_of_birth || '---',
                'Gender': s.gender || '---',
                'Blood Group': s.blood_group || '---',
                'Address': s.address || '---',
                'City': s.city || '---',
                'State': s.state || '---',
                'Pincode': s.pincode || '---',
                'Father Name': s.father_name || '---',
                'Mother Name': s.mother_name || '---',
                'Parent Phone': s.parent_phone || '---',
                'Department': s.department_id,
                'Year': s.year_of_study || '---',
                'Semester': s.semester || '---',
                'Current CGPA': s.current_cgpa || '---',
                'PRISM Score': pScores, // Ensure it's explicitly included
                '10th %': s.tenth_percentage || '---',
                '12th %': s.twelfth_percentage || '---',
                'Diploma %': s.diploma_percentage || '---',
                'Backlogs': s.backlogs ?? '0',
                'Skills': s.skills || '---',
                'LinkedIn': s.linkedin_url || '---',
                'GitHub': s.github_url || '---',
                'Portfolio': s.portfolio_url || '---',
                'Bio': s.bio || '---',
                'Placement Status': s.placement_status || 'Unplaced',
                'Willing for Placement': s.placement_willing ? 'YES' : 'NO',
                'Created At': s.created_at?.split('T')[0] ?? '---'
            };
        });

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Database View');

        const fileName = `PRISM_Database_Export_${new Date().toISOString().split('T')[0]}.xlsx`;
        XLSX.writeFile(wb, fileName);
        setShowDatabaseExportConfirm(false);
    };

    return (
        <div className="app-shell">
            <main className="adm-main">
                <div className="dashboard-main" onClick={() => { setActiveDropdown(null); setActiveHeaderDropdown(null); }}>
                    <NavBar
                        activeTab={tab}
                        onTabChange={(t) => {
                            if (['analytics', 'departments', 'domains'].includes(t)) {
                                setTab('overview');
                                // Delay slightly to ensure "Overview" tab is rendered if we were on another tab
                                setTimeout(() => {
                                    const id = t === 'analytics' ? 'analytics-section' : t === 'departments' ? 'departments-section' : 'domains-section';
                                    const el = document.getElementById(id);
                                    if (el) {
                                        const offset = 80;
                                        const bodyRect = document.body.getBoundingClientRect().top;
                                        const elementRect = el.getBoundingClientRect().top;
                                        const elementPosition = elementRect - bodyRect;
                                        const offsetPosition = elementPosition - offset;

                                        window.scrollTo({
                                            top: offsetPosition,
                                            behavior: 'smooth'
                                        });
                                    }
                                }, 100);
                                return;
                            }
                            setTab(t as Tab);
                            if (t === 'students' && allStudents.length === 0) loadAllStudents();
                            if (t === 'hods' && hodList.length === 0) loadAllHods();
                        }}
                        pageTitle="Administrator"
                    />
                    {/* Hero section removed as per user request */}

                    {/* KPI strip */}
                    {tab === 'overview' && analytics && (
                        <div className="kpi-grid">
                            <div className="kpi-card-premium">
                                <div className="kpi-icon-box" style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#2563eb' }}>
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
                            <div className="kpi-card-premium" style={{ cursor: 'pointer' }} onClick={() => deptRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                                <div className="kpi-icon-box" style={{ background: 'rgba(225, 29, 72, 0.1)', color: '#e11d48' }}>
                                    <Building size={28} />
                                </div>
                                <div className="kpi-content">
                                    <span className="kpi-value">{analytics.available_departments?.length ?? analytics.department_wise_average_prism.length}</span>
                                    <span className="kpi-label">Departments</span>
                                </div>
                            </div>
                            <div className="kpi-card-premium" style={{ cursor: 'pointer' }} onClick={() => domainRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                                <div className="kpi-icon-box" style={{ background: 'rgba(139, 92, 246, 0.1)', color: 'var(--color-primary)' }}>
                                    <Target size={28} />
                                </div>
                                <div className="kpi-content">
                                    <span className="kpi-value">{analytics.available_domains.length}</span>
                                    <span className="kpi-label">Domains</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* â•â•â•â•â•â•â• SETTINGS TAB â•â•â•â•â•â•â• */}
                    {tab === 'settings' && <SettingsTab />}

                    {/* â•â•â•â•â•â•â• OVERVIEW TAB â•â•â•â•â•â•â• */}
                    {tab === 'overview' && (
                        <div className="adm-panel">
                            {analyticsErr && (
                                <div className="status-banner status-err" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                    <span>{analyticsErr}</span>
                                    <button onClick={() => setAnalyticsErr('')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
                                </div>
                            )}

                            {/* Global Leaders Podium - MOVED TO TOP */}
                            {globalTop3.length > 0 && (
                                <div className="ranking-podium-container" style={{ marginBottom: 64 }}>
                                    <h2 className="podium-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px' }}>
                                        <Trophy size={32} color="var(--color-primary)" /> Global Performance Leaders
                                    </h2>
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
                                                    <div className="podium-name text-truncate">{globalTop3[1].full_name}</div>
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
                                                    <div className="podium-name text-truncate" style={{ fontSize: 18 }}>{globalTop3[0].full_name}</div>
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
                                                    <div className="podium-name text-truncate">{globalTop3[2].full_name}</div>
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
                                    <input className="input" type="text" placeholder="Search by name or reg no"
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
                                    {analyticsLoading ? <IconMorphLoader size="sm" inline /> : <><Search size={14} style={{ marginRight: 6 }} /> Apply</>}
                                </button>
                                {(domainFilter || deptFilter || minScore || searchQuery) && (
                                    <button className="btn-outline btn-sm" style={{ height: 38 }} onClick={() => {
                                        setDomainFilter(''); setDeptFilter(''); setMinScore(''); setSearchQuery('');
                                        loadAnalytics();
                                    }}><X size={14} style={{ marginRight: 6 }} /> Reset</button>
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
                                        <h2><ClipboardList size={22} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> Students Ranking ({analytics.students.length} results)</h2>
                                        <div style={{ display: 'flex', gap: 8 }}>
                                            <button
                                                className="btn-outline btn-sm"
                                                onClick={handleExportExcel}
                                                disabled={displayedRankingStr.length === 0}
                                                title="Export to Excel"
                                            >
                                                <Download size={14} style={{ marginRight: 6 }} /> Export
                                            </button>
                                            <button className="btn-outline btn-sm" onClick={() => {
                                                const filters: AnalyticsFilters = {};
                                                if (domainFilter) filters.domain = domainFilter;
                                                if (deptFilter) filters.department = deptFilter;
                                                if (minScore) filters.min_score = minScore;
                                                if (searchQuery) filters.search = searchQuery;
                                                loadAnalytics(Object.keys(filters).length > 0 ? filters : undefined);
                                            }} disabled={analyticsLoading}>
                                                {analyticsLoading ? <IconMorphLoader size="sm" inline /> : <><RotateCw size={14} style={{ marginRight: 6 }} /> Refresh</>}
                                            </button>
                                        </div>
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
                                                        <th>Domain</th>
                                                        <th style={{ textAlign: 'right' }}>PRISM Index</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {displayedRankingStr.length === 0 ? (
                                                        <tr><td colSpan={6} className="table-empty">No students found with current filters.</td></tr>
                                                    ) : displayedRankingStr.map((s) => (
                                                        <tr key={`${s.user_id}-${s.domain_id}`} onClick={() => viewStudentProfile(s.user_id)} style={{ cursor: 'pointer' }}>
                                                            <td>
                                                                <div className="rank-badge">{s.rank}</div>
                                                            </td>
                                                            <td>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                                                    <UserAvatar
                                                                        name={s.full_name}
                                                                        avatarUrl={s.avatar_url}
                                                                        rank={globalRankMap[s.user_id] || s.rank}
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
                                                                <span style={{
                                                                    fontSize: '16px',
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

                                    {/* Analytics deep-dives - MOVED TO BOTTOM */}
                                    <div id="analytics-section" className="adm-section-header" style={{ marginTop: 20, scrollMarginTop: 80 }}>
                                        <h2><LineChart size={22} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> Analytics & Strategy</h2>
                                    </div>
                                    <AdminPerformanceTrend
                                        currentAverage={analytics.overall_average_prism}
                                        students={analytics.students}
                                        availableDepartments={analytics.available_departments}
                                        availableDomains={analytics.available_domains}
                                    />
                                    <AdminStrategyMatrix
                                        departments={departments}
                                        domains={analytics.available_domains}
                                        deptDomainAverages={analytics.dept_domain_averages}
                                    />

                                    {/* Dept + HOD management */}
                                    <div id="departments-section" ref={deptRef} style={{ scrollMarginTop: 80 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 12 }}>
                                            <div>
                                                <h2 className="adm-section-h2" style={{ margin: 0 }}><Building size={24} style={{ verticalAlign: 'text-bottom', marginRight: 10, color: 'var(--color-primary)' }} /> Departments</h2>
                                                <p className="section-desc" style={{ margin: '4px 0 0 0' }}>Click a department to view its HODs.</p>
                                            </div>
                                            <div style={{ position: 'relative' }}>
                                                <button
                                                    className="btn-outline btn-sm"
                                                    style={{ padding: '6px' }}
                                                    onClick={(e) => { e.stopPropagation(); setActiveHeaderDropdown(activeHeaderDropdown === 'dept' ? null : 'dept'); }}
                                                >
                                                    <MoreVertical size={20} />
                                                </button>
                                                {activeHeaderDropdown === 'dept' && (
                                                    <div style={{ position: 'absolute', top: 36, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10 }}>
                                                        <button
                                                            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', width: 'max-content', fontSize: 13, fontWeight: 600 }}
                                                            onClick={() => { setActiveHeaderDropdown(null); setShowAddDept(true); }}
                                                        >
                                                            <Plus size={14} /> Add Department
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="dept-grid">
                                            {(analytics.available_departments ?? []).map(deptId => {
                                                const avg = analytics.department_wise_average_prism.find(d => d.department_id === deptId);
                                                const fullDept = departments.find(d => d.id === deptId);
                                                return (
                                                    <div className="dept-card" key={deptId}
                                                        style={{ cursor: 'pointer', border: selectedDept === deptId ? '2px solid var(--color-primary)' : undefined, position: 'relative' }}
                                                        onClick={() => {
                                                            const next = selectedDept === deptId ? null : deptId;
                                                            setSelectedDept(next);
                                                            if (next) {
                                                                loadAllHods();
                                                                loadDeptStudents(next);
                                                            }
                                                        }}
                                                    >
                                                        <div style={{ position: 'absolute', top: 12, right: 12 }}>
                                                            <button
                                                                className="btn-outline btn-sm"
                                                                style={{ padding: '2px 4px', fontSize: 11, border: 'none', background: 'transparent', color: '#64748b' }}
                                                                onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown === `dept-${deptId}` ? null : `dept-${deptId}`); }}
                                                            >
                                                                <MoreVertical size={16} />
                                                            </button>
                                                            {activeDropdown === `dept-${deptId}` && (
                                                                <div style={{ position: 'absolute', top: 28, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10 }}>
                                                                    <button
                                                                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', width: 'max-content', fontSize: 13, fontWeight: 500 }}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setActiveDropdown(null);
                                                                            setTargetDeptForHod(deptId);
                                                                            setNewHodForm({ email: '', temp_password: '', full_name: '' });
                                                                            setShowNewHodPassword(false);
                                                                            setShowAddHod(true);
                                                                        }}
                                                                    >
                                                                        <PlusCircle size={14} /> Add HOD
                                                                    </button>
                                                                    <button
                                                                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', background: 'transparent', border: 'none', cursor: 'pointer', color: '#dc2626', width: 'max-content', fontSize: 13, fontWeight: 500 }}
                                                                        onClick={(e) => { e.stopPropagation(); setActiveDropdown(null); setDeptToDelete(deptId); setDeptDeleteConfirm(''); }}
                                                                    >
                                                                        <Trash2 size={14} /> Delete
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                                                            <Building size={20} style={{ color: 'var(--color-primary)' }} />
                                                            <span className="dept-name" title={fullDept?.name} style={{ margin: 0 }}>{deptId}</span>
                                                        </div>
                                                        {avg ? (
                                                            <>
                                                                <ScoreCard score={avg.average_prism} label="Avg PRISM" size="sm" />
                                                                <span className="dept-count">{avg.total_entries} entries</span>
                                                            </>
                                                        ) : (
                                                            <span style={{ fontSize: 12, color: '#94a3b8' }}>No assessments yet</span>
                                                        )}
                                                        <span style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}><Users size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} /> View Students</span>
                                                    </div>
                                                );
                                            })}
                                        </div>


                                        {/* Delete Department Confirmation */}
                                        {deptToDelete && (
                                            <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 20 }}>
                                                <div className="card" style={{ width: 450, padding: 24 }}>
                                                    <h2 style={{ marginTop: 0, color: '#dc2626' }}><AlertTriangle size={24} style={{ verticalAlign: 'text-bottom', marginRight: 8 }} /> Delete Department ({deptToDelete})</h2>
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
                                                            <button onClick={() => setDeptMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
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
                                                    <LineChart size={18} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> {selectedDept} Performance Across Domains
                                                </h3>
                                                <div style={{ height: 260, width: '100%' }}>
                                                    <ResponsiveContainer width="100%" height="100%">
                                                        <BarChart data={analytics.dept_domain_averages[selectedDept]} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                            <defs>
                                                                {analytics.dept_domain_averages[selectedDept].map((entry, index) => {
                                                                    const colorStyle = getInterpolatedScoreColor(entry.average_prism);
                                                                    return (
                                                                        <linearGradient key={`grad-${index}`} id={`colorDeptDomain-${index}`} x1="0" y1="1" x2="0" y2="0">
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
                                                                {analytics.dept_domain_averages[selectedDept].map((_, index) => (
                                                                    <Cell key={`cell-${index}`} fill={`url(#colorDeptDomain-${index})`} />
                                                                ))}
                                                                <LabelList dataKey="average_prism" position="top" fill="var(--color-text)" fontSize={12} fontWeight={700} formatter={(v: any) => Number(v).toFixed(0)} />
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
                                                    <h3 style={{ margin: 0, fontSize: 16 }}><Users size={18} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> HODs --- {selectedDept}</h3>
                                                    <button className="btn-outline btn-sm" onClick={() => setSelectedDept(null)}>X Close</button>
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
                                                                        <tr key={h.user_id} onClick={() => viewStudentProfile(h.user_id)} style={{ cursor: 'pointer' }}>
                                                                            <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                    <UserAvatar name={h.full_name} size="sm" />
                                                                                    {h.full_name}
                                                                                </div>
                                                                            </td>
                                                                            <td style={{ fontSize: 13, color: '#64748b' }}>{h.email}</td>
                                                                            <td style={{ fontSize: 12, color: '#94a3b8' }}>{h.created_at?.split('T')[0] ?? '---'}</td>
                                                                            <td>
                                                                                <div style={{ display: 'flex', gap: 6, position: 'relative' }}>
                                                                                    <button
                                                                                        className="btn-outline btn-sm"
                                                                                        style={{ border: 'none', background: 'transparent', color: '#64748b', padding: '4px' }}
                                                                                        onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown === `hod-${h.user_id}` ? null : `hod-${h.user_id}`); }}
                                                                                        title="Options for HOD"
                                                                                    >
                                                                                        <MoreVertical size={16} />
                                                                                    </button>
                                                                                    {activeDropdown === `hod-${h.user_id}` && (
                                                                                        <div style={{ position: 'absolute', top: 28, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10 }}>
                                                                                            <button
                                                                                                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', background: 'transparent', border: 'none', cursor: 'pointer', color: '#dc2626', width: 'max-content', fontSize: 13, fontWeight: 500 }}
                                                                                                onClick={(e) => { e.stopPropagation(); setActiveDropdown(null); viewStudentProfile(h.user_id).then(() => setConfirmingDeleteUser(true)); }}
                                                                                            >
                                                                                                <Trash2 size={14} /> Delete
                                                                                            </button>
                                                                                        </div>
                                                                                    )}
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
                                        {/* Students list for selected department */}
                                        {selectedDept && (
                                            <div style={{ marginTop: 20, background: '#f8fafc', padding: '16px 20px', borderRadius: 12, border: '1px solid #e2e8f0' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                                                    <div>
                                                        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0f172a', marginBottom: 6 }}>
                                                            Students in {selectedDept}
                                                        </h3>
                                                        <input
                                                            className="input"
                                                            type="text"
                                                            placeholder="Search name or reg no..."
                                                            value={deptSearch}
                                                            onChange={e => setDeptSearch(e.target.value)}
                                                            style={{ minWidth: 250, padding: '6px 10px', fontSize: 13 }}
                                                        />
                                                    </div>
                                                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                                        <button
                                                            className="btn-outline btn-sm"
                                                            onClick={handleDeptExportExcel}
                                                            title="Export to Excel"
                                                        >
                                                            <Download size={14} style={{ marginRight: 6 }} /> Export
                                                        </button>
                                                        <button className="btn-outline btn-sm" onClick={() => { setSelectedDept(null); setDeptSearch(''); }}>X Close</button>
                                                    </div>
                                                </div>
                                                <div className="table-wrapper" style={{ maxHeight: 300, overflowY: 'auto' }}>
                                                    <table className="adm-table" style={{ borderCollapse: 'collapse', width: '100%' }}>
                                                        <thead>
                                                            <tr><th>#</th><th>Name</th><th>Reg No</th><th>Domain</th><th>Score</th></tr>
                                                        </thead>
                                                        <tbody>
                                                            {deptStudentsLoading ? (
                                                                <tr><td colSpan={5} className="table-loading">Loading students...</td></tr>
                                                            ) : (() => {
                                                                const studentsInDept = bubbleSortSearch(deptStudents, deptSearch);
                                                                if (studentsInDept.length === 0) return <tr><td colSpan={5} className="table-empty">No students found with scores in this department.</td></tr>;

                                                                const isExpanded = expandedDepts[selectedDept] || false;
                                                                const displayedStudents = isExpanded ? studentsInDept : studentsInDept.slice(0, 5);

                                                                return (
                                                                    <>
                                                                        {(displayedStudents as any[]).map((s, idx) => {
                                                                            return (
                                                                                <tr
                                                                                    key={s.user_id}
                                                                                    onClick={() => viewStudentProfile(s.user_id)}
                                                                                    style={{ cursor: 'pointer', transition: 'background 0.2s', borderBottom: '1px solid #e2e8f0' }}
                                                                                    onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                                                                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                                                >
                                                                                    <td className="rank-col">{idx + 1}</td>
                                                                                    <td style={{ fontWeight: 500, padding: '12px 16px' }}>
                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                            <UserAvatar name={s.full_name} avatarUrl={s.avatar_url || globalAvatarMap[s.user_id]} rank={globalRankMap[s.user_id]} streak={s.streak_count ?? globalStreakMap[s.user_id]} showGameBadge={(s.show_game_badge ?? globalShowBadgeMap[s.user_id]) !== false} size="sm" />
                                                                                            {s.full_name}
                                                                                        </div>
                                                                                    </td>
                                                                                    <td className="mono" style={{ padding: '12px 16px' }}>{s.reg_no}</td>
                                                                                    <td className="mono" style={{ padding: '12px 16px' }}>
                                                                                        <span className="podium-dept" style={{ fontSize: 11 }}>{s.domain_id}</span>
                                                                                    </td>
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

                                                                        {studentsInDept.length > 5 && (
                                                                            <tr>
                                                                                <td colSpan={5} style={{ textAlign: 'center', padding: '12px', borderTop: 'none' }}>
                                                                                    <button
                                                                                        className="btn-outline btn-sm"
                                                                                        onClick={() => setExpandedDepts(prev => ({ ...prev, [selectedDept]: !isExpanded }))}
                                                                                        style={{ fontSize: 13, padding: '6px 16px', borderRadius: 20 }}
                                                                                    >
                                                                                        {isExpanded ? `Show Less` : `Show All (${studentsInDept.length})`}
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
                                    </div> {/* Close deptRef div */}

                                    {/* Global Department Performance Comparison Chart - Moved to bottom of Depts */}
                                    <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                                        <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16 }}>
                                            <LineChart size={18} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> Department Performance Comparison
                                        </h3>
                                        <div style={{ height: 260, width: '100%' }}>
                                            <ResponsiveContainer width="100%" height="100%">
                                                <BarChart data={analytics.department_wise_average_prism} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                    <defs>
                                                        {analytics.department_wise_average_prism.map((entry, index) => {
                                                            const colorStyle = getInterpolatedScoreColor(entry.average_prism);
                                                            return (
                                                                <linearGradient key={`grad-${index}`} id={`colorDept-${index}`} x1="0" y1="1" x2="0" y2="0">
                                                                    <stop offset="0%" stopColor={colorStyle.start} />
                                                                    <stop offset="100%" stopColor={colorStyle.end} />
                                                                </linearGradient>
                                                            );
                                                        })}
                                                    </defs>
                                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                    <XAxis dataKey="department_id" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                    <YAxis domain={[0, 1000]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} hide />
                                                    <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                    <Bar dataKey="average_prism" name="Avg PRISM" radius={[12, 12, 12, 12]}>
                                                        {analytics.department_wise_average_prism.map((_, index) => (
                                                            <Cell key={`cell-${index}`} fill={`url(#colorDept-${index})`} />
                                                        ))}
                                                        <LabelList dataKey="average_prism" position="top" fill="var(--color-text)" fontSize={12} fontWeight={700} formatter={(v: any) => Number(v).toFixed(0)} />
                                                    </Bar>
                                                </BarChart>
                                            </ResponsiveContainer>
                                        </div>
                                    </div>

                                    {/* â”€â”€ Domains List â”€â”€ */}
                                    <div id="domains-section" ref={domainRef} style={{ scrollMarginTop: 80 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 12 }}>
                                            <div>
                                                <h2 className="adm-section-h2" style={{ margin: 0 }}><Target size={24} style={{ verticalAlign: 'text-bottom', marginRight: 10, color: 'var(--color-primary)' }} /> Domains</h2>
                                                <p className="section-desc" style={{ margin: '4px 0 0 0' }}>Click a domain to view its top students.</p>
                                            </div>
                                            <div style={{ position: 'relative' }}>
                                                <button
                                                    className="btn-outline btn-sm"
                                                    style={{ padding: '6px' }}
                                                    onClick={(e) => { e.stopPropagation(); setActiveHeaderDropdown(activeHeaderDropdown === 'domain' ? null : 'domain'); }}
                                                >
                                                    <MoreVertical size={20} />
                                                </button>
                                                {activeHeaderDropdown === 'domain' && (
                                                    <div style={{ position: 'absolute', top: 36, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10 }}>
                                                        <button
                                                            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', width: 'max-content', fontSize: 13, fontWeight: 600 }}
                                                            onClick={() => { setActiveHeaderDropdown(null); setShowAddDomain(true); }}
                                                        >
                                                            <Plus size={14} /> Add Domain
                                                        </button>
                                                    </div>
                                                )}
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
                                                        <div style={{ position: 'absolute', top: 12, right: 12 }}>
                                                            <button
                                                                className="btn-outline btn-sm"
                                                                style={{ padding: '2px 4px', fontSize: 11, border: 'none', background: 'transparent', color: '#64748b' }}
                                                                onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown === `domain-${domainId}` ? null : `domain-${domainId}`); }}
                                                            >
                                                                <MoreVertical size={16} />
                                                            </button>
                                                            {activeDropdown === `domain-${domainId}` && (
                                                                <div style={{ position: 'absolute', top: 28, right: 0, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10 }}>
                                                                    <button
                                                                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', background: 'transparent', border: 'none', cursor: 'pointer', color: '#dc2626', width: 'max-content', fontSize: 13, fontWeight: 500 }}
                                                                        onClick={(e) => { e.stopPropagation(); setActiveDropdown(null); setDomainToDelete(domainId); setDomainDeleteConfirm(''); }}
                                                                    >
                                                                        <Trash2 size={14} /> Delete
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                                                            <Target size={20} style={{ color: 'var(--color-primary)' }} />
                                                            <span className="dept-name" title={fullDomain?.name} style={{ margin: 0 }}>{domainId}</span>
                                                        </div>
                                                        {avg ? (
                                                            <>
                                                                <ScoreCard score={avg.average_prism} label="Avg PRISM" size="sm" />
                                                                <span className="dept-count">{avg.total_entries} entries</span>
                                                            </>
                                                        ) : (
                                                            <span style={{ fontSize: 12, color: '#94a3b8' }}>No assessments yet</span>
                                                        )}
                                                        <span style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}><Users size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} /> View Students</span>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Delete Domain Confirmation */}
                                        {domainToDelete && (
                                            <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 20 }}>
                                                <div className="card" style={{ width: 450, padding: 24 }}>
                                                    <h2 style={{ marginTop: 0, color: '#dc2626' }}><AlertTriangle size={24} style={{ verticalAlign: 'text-bottom', marginRight: 8 }} /> Delete Domain ({domainToDelete})</h2>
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
                                                            <button onClick={() => setDomainMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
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
                                                    <LineChart size={18} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> Department Comparison for {selectedDomain} Domain
                                                </h3>
                                                <div style={{ height: 260, width: '100%' }}>
                                                    <ResponsiveContainer width="100%" height="100%">
                                                        <BarChart data={analytics.domain_dept_averages[selectedDomain]} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                                                            <defs>
                                                                {analytics.domain_dept_averages[selectedDomain].map((entry, index) => {
                                                                    const colorStyle = getInterpolatedScoreColor(entry.average_prism);
                                                                    return (
                                                                        <linearGradient key={`grad-${index}`} id={`colorDomainDept-${index}`} x1="0" y1="1" x2="0" y2="0">
                                                                            <stop offset="0%" stopColor={colorStyle.start} />
                                                                            <stop offset="100%" stopColor={colorStyle.end} />
                                                                        </linearGradient>
                                                                    );
                                                                })}
                                                            </defs>
                                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                            <XAxis dataKey="department_id" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                                                            <YAxis domain={[0, 1000]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} hide />
                                                            <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                                                            <Bar dataKey="average_prism" name="Avg PRISM" radius={[12, 12, 12, 12]}>
                                                                {analytics.domain_dept_averages[selectedDomain].map((_, index) => (
                                                                    <Cell key={`cell-${index}`} fill={`url(#colorDomainDept-${index})`} />
                                                                ))}
                                                                <LabelList dataKey="average_prism" position="top" fill="var(--color-text)" fontSize={12} fontWeight={700} formatter={(v: any) => Number(v).toFixed(0)} />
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
                                                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                                        <button
                                                            className="btn-outline btn-sm"
                                                            onClick={handleDomainExportExcel}
                                                            title="Export to Excel"
                                                        >
                                                            <Download size={14} style={{ marginRight: 6 }} /> Export
                                                        </button>
                                                        <button className="btn-outline btn-sm" onClick={() => { setSelectedDomain(null); setDomainSearch(''); }}>X Close</button>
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
                                                                if (rawStudentsInDomain.length === 0) return <tr><td colSpan={4} className="table-empty">No students found with scores in this domain.</td></tr>;

                                                                // Bubble sort based on domain search
                                                                const studentsInDomain = bubbleSortSearch(rawStudentsInDomain as any, domainSearch);

                                                                const isExpanded = expandedDomains[selectedDomain] || false;
                                                                const displayedStudents = isExpanded ? studentsInDomain : studentsInDomain.slice(0, 5);

                                                                return (
                                                                    <>
                                                                        {(displayedStudents as any[]).map((s, idx) => {
                                                                            return (
                                                                                <tr
                                                                                    key={s.user_id}
                                                                                    onClick={() => viewStudentProfile(s.user_id)}
                                                                                    style={{ cursor: 'pointer', transition: 'background 0.2s', borderBottom: '1px solid #e2e8f0' }}
                                                                                    onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                                                                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                                                                >
                                                                                    <td className="rank-col">{idx + 1}</td>
                                                                                    <td style={{ fontWeight: 500, padding: '12px 16px' }}>
                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                                            <UserAvatar name={s.full_name} avatarUrl={s.avatar_url || globalAvatarMap[s.user_id]} rank={globalRankMap[s.user_id]} streak={s.streak_count ?? globalStreakMap[s.user_id]} showGameBadge={(s.show_game_badge ?? globalShowBadgeMap[s.user_id]) !== false} size="sm" />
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
                                        {/* Global Domain Performance Comparison Chart - Moved to bottom of Domains */}
                                        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                                            <h3 style={{ margin: 0, fontSize: 16, color: '#1e293b', marginBottom: 16 }}>
                                                <LineChart size={18} style={{ verticalAlign: 'text-bottom', marginRight: 8, color: 'var(--color-primary)' }} /> Domain Performance Comparison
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
                                                            <LabelList dataKey="average_prism" position="top" fill="var(--color-text)" fontSize={12} fontWeight={700} formatter={(v: any) => Number(v).toFixed(0)} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            </div>
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                    {/* â•â•â•â•â•â•â• CREATE HOD TAB REMOVED â•â•â•â•â•â•â• */}

                    {/* â•â•â•â•â•â•â• FEED / ANNOUNCEMENTS TAB â•â•â•â•â•â•â• */}
                    {tab === 'feed' && <FeedTab userRole="admin" />}

                    {/* â•â•â•â•â•â•â• STUDENTS TAB â•â•â•â•â•â•â• */}
                    {tab === 'students' && (
                        <div className="adm-panel">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                <h2 className="adm-section-h2" style={{ margin: 0 }}><Users size={24} style={{ verticalAlign: 'text-bottom', marginRight: 10, color: 'var(--color-primary)' }} /> Student Directory</h2>
                            </div>
                            <p className="section-desc" style={{ marginBottom: 20 }}>
                                View and manage all registered students in the system.
                            </p>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 16 }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minWidth: 320 }}>
                                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                                        <input className="input" style={{ maxWidth: 320, flex: 1 }} placeholder="Search by name, reg no, or email" value={studentsSearch} onChange={e => setStudentsSearch(e.target.value)} />
                                        <select className="input" style={{ width: 'auto' }} value={studentsDeptFilter} onChange={e => setStudentsDeptFilter(e.target.value)}>
                                            <option value="">All Departments</option>
                                            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                                        </select>
                                        <button className="btn-outline btn-sm" onClick={loadAllStudents} disabled={studentsLoading}>
                                            {studentsLoading ? <IconMorphLoader size="sm" inline /> : <><RotateCw size={14} style={{ marginRight: 6 }} /> Refresh</>}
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

                            {studentsLoading && allStudents.length === 0 ? (
                                <div style={{ padding: '40px 0' }}>
                                    <IconMorphLoader text="Fetching student records..." />
                                </div>
                            ) : (
                                <div className="card table-card adm-table-wrap" style={{ overflowX: 'auto' }}>
                                    <table className="ranking-table" style={{ minWidth: studentsViewMode === 'database' ? '3200px' : 'auto' }}>
                                        <thead>
                                            {studentsViewMode === 'student' ? (
                                                <tr><th>Name</th><th>Reg No</th><th>Email</th><th>Dept</th><th>Created</th></tr>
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
                                                const deptFiltered = studentsDeptFilter ? allStudents.filter(s => s.department_id === studentsDeptFilter) : allStudents;
                                                const filtered = (studentsSearch.trim()
                                                    ? deptFiltered.filter(s =>
                                                        (s.full_name || '').toLowerCase().includes(studentsSearch.toLowerCase()) ||
                                                        (s.reg_no || '').toLowerCase().includes(studentsSearch.toLowerCase()) ||
                                                        (s.email || '').toLowerCase().includes(studentsSearch.toLowerCase())
                                                    )
                                                    : deptFiltered).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
                                                if (filtered.length === 0) return <tr><td colSpan={studentsViewMode === 'student' ? 5 : 31} className="table-empty">No students found.</td></tr>;
                                                return filtered.map((s) => {
                                                    const pScores = globalScoreMap[s.user_id] || '---';
                                                    const gRank = globalRankMap[s.user_id];
                                                    const gAvatar = s.avatar_url || globalAvatarMap[s.user_id];
                                                    const gStreak = s.streak_count ?? globalStreakMap[s.user_id];
                                                    const gBadge = s.show_game_badge ?? globalShowBadgeMap[s.user_id];
                                                    if (studentsViewMode === 'student') {
                                                        return (
                                                            <tr key={s.user_id} onClick={() => viewStudentProfile(s.user_id)} style={{ cursor: 'pointer' }}>
                                                                <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                        <UserAvatar name={s.full_name} avatarUrl={gAvatar} rank={gRank} streak={gStreak} showGameBadge={gBadge !== false} size="sm" />
                                                                        {s.full_name}
                                                                    </div>
                                                                </td>
                                                                <td className="mono">{s.reg_no}</td>
                                                                <td style={{ fontSize: 12, color: '#64748b' }}>{s.email}</td>
                                                                <td className="mono">{s.department_id}</td>
                                                                <td style={{ fontSize: 12, color: '#64748b' }}>{s.created_at?.split('T')[0] ?? '---'}</td>
                                                            </tr>
                                                        );
                                                    } else {
                                                        return (
                                                            <tr key={s.user_id} onClick={() => viewStudentProfile(s.user_id)} style={{ cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap' }}>
                                                                <td style={{ minWidth: '200px', whiteSpace: 'nowrap' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                        <UserAvatar name={s.full_name} avatarUrl={gAvatar} rank={gRank} streak={gStreak} showGameBadge={gBadge !== false} size="sm" />
                                                                        <div style={{ fontWeight: 600 }}>{s.full_name}</div>
                                                                    </div>
                                                                </td>
                                                                <td className="mono" style={{ whiteSpace: 'nowrap' }}>{s.reg_no}</td>
                                                                <td style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>{s.email}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.phone || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.date_of_birth || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.gender || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.blood_group || '---'}</td>
                                                                <td style={{ maxWidth: '200px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#64748b' }} title={s.address}>{s.address || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.city || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.state || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.pincode || '---'}</td>
                                                                <td style={{ maxWidth: '150px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#64748b' }} title={s.father_name}>{s.father_name || '---'}</td>
                                                                <td style={{ maxWidth: '150px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#64748b' }} title={s.mother_name}>{s.mother_name || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.parent_phone || '---'}</td>
                                                                <td className="mono" style={{ whiteSpace: 'nowrap' }}>{s.department_id}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.year_of_study || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{s.semester || '---'}</td>
                                                                <td className="mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{s.current_cgpa || '---'}</td>
                                                                <td className="mono" style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>
                                                                    {pScores}
                                                                </td>
                                                                <td className="mono" style={{ color: '#64748b' }}>{s.tenth_percentage || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b' }}>{s.twelfth_percentage || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b' }}>{s.diploma_percentage || '---'}</td>
                                                                <td className="mono" style={{ color: '#64748b' }}>{s.backlogs ?? '0'}</td>
                                                                <td style={{ maxWidth: '200px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#64748b' }} title={s.skills}>{s.skills || '---'}</td>
                                                                <td style={{ maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.linkedin_url && <a href={s.linkedin_url} onClick={e => e.stopPropagation()} target="_blank" rel="noreferrer" style={{ color: 'var(--color-primary)' }}>Link</a>}</td>
                                                                <td style={{ maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.github_url && <a href={s.github_url} onClick={e => e.stopPropagation()} target="_blank" rel="noreferrer" style={{ color: 'var(--color-primary)' }}>Link</a>}</td>
                                                                <td style={{ maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.portfolio_url && <a href={s.portfolio_url} onClick={e => e.stopPropagation()} target="_blank" rel="noreferrer" style={{ color: 'var(--color-primary)' }}>Link</a>}</td>
                                                                <td style={{ maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#64748b' }}>{s.bio || '---'}</td>
                                                                <td style={{ fontWeight: 600 }}>{s.placement_status || 'Unplaced'}</td>
                                                                <td style={{ color: s.placement_willing ? '#16a34a' : '#dc2626' }}>{s.placement_willing ? 'YES' : 'NO'}</td>
                                                                <td style={{ color: '#64748b' }}>{s.created_at?.split('T')[0] ?? '---'}</td>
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

                    {/* â•â•â•â•â•â•â• HODS TAB â•â•â•â•â•â•â• */}
                    {tab === 'hods' && (
                        <div className="adm-panel">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                <h2 className="adm-section-h2" style={{ margin: 0 }}><User size={24} style={{ verticalAlign: 'text-bottom', marginRight: 10, color: 'var(--color-primary)' }} /> HOD Directory</h2>
                            </div>
                            <p className="section-desc" style={{ marginBottom: 20 }}>
                                View and manage all Department Heads registered in the system.
                            </p>

                            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 20 }}>
                                <input className="input" style={{ maxWidth: 320, flex: 1 }} placeholder="Search HODs by name or email" value={hodsSearch} onChange={e => setHodsSearch(e.target.value)} />
                                <button className="btn-outline btn-sm" onClick={loadAllHods} disabled={hodsLoading}>
                                    {hodsLoading ? <IconMorphLoader size="sm" inline /> : <><RotateCw size={14} style={{ marginRight: 6 }} /> Refresh</>}
                                </button>
                            </div>

                            <div className="card table-card">
                                <table className="ranking-table">
                                    <thead>
                                        <tr>
                                            <th>HOD Name</th>
                                            <th>Email Address</th>
                                            <th>Department</th>
                                            <th>Created At</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {hodsLoading && hodList.length === 0 ? (
                                            <tr><td colSpan={4}><IconMorphLoader text="Fetching HODs..." /></td></tr>
                                        ) : (
                                            (() => {
                                                const filteredHods = hodList.filter(h =>
                                                    h.full_name.toLowerCase().includes(hodsSearch.toLowerCase()) ||
                                                    h.email.toLowerCase().includes(hodsSearch.toLowerCase())
                                                );
                                                if (filteredHods.length === 0) return <tr><td colSpan={4} className="table-empty">No HODs found.</td></tr>;
                                                return filteredHods.map(h => (
                                                    <tr key={h.user_id} onClick={() => viewStudentProfile(h.user_id)} style={{ cursor: 'pointer' }}>
                                                        <td style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                <UserAvatar name={h.full_name} size="sm" />
                                                                {h.full_name}
                                                            </div>
                                                        </td>
                                                        <td style={{ fontSize: 13, color: '#64748b' }}>{h.email}</td>
                                                        <td className="mono">{h.department_id}</td>
                                                        <td style={{ fontSize: 13, color: '#64748b' }}>{h.created_at?.split('T')[0] ?? '---'}</td>
                                                    </tr>
                                                ));
                                            })()
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* â•â•â•â•â•â•â• STUDENT PROFILE MODAL â•â•â•â•â•â•â• */}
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
                            }} onClick={e => { e.stopPropagation(); setActiveDropdown(null); }}>

                                {profileLoading && (
                                    <div style={{ textAlign: 'center', padding: 40 }}>
                                        <IconMorphLoader text="Loading profile" />
                                    </div>
                                )}

                                {profileErr && (
                                    <div className="status-banner status-err" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                        <span>{profileErr}</span>
                                        <button onClick={() => setProfileErr('')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
                                    </div>
                                )}

                                {selectedProfile && !profileLoading && (<>
                                    {/* Header */}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                                        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                                            <UserAvatar
                                                name={selectedProfile.full_name}
                                                avatarUrl={selectedProfile.avatar_url}
                                                rank={globalRankMap[selectedProfile.user_id]}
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
                                        <div style={{ display: 'flex', gap: 8, position: 'relative' }}>
                                            <button
                                                className="btn-outline btn-sm"
                                                style={{ border: 'none', background: 'transparent', color: '#64748b', padding: '4px' }}
                                                onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown === `profile-menu` ? null : `profile-menu`); }}
                                                title={`Options for ${selectedProfile.role}`}
                                            >
                                                <MoreVertical size={18} />
                                            </button>
                                            {activeDropdown === `profile-menu` && (
                                                <div style={{ position: 'absolute', top: 32, right: 30, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10 }}>
                                                    <button
                                                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', background: 'transparent', border: 'none', cursor: 'pointer', color: '#dc2626', width: 'max-content', fontSize: 13, fontWeight: 500 }}
                                                        onClick={(e) => { e.stopPropagation(); setActiveDropdown(null); setConfirmingDeleteUser(true); }}
                                                    >
                                                        <Trash2 size={14} /> Delete {selectedProfile.role}
                                                    </button>
                                                </div>
                                            )}
                                            <button className="btn-outline btn-sm" onClick={() => setSelectedProfile(null)}>X</button>
                                        </div>
                                    </div>

                                    {/* Delete Confirmation Modal */}
                                    {confirmingDeleteUser && (
                                        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                                            <div className="card" style={{ width: 450, padding: 24 }}>
                                                <h2 style={{ marginTop: 0, color: '#dc2626' }}><AlertTriangle size={24} style={{ verticalAlign: 'text-bottom', marginRight: 8 }} /> Delete {selectedProfile.role}</h2>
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
                                                        <button onClick={() => setDeleteMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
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

                                    {/* â”€â”€ HOD Profile (simplified) â”€â”€ */}
                                    {selectedProfile.role === 'HOD' && (<>
                                        <h4 style={{ margin: '20px 0 10px', fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1 }}>HOD Information</h4>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px 20px', fontSize: 14 }}>
                                            {([
                                                ['Email', selectedProfile.email],
                                                ['Department', selectedProfile.department_id],
                                                ['Phone', selectedProfile.phone],
                                                ['Personal Email', selectedProfile.personal_email],
                                            ] as [string, string | undefined][]).map(([label, value]) => (
                                                <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '---'}</span></div>
                                            ))}
                                        </div>

                                        <p style={{ marginTop: 16, fontSize: 12, color: '#94a3b8' }}>
                                            Created: {selectedProfile.created_at ?? '---'} · Updated: {selectedProfile.updated_at ?? '---'}
                                        </p>
                                    </>)}

                                    {/* â”€â”€ Student Profile (full) â”€â”€ */}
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
                                                <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '---'}</span></div>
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
                                                <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '---'}</span></div>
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
                                                <div key={label}><span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span><br /><span style={{ fontWeight: 500 }}>{value || '---'}</span></div>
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
                                                        : <span style={{ fontWeight: 500 }}>{value || '---'}</span>
                                                    }
                                                </div>
                                            ))}
                                        </div>

                                        <p style={{ marginTop: 16, fontSize: 12, color: '#94a3b8' }}>
                                            Created: {selectedProfile.created_at ?? '---'} · Updated: {selectedProfile.updated_at ?? '---'}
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
                                                    {recentSessionsByDomain.map(sess => (
                                                        <div
                                                            key={sess.session_id}
                                                            onClick={() => setExpandedSessionId(expandedSessionId === sess.session_id ? null : sess.session_id)}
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
                                                        <div className="card" style={{ padding: 24, border: '1px solid #e2e8f0', background: '#f8fafc', animation: 'slideDown 0.3s ease-out' }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                                                                <div>
                                                                    <h5 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#1e293b' }}>{sess.domain} Latest Assessment</h5>
                                                                    <p style={{ margin: '2px 0 0', fontSize: 11, color: '#64748b' }}>Completed {new Date(sess.completed_at).toLocaleDateString()}</p>
                                                                </div>
                                                                <div style={{ textAlign: 'right' }}>
                                                                    <div style={{ fontSize: 11, fontWeight: 900, color: sess.grade?.color || '#64748b', textTransform: 'uppercase', border: `1px solid ${sess.grade?.color || '#e2e8f0'}`, padding: '2px 8px', borderRadius: 6 }}>
                                                                        Grade {sess.grade?.grade || '---'}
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
                                                                <button onClick={() => setExpandedSessionId(null)} className="btn-outline btn-sm" style={{ flex: 0.3, background: 'transparent', fontSize: 12 }}>Close</button>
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
                                </>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </main>

            {/* â”€â”€ Fixed Overlay Modals: Moved to root to ensure correct viewport centering â”€â”€ */}

            {showAddDept && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 500, padding: 24, border: '2px solid var(--color-primary)', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                            <h3 style={{ margin: 0, fontSize: 18, color: 'var(--color-text)' }}><PlusCircle size={20} style={{ verticalAlign: 'text-bottom', marginRight: 10, color: 'var(--color-primary)' }} /> Add New Department</h3>
                            <button className="btn-outline btn-sm" onClick={() => { setShowAddDept(false); setDeptMsg(null); }}>X</button>
                        </div>
                        <form onSubmit={handleAddDepartment} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                            <div>
                                <label className="adm-label">Dept ID / Code (e.g. CSE)</label>
                                <input className="input" value={newDeptForm.id} onChange={e => setNewDeptForm({ ...newDeptForm, id: e.target.value.toUpperCase() })} placeholder="CSE" />
                            </div>
                            <div>
                                <label className="adm-label">Full Name</label>
                                <input className="input" value={newDeptForm.name} onChange={e => setNewDeptForm({ ...newDeptForm, name: e.target.value })} placeholder="Computer Science and Engineering" />
                            </div>
                            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
                                <button className="btn-outline" type="button" onClick={() => { setShowAddDept(false); setDeptMsg(null); }}>Cancel</button>
                                <button className="btn-primary" type="submit" disabled={isAddingDept}>
                                    {isAddingDept ? 'Saving...' : 'Save Department'}
                                </button>
                            </div>
                        </form>
                        {deptMsg && (
                            <div className={`status-banner ${deptMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span>{deptMsg.msg}</span>
                                <button onClick={() => setDeptMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {showAddDomain && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 500, padding: 24, border: '2px solid var(--color-primary)', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                            <h3 style={{ margin: 0, fontSize: 18, color: 'var(--color-text)' }}><PlusCircle size={20} style={{ verticalAlign: 'text-bottom', marginRight: 10, color: 'var(--color-primary)' }} /> Add New Domain</h3>
                            <button className="btn-outline btn-sm" onClick={() => { setShowAddDomain(false); setDomainMsg(null); }}>X</button>
                        </div>
                        <form onSubmit={handleAddDomain} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                            <div>
                                <label className="adm-label">Domain ID (e.g. da)</label>
                                <input className="input" value={newDomainForm.id} onChange={e => setNewDomainForm({ ...newDomainForm, id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} placeholder="da" />
                            </div>
                            <div>
                                <label className="adm-label">Full Name</label>
                                <input className="input" value={newDomainForm.name} onChange={e => setNewDomainForm({ ...newDomainForm, name: e.target.value })} placeholder="Data Analytics" />
                            </div>
                            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
                                <button className="btn-outline" type="button" onClick={() => { setShowAddDomain(false); setDomainMsg(null); }}>Cancel</button>
                                <button className="btn-primary" type="submit" disabled={isAddingDomain}>
                                    {isAddingDomain ? 'Saving...' : 'Save Domain'}
                                </button>
                            </div>
                        </form>
                        {domainMsg && (
                            <div className={`status-banner ${domainMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span>{domainMsg.msg}</span>
                                <button onClick={() => setDomainMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {showAddHod && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 500, padding: 24, border: '2px solid var(--color-primary)', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                            <h3 style={{ margin: 0, fontSize: 18, color: 'var(--color-text)' }}><PlusCircle size={20} style={{ verticalAlign: 'text-bottom', marginRight: 10, color: 'var(--color-primary)' }} /> Add HOD for {targetDeptForHod}</h3>
                            <button className="btn-outline btn-sm" onClick={() => { setShowAddHod(false); setHodMsg(null); }}>X</button>
                        </div>
                        <form onSubmit={handleAddHod} style={{ display: 'flex', flexDirection: 'column', gap: 16 }} autoComplete="off">
                            <div>
                                <label className="adm-label">Full Name</label>
                                <input className="input" autoComplete="off" value={newHodForm.full_name} onChange={e => setNewHodForm({ ...newHodForm, full_name: e.target.value })} placeholder="e.g. Dr. A. Smith" />
                            </div>
                            <div>
                                <label className="adm-label">Email Address</label>
                                <input className="input" type="email" autoComplete="off" value={newHodForm.email} onChange={e => setNewHodForm({ ...newHodForm, email: e.target.value })} placeholder="hod.cse@college.edu" />
                            </div>
                            <div>
                                <label className="adm-label">Temporary Password</label>
                                <div style={{ position: 'relative' }}>
                                    <input
                                        className="input"
                                        type={showNewHodPassword ? "text" : "password"}
                                        autoComplete="new-password"
                                        value={newHodForm.temp_password}
                                        onChange={e => setNewHodForm({ ...newHodForm, temp_password: e.target.value })}
                                        placeholder="Min 8 chars, 1 uppercase, 1 number"
                                        style={{ width: '100%', paddingRight: '40px' }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowNewHodPassword(!showNewHodPassword)}
                                        style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                                    >
                                        {showNewHodPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                    </button>
                                </div>
                                <p style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>Locked to Department: <strong>{targetDeptForHod}</strong></p>
                            </div>
                            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
                                <button className="btn-outline" type="button" onClick={() => { setShowAddHod(false); setHodMsg(null); }}>Cancel</button>
                                <button className="btn-primary" type="submit" disabled={isAddingHod}>
                                    {isAddingHod ? 'Creating...' : 'Create HOD Account'}
                                </button>
                            </div>
                        </form>
                        {hodMsg && (
                            <div className={`status-banner ${hodMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span>{hodMsg.msg}</span>
                                <button onClick={() => setHodMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>X</button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {showExportConfirm && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 450, padding: 32, border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
                        <div style={{ textAlign: 'center', marginBottom: 24 }}>
                            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(59, 130, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                                <Download size={32} style={{ color: 'var(--color-primary)' }} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--color-text)' }}>Confirm Global Export</h3>
                            <p style={{ color: '#94a3b8', marginTop: 8, fontSize: 14 }}>You are about to download the full PRISM ranking list.</p>
                        </div>

                        <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: 16, marginBottom: 24, border: '1px solid rgba(255,255,255,0.05)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Total Students:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{displayedRankingStr.length}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Department Filter:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{deptFilter || 'All'}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Domain Filter:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{domainFilter || 'All'}</span>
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

            {showDeptExportConfirm && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: 20 }}>
                    <div className="card" style={{ width: 450, padding: 32, border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
                        <div style={{ textAlign: 'center', marginBottom: 24 }}>
                            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(59, 130, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                                <Download size={32} style={{ color: 'var(--color-primary)' }} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--color-text)' }}>Export Dept List</h3>
                            <p style={{ color: '#94a3b8', marginTop: 8, fontSize: 14 }}>Exporting student list for <strong>{selectedDept}</strong>.</p>
                        </div>

                        <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: 16, marginBottom: 24, border: '1px solid rgba(255,255,255,0.05)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Department:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{selectedDept}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Students Count:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{bubbleSortSearch(deptStudents, deptSearch).length}</span>
                            </div>
                            {deptSearch && (
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <span style={{ color: '#94a3b8', fontSize: 13 }}>Search Term:</span>
                                    <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>"{deptSearch}"</span>
                                </div>
                            )}
                        </div>

                        <div style={{ display: 'flex', gap: 12 }}>
                            <button className="btn-outline" style={{ flex: 1, height: 48 }} onClick={() => setShowDeptExportConfirm(false)}>
                                Cancel
                            </button>
                            <button className="btn-primary" style={{ flex: 1, height: 48, fontWeight: 700 }} onClick={performDeptExport}>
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
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Students Count:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{bubbleSortSearch(analytics?.domain_wise_average_prism?.find(d => d.domain_id === selectedDomain)?.top_students || [], domainSearch).length}</span>
                            </div>
                            {domainSearch && (
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <span style={{ color: '#94a3b8', fontSize: 13 }}>Search Term:</span>
                                    <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>"{domainSearch}"</span>
                                </div>
                            )}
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
                            <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--color-text)' }}>Export Database View</h3>
                            <p style={{ color: '#94a3b8', marginTop: 8, fontSize: 14 }}>Exporting all student profile details and scores.</p>
                        </div>

                        <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: 16, marginBottom: 24, border: '1px solid rgba(255,255,255,0.05)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                <span style={{ color: '#94a3b8', fontSize: 13 }}>Total Students:</span>
                                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{bubbleSortSearch(studentsDeptFilter ? allStudents.filter(s => s.department_id === studentsDeptFilter) : allStudents, studentsSearch).length}</span>
                            </div>
                            {studentsDeptFilter && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                    <span style={{ color: '#94a3b8', fontSize: 13 }}>Department:</span>
                                    <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{studentsDeptFilter}</span>
                                </div>
                            )}
                            {studentsSearch && (
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <span style={{ color: '#94a3b8', fontSize: 13 }}>Search Term:</span>
                                    <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>"{studentsSearch}"</span>
                                </div>
                            )}
                        </div>

                        <div style={{ display: 'flex', gap: 12 }}>
                            <button className="btn-outline" style={{ flex: 1, height: 48 }} onClick={() => setShowDatabaseExportConfirm(false)}>
                                Cancel
                            </button>
                            <button className="btn-primary" style={{ flex: 1, height: 48, fontWeight: 700 }} onClick={performDatabaseExport}>
                                Confirm Export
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
