import { Building } from 'lucide-react';
import { getInterpolatedScoreColor } from '../ScoreCard';
import type { DomainAvg } from '../../api/admin';

interface StrategyMatrixProps {
    departments: { id: string; name: string }[];
    domains: string[];
    deptDomainAverages: Record<string, DomainAvg[]>;
}

export default function AdminStrategyMatrix({ departments, domains, deptDomainAverages }: StrategyMatrixProps) {
    const sortedDepts = [...departments].sort((a, b) => a.name.localeCompare(b.name));
    const sortedDomains = [...domains].sort();

    return (
        <div className="glass-card premium-stat-card" style={{ padding: '32px', marginBottom: '32px', gridColumn: '1 / -1', overflowX: 'auto' }}>
            <div style={{ marginBottom: '24px' }}>
                <h3 style={{ fontSize: '20px', fontWeight: 700, margin: 0, fontFamily: 'var(--font-heading)' }}>Department vs. Domain Strategy Matrix</h3>
                <p style={{ margin: '4px 0 0 0', color: 'var(--color-text-secondary)', fontSize: '14px' }}>
                    Cross-functional performance heatmap
                </p>
            </div>
            
            <div style={{ minWidth: '800px' }}>
                <table style={{ 
                    width: '100%', 
                    borderCollapse: 'separate', 
                    borderSpacing: '8px', 
                    textAlign: 'center',
                    tableLayout: 'fixed' // Static column sizes
                }}>
                    <thead>
                        <tr>
                            <th style={{ 
                                padding: '12px', 
                                borderBottom: '2px solid var(--color-border-light)', 
                                textAlign: 'left', 
                                color: 'var(--color-text-muted)', 
                                fontWeight: 800,
                                fontSize: '12px',
                                textTransform: 'uppercase',
                                width: '120px' // Fixed dept column
                            }}>
                                Dept
                            </th>
                            {sortedDomains.map(dom => (
                                <th key={dom} style={{ 
                                    padding: '12px', 
                                    borderBottom: '2px solid var(--color-border-light)', 
                                    color: 'var(--color-text-muted)', 
                                    fontWeight: 700, 
                                    fontSize: '12px',
                                    textTransform: 'uppercase',
                                    width: '100px' // Fixed domain columns
                                }}>
                                    <div style={{ 
                                        whiteSpace: 'nowrap', 
                                        overflow: 'hidden', 
                                        textOverflow: 'ellipsis',
                                        width: '100%' 
                                    }} title={dom}>
                                        {dom}
                                    </div>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {sortedDepts.map(dept => {
                            const deptData = deptDomainAverages[dept.id] || [];
                            if (deptData.length === 0) return null;
                            
                            return (
                                <tr key={dept.id}>
                                    <td style={{ 
                                        padding: '12px', 
                                        textAlign: 'left', 
                                        fontWeight: 800, 
                                        color: 'var(--color-text-muted)', // Matched to domain colors
                                        fontSize: '13px',
                                        whiteSpace: 'nowrap'
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <Building size={14} style={{ opacity: 0.7 }} />
                                            {dept.id}
                                        </div>
                                    </td>
                                    {sortedDomains.map(dom => {
                                        const scoreData = deptData.find(d => d.domain_id === dom);
                                        const score = scoreData ? scoreData.average_prism : null;
                                        
                                        if (score === null) {
                                            return (
                                                <td key={dom}>
                                                    <div style={{
                                                        background: 'rgba(255,255,255,0.02)',
                                                        color: 'rgba(255,255,255,0.1)',
                                                        height: '44px', // Static size
                                                        borderRadius: '8px',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center'
                                                    }}>
                                                        -
                                                    </div>
                                                </td>
                                            );
                                        }

                                        const colors = getInterpolatedScoreColor(score);
                                        
                                        return (
                                            <td key={dom}>
                                                <div style={{
                                                    background: colors.hex,
                                                    color: '#fff',
                                                    height: '44px', // Static size
                                                    borderRadius: '8px',
                                                    fontWeight: 800,
                                                    fontSize: '14px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    boxShadow: `0 4px 10px ${colors.hex}30`,
                                                    textShadow: '0 1px 2px rgba(0,0,0,0.3)',
                                                    transition: 'all 0.2s ease',
                                                    cursor: 'pointer',
                                                    border: '1px solid rgba(255,255,255,0.1)'
                                                }}
                                                onMouseEnter={(e) => { 
                                                    e.currentTarget.style.transform = 'translateY(-2px)';
                                                    e.currentTarget.style.filter = 'brightness(1.1)';
                                                }}
                                                onMouseLeave={(e) => { 
                                                    e.currentTarget.style.transform = 'translateY(0)';
                                                    e.currentTarget.style.filter = 'brightness(1)';
                                                }}
                                                title={`${dept.name} - ${dom}: ${score.toFixed(1)}`}
                                                >
                                                    {Math.round(score)}
                                                </div>
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
