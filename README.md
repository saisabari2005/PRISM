# 🔷 Prism Engine
### AI-Powered Unified Candidate Assessment Platform

Prism Engine is a full-stack, multi-service AI assessment platform that evaluates candidates across four dimensions — **Resume Quality**, **Aptitude**, **Technical MCQ**, and **AI Interview** — and combines them into a single unified **Prism Score (0–1000)**.

---

## 📐 System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     CANDIDATE BROWSER                           │
│              React Frontend (Vite · port 5174)                  │
│   Stage 1: Resume → Stage 2: Aptitude → Stage 3: Technical → Stage 4: Interview │
│                     → Prism Score Page                          │
└─────────────┬───────────────────────────────────────────────────┘
              │  HTTP (port 9000)
              ▼
┌─────────────────────────────────┐
│   Prism Engine Backend          │  ← Orchestration layer
│   FastAPI  (port 9000)          │     Groq AI for final report
│   Session state · Score engine  │
└──┬────────────────┬─────────────┘
   │                │
   │ HTTP :8000     │ HTTP + LiveKit WS
   ▼                ▼
┌──────────────┐  ┌──────────────────────────────┐
│ Resume       │  │ AI Interviewer                │
│ Analyser     │  │ LiveKit Agent  (port 7880)    │
│ FastAPI      │  │ Deepgram STT/TTS              │
│ (port 8000)  │  │ Groq LLM                      │
│              │  │ Beyond Presence Avatar         │
│ PyMuPDF DOCX │  └──────────────────────────────┘
│ Ensemble NER │
│ ATS Scorer   │  ┌──────────────────────────────┐
│ Groq AI      │  │ Aptitude Test                 │
└──────────────┘  │ Vanilla JS (port 9001)        │
                  │ Groq AI question generation   │
                  └──────────────────────────────┘
```

---

## 🗂️ Project Structure

```
Prism-Engine/
├── prism_engine/                  # Main orchestration service
│   ├── backend/                   # FastAPI — session, scoring, routing
│   │   ├── main.py
│   │   ├── store.py               # In-memory session store
│   │   ├── routers/
│   │   │   ├── session.py         # Start session, get domains
│   │   │   ├── resume.py          # Proxy to Resume Analyser
│   │   │   ├── aptitude.py        # Save aptitude score
│   │   │   ├── interview.py       # LiveKit token + save score
│   │   │   └── score.py           # Calculate final Prism Score
│   │   └── services/
│   │       ├── score_engine.py    # Weighted score formula
│   │       └── domain_jd.py       # Per-domain job descriptions
│   └── frontend/                  # React + Vite UI
│       └── src/pages/
│           ├── LandingPage.tsx
│           ├── ResumeStage.tsx
│           ├── AptitudeStage.tsx
│           ├── InterviewStage.tsx
│           └── PrismScorePage.tsx
│
├── resume_analyser/               # Resume analysis microservice
│   └── backend/
│       ├── routers/
│       │   ├── upload.py          # File upload + magic-byte validation
│       │   └── analyze.py         # End-to-end analysis pipeline
│       └── services/
│           ├── parser.py          # PDF/DOCX/TXT extraction
│           ├── ai_analyzer.py     # Groq LLM fact extraction
│           ├── deterministic_scorer.py  # Rule-based scoring
│           ├── ats_scorer.py      # ATS compatibility estimate
│           ├── ensemble_ner.py    # BERT + spaCy entity recognition
│           └── recommender.py     # Course recommendations
│
├── ai_interviewer/                # LiveKit voice interview agent
│   ├── db_based.py                # Main agent (Groq LLM + Deepgram)
│   └── token_server.py            # LiveKit room token server
│
└── aptitude/                      # Standalone aptitude test app
    ├── app.js                     # Timer, scoring, Groq question gen
    └── index.html
