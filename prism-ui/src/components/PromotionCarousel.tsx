import React, { useState, useEffect } from 'react';
import illustrationWelcome from '../assets/illustration-welcome.png';
import slideAbout from '../assets/slide-about.png';
import slideAssessment from '../assets/slide-assessment.png';
import slideResume from '../assets/slide-resume.png';
import slideInterview from '../assets/slide-interview.png';
import slideAptitude from '../assets/slide-aptitude.png';
import {
    Target,
    FileText,
    Mic,
    Brain,
    Gem,
    HandMetal,
    Award
} from 'lucide-react';

interface Slide {
    id: number;
    title: string;
    subtitle: string;
    image: string;
    bonus?: React.ReactNode;
}

interface PromotionCarouselProps {
    studentName?: string;
    prismScore?: number;
}

export default function PromotionCarousel({ studentName, prismScore }: PromotionCarouselProps) {
    const [currentSlide, setCurrentSlide] = useState(0);

    const slides: Slide[] = [
        {
            id: 1,
            title: studentName ? `Hi ${studentName}! Ready to reach your goals?` : "Ready to reach your goals?",
            subtitle: "Track your progress, build skills, and climb the rankings.",
            image: illustrationWelcome,
            bonus: (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '16px' }}>
                    <div style={{ background: 'rgba(255,255,255,0.2)', padding: '8px 16px', borderRadius: '100px', display: 'flex', alignItems: 'center', gap: '8px', backdropFilter: 'blur(4px)' }}>
                        <HandMetal size={16} /> Welcome back
                    </div>
                    {prismScore && (
                        <div className="hero-slide-score" style={{ marginTop: 0 }}>
                            Your PRISM Score: <strong>{prismScore.toFixed(0)}</strong> <Award size={20} style={{ marginLeft: 4 }} />
                        </div>
                    )}
                </div>
            )
        },
        {
            id: 2,
            title: "PRISM",
            subtitle: "The University Student Intelligence & Placement Platform. Unifying your campus experience with AI-powered insights and industry readiness tools.",
            image: slideAbout,
            bonus: <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--color-primary)', background: 'white', padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 700 }}><Gem size={14} /> Premium Experience</div>
        },
        {
            id: 3,
            title: "PRISM Engine",
            subtitle: "Master your profile with domain knowledge skill benchmarking. Assess your core competencies with expert-curated testing across multiple technical and soft-skill domains.",
            image: slideAssessment,
            bonus: <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#8B5CF6', background: 'white', padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 700 }}><Target size={14} /> Domain Analysis</div>
        },
        {
            id: 4,
            title: "Resume Analyser",
            subtitle: "AI-Powered CV Optimization. Get instant feedback and industry-alignment scores to ensure your resume stands out to top recruiters.",
            image: slideResume,
            bonus: <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#10B981', background: 'white', padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 700 }}><FileText size={14} /> AI Audit</div>
        },
        {
            id: 5,
            title: "Mock Interviews",
            subtitle: "Practice with our AI interviewer and get real-time feedback on your performance.",
            image: slideInterview,
            bonus: <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#EC4899', background: 'white', padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 700 }}><Mic size={14} /> Voice Practice</div>
        },
        {
            id: 6,
            title: "Aptitude Preparation",
            subtitle: "Level up your logic and intelligence with our new dedicated prep module.",
            image: slideAptitude,
            bonus: <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#F59E0B', background: 'white', padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 700 }}><Brain size={14} /> Logic Prep</div>
        }
    ];

    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentSlide((prev) => (prev + 1) % slides.length);
        }, 5000);
        return () => clearInterval(timer);
    }, [slides.length]);

    return (
        <div className="hero-carousel">
            {slides.map((slide, index) => (
                <div
                    key={slide.id}
                    className={`hero-slide ${index === currentSlide ? 'hero-slide--active' : ''}`}
                >
                    <div className="hero-slide-content">
                        <div className="hero-slide-text">
                            <h1 className="hero-slide-title">{slide.title}</h1>
                            <p className="hero-slide-subtitle">{slide.subtitle}</p>
                            {slide.bonus}
                        </div>
                        <div className="hero-slide-illustration">
                            <img src={slide.image} alt="" />
                        </div>
                    </div>
                </div>
            ))}

            <div className="hero-carousel-dots">
                {slides.map((_, i) => (
                    <button
                        key={i}
                        className={`carousel-dot ${i === currentSlide ? 'active' : ''}`}
                        onClick={() => setCurrentSlide(i)}
                    />
                ))}
            </div>
        </div>
    );
}
