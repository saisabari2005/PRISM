import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Upload, FileText, CheckCircle, XCircle } from 'lucide-react';
import { api } from '../api/api';
import { useSession } from '../context/SessionContext';

// ─── Accepted file types ────────────────────────────────────────────────────
const ACCEPTED_EXTENSIONS = new Set(['.pdf', '.docx', '.doc', '.txt']);
const ACCEPTED_MIME = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/plain',
  '', // drag-drop often gives empty MIME
]);

/** Sniff first 4 bytes to get real file type */
function detectMagicBytes(file: File): Promise<string | null> {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const buf = new Uint8Array(e.target?.result as ArrayBuffer);
      const hex = Array.from(buf.slice(0, 4)).map(b => b.toString(16).padStart(2, '0')).join('');
      if (hex.startsWith('25504446')) resolve('.pdf');       // %PDF
      else if (hex.startsWith('504b0304')) resolve('.docx'); // PK\x03\x04 ZIP
      else resolve(null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsArrayBuffer(file.slice(0, 8));
  });
}

/** Turn a raw backend error string into something actionable */
function friendlyError(raw: string): string {
  if (!raw) return 'Analysis failed. Please try a different file.';
  const r = raw.toLowerCase();
  if (r.includes('too short') || r.includes('words extracted')) return raw;
  if (r.includes('image-only') || r.includes('empty_pdf') || r.includes('no text could be extracted'))
    return '📷 This PDF appears to be scanned / image-only. Please use a text-based PDF, or export from Word / Google Docs.';
  if (r.includes('password') || r.includes('encrypted'))
    return '🔒 This PDF is password-protected. Remove the password and try again.';
  if (r.includes('corrupted') || r.includes('invalid'))
    return '⚠️ The file appears corrupted or in an unsupported format. Try re-saving it.';
  if (r.includes('does not match extension'))
    return "❌ The file's content doesn't match its extension. Please upload the real PDF, DOCX, or TXT file.";
  if (r.includes('connection refused') || r.includes('unavailable'))
    return '🔌 Resume Analyzer service is offline. Make sure it is running on port 8000.';
  return raw;
}