```

---

## 🔄 End-to-End Workflow

### Stage 0 — Session Start
1. Candidate enters their **Roll Number** and selects a **Domain** (e.g., *AI & ML*, *Web Dev*, *Data Analysis*)
2. Frontend calls `POST /api/session/start` → Prism Backend creates a session with a unique `session_id`

### Stage 1 — Resume Analysis
1. Candidate uploads their resume (PDF, DOCX, DOC, or TXT)
2. **Client-side validation** runs first (extension whitelist → MIME type → magic byte sniff)
3. Resume is sent to `POST /api/resume/analyze` on the Prism Backend
4. Prism Backend proxies it to the **Resume Analyser** service:
   - `upload.py` validates file size, real MIME type, and minimum word count (≥30 words)
   - `parser.py` extracts text with layout-aware PDF parsing (multi-column support) or DOCX/TXT
   - **Resume Gate**: rejects documents with no recognisable resume sections (no Skills/Experience/Education)
   - `ensemble_ner.py` runs BERT + spaCy for entity extraction
   - `ai_analyzer.py` uses **Groq LLM** to extract structured facts (skills, gaps, improvements)
   - `deterministic_scorer.py` computes a rule-based score (0–1000)
   - `ats_scorer.py` computes ATS compatibility (0–100%)
5. Result displayed: **Domain Job Match %**, **ATS Compatibility %**, **Overall Resume Score / 1000**
6. Score saved to session; candidate advances to Stage 2

### Stage 2 — Aptitude Test
1. **Groq AI** generates 10 domain-specific multiple-choice questions in real time
2. Timer runs at **2× speed** (45 seconds per question, decrementing 2 per second)
3. Candidate submits answers → score calculated as a percentage
4. Frontend calls `POST /api/aptitude/submit` → Prism Backend normalises score to **0–1000 scale**
5. Candidate advances to Stage 3

### Stage 3 — AI Interview
1. Frontend calls `POST /api/interview/start` → Prism Backend calls the **AI Interviewer token server**
2. LiveKit room is created; candidate's browser joins via WebRTC
3. The **LiveKit Agent** (`db_based.py`) connects to the room and:
   - Generates 10 domain-specific interview questions using **Groq LLM**
   - Speaks questions using **Deepgram Aura TTS** (`aura-asteria-en`)
   - Renders a **Beyond Presence avatar** (video track) as the virtual interviewer
   - Listens to candidate answers via **Deepgram Nova-2 STT**
   - Evaluates each answer using a Groq LLM judge after every response
4. On interview end, agent sends an `evaluation` JSON payload via **LiveKit DataChannel**:
   ```json
   {
     "type": "evaluation",
     "verdict": "Strong Candidate",
     "score": 78,
     "strengths": ["..."],
     "weaknesses": ["..."],
     "summary": "..."
   }
   ```
5. Frontend receives evaluation, scales score to 0–1000, and auto-submits to `POST /api/interview/complete`

### Stage 4 — Prism Score
1. Frontend calls `POST /api/score/calculate`
2. Prism Backend retrieves all four stage scores and computes the **weighted Prism Score**:
   ```
   Prism Score = (Resume × 0.30) + (Aptitude × 0.15) + (Technical × 0.20) + (Interview × 0.35)
   ```
3. **Groq AI** generates a personalised report: Summary · Strengths · Weaknesses · Recommendations · Improvement Plan · Placement Readiness
4. Final grade assigned on 0–1000 scale:

| Grade | Range | Label |
|-------|-------|-------|
| A+    | ≥ 850 | Exceptional |
| A     | ≥ 750 | Excellent |
| B+    | ≥ 650 | Very Good |
| B     | ≥ 550 | Good |
| C     | ≥ 400 | Average |
| D     | < 400 | Needs Improvement |

---

## ⚙️ Environment Setup

### Prerequisites
| Tool | Version |
|------|---------|
| Python | ≥ 3.10 |
| Node.js | ≥ 18 |
| uv (Python pkg manager) | latest |
| PostgreSQL | ≥ 14 (for AI Interviewer) |

---

### 1. Prism Engine Backend — `.env`
`prism_engine/backend/.env`
```env
GROQ_API_KEY=your_groq_api_key

