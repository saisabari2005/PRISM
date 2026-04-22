import { useAuth } from '../auth/AuthContext';
import React, { useState, useEffect } from 'react';
import {
    Home,
    Bell,
    FileText,
    Mic,
    Brain,
    Target,
    Gamepad2,
    Trophy,
    Award,
    BarChart3,
    Layout,
    User,
    Settings,
    LogOut,
    Search,
    Megaphone,
    Menu,
    LineChart,
    Building,
    Users,
    UserPlus
} from 'lucide-react';
import UserAvatar from './UserAvatar';

interface NavItem {
    id: string;
    icon: React.ReactNode;
    label: string;
}

interface NavBarProps {
    activeTab?: string;
    onTabChange?: (tab: string) => void;
    tabs?: NavItem[];
    pageTitle?: string;
}

const STUDENT_TABS: NavItem[] = [
    { id: 'dashboard', icon: <Home size={18} />, label: 'Home' },
    { id: 'feed', icon: <Megaphone size={18} />, label: 'Announcements' },
    { id: 'resume-analyser', icon: <FileText size={18} />, label: 'Resume' },
    { id: 'interview', icon: <Mic size={18} />, label: 'Interview' },
    { id: 'aptitude', icon: <Brain size={18} />, label: 'Aptitude' },
    { id: 'assessment', icon: <Award size={18} />, label: 'PRISM Engine' },
    { id: 'games', icon: <Gamepad2 size={18} />, label: 'Games' },
    { id: 'rankings', icon: <Trophy size={18} />, label: 'Global Performance Leaders' },
    { id: 'insights', icon: <BarChart3 size={18} />, label: 'Performance Insights' },
    { id: 'domain-expertise', icon: <Layout size={18} />, label: 'Domain Expertise' },
    { id: 'profile', icon: <User size={18} />, label: 'Profile' },
    { id: 'settings', icon: <Settings size={18} />, label: 'Settings' },
];

const HOD_TABS: NavItem[] = [
    { id: 'overview', icon: <FileText size={18} />, label: 'Overview' },
    { id: 'feed', icon: <Megaphone size={18} />, label: 'Announcements' },
    { id: 'students', icon: <Users size={18} />, label: 'Students' },
    { id: 'trend', icon: <LineChart size={18} />, label: 'Performance Trend' },
    { id: 'dept-ranking', icon: <Trophy size={18} />, label: 'Department Ranking' },
    { id: 'domain-menu', icon: <Target size={18} />, label: 'Domain Menu' },
    { id: 'create', icon: <UserPlus size={18} />, label: 'Registration' },
    { id: 'settings', icon: <Settings size={18} />, label: 'Settings' },
];

const ADMIN_TABS: NavItem[] = [
    { id: 'overview', icon: <BarChart3 size={18} />, label: 'Overview' },
    { id: 'feed', icon: <Megaphone size={18} />, label: 'Announcements' },
    { id: 'students', icon: <Users size={18} />, label: 'Students' },
    { id: 'hods', icon: <User size={18} />, label: 'HODs' },
    { id: 'analytics', icon: <LineChart size={18} />, label: 'Analytics & Strategy' },
    { id: 'departments', icon: <Building size={18} />, label: 'Departments' },
    { id: 'domains', icon: <Target size={18} />, label: 'Domains' },
    { id: 'settings', icon: <Settings size={18} />, label: 'Settings' },
];

const TAB_TITLES: Record<string, string> = {
    dashboard: 'Home',
    games: 'Mini Games',
    feed: 'Announcements',
    profile: 'My Profile',
    'resume-analyser': 'Resume Analyser',
    interview: 'Mock Interview',
    aptitude: 'Aptitude Practice',
    assessment: 'Prism Engine',
    rankings: 'Global Rankings',
    insights: 'Performance Insights',
    'domain-expertise': 'Domain Expertise',
    overview: 'Department Overview',
    students: 'Student Directory',
    trend: 'Performance Trend',
    hods: 'HODs',
    create: 'Create Student',
    config: 'Configuration',
    settings: 'App Settings',
};

