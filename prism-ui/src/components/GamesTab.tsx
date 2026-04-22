import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { submitGameScore, getGameLeaderboard, getPeerProfile, getGameActivity } from '../api/student';
import { getGlobalRankings } from '../api/admin';
import type { StudentProfile, StreakData, GameLeaderboardResponse } from '../api/student';

import { ZIP_PUZZLES, getTodayPuzzle, type ZipPuzzle } from '../data/zipPuzzles';
import { BUG_PUZZLES, getTodayBugPuzzle, type BugPuzzle } from '../data/bugPuzzles';
import {
    X,
    Lightbulb,
    MessageSquare,
    Link2,
    Github,
    Globe,
    Medal,
    Zap,
    ArrowRight,
    Timer,
    AlertTriangle,
    PartyPopper,
    Flag,
    CheckCircle2,
    XCircle,
    Sparkles,
    Mail,
    MapPin,
    Bug,
    Route,
    Target,
    RotateCcw,
    Flame,
    Gamepad2,
    Trophy,
    Coins,
    Star,
    Crown,
    Orbit
} from 'lucide-react';
import IconMorphLoader from './IconMorphLoader';
import UserAvatar from './UserAvatar';
import '../games.css';

// ── Peer Profile Modal (minimal view, like global ranking list) ────────────
function PeerProfileModal({ userId, onClose }: { userId: string; onClose: () => void }) {
    const [peer, setPeer] = useState<Partial<StudentProfile> | null>(null);
    const [loading, setLoading] = useState(true);
    const [err, setErr] = useState('');
    const [globalRank, setGlobalRank] = useState<number | undefined>(undefined);

    useEffect(() => {
        setLoading(true);
        Promise.all([
            getPeerProfile(userId),
            getGlobalRankings()
        ])
            .then(([p, ranking]) => {
                setPeer(p);
                const r = ranking.students.find(s => s.user_id === userId)?.rank;
                setGlobalRank(r);
            })
            .catch(() => setErr('Could not load profile.'))
            .finally(() => setLoading(false));
    }, [userId]);

    const content = (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
                <div className="modal-header" style={{ paddingBottom: 0 }}>
                    <h1 className="modal-title">Student Profile</h1>
                    <button className="modal-close" onClick={onClose} aria-label="Close">
                        <X size={20} />
                    </button>
                </div>

                <div className="modal-body">
                    {loading ? (
                        <div style={{ padding: '60px 0', textAlign: 'center' }}>
                            <IconMorphLoader text="Loading profile..." />
                        </div>
                    ) : err ? (
                        <div style={{ padding: '40px 0', textAlign: 'center' }}>
                            <p style={{ color: '#ef4444', marginBottom: 16 }}>{err}</p>
                            <button className="btn-primary" onClick={onClose}>Close</button>
                        </div>
                    ) : (
                        <>
                            <div className="peer-header">
                                <UserAvatar
                                    name={peer?.full_name || ''}
                                    avatarUrl={peer?.avatar_url}
                                    rank={globalRank}
                                    streak={peer?.streak_count}
                                    showGameBadge={peer?.show_game_badge !== false}
                                    size="lg"
                                />
                                <div className="peer-info">
                                    <h2 className="peer-name">{peer?.full_name || 'Student'}</h2>
                                    <div className="peer-dept" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <MapPin size={14} /> {peer?.department_id} · {peer?.role || 'Student'}
                                    </div>
                                    {peer?.reg_no && <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 2 }}>ID: {peer.reg_no}</div>}
                                </div>
                            </div>

                            {/* Stats row */}
                            <div className="peer-stats-row">
                                <div className="peer-stat-card">
                                    <span className="peer-stat-label">Academic Year</span>
                                    <span className="peer-stat-value">{peer?.year_of_study || 'N/A'} Year</span>
                                </div>
                                <div className="peer-stat-card" style={{ borderLeft: '4px solid var(--color-primary)' }}>
                                    <span className="peer-stat-label">Current CGPA</span>
                                    <span className="peer-stat-value" style={{ color: 'var(--color-primary)' }}>
                                        {peer?.current_cgpa ? Number(peer.current_cgpa).toFixed(2) : 'N/A'}
                                    </span>
                                </div>
                            </div>

                            {/* Skills */}
                            {peer?.skills && (
                                <>
                                    <h3 className="peer-section-title">
                                        <Lightbulb size={16} /> Skills & Expertise
                                    </h3>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '20px' }}>
                                        {peer.skills.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8).map(s => (
                                            <span key={s} className="chip" style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border-light)' }}>
                                                {s}
                                            </span>
                                        ))}
                                    </div>
                                </>
                            )}

                            {/* Contact & Links */}
                            <h3 className="peer-section-title">
                                <Mail size={16} /> Contact & Links
                            </h3>
                            <div className="peer-contact-grid">
                                <div className="peer-contact-item">
                                    <span style={{ color: 'var(--color-text-muted)' }}><Mail size={14} /></span>
                                    <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                                        {peer?.personal_email || 'No email provided'}
                                    </span>
                                </div>
                                {peer?.linkedin_url && peer.linkedin_url.trim() !== "" && (
                                    <a href={peer.linkedin_url} target="_blank" rel="noreferrer" className="peer-contact-item">
                                        <span style={{ color: '#0077b5' }}><Link2 size={14} /></span>
                                        <span style={{ fontSize: 13, color: 'var(--color-primary)', fontWeight: 500 }}>LinkedIn Profile</span>
                                    </a>
                                )}
                                {peer?.github_url && peer.github_url.trim() !== "" && (
                                    <a href={peer.github_url} target="_blank" rel="noreferrer" className="peer-contact-item">
                                        <span style={{ color: 'var(--color-text)' }}><Github size={14} /></span>
                                        <span style={{ fontSize: 13, color: 'var(--color-primary)', fontWeight: 500 }}>GitHub Profile</span>
                                    </a>
                                )}
                                {peer?.portfolio_url && peer.portfolio_url.trim() !== "" && (
                                    <a href={peer.portfolio_url} target="_blank" rel="noreferrer" className="peer-contact-item">
                                        <span style={{ color: 'var(--color-secondary)' }}><Globe size={14} /></span>
                                        <span style={{ fontSize: 13, color: 'var(--color-primary)', fontWeight: 500 }}>Portfolio / Resume</span>
                                    </a>
                                )}
                            </div>

                            {/* Bio */}
                            {peer?.bio && (
                                <>
                                    <h3 className="peer-section-title">
                                        <MessageSquare size={16} /> About
                                    </h3>
                                    <div className="peer-bio-box">
                                        {peer.bio}
                                    </div>
                                </>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );

    return createPortal(content, document.body);
}

