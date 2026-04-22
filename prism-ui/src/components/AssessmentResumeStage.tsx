import { useState, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Upload, FileText, CheckCircle, Loader2, AlertCircle, Sparkles } from 'lucide-react';
import { uploadResume, analyzeResume, type AnalysisResult } from '../api/resume-analyser';
import { prismEngine } from '../api/prism_engine';

interface AssessmentResumeStageProps {
  domain: string;
  sessionId?: string;
  onComplete: (result: any) => void;
}

export default function AssessmentResumeStage({ domain, sessionId, onComplete }: AssessmentResumeStageProps) {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [extractedText, setExtractedText] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) validateAndSet(dropped);
  }, []);

  const validateAndSet = (f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase();
    const accepted = ['pdf', 'docx', 'doc', 'txt'];
    
    if (!ext || !accepted.includes(ext)) {
      setError(`Unsupported file type. Please upload a PDF, DOCX, or TXT file.`);
      return;
    }

    if (f.size > 5 * 1024 * 1024) {
      setError('File size too large. Maximum 5MB allowed.');
      return;
    }

    setError('');
    setFile(f);
  };

  const handleAnalysis = async () => {
    if (!file) return;
    setLoading(true);
    setError('');
    
    try {
      let analysis: any;
      if (sessionId && !sessionId.startsWith('local-')) {
          // Send to the PRISM Engine securely so it logs into DynamoDB session correctly
          analysis = await prismEngine.analyzeResume(sessionId, file);
          setExtractedText(analysis.summary_text || '');
      } else {
          // Fallback for local-only testing
          const uploadData = await uploadResume(file);
          setExtractedText(uploadData.text_content);
          
          analysis = await analyzeResume({
            resume_text: uploadData.text_content,
            target_domain: domain
          });
      }

      setResult(analysis);
    } catch (e: any) {
      console.error('Resume Analysis Error:', e);
      setError(e.message || 'Analysis failed. Please ensure the cloud service is reachable.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="assessment-stage-container" style={{ animation: 'fadeIn 0.5s ease-out' }}>
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        
        {/* Header Section */}
        <div style={{ marginBottom: 40, display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{
            background: 'var(--color-primary)',
            borderRadius: '18px',
            padding: '14px',
            display: 'flex',
            boxShadow: '0 8px 20px rgba(var(--color-primary-rgb), 0.2)',
          }}>
            <FileText size={28} color="white" />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '32px', fontWeight: 800, color: 'var(--color-text)', fontFamily: 'var(--font-heading)' }}>
              Neural Profile Mapping
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: '15px', color: 'var(--color-text-muted)', fontWeight: 500 }}>
              Domain Focus: <span style={{ color: 'var(--color-primary)', fontWeight: 700 }}>{domain}</span>
            </p>
          </div>
        </div>

        {!result ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {/* Upload Area */}
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: `2px dashed ${dragging ? 'var(--color-primary)' : file ? 'var(--color-success)' : 'var(--color-border)'}`,
                borderRadius: '24px',
                padding: '80px 40px',
                textAlign: 'center',
                cursor: 'pointer',
                background: dragging ? 'rgba(var(--color-primary-rgb), 0.05)' : file ? 'rgba(16, 185, 129, 0.03)' : 'var(--color-surface)',
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                marginBottom: 32,
                boxShadow: 'var(--shadow-md)',
                position: 'relative',
                overflow: 'hidden'
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.doc,.txt"
                style={{ display: 'none' }}
                onChange={e => e.target.files?.[0] && validateAndSet(e.target.files[0])}
              />

              {/* Progress Overlay */}
              <AnimatePresence>
                {loading && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'rgba(255, 255, 255, 0.95)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 10,
                      backdropFilter: 'blur(4px)'
                    }}
                  >
                    <Loader2 className="animate-spin" size={48} color="var(--color-primary)" />
                    <h3 style={{ marginTop: 20, fontSize: '18px', fontWeight: 800, color: 'var(--color-primary)' }}>
                      MAPPING NEURAL DATA...
                    </h3>
                    <p style={{ marginTop: 8, fontSize: '14px', color: 'var(--color-text-muted)' }}>
                      Extracting expertise vectors & cross-referencing domain requirements
                    </p>
                    <div style={{ 
                      width: '200px', 
                      height: '4px', 
                      background: 'var(--color-primary-bg)', 
                      borderRadius: '2px', 
                      marginTop: 24,
                      overflow: 'hidden'
                    }}>
                       <motion.div 
                        animate={{ x: [-200, 200] }}
                        transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                        style={{ width: '100%', height: '100%', background: 'var(--color-primary)' }} 
                       />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {file ? (
                <div style={{ animation: 'bounceIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)' }}>
                  <div style={{ 
                    width: 64, 
                    height: 64, 
                    borderRadius: '20px', 
                    background: 'var(--color-mint-bg)', 
                    color: 'var(--color-success)', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center',
                    margin: '0 auto 20px'
                  }}>
                    <CheckCircle size={32} />
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--color-text)' }}>{file.name}</div>
                  <div style={{ fontSize: '14px', color: 'var(--color-text-muted)', marginTop: 8, fontWeight: 600 }}>
                    {(file.size / 1024).toFixed(1)} KB · Ready for Analysis
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ 
                    width: 80, 
                    height: 80, 
                    borderRadius: '50%', 
                    background: 'var(--color-primary-bg)', 
                    color: 'var(--color-primary)', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center',
                    margin: '0 auto 24px',
                    opacity: 0.8
                  }}>
                    <Upload size={36} />
                  </div>
                  <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--color-text)' }}>
                    Upload Professional Resume
                  </div>
                  <p style={{ fontSize: '15px', color: 'var(--color-text-muted)', marginTop: 12, fontWeight: 500, maxWidth: 300, marginInline: 'auto' }}>
                    Drag & drop or click to select your latest career blueprint (PDF, DOCX)
                  </p>
                </>
              )}
            </div>

            {error && (
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  display: 'flex', gap: 12, alignItems: 'center',
                  background: 'var(--color-coral-bg)', border: '1px solid rgba(var(--color-coral-rgb), 0.2)',
                  borderRadius: '16px', padding: '16px 20px', marginBottom: 24, color: 'var(--color-danger)', fontSize: '14px',
                  fontWeight: 600
                }}
              >
                <AlertCircle size={20} style={{ flexShrink: 0 }} /> <span>{error}</span>
              </motion.div>
            )}

            <button
              onClick={handleAnalysis}
              disabled={!file || loading}
              className="btn-primary-premium"
              style={{
                width: '100%', 
                height: '60px',
                fontSize: '18px', 
                fontWeight: 800, 
                borderRadius: '20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                opacity: !file || loading ? 0.6 : 1,
                cursor: !file || loading ? 'not-allowed' : 'pointer'
              }}
            >
              <Sparkles size={20} /> START NEURAL MAPPING
            </button>
          </motion.div>
        ) : (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }} 
            animate={{ opacity: 1, scale: 1 }}
            style={{ textAlign: 'center' }}
          >
            <div className="service-card-static" style={{ padding: '60px 40px', marginBottom: 32 }}>
              <div style={{ 
                width: 80, 
                height: 80, 
                borderRadius: '50%', 
                background: 'var(--color-mint-bg)', 
                color: 'var(--color-success)', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                margin: '0 auto 24px'
              }}>
                <CheckCircle size={40} />
              </div>
              <h2 style={{ fontSize: '32px', fontWeight: 800, color: 'var(--color-text)', marginBottom: 12, fontFamily: 'var(--font-heading)' }}>
                Blueprint Analyzed
              </h2>
              <p style={{ fontSize: '16px', color: 'var(--color-text-secondary)', fontWeight: 500, maxWidth: 400, margin: '0 auto' }}>
                Your professional profile has been successfully ingested and cross-referenced with <strong style={{ color: 'var(--color-primary)' }}>{domain}</strong> benchmarks.
              </p>
            </div>

            <button
              onClick={() => onComplete({ ...result!, raw_text: extractedText })}
              className="btn-primary-premium"
              style={{
                width: '100%', 
                height: '64px',
                fontSize: '18px', 
                fontWeight: 800, 
                borderRadius: '20px'
              }}
            >
              PROCEED TO APTITUDE ROUND →
            </button>
          </motion.div>
        )}
      </div>

      <style>{`
        @keyframes bounceIn {
          0% { transform: scale(0.3); opacity: 0; }
          50% { transform: scale(1.05); opacity: 1; }
          70% { transform: scale(0.9); }
          100% { transform: scale(1); }
        }
        .animate-spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
