import { useState } from 'react';
import { motion } from 'framer-motion';
import { api } from '../api/api';
import { useSession } from '../context/SessionContext';
import { BrainCircuit, BarChart3, Cloud, Settings2, ShieldCheck, Code2, UserRound } from 'lucide-react';

const DOMAINS = [
  { id: 'AI & ML', icon: <BrainCircuit size={32} color="var(--primary)" />, desc: 'Machine Learning, Deep Learning, NLP, MLOps' },
  { id: 'Data Analysis', icon: <BarChart3 size={32} color="var(--primary)" />, desc: 'SQL, Python, BI Tools, Statistics, ETL' },
  { id: 'Cloud', icon: <Cloud size={32} color="var(--primary)" />, desc: 'AWS, GCP, Azure, Terraform, Serverless' },
  { id: 'DevOps', icon: <Settings2 size={32} color="var(--primary)" />, desc: 'CI/CD, Docker, Kubernetes, Linux, SRE' },
  { id: 'Cybersecurity', icon: <ShieldCheck size={32} color="var(--primary)" />, desc: 'Pen Testing, SIEM, OWASP, Compliance' },
  { id: 'Software Development', icon: <Code2 size={32} color="var(--primary)" />, desc: 'DSA, System Design, APIs, OOP' },
];

// Only letters and spaces
const NAME_REGEX = /^[A-Za-z][A-Za-z ]{0,48}[A-Za-z]$|^[A-Za-z]{2,50}$/;

export default function StartPage() {
  const { setSessionId, setStudentName, setDomain, setStage } = useSession();
  const [nameInput, setNameInput] = useState('');
  const [selectedDomain, setSelectedDomain] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleStart = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) return setError('Please enter your Student Name.');
    if (!NAME_REGEX.test(trimmed))
      return setError('Name must contain only letters and spaces (no numbers or symbols).');
    if (!selectedDomain) return setError('Please select an assessment domain.');

    setError('');
    setLoading(true);
    try {
      const session = await api.startSession(trimmed, selectedDomain);
      setSessionId(session.session_id);
      setStudentName(session.student_name || session.roll_no);
      setDomain(session.domain);
      setStage('resume');  // go straight to resume stage
    } catch (e: any) {
      setError(e.message || 'Failed to start session. Ensure the Prism Engine backend is running.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--bg)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '40px 20px',
      fontFamily: "'Inter', sans-serif",
    }}>
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        style={{ textAlign: 'center', marginBottom: 40 }}
      >
        <div style={{
          fontSize: 48,
          fontWeight: 900,
          background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          letterSpacing: '-2px',
          marginBottom: 6,
          fontFamily: "'Outfit', sans-serif",
        }}>
          Register
        </div>
        <div style={{ fontSize: 16, color: 'var(--muted)', fontWeight: 500 }}>
          Enter your details to begin the PRISM assessment
        </div>
      </motion.div>

      {/* Card */}
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5, delay: 0.2 }}
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: '48px',
          width: '100%',
          maxWidth: 760,
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        {/* Student Name — Change 6 */}
        <div style={{ marginBottom: 40 }}>
          <label style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 14,
            fontWeight: 700,
            color: 'var(--text)',
            marginBottom: 10,
            letterSpacing: 0.5,
          }}>
            <UserRound size={16} color="var(--primary)" />
            STUDENT NAME
          </label>
          <input
            type="text"
            value={nameInput}
            onChange={e => setNameInput(e.target.value)}
            placeholder="e.g. Arjun Sharma"
            onKeyDown={e => e.key === 'Enter' && handleStart()}
            style={{
              width: '100%',
              padding: '16px 20px',
              background: 'var(--surface-2)',
              border: '2px solid transparent',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text)',
              fontSize: 16,
              fontWeight: 500,
              outline: 'none',
              boxSizing: 'border-box',
              fontFamily: "'Inter', sans-serif",
              transition: 'all 0.2s',
            }}
            onFocus={e => {
              e.currentTarget.style.borderColor = 'var(--primary)';
              e.currentTarget.style.background = 'var(--surface)';
              e.currentTarget.style.boxShadow = '0 0 0 4px var(--accent-glow)';
            }}
            onBlur={e => {
              e.currentTarget.style.borderColor = 'transparent';
              e.currentTarget.style.background = 'var(--surface-2)';
              e.currentTarget.style.boxShadow = 'none';
            }}
          />
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8, fontWeight: 500 }}>
            Letters and spaces only — this will appear on your PRISM Score report.
          </div>
        </div>

        {/* Domain Selection */}
        <div style={{ marginBottom: 40 }}>
          <label style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--text)', marginBottom: 20, letterSpacing: 0.5 }}>
            ASSESSMENT DOMAIN
          </label>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 16,
          }}>
            {DOMAINS.map((domain) => (
              <motion.button
                key={domain.id}
                onClick={() => setSelectedDomain(domain.id)}
                whileHover={{ y: -4, boxShadow: 'var(--shadow)' }}
                whileTap={{ scale: 0.98 }}
                style={{
                  padding: '24px',
                  background: selectedDomain === domain.id ? 'var(--primary-light)' : 'var(--surface)',
                  border: `2px solid ${selectedDomain === domain.id ? 'var(--primary)' : 'var(--border)'}`,
                  borderRadius: 'var(--radius)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.2s ease',
                }}
              >
                <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center' }}>{domain.icon}</div>
                <div style={{ fontSize: 16, fontWeight: 800, color: selectedDomain === domain.id ? 'var(--primary)' : 'var(--text)', marginBottom: 6 }}>
                  {domain.id}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5, fontWeight: 500 }}>
                  {domain.desc}
                </div>
              </motion.button>
            ))}
          </div>
        </div>

        {error && (
          <motion.div
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            style={{
              background: 'rgba(251, 113, 133, 0.05)',
              border: '1px solid var(--danger)',
              borderRadius: 12,
              padding: '14px 20px',
              color: 'var(--danger)',
              fontSize: 14,
              fontWeight: 700,
              marginBottom: 24,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            ⚠️ {error}
          </motion.div>
        )}

        <motion.button
          onClick={handleStart}
          disabled={loading}
          whileHover={{ scale: loading ? 1 : 1.01, y: loading ? 0 : -2 }}
          whileTap={{ scale: loading ? 1 : 0.98 }}
          style={{
            width: '100%',
            padding: '18px',
            background: loading ? 'var(--border)' : 'var(--primary)',
            border: 'none',
            borderRadius: 'var(--radius-pill)',
            color: 'white',
            fontSize: 18,
            fontWeight: 700,
            cursor: loading ? 'not-allowed' : 'pointer',
            fontFamily: "'Outfit', sans-serif",
            boxShadow: loading ? 'none' : '0 10px 20px rgba(139, 92, 246, 0.2)',
            transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
        >
          {loading ? '⏳ Preparing Assessment...' : '🚀 Continue to Resume Upload'}
        </motion.button>
      </motion.div>
    </div>
  );
}