// ── Local date helper for IST ───────────────────────────────────────────────
function localDateStr(): string {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// ── Streak milestones ─────────────────────────────────────────────────────────
const MILESTONES = [
    { days: 3, label: <><Star size={14} color="#cd7f32" /> 3 Days</> },
    { days: 7, label: <><Sparkles size={14} color="#cd7f32" /> 7 Days</> },
    { days: 15, label: <><Orbit size={14} color="#06b6d4" /> 15 Days</> },
    { days: 30, label: <><Target size={14} color="#3b82f6" /> 30 Days</> },
    { days: 50, label: <><Medal size={14} color="#ffd700" /> 50 Days</> },
    { days: 100, label: <><Trophy size={14} color="#8b5cf6" /> 100 Days</> },
    { days: 250, label: <><Flame size={14} color="#f59e0b" /> 250 Days</> },
    { days: 500, label: <><Crown size={14} color="#f43f5e" /> 500 Days</> },
];

// ── Leaderboard (peer profile clickable) ─────────────────────────────────────
function GameLeaderboard({ data, loading, profile, globalRankMap }: {
    data: GameLeaderboardResponse | null;
    loading: boolean;
    profile: StudentProfile | null;
    globalRankMap: Record<string, number>;
}) {
    const [viewingPeer, setViewingPeer] = useState<string | null>(null);
    if (loading) return (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 0' }}>
            <IconMorphLoader size="sm" inline />
            <span style={{ fontSize: '13px', color: '#64748b' }}>Loading scoreboard…</span>
        </div>
    );

    const rankEmoji = (r: number) => {
        if (r === 1) return <Trophy size={16} color="#ffd700" />;
        if (r === 2) return <Medal size={16} color="#c0c0c0" />;
        if (r === 3) return <Medal size={16} color="#cd7f32" />;
        return `#${r}`;
    };
    const rankCls = (r: number) => r === 1 ? 'gold' : r === 2 ? 'silver' : r === 3 ? 'bronze' : '';

    const Row = ({ e, profile, globalRankMap }: { e: GameLeaderboardResponse['leaderboard'][0]; profile: StudentProfile | null; globalRankMap: Record<string, number> }) => (
        <div
            className={`game-lb-row${e.is_me ? ' is-me' : ' clickable'}`}
            onClick={() => !e.is_me && setViewingPeer(e.user_id)}
            title={e.is_me ? '' : 'View profile'}
        >
            <span className={`game-lb-rank ${rankCls(e.rank)}`}>{rankEmoji(e.rank)}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <UserAvatar
                    name={e.full_name}
                    avatarUrl={e.is_me ? profile?.avatar_url : e.avatar_url}
                    rank={e.is_me ? profile?.rank : (globalRankMap[e.user_id] || e.global_rank)}
                    streak={e.is_me ? profile?.streak_count : e.streak_count}
                    showGameBadge={e.show_game_badge !== false}
                    size="sm"
                />
                <span className="game-lb-name">
                    {e.full_name}{e.is_me ? ' (You)' : ''}
                    {!e.is_me && <span className="game-lb-view-hint"> <ArrowRight size={12} /></span>}
                </span>
            </div>
            <span className="game-lb-dept">{e.department_id}</span>
            <span className="game-lb-score">{e.score} pts</span>
            <span className="game-lb-time">{e.time_seconds}s</span>
        </div>
    );

    return (
        <div className="game-leaderboard">
            {viewingPeer && <PeerProfileModal userId={viewingPeer} onClose={() => setViewingPeer(null)} />}
            <p className="game-leaderboard-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Trophy size={18} color="var(--color-primary)" /> Today's Scoreboard
                {data ? ` · ${data.total_players} player${data.total_players !== 1 ? 's' : ''}` : ''}
            </p>
            {!data || data.leaderboard.length === 0 ? (
                <p className="game-lb-empty">No scores yet today — be the first!</p>
            ) : (
                <>
                    {data.leaderboard.map(e => <Row key={e.user_id} e={e} profile={profile} globalRankMap={globalRankMap} />)}
                    {data.my_entry && !data.leaderboard.find(e => e.is_me) && (
                        <>
                            <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: 12, margin: '4px 0' }}>· · ·</p>
                            <Row e={data.my_entry} profile={profile} globalRankMap={globalRankMap} />
                        </>
                    )}
                </>
            )}
        </div>
    );
}


