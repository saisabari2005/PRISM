import { useState, useEffect } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import type { RankedStudent } from '../../api/admin';
import { getPerformanceTrend } from '../../api/admin';

type Timeframe = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

interface TrendDataPoint {
    date: string;
    score: number;
    timestamp?: number;
}

// Keep the local processor as a high-performance fallback/bridge
function processLocalFallbackData(students: RankedStudent[], timeframe: Timeframe, department?: string, domain?: string): TrendDataPoint[] {
    if (!students || students.length === 0) return [];
    const now = new Date();
    const startTime = new Date();

    switch (timeframe) {
        case '1D': startTime.setHours(now.getHours() - 24); break;
        case '1W': startTime.setDate(now.getDate() - 7); break;
        case '1M': startTime.setMonth(now.getMonth() - 1); break;
        case '3M': startTime.setMonth(now.getMonth() - 3); break;
        case '6M': startTime.setMonth(now.getMonth() - 6); break;
        case '1Y': startTime.setFullYear(now.getFullYear() - 1); break;
        case 'ALL': startTime.setTime(0); break;
    }

    const groups: Record<string, { sum: number; count: number; timestamp: number }> = {};
    students.forEach(s => {
        if (department && s.department_id !== department) return;
        if (domain && s.domain_id !== domain) return;

        const d = new Date(s.assessed_at);
        if (d >= startTime) {
            let key = '';
            let ts = 0;
            if (timeframe === '1D') {
                const hour = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours());
                key = hour.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                ts = hour.getTime();
            } else {
                const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
                key = day.toLocaleDateString([], { month: 'short', day: 'numeric' });
                ts = day.getTime();
            }
            if (!groups[key]) {
                groups[key] = { sum: 0, count: 0, timestamp: ts };
            }
            groups[key].sum += s.prism_score;
            groups[key].count += 1;
        }
    });

    return Object.entries(groups)
        .map(([date, data]) => ({
            date,
            score: Number((data.sum / data.count).toFixed(1)),
            timestamp: data.timestamp
        }))
        .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
}

interface AdminPerformanceTrendProps {
    currentAverage?: number;
    students?: RankedStudent[];
    availableDepartments?: string[];
    availableDomains?: string[];
    lockedDepartment?: string;
}

export default function AdminPerformanceTrend({ currentAverage = 70, students = [], availableDepartments = [], availableDomains = [], lockedDepartment }: AdminPerformanceTrendProps) {
    const [timeframe, setTimeframe] = useState<Timeframe>('1M');
    const [department, setDepartment] = useState<string>(lockedDepartment || '');
    const [domain, setDomain] = useState<string>('');
    const [performanceData, setPerformanceData] = useState<TrendDataPoint[]>([]);

    // Fetch from real API
    useEffect(() => {
        const fetchData = async () => {

            try {
                const data = await getPerformanceTrend(timeframe, department, domain);
                if (data && data.length > 0) {
                    setPerformanceData(data);
                } else {
                    // Fallback to client-side aggregation if API returns nothing
                    setPerformanceData(processLocalFallbackData(students, timeframe, department, domain));
                }
            } catch (err) {
                console.error("Failed to fetch trend from API:", err);
                setPerformanceData(processLocalFallbackData(students, timeframe, department, domain));
            }
        };

        fetchData();
    }, [timeframe, department, domain, students]);

    const chartData = performanceData;
    const hasData = chartData.length > 0;

    // Find min and max for the Y axis
    const scores = chartData.map((d: TrendDataPoint) => d.score).filter(s => !isNaN(s));
    const minScore = scores.length > 0 ? Math.max(0, Math.floor(Math.min(...scores) - 5)) : 0;
    const maxScore = scores.length > 0 ? Math.min(1000, Math.ceil(Math.max(...scores) + 5)) : 1000;

    const timeframes: Timeframe[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];

    return (
        <div className="glass-card premium-stat-card" style={{ padding: '32px', marginBottom: '32px', gridColumn: '1 / -1' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                    <h3 style={{ fontSize: '20px', fontWeight: 700, margin: 0, fontFamily: 'var(--font-heading)' }}>
                        {lockedDepartment ? `${lockedDepartment} Performance Trend` : 'Institutional Performance Trend'}
                    </h3>
                    <p style={{ margin: '4px 0 0 0', color: 'var(--color-text-secondary)', fontSize: '14px' }}>
                        Average PRISM Score trajectory {lockedDepartment ? `for ${lockedDepartment}` : 'over time'}
                    </p>
                </div>
                
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: '8px' }}>
                        {!lockedDepartment && (
                            <select className="input" style={{ width: 140, height: 36, padding: '0 12px', fontSize: 13 }} value={department} onChange={e => setDepartment(e.target.value)}>
                                <option value="">All Depts</option>
                                {availableDepartments.map(d => <option key={d} value={d}>{d}</option>)}
                            </select>
                        )}
                        <select className="input" style={{ width: 140, height: 36, padding: '0 12px', fontSize: 13 }} value={domain} onChange={e => setDomain(e.target.value)}>
                            <option value="">All Domains</option>
                            {availableDomains.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                    </div>
                    <div className="timeframe-selector">
                        {timeframes.map(tf => (
                            <button
                                key={tf}
                                className={`tf-btn ${timeframe === tf ? 'active' : ''}`}
                                onClick={() => setTimeframe(tf)}
                            >
                                {tf}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div style={{ width: '100%', height: '350px', position: 'relative' }}>
                {!hasData ? (
                    <div style={{ 
                        position: 'absolute', 
                        top: 0, 
                        left: 0, 
                        right: 0, 
                        bottom: 0, 
                        display: 'flex', 
                        flexDirection: 'column',
                        alignItems: 'center', 
                        justifyContent: 'center',
                        color: 'var(--color-text-muted)',
                        background: 'rgba(var(--color-primary-rgb), 0.02)',
                        borderRadius: '12px'
                    }}>
                        <p style={{ margin: 0, fontWeight: 600 }}>No assessment data found for this period</p>
                        <p style={{ margin: '4px 0 0 0', fontSize: '12px' }}>Current Snapshot: {currentAverage.toFixed(1)}</p>
                    </div>
                ) : (
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                            <defs>
                                <linearGradient id="colorScore" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.4}/>
                                    <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0}/>
                                </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border-light)" />
                            <XAxis 
                                dataKey="date" 
                                axisLine={false} 
                                tickLine={false} 
                                tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }} 
                                dy={10}
                            />
                            <YAxis 
                                domain={[minScore, maxScore]} 
                                axisLine={false} 
                                tickLine={false} 
                                tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }}
                            />
                            <Tooltip 
                                contentStyle={{ 
                                    borderRadius: '12px', 
                                    border: 'none', 
                                    boxShadow: 'var(--shadow-lg)',
                                    background: 'var(--color-surface)',
                                    color: 'var(--color-text)'
                                }}
                                itemStyle={{ color: 'var(--color-primary)', fontWeight: 'bold' }}
                                formatter={(value: any) => [`${value}`, 'PRISM Score']}
                                labelStyle={{ color: 'var(--color-text-muted)', marginBottom: '4px' }}
                            />
                            <Area 
                                type="monotone" 
                                dataKey="score" 
                                stroke="var(--color-primary)" 
                                strokeWidth={3}
                                fillOpacity={1} 
                                fill="url(#colorScore)" 
                                activeDot={{ r: 6, fill: 'var(--color-primary)', stroke: 'var(--color-surface)', strokeWidth: 3 }}
                            />
                        </AreaChart>
                    </ResponsiveContainer>
                )}
            </div>
        </div>
    );
}