export default function ResumeStage() {
  const { sessionId, domain, setResumeResult, setStage } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<any>(null);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) validateAndSet(dropped);
  }, []);

  const validateAndSet = async (f: File) => {
    const ext = ('.' + f.name.split('.').pop()?.toLowerCase()) as string;

    // 1. Extension whitelist
    if (!ACCEPTED_EXTENSIONS.has(ext)) {
      setError(`❌ Unsupported file type '${ext}'. Please upload a PDF, DOCX, or TXT file.`);
      return;
    }

    // 2. MIME type check (empty MIME is OK — common on drag-drop)
    if (f.type && !ACCEPTED_MIME.has(f.type)) {
      setError('❌ Unsupported format. Please upload a PDF, DOCX, or TXT file.');
      return;
    }

    // 3. Magic byte check — catch renamed files
    if (ext === '.pdf' || ext === '.docx' || ext === '.doc') {
      const detected = await detectMagicBytes(f);
      if (detected !== null && detected !== ext) {
        const ok = (ext === '.doc' || ext === '.docx') && detected === '.docx';
        if (!ok) {
          setError(`❌ File content doesn't match '${ext}'. Detected: '${detected}'. Upload the real file.`);
          return;
        }
      }
    }

    setError('');
    setFile(f);
  };

  const handleAnalysis = async () => {
    if (!file || !sessionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.analyzeResume(sessionId, file);

      // Guard: if backend returned a null/invalid score, reject it
      const score = res?.resume_score;
      if (score == null || typeof score !== 'number' || isNaN(score)) {
        setError(
          '⚠️ Could not extract a valid score from this file. ' +
          'Please upload a text-based PDF, DOCX, or TXT resume.'
        );
        return;
      }

      setResult(res);
      setResumeResult(res);
    } catch (e: any) {
      setError(friendlyError(e.message));
    } finally {
      setLoading(false);
    }
  };

  // Change 4: Route to aptitude intro page, not directly to aptitude
  const proceedToAptitude = () => setStage('aptitude_intro');




  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--bg)',
      padding: '40px 20px',
      fontFamily: "'Inter', sans-serif",
    }}>
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        {/* Header */}
        <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} style={{ marginBottom: 40 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
            <div style={{
              background: 'var(--primary)',
              borderRadius: 14, padding: '12px', display: 'flex',
              boxShadow: '0 8px 16px rgba(139, 92, 246, 0.2)',
            }}>
              <FileText size={24} color="white" />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 34, fontWeight: 900, color: 'var(--text)', fontFamily: "'Outfit', sans-serif" }}>Resume Analysis</h1>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--muted)', fontWeight: 600 }}>
                Stage 1 of 3 &nbsp;·&nbsp; Domain: <span style={{ color: 'var(--primary)' }}>{domain}</span>
              </p>
            </div>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 15, margin: 0, paddingLeft: 68, fontWeight: 500, lineHeight: 1.6 }}>
            Your resume will be analyzed specifically against <strong style={{ color: 'var(--primary)' }}>{domain}</strong> domain requirements.
          </p>
        </motion.div>

        {!result ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {/* Drop Zone */}
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => document.getElementById('resume-file-input')?.click()}
              style={{
                border: `2px dashed ${dragging ? 'var(--primary)' : file ? 'var(--success)' : 'var(--border)'}`,
                borderRadius: 20,
                padding: '64px 32px',
                textAlign: 'center',
                cursor: 'pointer',
                background: dragging ? 'var(--primary-light)' : file ? 'rgba(110, 231, 183, 0.05)' : 'var(--card)',
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                marginBottom: 32,
                boxShadow: 'var(--shadow)',
              }}
            >
              <input
                id="resume-file-input"
                type="file"
                accept=".pdf,.docx,.doc,.txt"
                style={{ display: 'none' }}
                onChange={e => e.target.files?.[0] && validateAndSet(e.target.files[0])}
              />
              {file ? (
                <>
                  <CheckCircle size={56} color="var(--success)" style={{ margin: '0 auto 20px' }} />
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--success)' }}>{file.name}</div>
                  <div style={{ fontSize: 14, color: 'var(--muted)', marginTop: 8, fontWeight: 600 }}>
                    {(file.size / 1024).toFixed(1)} KB · Click to change
                  </div>
                </>
              ) : (
                <>
                  <Upload size={56} color="var(--primary)" style={{ margin: '0 auto 20px', opacity: 0.5 }} />
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>
                    Drop your resume here
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--muted)', marginTop: 8, fontWeight: 500 }}>
                    Supports PDF, DOCX, DOC, TXT · Click to browse
                  </div>
                </>
              )}
            </div>

            {error && (
              <div style={{
                display: 'flex', gap: 10, alignItems: 'flex-start',
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
                borderRadius: 12, padding: '14px 16px', marginBottom: 16, color: '#fca5a5', fontSize: 13,
                lineHeight: 1.5,
              }}>
                <XCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} /> <span>{error}</span>
              </div>
            )}

            <motion.button
              onClick={handleAnalysis}
              disabled={!file || loading}
              whileHover={{ scale: !file || loading ? 1 : 1.01, y: !file || loading ? 0 : -2 }}
              whileTap={{ scale: !file || loading ? 1 : 0.98 }}
              style={{
                width: '100%', padding: '18px',
                background: !file || loading ? 'var(--border)' : 'var(--primary)',
                border: 'none', borderRadius: 'var(--radius-pill)', color: 'white',
                fontSize: 18, fontWeight: 700, cursor: !file || loading ? 'not-allowed' : 'pointer',
                fontFamily: "'Outfit', sans-serif",
                boxShadow: !file || loading ? 'none' : '0 10px 20px rgba(139, 92, 246, 0.2)',
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >
              {loading
                ? '🔍 Analyzing against ' + domain + '...'
                : '🔍 Analyze Resume'}
            </motion.button>

            {loading && (
              <div style={{ textAlign: 'center', marginTop: 20, color: 'rgba(255,255,255,0.45)', fontSize: 13 }}>
                Analyzing your resume... (20–40 seconds)
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            {/* Result Card */}
            <div style={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)', padding: 40, marginBottom: 32,
              boxShadow: 'var(--shadow-xl)',
            }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
                <CheckCircle size={64} color="var(--success)" />
                <div style={{ textAlign: 'center' }}>
                  <h2 style={{ margin: 0, fontSize: 32, color: 'var(--text)', fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>Analysis Complete</h2>
                  <p style={{ margin: '8px 0 0', fontSize: 16, color: 'var(--muted)', fontWeight: 600 }}>Domain Verified: <span style={{ color: 'var(--primary)' }}>{domain}</span></p>
                </div>
              </div>
            </div>

            <motion.button
              onClick={proceedToAptitude}
              whileHover={{ scale: 1.02, y: -2 }}
              whileTap={{ scale: 0.98 }}
              style={{
                width: '100%', padding: '18px',
                background: 'var(--primary)',
                border: 'none', borderRadius: 'var(--radius-pill)', color: 'white',
                fontSize: 18, fontWeight: 700, cursor: 'pointer',
                fontFamily: "'Outfit', sans-serif",
                boxShadow: '0 10px 20px rgba(139, 92, 246, 0.2)',
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >
              Proceed to Aptitude Test →
            </motion.button>
          </motion.div>
        )}
      </div>
    </div>
  );
}