// ── ZIP Game Component ───────────────────────────────────────────────────────
// Score = max(100 − seconds, 1)  →  Coins = score / 10  (backend computes both)
function ZipGame({ onComplete, alreadyPlayed, readOnlyPath, readOnlyScore }: { onComplete: (score: number, seconds: number, finalPath: [number, number][], correct: boolean) => void, alreadyPlayed?: boolean, readOnlyPath?: [number, number][] | null, readOnlyScore?: number }) {
    // Shared puzzle selection (supports ?zipIdx=N override for testing)
    const getPuzzle = () => {
        const params = new URLSearchParams(window.location.search);
        const idxParam = params.get('zipIdx');
        if (idxParam) {
            const idx = parseInt(idxParam) - 1;
            if (idx >= 0 && idx < ZIP_PUZZLES.length) {
                return { ...ZIP_PUZZLES[idx], puzzleIndex: idx + 1 };
            }
        }
        return getTodayPuzzle(ZIP_PUZZLES);
    };

    const puzzle: ZipPuzzle = getPuzzle();
    const SIZE = puzzle.size;

    // Build wall Sets for O(1) lookup
    const vWallSet = new Set(puzzle.vWalls.map(([r, c]) => `${r},${c}`));
    const hWallSet = new Set(puzzle.hWalls.map(([r, c]) => `${r},${c}`));

    const canMove = (r1: number, c1: number, r2: number, c2: number): boolean => {
        if (r2 < 0 || r2 >= SIZE || c2 < 0 || c2 >= SIZE) return false;
        if (r1 === r2) {
            // horizontal move
            const leftCol = Math.min(c1, c2);
            return !vWallSet.has(`${r1},${leftCol}`);
        } else {
            // vertical move
            const topRow = Math.min(r1, r2);
            return !hWallSet.has(`${topRow},${c1}`);
        }
    };

    // Find start cell (waypoint 1)
    const findStart = (): [number, number] => {
        for (let r = 0; r < SIZE; r++)
            for (let c = 0; c < SIZE; c++)
                if (puzzle.grid[r][c] === 1) return [r, c];
        return [0, 0];
    };

    const [path, setPath] = useState<[number, number][]>(readOnlyPath || [findStart()]);
    const [isDragging, setIsDragging] = useState(false);
    const [seconds, setSeconds] = useState(0);
    const [done, setDone] = useState(!!readOnlyPath || !!alreadyPlayed);
    const [started, setStarted] = useState(true); // Always start timer on mount (when GameCard reveals children)
    const [needsMoreCells, setNeedsMoreCells] = useState(false);

    const totalWalkable = SIZE * SIZE;

    useEffect(() => {
        if (readOnlyPath) {
            setPath(readOnlyPath);
            setDone(true);
            setStarted(true);
        }
    }, [readOnlyPath]);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const gridRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (done || !started || readOnlyPath || alreadyPlayed) return;
        intervalRef.current = setInterval(() => setSeconds(s => s + 1), 1000);
        return () => clearInterval(intervalRef.current!);
    }, [done, started, readOnlyPath, alreadyPlayed]);

    const isInPath = (r: number, c: number) => path.some(([pr, pc]) => pr === r && pc === c);

    const nextWaypoint = (currentPath: [number, number][]): number => {
        let max = 0;
        for (const [r, c] of currentPath) {
            const v = puzzle.grid[r][c];
            if (v > max) max = v;
        }
        return max + 1;
    };

    const tryExtend = useCallback((r: number, c: number) => {
        if (done || readOnlyPath) return;
        setPath(prev => {
            if (prev.length === 0) return prev;
            const [lr, lc] = prev[prev.length - 1];
            if (lr === r && lc === c) return prev;

            // Check if clicking second-to-last (undo)
            if (prev.length >= 2) {
                const [pr, pc] = prev[prev.length - 2];
                if (pr === r && pc === c) return prev.slice(0, -1);
            }

            // Must be adjacent
            if (Math.abs(lr - r) + Math.abs(lc - c) !== 1) return prev;
            // Must not be in path already
            if (prev.some(([pr, pc]) => pr === r && pc === c)) return prev;
            // Wall check
            if (!canMove(lr, lc, r, c)) return prev;

            // Waypoint order check
            const cellVal = puzzle.grid[r][c];
            if (cellVal > 0) {
                const next = nextWaypoint(prev);
                if (cellVal !== next) return prev;
            }

            const newPath = [...prev, [r, c] as [number, number]];
            setNeedsMoreCells(false);

            // Win check
            const lastVal = puzzle.grid[r][c];
            if (lastVal === puzzle.maxWaypoint) {
                if (newPath.length === totalWalkable) {
                    setTimeout(() => {
                        setDone(true);
                        clearInterval(intervalRef.current!);
                        setSeconds(s => {
                            const finalScore = Math.max(100 - s, 1);
                            onComplete(finalScore, s, newPath, true);
                            return s;
                        });
                    }, 100);
                } else {
                    setNeedsMoreCells(true);
                }
            }
            return newPath;
        });
    }, [done, puzzle, canMove, nextWaypoint, onComplete]);

    // Touch/Mouse drag support
    const getCellFromPoint = (clientX: number, clientY: number): [number, number] | null => {
        const grid = gridRef.current;
        if (!grid) return null;
        const el = document.elementFromPoint(clientX, clientY);
        if (!el) return null;
        const r = el.getAttribute('data-row');
        const c = el.getAttribute('data-col');
        if (r === null || c === null) return null;
        return [parseInt(r), parseInt(c)];
    };

    const handleMouseDown = (r: number, c: number) => {
        if (done || readOnlyPath) return;
        const val = puzzle.grid[r][c];
        if (val === 1) {
            setPath([[r, c]]);
            setIsDragging(true);
            if (!started) setStarted(true);
        } else if (isInPath(r, c)) {
            // Allow restarting drag from any cell already in path
            const idx = path.findIndex(([pr, pc]) => pr === r && pc === c);
            if (idx >= 0) {
                setPath(path.slice(0, idx + 1));
                setIsDragging(true);
                if (!started) setStarted(true);
            }
        }
    };

    const handleMouseEnter = (r: number, c: number) => {
        if (!isDragging || done || readOnlyPath) return;
        tryExtend(r, c);
    };

    const handleMouseUp = () => setIsDragging(false);

    const handleTouchMove = (e: React.TouchEvent) => {
        e.preventDefault();
        const t = e.touches[0];
        const pos = getCellFromPoint(t.clientX, t.clientY);
        if (pos) tryExtend(pos[0], pos[1]);
    };

    const handleTouchStart = (e: React.TouchEvent) => {
        const t = e.touches[0];
        const pos = getCellFromPoint(t.clientX, t.clientY);
        if (pos) {
            handleMouseDown(pos[0], pos[1]);
        }
    };

    const borderStyle = (r: number, c: number) => {
        const THICK = '3px solid #1e293b';
        const THIN = '1px solid #e2e8f0';
        const OUTER = '3px solid #1e293b';
        return {
            borderTop: r === 0 ? OUTER : hWallSet.has(`${r - 1},${c}`) ? THICK : THIN,
            borderBottom: r === SIZE - 1 ? OUTER : hWallSet.has(`${r},${c}`) ? THICK : THIN,
            borderLeft: c === 0 ? OUTER : vWallSet.has(`${r},${c - 1}`) ? THICK : THIN,
            borderRight: c === SIZE - 1 ? OUTER : vWallSet.has(`${r},${c}`) ? THICK : THIN,
        };
    };

    const pathIdx = (r: number, c: number) => path.findIndex(([pr, pc]) => pr === r && pc === c);

    const resetGame = () => {
        // Clear PATH only — timer keeps running
        setPath([findStart()]);
        setIsDragging(false);
        // Do NOT reset: seconds, done, started
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <p className="zip-hint">
                    <span style={{ fontWeight: 800, color: '#6366f1', marginRight: 8 }}>Puzzle #{puzzle.puzzleIndex}</span>
                    <span className={`zip-difficulty-badge ${puzzle.difficulty}`} style={{ marginRight: 12 }}>
                        {puzzle.difficulty}
                    </span>
                    <Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} /> {puzzle.hint}
                </p>
                <div className="zip-timer"><Timer size={14} /> {seconds}s</div>
            </div>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 14 }}>
                Slide from <strong>1</strong> → <strong>{puzzle.maxWaypoint}</strong> through open corridors.
                <strong style={{ color: '#f97316' }}> All boxes must be filled to complete!</strong>
            </p>

            {needsMoreCells && (
                <div className="zip-warning-banner" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <AlertTriangle size={16} /> Path must fill all {totalWalkable} boxes! ({path.length}/{totalWalkable})
                </div>
            )}

            {done && (readOnlyPath || alreadyPlayed) && (
                <div className="zip-complete-banner" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                    <PartyPopper size={20} /> Complete! Score: {readOnlyScore !== undefined ? readOnlyScore : Math.max(100 - seconds, 1)} pts · <Coins size={16} color="#ffd700" /> {((readOnlyScore !== undefined ? readOnlyScore : Math.max(100 - seconds, 1)) / 10).toFixed(1)} coins
                </div>
            )}

            <div className="zip-grid-wrapper">
                <div
                    ref={gridRef}
                    className="zip-grid-maze"
                    style={{ gridTemplateColumns: `repeat(${SIZE}, 1fr)` }}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    onTouchMove={handleTouchMove}
                    onTouchStart={handleTouchStart}
                    onTouchEnd={handleMouseUp}
                >
                    {Array.from({ length: SIZE }, (_, r) =>
                        Array.from({ length: SIZE }, (_, c) => {
                            const val = puzzle.grid[r][c];
                            const idx = pathIdx(r, c);
                            const inPath = idx >= 0;
                            const isCurrent = inPath && idx === path.length - 1;
                            const isWaypoint = val > 0;
                            return (
                                <div
                                    key={`${r}-${c}`}
                                    data-row={r}
                                    data-col={c}
                                    className={`zip-maze-cell${inPath ? ' filled' : ''}${isCurrent ? ' current' : ''}`}
                                    style={borderStyle(r, c)}
                                    onMouseDown={() => handleMouseDown(r, c)}
                                    onMouseEnter={() => handleMouseEnter(r, c)}
                                >
                                    {isWaypoint && (
                                        <span className={`zip-waypoint-badge${inPath ? ' visited' : ''}`}>
                                            {val}
                                        </span>
                                    )}
                                </div>
                            );
                        })
                    )}

                    {/* SVG overlay for the path - Rendered AFTER cells to be on top of backgrounds */}
                    <svg
                        className="zip-path-overlay"
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: '100%',
                            pointerEvents: 'none',
                            zIndex: 5
                        }}
                    >
                        <path
                            d={path.length > 0 ? `M ${(path[0][1] * 44) + 22} ${(path[0][0] * 44) + 22} ${path.slice(1).map(p => `L ${(p[1] * 44) + 22} ${(p[0] * 44) + 22}`).join(' ')}` : ''}
                            fill="none"
                            stroke="var(--color-primary)"
                            strokeWidth="16"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            style={{
                                filter: 'drop-shadow(0 0 8px rgba(var(--color-primary-rgb), 0.6))'
                            }}
                        />
                    </svg>
                </div>
            </div>

            {!readOnlyPath && (
                <div className="zip-actions" style={{ marginTop: 12 }}>
                    <button className="btn-game-secondary" onClick={resetGame}>
                        <RotateCcw size={14} /> Clear Path
                    </button>
                    <button
                        className="btn-game-drop"
                        onClick={() => {
                            if (window.confirm("Drop this game? You will get 0 score for today.")) {
                                clearInterval(intervalRef.current!);
                                setDone(true);
                                onComplete(0, seconds, [], false);
                            }
                        }}
                    >
                        <Flag size={14} /> Drop Game
                    </button>
                </div>
            )}
        </div>
    );
}