# Sub-service URLs (defaults for local dev)
RESUME_ANALYZER_URL=http://localhost:8000
INTERVIEW_TOKEN_URL=http://localhost:7880
```

### 2. Prism Engine Frontend — `.env`
`prism_engine/frontend/.env`
```env
VITE_GROQ_API_KEY=your_groq_api_key
```

### 3. Resume Analyser Backend — `.env`
`resume_analyser/backend/.env`
```env
GROQ_API_KEY=your_groq_api_key
```

### 4. AI Interviewer — `.env`
`ai_interviewer/.env`
```env
LIVEKIT_URL=wss://your-livekit-cloud-url
LIVEKIT_API_KEY=your_livekit_api_key
LIVEKIT_API_SECRET=your_livekit_api_secret
DEEPGRAM_API_KEY=your_deepgram_api_key
GROQ_API_KEY=your_groq_api_key
POSTGRES_DSN=postgresql://user:password@localhost:5432/interview_db
BEY_AVATAR_ID=your_beyond_presence_avatar_id
BEY_API_KEY=your_beyond_presence_api_key
```

---

## 🚀 Running All Services

Open **5 separate terminal windows** and run each command:

### Terminal 1 — Resume Analyser (port 8000)
```bash
cd resume_analyser/backend
uv run uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### Terminal 2 — AI Interviewer Token Server (port 7880)
```bash
cd ai_interviewer
uv run python token_server.py
```

### Terminal 3 — AI Interviewer LiveKit Agent
```bash
cd ai_interviewer
uv run db_based.py dev
```

### Terminal 4 — Prism Engine Backend (port 9000)
```bash
cd prism_engine/backend
uv run uvicorn main:app --host 0.0.0.0 --port 9000 --reload
```

### Terminal 5 — Prism Engine Frontend (port 5174)
```bash
cd prism_engine/frontend
npm install        # first time only
npm run dev
```

Then open **http://localhost:5174** in your browser.

---

## 🌐 API Reference

### Prism Engine Backend (port 9000)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET`  | `/api/session/domains` | List available assessment domains |
| `POST` | `/api/session/start` | Create a new candidate session |
| `POST` | `/api/resume/analyze` | Upload & analyze resume (proxied) |
| `POST` | `/api/aptitude/submit` | Submit aptitude test score |
| `POST` | `/api/interview/start` | Create LiveKit room + get token |
| `POST` | `/api/interview/complete` | Submit AI interview score |
| `POST` | `/api/score/calculate` | Compute final Prism Score + report |

### Resume Analyser (port 8000)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/upload` | Upload resume file (PDF/DOCX/TXT) |
| `POST` | `/api/analyze` | Full analysis pipeline |
| `POST` | `/api/ats-score` | Detailed ATS compatibility estimate |
| `POST` | `/api/parse` | Structured data extraction only |

---

## 🏗️ Tech Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | React 18, Vite, TypeScript, Framer Motion |
| **Prism Backend** | FastAPI, Python 3.10+, uv, httpx |
| **Resume Analyser** | FastAPI, PyMuPDF, python-docx, spaCy, Transformers (BERT), Groq |
| **AI Interviewer** | LiveKit Agents SDK, Deepgram STT/TTS, Groq LLM, Beyond Presence Avatar |
| **Aptitude** | Vanilla JS, Groq AI (browser-side via API) |
| **Database** | PostgreSQL (interview transcripts & Q&A logs) |
| **LLM** | Groq (Llama 3 / Mixtral) |

---

## 🔒 Security Notes

- All API keys must be stored in `.env` files — **never committed to Git**
- The `prism_engine/frontend/.env` exposes `VITE_GROQ_API_KEY` client-side (only used for aptitude question generation; scoped to read-only operations)
- LiveKit tokens are short-lived and generated server-side per session
- Resume files are processed in-memory via temp files and deleted immediately after parsing

---

## 📊 Scoring Reference

| Component | Weight | Scale | Description |
|-----------|--------|-------|-------------|
| Resume Score | 30% | 0–1000 | Deterministic rule-based + NER |
| Aptitude Score | 15% | 0–1000 | % correct × 10 |
| Technical Score | 20% | 0–1000 | Domain MCQ logic × 10 |
| Interview Score | 35% | 0–1000 | AI judge evaluation × 10 |
| **Prism Score** | **100%** | **0–1000** | Weighted combination |

---

## 🙋 Common Issues

| Issue | Fix |
|-------|-----|
| Resume shows "None" in summary | Restart the Resume Analyser service after recent updates |
| Interview audio not playing | Ensure your browser allows microphone and audio autoplay |
| "Upload a Resume" error for DOCX | Verify `python-docx` is installed in the Resume Analyser venv |
| Avatar not visible | Check LiveKit video track subscription in browser console |
| Score > 1000 | Prism Backend clamps all scores to max 1000 automatically |
| Token server port conflict | Ensure port 7880 is free before starting `token_server.py` |
