interface ScoreCardProps {
    score: number | null;
    label?: string;
    size?: 'sm' | 'lg';
    variant?: 'default' | 'inverted';
}

function getScoreStyle(score: number) {
    // Return softer, pastel gradients with a 'comet' effect (faded start, bright end)
    // Scale: Pink (Minimum) -> Purple (Maximum)
    if (score >= 750) return { start: 'rgba(139, 92, 246, 0.2)', end: '#8B5CF6', track: 'rgba(139, 92, 246, 0.1)', text: '#6D28D9' }; // Primary Purple
    if (score >= 500) return { start: 'rgba(168, 85, 247, 0.2)', end: '#A855F7', track: 'rgba(168, 85, 247, 0.1)', text: '#7E22CE' }; // Purple-Pink
    if (score >= 350) return { start: 'rgba(217, 70, 239, 0.2)', end: '#D946EF', track: 'rgba(217, 70, 239, 0.1)', text: '#A21CAF' }; // Fuchsia
    return { start: 'rgba(236, 72, 153, 0.2)', end: '#EC4899', track: 'rgba(236, 72, 153, 0.1)', text: '#BE185D' };                 // Secondary Pink
}

export default function ScoreCard({ score, label = 'PRISM SCORE', size = 'lg', variant = 'default' }: ScoreCardProps) {
    const display = score !== null && score !== undefined ? score.toFixed(1) : '—';
    const baseStyle = score !== null && score !== undefined ? getScoreStyle(score) : { start: '#cbd5e1', end: '#94a3b8', track: '#f8fafc', text: '#64748b' };
    
    // Apply inverted theme overrides if requested (perfect for gradient backgrounds)
    const sStyle = variant === 'inverted' ? {
        start: '#ffffff',
        end: 'rgba(255,255,255,0.7)',
        track: 'rgba(255,255,255,0.2)',
        text: '#ffffff'
    } : baseStyle;
    
    // Size adjustments for a thicker, more prominent premium feel
    const radius = size === 'lg' ? 60 : 36;
    const stroke = size === 'lg' ? 26 : 14;
    const trackStroke = size === 'lg' ? 26 : 14;
    const boxSize = (radius + stroke) * 2;
    const circumference = 2 * Math.PI * radius;
    // PRISM scores are out of 1000, not 100!
    const pct = score !== null && score !== undefined ? Math.max(0, Math.min(score, 1000)) / 1000 : 0;
    
    // Unique ID for SVG gradients to prevent clash
    const gradientId = `scoreGradient-${Math.random().toString(36).substr(2, 9)}`;

    return (
        <div className={`score-card score-card--${size}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: size === 'lg' ? '12px' : '6px' }}>
            <div style={{ position: 'relative', width: boxSize, height: boxSize, filter: 'drop-shadow(0px 8px 16px rgba(0,0,0,0.06))' }}>
                <svg width={boxSize} height={boxSize} viewBox={`0 0 ${boxSize} ${boxSize}`}>
                    <defs>
                        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor={sStyle.start} />
                            <stop offset="100%" stopColor={sStyle.end} />
                        </linearGradient>
                    </defs>
                    
                    {/* Soft track background */}
                    <circle
                        cx={boxSize / 2}
                        cy={boxSize / 2}
                        r={radius}
                        fill="none"
                        stroke={sStyle.track}
                        strokeWidth={trackStroke}
                    />

                    {/* Comet Progress Bar with Gradient (Faded trailing tail to solid head) */}
                    <circle
                        cx={boxSize / 2}
                        cy={boxSize / 2}
                        r={radius}
                        fill="none"
                        stroke={`url(#${gradientId})`}
                        strokeWidth={stroke}
                        strokeDasharray={circumference}
                        strokeDashoffset={circumference * (1 - pct)}
                        strokeLinecap="round" // Creates the rounded comet head
                        transform={`rotate(-90 ${boxSize / 2} ${boxSize / 2})`}
                        style={{ transition: 'stroke-dashoffset 1.2s cubic-bezier(0.4, 0, 0.2, 1)' }}
                    />
                </svg>
                
                {/* Center score text absolutely positioned to guarantee perfect centering */}
                <div style={{ 
                    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, 
                    display: 'flex', alignItems: 'center', justifyContent: 'center' 
                }}>
                    <span style={{ 
                        fontFamily: 'var(--font-accent)', 
                        fontSize: size === 'lg' ? '32px' : '16px', 
                        fontWeight: 800, 
                        color: sStyle.text,
                        letterSpacing: '-0.5px'
                    }}>
                        {display}
                    </span>
                </div>
            </div>
            
            {label && (
                <span style={{ 
                    fontFamily: 'var(--font-heading)', 
                    fontSize: size === 'lg' ? '14px' : '11px', 
                    fontWeight: 700, 
                    color: variant === 'inverted' ? 'rgba(255,255,255,0.9)' : 'var(--color-text-secondary)',
                    textTransform: 'uppercase',
                    letterSpacing: '1px'
                }}>
                    {label}
                </span>
            )}
        </div>
    );
}