// ── Bug Game Component ───────────────────────────────────────────────────────
// Score = max(100 − seconds×2, 1) if correct, else 0  →  Coins = score / 10
function BugGame({ onComplete, alreadyPlayed, readOnlyOption, readOnlyScore }: { onComplete: (score: number, seconds: number, correct: boolean, selectedIdx: number) => void, alreadyPlayed?: boolean, readOnlyOption?: number | null, readOnlyScore?: number }) {
    const puzzle: BugPuzzle = getTodayBugPuzzle(BUG_PUZZLES);
    const [selected, setSelected] = useState<number | null>(readOnlyOption ?? null);
    const [answered, setAnswered] = useState(readOnlyOption !== null && readOnlyOption !== undefined || !!alreadyPlayed);
    const [seconds, setSeconds] = useState(0);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    useEffect(() => {
        if (readOnlyOption !== null && readOnlyOption !== undefined || alreadyPlayed) {
            if (readOnlyOption !== null && readOnlyOption !== undefined) {
                setSelected(readOnlyOption);
            }
            setAnswered(true);
            return;
        }
        intervalRef.current = setInterval(() => setSeconds(s => s + 1), 1000);
        return () => clearInterval(intervalRef.current!);
    }, [readOnlyOption, alreadyPlayed]);

    const handleAnswer = (lineIdx: number) => {
        if (answered) return;
        clearInterval(intervalRef.current!);
        setSelected(lineIdx);
        setAnswered(true);
        const correct = lineIdx === puzzle.bugLineIndex;
        // score = max(100 - seconds*2, 1) if correct, else 0
        const score = correct ? Math.max(100 - seconds * 2, 1) : 0;
        onComplete(score, seconds, correct, lineIdx);
    };

    // Sync selected state if readOnlyOption arrives late
    useEffect(() => {
        if (readOnlyOption !== null && readOnlyOption !== undefined) {
            setSelected(readOnlyOption);
        }
    }, [readOnlyOption]);

    const optLetter = (i: number) => String.fromCharCode(65 + i);

    const isCorrect = readOnlyScore !== undefined ? readOnlyScore > 0 : (selected !== null && selected === puzzle.bugLineIndex);
    const scoreVal = readOnlyScore !== undefined ? readOnlyScore : (isCorrect ? Math.max(100 - seconds * 2, 1) : 0);

    return (
        <div>
            {answered && (selected !== null || readOnlyScore !== undefined) && (
                <div className="zip-complete-banner" style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                    marginBottom: '16px',
                    background: isCorrect ? 'linear-gradient(135deg, var(--color-success), #059669)' : 'linear-gradient(135deg, var(--color-danger), #dc2626)',
                    color: '#fff',
                    border: 'none'
                }}>
                    <PartyPopper size={20} /> Complete! Score: {scoreVal} pts · <Coins size={16} color="#ffd700" /> {(scoreVal / 10).toFixed(1)} coins
                </div>
            )}
            <div className="bug-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <strong style={{ fontSize: 15 }}>{puzzle.title}</strong>
                    <span className={`bug-lang-badge ${puzzle.language}`}>{puzzle.language}</span>
                </div>
                {!answered && <div className="zip-timer"><Timer size={14} /> {seconds}s</div>}
            </div>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 14 }}>
                Which line contains the bug? Pick one option.
            </p>
            <div className="bug-snippet">
                {puzzle.code.map((line, i) => (
                    <div key={i} className="bug-code-line">
                        <span className="bug-line-num">{i + 1}</span>
                        <span className="bug-line-text">{line || ' '}</span>
                    </div>
                ))}
            </div>
            <div className="bug-options">
                {puzzle.options.map((lineIdx, i) => {
                    let cls = 'bug-option-btn';
                    if (answered) {
                        if (lineIdx === puzzle.bugLineIndex) cls += ' correct';
                        else if (lineIdx === selected) cls += ' wrong';
                    }
                    return (
                        <button key={lineIdx} className={cls} onClick={() => handleAnswer(lineIdx)} disabled={answered}>
                            <strong>{optLetter(i)}.</strong> Line {lineIdx + 1}: {puzzle.code[lineIdx]?.trim().slice(0, 50)}
                        </button>
                    );
                })}
            </div>
            {answered && selected !== null && (
                <div className={`bug-explanation ${selected === puzzle.bugLineIndex ? 'correct' : 'wrong'}`} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                    {selected === puzzle.bugLineIndex
                        ? <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                        : <XCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />}
                    <span>
                        {selected === puzzle.bugLineIndex
                            ? `Correct! Score: ${readOnlyScore !== undefined ? readOnlyScore : Math.max(100 - seconds * 2, 1)} pts`
                            : `Wrong — bug was Line ${puzzle.bugLineIndex + 1}.`}
                        {' '}{puzzle.explanation}
                    </span>
                </div>
            )}
        </div>
    );
}

