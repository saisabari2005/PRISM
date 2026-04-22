import { useState, useEffect } from 'react';
import { 
    FileUser, 
    MessageSquare, 
    Brain, 
    Sparkles, 
    Gamepad2
} from 'lucide-react';

const ICONS = [
    { icon: Brain, label: 'Aptitude' },
    { icon: FileUser, label: 'Resume' },
    { icon: MessageSquare, label: 'Interview' },
    { icon: FileUser, label: 'Resume' },
    { icon: Sparkles, label: 'Engine' },
    { icon: Gamepad2, label: 'Games' }
];

interface IconMorphLoaderProps {
    size?: 'sm' | 'md' | 'lg';
    text?: string;
    overlay?: boolean;
    inline?: boolean;
}

export default function IconMorphLoader({ size = 'md', text, overlay = false, inline = false }: IconMorphLoaderProps) {
    const [index, setIndex] = useState(0);
    const [isMorphing, setIsMorphing] = useState(true);

    useEffect(() => {
        const interval = setInterval(() => {
            setIsMorphing(false);
            setTimeout(() => {
                setIndex((prev) => (prev + 1) % ICONS.length);
                setIsMorphing(true);
            }, 300); // Wait for fade out
        }, 1200);

        return () => clearInterval(interval);
    }, []);

    const CurrentIcon = ICONS[index].icon;
    
    // Size mapping
    const sizes = {
        sm: { container: 32, icon: 16 },
        md: { container: 64, icon: 28 },
        lg: { container: 96, icon: 42 }
    };

    if (inline) {
        return (
            <span className={`premium-loader-inline loader-${size}`}>
                <CurrentIcon 
                    size={sizes[size].icon} 
                    strokeWidth={2.5} 
                    className={isMorphing ? 'morph-in' : 'morph-out'} 
                />
            </span>
        );
    }

    const loader = (
        <div className={`premium-loader-container loader-${size}`}>
            <div className="premium-loader-glass">
                <div className={`premium-loader-icon ${isMorphing ? 'morph-in' : 'morph-out'}`}>
                    <CurrentIcon size={sizes[size].icon} strokeWidth={2.5} color="var(--color-primary)" />
                </div>
                {/* Orbital glow effect handled by CSS */}
                <div className="premium-loader-glow" />
            </div>
            {text && <p className="premium-loader-text">{text}</p>}
        </div>
    );

    if (overlay) {
        return (
            <div className="premium-loader-overlay">
                {loader}
            </div>
        );
    }

    return loader;
}
