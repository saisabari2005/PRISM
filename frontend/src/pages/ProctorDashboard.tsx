import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Search, CheckCircle, ExternalLink, ShieldAlert } from 'lucide-react';

const ADMIN_KEY_STORAGE = 'prism_proctor_key';

interface SessionSummary {
  session_id: string;
  roll_no: string;
  domain: string;
  stage: string;
  integrity_score: number;
  event_count: number;
  disqualified: boolean;
  created_at: string;
  completed_at: string | null;
  prism_score: number | null;
}

interface EventLog {
  type: string;
  timestamp: string;
  metadata: any;
}

export default function ProctorDashboard() {
  const [password, setPassword] = useState(localStorage.getItem(ADMIN_KEY_STORAGE) || '');
  const [isAuth, setIsAuth] = useState(false);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [sessionDetail, setSessionDetail] = useState<{ events: EventLog[] } | null>(null);

  useEffect(() => {
    if (password) fetchSessions();
  }, []);

  const fetchSessions = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('http://localhost:9000/api/proctor/sessions', {
        headers: { 'X-Proctor-Key': password }
      });
      if (res.status === 403) throw new Error('Invalid Admin Key');
      if (!res.ok) throw new Error('Failed to fetch sessions');
      const data = await res.json();
      setSessions(data.sessions.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
      setIsAuth(true);
      localStorage.setItem(ADMIN_KEY_STORAGE, password);
    } catch (e: any) {
      setError(e.message);
      setIsAuth(false);
    } finally {
      setLoading(false);
    }
  };

  const fetchDetail = async (id: string) => {
    setSelectedSession(id);
    setSessionDetail(null);
    try {
      const res = await fetch(`http://localhost:9000/api/proctor/session/${id}`, {
        headers: { 'X-Proctor-Key': password }
      });
      const data = await res.json();
      setSessionDetail(data);
    } catch (e) {
      console.error(e);
    }
  };

  if (!isAuth) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, fontFamily: "'Inter', sans-serif" }}>
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
        style={{ maxWidth: 440, width: '100%', background: 'var(--surface)', padding: 56, borderRadius: 'var(--radius)', border: '1px solid var(--border)', textAlign: 'center', boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--primary-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 28px' }}>
          <Shield size={32} color="var(--primary)" />
        </div>
        <h2 style={{ color: 'var(--text)', fontSize: 26, fontWeight: 900, marginBottom: 12, fontFamily: "'Outfit', sans-serif" }}>Admin Portal</h2>
        <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 40, fontWeight: 500 }}>Secure access for assessment monitoring</p>
        <div style={{ position: 'relative', marginBottom: 20 }}>
          <input
            type="password" placeholder="Enter Admin Secret Key"
            value={password} onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchSessions()}
            style={{ width: '100%', padding: '16px 20px', background: 'var(--surface-2)', border: '2px solid var(--border)', borderRadius: 14, color: 'var(--text)', outline: 'none', fontSize: 15, fontWeight: 600, textAlign: 'center' }}
          />
        </div>
        {error && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 20, fontWeight: 600 }}>{error}</div>}
        <motion.button onClick={fetchSessions} disabled={loading} whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.98 }}
          style={{ width: '100%', padding: '16px', background: 'var(--primary)', border: 'none', borderRadius: 'var(--radius-pill)', color: 'white', fontWeight: 800, cursor: 'pointer', fontSize: 16, boxShadow: '0 8px 16px rgba(139, 92, 246, 0.2)' }}>
          {loading ? 'Authenticating...' : 'Access Dashboard'}
        </motion.button>
      </motion.div>
    </div>
  );

  const filtered = sessions.filter(s =>
    s.roll_no.toLowerCase().includes(search.toLowerCase()) ||
    s.domain.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text)', fontFamily: "'Inter', sans-serif", padding: '60px 40px' }}>
      <div style={{ maxWidth: 1400, margin: '0 auto' }}>
        
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 48 }}>
          <div>
            <h1 style={{ fontSize: 32, fontWeight: 900, margin: 0, display: 'flex', alignItems: 'center', gap: 16, fontFamily: "'Outfit', sans-serif" }}>
              <div style={{ background: 'var(--primary)', padding: 10, borderRadius: 12, display: 'flex' }}><Shield size={32} color="white" /></div> Proctor Control Panel
            </h1>
            <p style={{ color: 'var(--muted)', margin: '8px 0 0', fontSize: 16, fontWeight: 500 }}>Live session monitoring · {sessions.length} candidates tracked</p>
          </div>
          <button onClick={() => { localStorage.removeItem(ADMIN_KEY_STORAGE); setIsAuth(false); }}
            style={{ padding: '12px 24px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-pill)', color: 'var(--muted)', fontSize: 14, fontWeight: 700, cursor: 'pointer', boxShadow: 'var(--shadow)', transition: 'all 0.2s' }}>
            🔒 System Logout
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: selectedSession ? '1fr 440px' : '1fr', gap: 32 }}>
          
          {/* Main List */}
          <div style={{ background: 'var(--surface)', borderRadius: 'var(--radius)', border: '1px solid var(--border)', overflow: 'hidden', boxShadow: 'var(--shadow)' }}>
            <div style={{ padding: 24, borderBottom: '1px solid var(--border)', display: 'flex', gap: 20, background: 'var(--surface-2)' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={20} style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
                <input
                  type="text" placeholder="Search roll no, domain, or candidate..."
                  value={search} onChange={(e) => setSearch(e.target.value)}
                  style={{ width: '100%', padding: '14px 16px 14px 50px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', outline: 'none', fontSize: 15, fontWeight: 500 }}
                />
              </div>
              <button onClick={fetchSessions} style={{ padding: '0 24px', background: 'var(--primary)', border: 'none', borderRadius: 12, color: 'white', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 10px rgba(139, 92, 246, 0.2)' }}>Refresh Live Feed</button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ background: 'var(--section)', fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 800 }}>
                  <tr>
                    <th style={{ padding: '20px 24px' }}>Candidate Profile</th>
                    <th style={{ padding: '20px 24px' }}>Integrity Metric</th>
                    <th style={{ padding: '20px 24px' }}>Violations</th>
                    <th style={{ padding: '20px 24px' }}>Current Phase</th>
                    <th style={{ padding: '20px 24px' }}>Final Score</th>
                    <th style={{ padding: '20px 24px' }}>Action</th>
                  </tr>
                </thead>
                <tbody style={{ fontSize: 14 }}>
                  {filtered.map(s => {
                    const intScore = s.integrity_score;
                    const intColor = intScore >= 100 ? 'var(--success)' : intScore >= 70 ? 'var(--warning)' : 'var(--danger)';
                    const isDisqualified = s.disqualified || intScore === 0;
                    return (
                      <tr key={s.session_id} 
                        onClick={() => fetchDetail(s.session_id)}
                        style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer', background: selectedSession === s.session_id ? 'var(--primary-light)' : 'transparent', transition: 'all 0.2s' }}>
                        <td style={{ padding: '20px 24px' }}>
                          <div style={{ fontWeight: 800, color: 'var(--text)', fontSize: 16, fontFamily: "'Outfit', sans-serif" }}>{s.roll_no}</div>
                          <div style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>{s.domain}</div>
                        </td>
                        <td style={{ padding: '20px 24px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div style={{ width: 60, height: 6, background: 'var(--surface-2)', borderRadius: 10 }}>
                              <div style={{ width: `${intScore}%`, height: '100%', background: intColor, borderRadius: 10 }} />
                            </div>
                            <span style={{ fontWeight: 800, color: intColor, fontSize: 15 }}>{intScore}%</span>
                          </div>
                          {isDisqualified && <div style={{ fontSize: 10, color: 'var(--danger)', fontWeight: 900, marginTop: 4, letterSpacing: 0.5 }}>🚫 DISQUALIFIED</div>}
                        </td>
                        <td style={{ padding: '20px 24px' }}>
                          <span style={{ padding: '6px 12px', borderRadius: 10, background: s.event_count > 0 ? 'rgba(251, 113, 133, 0.1)' : 'rgba(110, 231, 183, 0.1)', color: s.event_count > 0 ? 'var(--danger)' : 'var(--success)', fontSize: 12, fontWeight: 800 }}>
                            {s.event_count} Logged Events
                          </span>
                        </td>
                        <td style={{ padding: '20px 24px' }}>
                          <span style={{ textTransform: 'capitalize', fontSize: 13, color: 'var(--text)', fontWeight: 600, background: 'var(--section)', padding: '4px 10px', borderRadius: 8 }}>{s.stage}</span>
                        </td>
                        <td style={{ padding: '20px 24px' }}>
                          <span style={{ fontWeight: 900, color: 'var(--primary)', fontSize: 18, fontFamily: "'Outfit', sans-serif" }}>{s.prism_score ?? '—'}</span>
                        </td>
                        <td style={{ padding: '20px 24px' }}>
                          <button style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer' }}><ExternalLink size={18} /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filtered.length === 0 && <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)', fontWeight: 600 }}>No active candidates matching search.</div>}
            </div>
          </div>

          {/* Side Panel Detail */}
          <AnimatePresence>
            {selectedSession && (
              <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30 }}
                style={{ background: 'var(--surface)', borderRadius: 'var(--radius)', border: '1px solid var(--border)', padding: 32, height: 'fit-content', position: 'sticky', top: 40, boxShadow: 'var(--shadow-lg)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 }}>
                  <h3 style={{ margin: 0, fontSize: 20, fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>Incident Timeline</h3>
                  <button onClick={() => setSelectedSession(null)} style={{ background: 'var(--surface-2)', border: 'none', width: 32, height: 32, borderRadius: '50%', color: 'var(--muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>✕</button>
                </div>

                {!sessionDetail ? (
                  <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--muted)' }}>Retrieving secure logs...</div>
                ) : sessionDetail.events.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '60px 0', background: 'rgba(110, 231, 183, 0.05)', borderRadius: 20, border: '1px dashed rgba(110, 231, 183, 0.3)' }}>
                    <CheckCircle size={48} color="var(--success)" style={{ marginBottom: 16, opacity: 0.5 }} />
                    <div style={{ fontWeight: 800, color: 'var(--success)', fontSize: 16 }}>100% Session Integrity</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4, fontWeight: 500 }}>No suspicious events tracked.</div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                    {sessionDetail.events.map((ev, i) => (
                      <div key={i} style={{ display: 'flex', gap: 16, position: 'relative' }}>
                        {i < sessionDetail.events.length - 1 && <div style={{ position: 'absolute', left: 18, top: 36, bottom: -20, width: 2, background: 'var(--border)' }} />}
                        <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--surface)', border: '2px solid var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1, boxShadow: '0 4px 10px rgba(251, 113, 133, 0.2)' }}>
                          <ShieldAlert size={16} color="var(--danger)" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--danger)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                            {ev.type.replace(/_/g, ' ')}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, fontWeight: 600 }}>
                            Tracked at {new Date(ev.timestamp).toLocaleTimeString()}
                          </div>
                          {ev.metadata && <div style={{ fontSize: 11, color: 'var(--muted)', background: 'var(--surface-2)', padding: '6px 10px', borderRadius: 8, marginTop: 6 }}>{JSON.stringify(ev.metadata)}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ marginTop: 32, paddingTop: 32, borderTop: '2px dashed var(--border)' }}>
                   <div style={{ fontSize: 11, fontWeight: 900, color: 'var(--muted)', marginBottom: 16, letterSpacing: 1.5, textTransform: 'uppercase' }}>Session Diagnostics</div>
                   <div style={{ fontSize: 13, background: 'var(--section)', padding: 20, borderRadius: 16, color: 'var(--text)', lineHeight: 1.7, fontWeight: 500, border: '1px solid var(--border)' }}>
                     <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}><span>Started:</span> <strong style={{ color: 'var(--primary)' }}>{sessions.find(s => s.session_id === selectedSession)?.created_at ? new Date(sessions.find(s => s.session_id === selectedSession)!.created_at).toLocaleString() : '—'}</strong></div>
                     <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Security Layer:</span> <strong style={{ color: 'var(--success)' }}>V2.0-ENABLED</strong></div>
                   </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