// ── Game Card Wrapper ─────────────────────────────────────────────────────────
interface GameCardProps {
    gameId: 'zip' | 'bug';
    icon: React.ReactNode;
    title: string;
    description: string;
    scoringFormula: string;
    leaderboard: GameLeaderboardResponse | null;
    lbLoading: boolean;
    alreadyPlayed: boolean;
    myScore: number | null;
    image: string;
    children: React.ReactNode;
}
function GameCard({
    gameId: _gameId, title, description, leaderboard, lbLoading, alreadyPlayed, image, children, icon, profile, globalRankMap
}: Omit<GameCardProps, 'scoringFormula' | 'myScore'> & { profile: StudentProfile | null; globalRankMap: Record<string, number> }) {
    const [started, setStarted] = useState(false);

    return (
        <div className="games-section-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                <div style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: 'var(--color-primary-bg)',
                    color: 'var(--color-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                }}>
                    {icon}
                </div>
                <div>
                    <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{title}</h3>
                    <p style={{ fontSize: 13, color: '#64748b', margin: 0 }}>{description}</p>
                </div>
            </div>

            {/* Scoring info slogan */}
            {!alreadyPlayed && (
                <div className="game-scoring-pill">
                    <Sparkles size={14} />
                    <span>Faster you complete, the higher the score will be!</span>
                </div>
            )}


            {!alreadyPlayed && !started ? (
                /* Hidden state — show start button */
                <div className="game-hidden-card">
                    <div className="game-preview-container">
                        <img src={image} className="game-preview-img" alt={title} />
                    </div>

                    <p className="game-hidden-text">Daily Arena Entry</p>
                    <p className="game-hidden-sub">
                        Think fast and act precisely. One attempt allowed per day.
                    </p>
                    <button className="btn-game-primary" onClick={() => setStarted(true)}>
                        <Zap size={18} fill="currentColor" /> ENTER ARENA
                    </button>
                    <p className="game-hidden-timer-note">
                        <Timer size={14} /> Timer starts at game start
                    </p>
                </div>
            ) : (
                /* Game revealed or already played (shows result) */
                <div className="game-content-area" style={alreadyPlayed ? { opacity: 0.9, pointerEvents: 'none' } : {}}>
                    {children}
                </div>
            )}

            {/* Scoreboard — always shown */}
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid #f1f5f9' }}>
                <GameLeaderboard data={leaderboard} loading={lbLoading} profile={profile} globalRankMap={globalRankMap} />
            </div>
        </div>
    );
}

