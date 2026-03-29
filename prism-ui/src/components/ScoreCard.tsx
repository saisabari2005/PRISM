interface ScoreCardProps {
    score: number | null;
    label?: string;
    size?: 'sm' | 'lg';
    variant?: 'default' | 'inverted';
}

function interpolateColor(c1: number[], c2: number[], factor: number) {
    const r = Math.round(c1[0] + factor * (c2[0] - c1[0]));
    const g = Math.round(c1[1] + factor * (c2[1] - c1[1]));
    const b = Math.round(c1[2] + factor * (c2[2] - c1[2]));
    return [r, g, b];
}

export function getInterpolatedScoreColor(score: number) {
    const stops = [
        { score: 0,   base: [236, 72, 153], text: [190, 24, 93],  hex: '#EC4899' }, // Secondary Pink
        { score: 350, base: [217, 70, 239], text: [162, 28, 175], hex: '#D946EF' }, // Fuchsia
        { score: 500, base: [168, 85, 247], text: [126, 34, 206], hex: '#A855F7' }, // Purple-Pink
        { score: 750, base: [139, 92, 246], text: [109, 40, 217], hex: '#8B5CF6' }  // Primary Purple
    ];

    let baseRgb = stops[3].base;
    let textRgb = stops[3].text;
    let hex = stops[3].hex;

    if (score <= stops[0].score) {
        baseRgb = stops[0].base;
        textRgb = stops[0].text;
        hex = stops[0].hex;
    } else if (score < stops[3].score) {
        for (let i = 0; i < stops.length - 1; i++) {
            if (score >= stops[i].score && score <= stops[i+1].score) {
                const range = stops[i+1].score - stops[i].score;
                const factor = (score - stops[i].score) / range;
                baseRgb = interpolateColor(stops[i].base, stops[i+1].base, factor);
                textRgb = interpolateColor(stops[i].text, stops[i+1].text, factor);
                
                hex = `#${baseRgb.map(c => c.toString(16).padStart(2, '0')).join('')}`;
                break;
            }
        }
    }

    return {
        start: `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, 0.2)`,
        end: hex,
        track: `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, 0.1)`,
        text: `rgb(${textRgb[0]}, ${textRgb[1]}, ${textRgb[2]})`,
        hex: hex
    };
}

function getScoreStyle(score: number) {
    return getInterpolatedScoreColor(score);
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
                        <linearGradient 
                            id={gradientId} 
                            x1="100%" 
                            y1="50%" 
                            x2={`${50 + 50 * Math.cos(pct * 2 * Math.PI)}%`} 
                            y2={`${50 + 50 * Math.sin(pct * 2 * Math.PI)}%`}
                        >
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