export default function NavBar({ activeTab, onTabChange, tabs, pageTitle }: NavBarProps) {
    const { role, userInfo, logout } = useAuth();
    // The sidebar is hidden by default. The mobileOpen state now manages the generic "open" state for all devices.
    const [mobileOpen, setMobileOpen] = useState(false);

    // Sync global class for sidebar transitions on layout
    useEffect(() => {
        if (mobileOpen) {
            document.body.classList.add('sidebar-is-open');
        } else {
            document.body.classList.remove('sidebar-is-open');
        }

        // Cleanup when unmounting (e.g. entering assessment mode)
        return () => {
            document.body.classList.remove('sidebar-is-open');
        };
    }, [mobileOpen]);

    // Determine which tabs to show
    const navItems = tabs || (
        role === 'ADMIN' ? ADMIN_TABS :
            role === 'HOD' ? HOD_TABS :
                STUDENT_TABS
    );

    const currentTitle = pageTitle || TAB_TITLES[activeTab || ''] || 'Home';

    const handleTabClick = (tabId: string) => {
        onTabChange?.(tabId);
        // Removed setMobileOpen(false) to keep sidebar persistent as requested
    };

    const displayName = userInfo?.full_name || (
        role === 'ADMIN' ? 'Administrator' :
            role === 'HOD' ? 'Department Head' :
                'Student'
    );

    return (
        <>
            {/* Mobile/Generic Backdrop */}
            {mobileOpen && (
                <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />
            )}

            {/* Sidebar */}
            <aside className={`sidebar ${mobileOpen ? 'sidebar--open' : ''}`}>
                <nav className="sidebar-nav" style={{ paddingTop: '16px' }}>
                    <div className="sidebar-section-label">Menu</div>
                    {navItems.map((item) => (
                        <button
                            key={item.id}
                            className={`sidebar-nav-item ${activeTab === item.id ? 'sidebar-nav-item--active' : ''}`}
                            onClick={() => handleTabClick(item.id)}
                        >
                            <span className="sidebar-nav-icon">{item.icon}</span>
                            <span className="sidebar-nav-label">{item.label}</span>
                        </button>
                    ))}
                </nav>

                <div className="sidebar-footer">
                    <div className="sidebar-user" onClick={() => { if (window.confirm('Are you sure you want to sign out?')) logout(); }}>
                        <UserAvatar
                            name={displayName}
                            size="md"
                            avatarUrl={role === 'ADMIN' ? '/logo.png' : userInfo?.avatar_url}
                            ignoreRankCircle={true}
                            showGameBadge={false}
                            allowZoom={false}
                        />
                        <div className="sidebar-uinfo">
                            <span className="uinfo-name">{displayName}</span>
                        </div>
                        <LogOut size={16} style={{ color: 'var(--color-text-muted)' }} />
                    </div>
                </div>
            </aside>

            {/* Topbar */}
            <header className="topbar">
                <div className="topbar-left">
                    <button
                        className="topbar-menu-btn"
                        onClick={() => setMobileOpen(!mobileOpen)}
                        style={{
                            background: 'none',
                            border: 'none',
                            fontSize: 24,
                            cursor: 'pointer',
                            padding: '4px 8px',
                            color: 'var(--color-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            marginRight: '8px'
                        }}
                        title={mobileOpen ? 'Close Menu' : 'Open Menu'}
                    >
                        <Menu size={24} />
                    </button>

                    <div className="topbar-brand" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginRight: '24px' }}>
                        <img
                            src="/logo.png"
                            alt="PRISM Logo"
                            style={{
                                width: '38px',
                                height: '38px',
                                objectFit: 'contain',
                                filter: 'drop-shadow(0 0 8px rgba(139, 92, 246, 0.3))'
                            }}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                            <span className="sidebar-logo-text" style={{ fontSize: '22px', fontWeight: 900, letterSpacing: '-0.5px' }}>PRISM</span>
                            <span style={{ fontSize: '9px', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '1px' }}>Intelligence Platform</span>
                        </div>
                    </div>

                    <h1 className="topbar-page-title" style={{ borderLeft: '1px solid var(--color-border)', paddingLeft: '20px' }}>{currentTitle}</h1>
                </div>

                <div className="topbar-right">
                    <div className="topbar-search">
                        <Search size={16} className="topbar-search-icon" />
                        <input type="text" placeholder="Search..." readOnly />
                    </div>
                    <button className="topbar-icon-btn">
                        <Bell size={20} />
                        <span className="topbar-notif-dot" />
                    </button>
                    <div
                        className="topbar-avatar"
                        title={displayName}
                        onClick={() => role === 'STUDENT' && handleTabClick('profile')}
                        style={{ cursor: role === 'STUDENT' ? 'pointer' : 'default' }}
                    >
                        <UserAvatar
                            name={displayName}
                            avatarUrl={role === 'ADMIN' ? '/logo.png' : userInfo?.avatar_url}
                            size="sm"
                            allowZoom={false}
                            ignoreRankCircle={true}
                            showGameBadge={false}
                        />
                    </div>
                </div>
            </header>
        </>
    );
}