// ── Main GamesTab ─────────────────────────────────────────────────────────────
interface GamesTabProps { profile: StudentProfile | null; }

export default function GamesTab({ profile }: GamesTabProps) {
    const [streak, setStreak] = useState<StreakData | null>(null);
    const [activityDates, setActivityDates] = useState<string[]>([]);
    const [streakLoading, setStreakLoading] = useState(true);
    const [totalXp, setTotalXp] = useState<number>(profile?.game_xp ?? 0);
    const [realCoins, setRealCoins] = useState<number | null>(profile?.coins ?? null);

    // Refresh XP and coins when profile updates (e.g. after initial load)
    useEffect(() => {
        if (profile?.coins !== undefined && profile.coins !== null) {
            setRealCoins(profile.coins);
        }
        if (profile?.game_xp !== undefined && profile.game_xp !== null) {
            setTotalXp(profile.game_xp);
        }
        // Pre-populate streak from stored profile value so the game tab doesn't show 1 on relogin.
        // Only set if streak state hasn't been populated yet by getGameActivity().
        if (profile?.streak_count !== undefined) {
            setStreak(prev => prev ?? {
                streak_count: profile.streak_count ?? 0,
                last_activity_date: '',
                streak_start_date: '',
            });
        }
    }, [profile?.coins, profile?.game_xp, profile?.streak_count]);

    // Per-game state
    const [zipLb, setZipLb] = useState<GameLeaderboardResponse | null>(null);
    const [zipLbLoading, setZipLbLoading] = useState(true);
    const [zipPlayed, setZipPlayed] = useState(false);

    const [bugLb, setBugLb] = useState<GameLeaderboardResponse | null>(null);
    const [bugLbLoading, setBugLbLoading] = useState(true);
    const [bugPlayed, setBugPlayed] = useState(false);

    // Visual results for the current session
    const [zipResult, setZipResult] = useState<[number, number][] | null>(() => {
        try {
            const saved = sessionStorage.getItem(`zip_path_${localDateStr()}`);
            return saved ? JSON.parse(saved) : null;
        } catch { return null; }
    });
    const [bugResult, setBugResult] = useState<number | null>(() => {
        const saved = sessionStorage.getItem(`bug_opt_${localDateStr()}`);
        return saved ? parseInt(saved) : null;
    });

    // Load everything on mount
    const [globalRankMap, setGlobalRankMap] = useState<Record<string, number>>({});

    const fetchRankings = useCallback(() => {
        getGlobalRankings().then(res => {
            const map: Record<string, number> = {};
            res.students.forEach(s => {
                if (s.user_id) map[s.user_id] = s.rank;
            });
            setGlobalRankMap(map);
        }).catch(() => { });
    }, []);

    useEffect(() => {
        const todayStr = localDateStr();
        setStreakLoading(true);
        fetchRankings();
        getGameActivity().then(res => {
            setActivityDates(res.dates);
            if (res.streak) setStreak(res.streak);
        }).catch(() => { }).finally(() => setStreakLoading(false));

        getGameLeaderboard('zip').then(lb => {
            setZipLb(lb);
            if (lb.my_entry) {
                setZipPlayed(true);
                // Restore metadata if not in session
                if (!zipResult && lb.my_entry.metadata) {
                    setZipResult(lb.my_entry.metadata);
                }
            } else {
                setZipPlayed(false);
                setZipResult(null);
                sessionStorage.removeItem(`zip_path_${todayStr}`);
            }
        }).catch(() => { }).finally(() => setZipLbLoading(false));

        getGameLeaderboard('bug').then(lb => {
            setBugLb(lb);
            if (lb.my_entry) {
                setBugPlayed(true);
                // Restore metadata if not in session
                if (bugResult === null && lb.my_entry.metadata !== undefined) {
                    setBugResult(lb.my_entry.metadata);
                }
            } else {
                setBugPlayed(false);
                setBugResult(null);
                sessionStorage.removeItem(`bug_opt_${todayStr}`);
            }
        }).catch(() => { }).finally(() => setBugLbLoading(false));
    }, []);

    const handleGameComplete = async (gameId: 'zip' | 'bug', score: number, seconds: number, correct?: boolean, extra?: any) => {
        // Update local played state immediately
        const todayStr = localDateStr();
        if (gameId === 'zip') {
            setZipPlayed(true);
            if (extra) {
                setZipResult(extra);
                sessionStorage.setItem(`zip_path_${todayStr}`, JSON.stringify(extra));
            }
        }
        else {
            setBugPlayed(true);
            if (extra !== undefined) {
                setBugResult(extra);
                sessionStorage.setItem(`bug_opt_${todayStr}`, String(extra));
            }
        }

        // Local fallback leaderboard entry
        const coinsEarned = parseFloat((score / 10).toFixed(1));
        const localEntry = {
            rank: 1, user_id: 'me', full_name: 'You', department_id: '',
            score, time_seconds: seconds, coins_earned: coinsEarned, is_me: true,
        };
        const todayLocal = localDateStr();
        const localBoard = { game_id: gameId, date: todayLocal, leaderboard: [localEntry], my_entry: localEntry, total_players: 1 };
        if (gameId === 'zip') setZipLb(prev => prev && prev.leaderboard.length > 0 ? prev : localBoard);
        else setBugLb(prev => prev && prev.leaderboard.length > 0 ? prev : localBoard);

        // Submit to backend — pass correct flag and metadata
        try {
            const result = await submitGameScore(gameId, seconds, correct, extra);
            if (result.total_coins !== undefined && result.total_coins !== null) {
                setRealCoins(result.total_coins);
            }
            if (result.total_xp !== undefined && result.total_xp !== null) {
                setTotalXp(result.total_xp);
            }
            if (result.streak_count !== undefined && result.streak_count !== null) {
                setStreak({
                    streak_count: result.streak_count,
                    last_activity_date: result.last_activity_date,
                    streak_start_date: result.streak_start_date
                } as any);
            }
            // Refresh activity dates
            getGameActivity().then(res => {
                setActivityDates(res.dates);
                if (res.streak) setStreak(res.streak);
            }).catch(() => { });
        } catch { /* offline or backend not deployed */ }

        // Refresh leaderboard from backend
        try {
            const lb = await getGameLeaderboard(gameId);
            if (gameId === 'zip') setZipLb(lb);
            else setBugLb(lb);
        } catch { /* keep local fallback */ }
    };

    // ── Local date helper (avoids UTC shift for IST +5:30) ──────────────────────
    function toLocalDS(d: Date): string {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    // ── Paged Monthly Contribution Graph (Horizontal Calendar) ──────────────────
    function ContributionGraph({ activityDates }: { activityDates: string[] }) {
        const today = new Date();
        const todayDS = toLocalDS(today);
        const [viewDate, setViewDate] = useState(new Date(today.getFullYear(), today.getMonth(), 1));

        // Get all days for the current view month
        const startOfMonth = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
        const endOfMonth = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0);

        // Grid start: Sunday before or on the 1st
        const startGrid = new Date(startOfMonth);
        startGrid.setDate(startGrid.getDate() - startGrid.getDay());

        // Grid end: Saturday after or on the last day
        const endGrid = new Date(endOfMonth);
        if (endGrid.getDay() < 6) {
            endGrid.setDate(endGrid.getDate() + (6 - endGrid.getDay()));
        }

        const startOfMonthDS = toLocalDS(startOfMonth);
        const days: { ds: string; dayNum: number; active: boolean; isToday: boolean; inMonth: boolean }[] = [];
        const curr = new Date(startGrid);
        while (curr <= endGrid) {
            const ds = toLocalDS(curr);
            days.push({
                ds,
                dayNum: curr.getDate(),
                active: activityDates.includes(ds),
                isToday: ds === todayDS,
                inMonth: curr.getMonth() === viewDate.getMonth()
            });
            curr.setDate(curr.getDate() + 1);
        }

        const changeMonth = (offset: number) => {
            setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + offset, 1));
        };

        const isCurrentMonth = viewDate.getFullYear() === today.getFullYear() && viewDate.getMonth() === today.getMonth();
        const hasPastActivity = activityDates.some(d => d < startOfMonthDS);

        const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

        return (
            <div className="contribution-container">
                <div className="contribution-header">
                    <span className="contribution-month">
                        {viewDate.toLocaleString('default', { month: 'long' }).toUpperCase()} {viewDate.getFullYear()}
                    </span>
                    <div className="contribution-nav">
                        <button className="contribution-nav-btn" onClick={() => changeMonth(-1)} disabled={!hasPastActivity}>&lt;</button>
                        <button className="contribution-nav-btn" onClick={() => changeMonth(1)} disabled={isCurrentMonth}>&gt;</button>
                    </div>
                </div>

                <div className="calendar-grid-container">
                    <div className="calendar-grid-header">
                        {dayNames.map(d => <div key={d} className="day-name">{d}</div>)}
                    </div>
                    <div className="calendar-grid">
                        {days.map(d => (
                            <div
                                key={d.ds}
                                className={`calendar-cell ${d.active ? 'active' : ''} ${d.isToday ? 'today' : ''} ${!d.inMonth ? 'other-month' : ''}`}
                                title={d.ds}
                            >
                                <span className="cell-date">{d.dayNum}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    const streakCount = streak?.streak_count ?? 0;
    const streakMsg = streakCount === 0 ? <><Gamepad2 size={14} /> Complete a game to start your streak!</> :
        streakCount < 3 ? <>{3 - streakCount} more day(s) to Star badge.</> :
            streakCount < 7 ? <><Star size={14} /> {7 - streakCount} more day(s) to Sparkle badge!</> :
                streakCount < 15 ? <><Sparkles size={14} /> {15 - streakCount} more day(s) to Orbit badge!</> :
                    streakCount < 30 ? <><Orbit size={14} /> {30 - streakCount} more day(s) to Target badge!</> :
                        streakCount < 50 ? <><Target size={14} /> {50 - streakCount} more day(s) to Medal badge!</> :
                            streakCount < 100 ? <><Medal size={14} /> {100 - streakCount} more day(s) to Trophy badge!</> :
                                streakCount < 250 ? <><Trophy size={14} /> {250 - streakCount} more day(s) to Master Flame!</> :
                                    streakCount < 500 ? <><Flame size={14} /> {500 - streakCount} more day(s) to Eternal Crown!</> :
                                        <><Crown size={14} /> Absolutely unstoppable!</>;

    return (
        <div className="games-container">
            {/* XP Bar */}
            <div className="xp-bar-wrapper">
                <div className="xp-bar-text">
                    <div className="xp-bar-label"><Gamepad2 size={14} /> Game XP</div>
                    <div className="xp-bar-value">{totalXp} XP</div>
                    <div className="xp-bar-coins"><Coins size={14} /> {realCoins !== null ? realCoins.toFixed(1) : '0.0'} Coins</div>
                </div>
                <div className="xp-track"><div className="xp-fill" style={{ width: `${Math.min((totalXp % 1000) / 10, 100)}%` }} /></div>
            </div>

            {/* Daily Streak */}
            <div className="games-section-card">
                <p className="games-section-title"><Flame size={18} fill="currentColor" /> Daily Streak</p>
                {streakLoading ? <div style={{ padding: '20px 0', textAlign: 'center' }}><IconMorphLoader size="sm" inline /> <span style={{ fontSize: '13px', color: '#64748b', marginLeft: '8px' }}>Loading streak…</span></div> : (
                    <>
                        <div className="streak-hero">
                            <span className="streak-flame"><Flame size={32} fill="currentColor" /></span>
                            <div>
                                <div className="streak-count">{streakCount}</div>
                                <div className="streak-count-label">Day{streakCount !== 1 ? 's' : ''} streak</div>
                            </div>
                            <div className="streak-msg">{streakMsg}</div>
                        </div>
                        <div className="contribution-graph-section">
                            <ContributionGraph activityDates={activityDates} />
                        </div>
                        <div className="streak-badges">
                            {MILESTONES.map(m => (
                                <div key={m.days} className={`streak-milestone${streakCount >= m.days ? (m.days >= 50 ? ' unlocked-purple' : ' unlocked') : ''}`}>
                                    {m.label}
                                </div>
                            ))}
                        </div>
                        <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 12, marginBottom: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Target size={14} className="text-primary" /> Complete any game each day to maintain your streak.
                        </p>
                    </>
                )}
            </div>

            {/* ZIP Game Card */}
            <GameCard
                gameId="zip"
                icon={<Route size={22} />}
                title="ZIP – Daily Path Challenge"
                description="Slide from waypoint 1 → N. Fill all boxes to complete the maze!"
                leaderboard={zipLb}
                lbLoading={zipLbLoading}
                alreadyPlayed={zipPlayed}
                image="/assets/games/zip_final.png"
                profile={profile}
                globalRankMap={globalRankMap}
            >
                <ZipGame
                    alreadyPlayed={zipPlayed}
                    readOnlyPath={zipPlayed ? zipResult : null}
                    readOnlyScore={zipPlayed ? zipLb?.my_entry?.score : undefined}
                    onComplete={(s, sec, path, correct) => handleGameComplete('zip', s, sec, correct, path)}
                />
            </GameCard>

            {/* Bug Game Card */}
            <GameCard
                gameId="bug"
                icon={<Bug size={22} />}
                title="Spot the Bug – Daily Debugging"
                description="Find the bug in the code snippet. Pick the correct line from 4 choices!"
                leaderboard={bugLb}
                lbLoading={bugLbLoading}
                alreadyPlayed={bugPlayed}
                image="/assets/games/bug_final.png"
                profile={profile}
                globalRankMap={globalRankMap}
            >
                <BugGame
                    alreadyPlayed={bugPlayed}
                    readOnlyOption={bugResult}
                    readOnlyScore={bugPlayed ? bugLb?.my_entry?.score : undefined}
                    onComplete={(score, secs, correct, optIdx) => handleGameComplete('bug', score, secs, correct, optIdx)}
                />
            </GameCard>
        </div>
    );
}
