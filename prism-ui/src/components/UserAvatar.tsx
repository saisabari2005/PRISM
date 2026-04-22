import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { 
    Medal, 
    Shield, 
    Star, 
    Sparkles, 
    Orbit, 
    Target, 
    Trophy, 
    Flame, 
    Crown,
    X
} from 'lucide-react';

interface UserAvatarProps {
    name: string;
    rank?: number;
    streak?: number;
    /** The student's game leaderboard rank (separate from global rank). When provided, shows a game-specific badge. */
    gameRank?: number;
    /** When false, the game/streak badge is hidden (user opted out). Defaults to true. */
    showGameBadge?: boolean;
    size?: 'sm' | 'md' | 'lg' | 'xl';
    avatarUrl?: string;
    className?: string;
    style?: React.CSSProperties;
    onClick?: () => void;
    /** Force standard circle styling (no rank glow/colors) even if rank is provided. */
    ignoreRankCircle?: boolean;
    /** If true, clicking the circle previews the full image. Defaults to true if avatarUrl is present. */
    allowZoom?: boolean;
}

const getRankBadge = (rank?: number) => {
    if (!rank) return null;
    if (rank === 1) return { icon: Medal, color: '#ffd700', label: 'Gold',   className: 'badge-rank-1' };
    if (rank === 2) return { icon: Medal, color: '#c0c0c0', label: 'Silver', className: 'badge-rank-2' };
    if (rank === 3) return { icon: Medal, color: '#cd7f32', label: 'Bronze', className: 'badge-rank-3' };
    if (rank <= 10) return { icon: Shield, color: 'var(--color-primary)', label: 'Elite', className: 'badge-rank-top10' };
    return null;
};

const getStreakBadge = (streak?: number) => {
    if (!streak || streak < 3) return null;
    if (streak >= 500) return { icon: Crown,    color: '#f43f5e', label: '500d' };
    if (streak >= 250) return { icon: Flame,    color: '#f59e0b', label: '250d' };
    if (streak >= 100) return { icon: Trophy,   color: '#8b5cf6', label: '100d' };
    if (streak >= 50)  return { icon: Medal,    color: '#ffd700', label: '50d' };
    if (streak >= 30)  return { icon: Target,   color: '#3b82f6', label: '30d' };
    if (streak >= 15)  return { icon: Orbit,    color: '#06b6d4', label: '15d' };
    if (streak >= 7)   return { icon: Sparkles, color: '#64748b', label: '7d' };
    return               { icon: Star,     color: '#cd7f32', label: '3d' };
};

/** Returns a game-rank-specific badge for the top 3 daily game positions */
const getGameRankBadge = (gameRank?: number) => {
    if (!gameRank) return null;
    if (gameRank === 1) return { icon: Trophy, color: '#ffd700', label: '#1 Today' };
    if (gameRank === 2) return { icon: Medal,  color: '#c0c0c0', label: '#2 Today' };
    if (gameRank === 3) return { icon: Medal,  color: '#cd7f32', label: '#3 Today' };
    return null;
};

const UserAvatar: React.FC<UserAvatarProps> = ({ 
    name, 
    rank, 
    streak,
    gameRank,
    showGameBadge = true,  // default: show badge
    size = 'md', 
    avatarUrl,
    className = '',
    style,
    onClick,
    ignoreRankCircle = false,
    allowZoom = true
}) => {
    const [imgError, setImgError] = useState(false);
    const [showPreview, setShowPreview] = useState(false);
    
    const initials = name
        .split(' ')
        .map(n => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

    const rankBadge   = getRankBadge(rank);
    const gameRankBadge = showGameBadge ? getGameRankBadge(gameRank) : null;
    const streakBadge = showGameBadge ? getStreakBadge(streak) : null;

    const sizeClasses = { sm: 'avatar-sm', md: 'avatar-md', lg: 'avatar-lg', xl: 'avatar-xl' };
    const iconSizes   = { sm: 10, md: 14, lg: 18, xl: 22 };

    const getCircleClass = () => {
        if (ignoreRankCircle) return 'circle-standard';
        if (rank === 1) return 'circle-rank-1';
        if (rank === 2) return 'circle-rank-2';
        if (rank === 3) return 'circle-rank-3';
        return 'circle-standard';
    };

    return (
        <div 
            className={`premium-avatar-container ${sizeClasses[size]} ${className} ${(onClick || (allowZoom && avatarUrl && !imgError)) ? 'clickable' : ''}`}
            style={style}
            onClick={(e) => {
                if (allowZoom && avatarUrl && !imgError) {
                    e.stopPropagation();
                    setShowPreview(true);
                } else if (onClick) {
                    onClick();
                }
            }}
        >
            <div className={`avatar-circle ${getCircleClass()}`}>
                {avatarUrl && !imgError ? (
                    <img 
                        src={avatarUrl} 
                        alt={name} 
                        className="avatar-img" 
                        onError={() => setImgError(true)}
                    />
                ) : (
                    <span className="avatar-initials">{initials || '?'}</span>
                )}
            </div>

            {/* Rank badge — top-right (PRISM GLOBAL) */}
            {rankBadge && (
                <div
                    className={`avatar-badge rank-badge ${rankBadge.className}`}
                    title={`Rank #${rank}: ${rankBadge.label}`}
                >
                    <rankBadge.icon
                        size={iconSizes[size]}
                        fill={(rank !== undefined && rank <= 3) ? rankBadge.color : 'none'}
                        color={rankBadge.color}
                        strokeWidth={2.5}
                    />
                </div>
            )}

            {/* Game daily rank badge — top-left */}
            {gameRankBadge && (
                <div
                    className="avatar-badge game-rank-badge"
                    title={gameRankBadge.label}
                    style={{ top: -4, left: -4 }}
                >
                    <gameRankBadge.icon
                        size={iconSizes[size]}
                        fill={gameRankBadge.color}
                        color={gameRankBadge.color}
                        strokeWidth={2.5}
                    />
                </div>
            )}

            {/* Streak badge — bottom-left or top-left (if no game rank) */}
            {streakBadge && (
                <div
                    className="avatar-badge streak-badge"
                    title={`${streak} Day Streak`}
                    style={gameRankBadge ? { bottom: -4, left: -4, top: 'auto' } : { top: -4, left: -4 }}
                >
                    <streakBadge.icon
                        size={iconSizes[size]}
                        fill={(streak !== undefined && streak >= 250) ? streakBadge.color : 'none'}
                        color={streakBadge.color}
                        strokeWidth={2.5}
                    />
                </div>
            )}

            {/* Avatar Preview Modal */}
            {showPreview && avatarUrl && createPortal(
                <div 
                    className="avatar-preview-overlay"
                    onClick={(e) => {
                        e.stopPropagation();
                        setShowPreview(false);
                    }}
                >
                    <div className="avatar-preview-content" onClick={e => e.stopPropagation()}>
                        <button 
                            className="avatar-preview-close" 
                            onClick={() => setShowPreview(false)}
                        >
                            <X size={24} />
                        </button>
                        <div className={`avatar-preview-circle-outer ${rank === 1 ? 'preview-rank-1' : rank === 2 ? 'preview-rank-2' : rank === 3 ? 'preview-rank-3' : ''}`}>
                            <div className="avatar-preview-circle-inner">
                                <img src={avatarUrl} alt={name} className="avatar-preview-img" />
                            </div>
                        </div>
                        <div className="avatar-preview-info">
                            <h2 className="avatar-preview-name">{name}</h2>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default UserAvatar;
