# 🎙️ PRISM — AI Interview Agent

> **PRISM** is an AI-powered institutional platform that assesses student placement readiness through resume analysis and voice-based interviews. It generates a standardised PRISM Score, provides personalised skill-gap recommendations, and offers multi-level analytics dashboards for students, HODs, and administrators to enable data-driven placement preparation.

This module is the **LiveKit Voice Agent** — a real-time voice interview system built with **LiveKit**, **Deepgram STT**, **Groq LLM**, and **PostgreSQL**. The agent conducts a structured **10-minute** voice interview, generates tailored questions from the candidate's job title and resume, records answers, scores them, and presents a detailed evaluation card in the browser.

---

## 📋 Table of Contents

- [Architecture Overview](#architecture-overview)
- [Prerequisites](#prerequisites)
- [1 — Clone the Repository](#1--clone-the-repository)
- [2 — Install Python & uv](#2--install-python--uv)
- [3 — Install Dependencies](#3--install-dependencies)
- [4 — Set Up PostgreSQL](#4--set-up-postgresql)
- [5 — Create Your `.env` File](#5--create-your-env-file)
- [6 — Get API Keys](#6--get-api-keys)
- [7 — Run the System](#7--run-the-system)
- [8 — Use the Interface](#8--use-the-interface)
- [File Structure](#file-structure)
- [How It Works](#how-it-works)
- [Troubleshooting](#troubleshooting)

---

## Architecture Overview

```
Browser (interview.html)
    │  WebRTC audio + DataChannel
    ▼
LiveKit Cloud  ──────────────────────────────────────────────────────┐
    │                                                                │
    │  RTC session (voice)           Agent dispatch (job metadata)  │
    ▼                                                                │
token_server.py                    db_based.py (agent worker)        │
  • FastAPI HTTP server             • Connects to LiveKit Cloud      │
  • Serves interview.html           • Deepgram STT (speech→text)     │
  • Issues LiveKit JWT tokens       • Groq LLM (questions + scoring) │
  • Dispatches agent to room        • PostgreSQL (all data saved)     │
                                    • Sends eval JSON via DataChannel │
                                    └────────────────────────────────┘
```

---

## Prerequisites

| Requirement | Minimum Version | Notes |
|---|---|---|
| **Python** | 3.13+ | Required by `pyproject.toml` |
| **uv** | latest | Fast Python package manager |
| **PostgreSQL** | 14+ | Local or remote instance |
| **LiveKit Cloud account** | — | Free tier works fine |
| **Deepgram account** | — | Free tier: 45,000 min/month |
| **Groq account** | — | Free tier: 100 req/min |
| **A modern browser** | Chrome / Edge recommended | For echo cancellation support |

---

## 1 — Clone the Repository

```bash
git clone <your-repo-url>
cd livekit-voice-agent
```

---

## 2 — Install Python & uv

### Install `uv` (if not already installed)

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

**macOS / Linux:**
```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Verify installation:
```bash
uv --version
```

> `uv` will automatically download and manage the correct Python version (3.13+) for this project — no separate Python install needed.

---

## 3 — Install Dependencies

From the project root directory:

```bash
uv sync
```

This creates a `.venv` folder and installs all packages from `pyproject.toml`:

| Package | Purpose |
|---|---|
| `livekit-agents[silero,turn-detector]` | Core agent framework + VAD |
| `livekit-plugins-deepgram` | Speech-to-text (STT) |
| `livekit-plugins-openai` | TTS (text-to-speech via Groq-compatible API) |
| `groq` | LLM for question generation + scoring + evaluation |
| `asyncpg` | Async PostgreSQL driver |
| `python-dotenv` | Load `.env` file |

---

## 4 — Set Up PostgreSQL

### Option A — Local PostgreSQL (recommended for development)

**Windows:** Download from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/)

**macOS:**
```bash
brew install postgresql@16
brew services start postgresql@16
```

**Ubuntu/Debian:**
```bash
sudo apt install postgresql postgresql-contrib
sudo systemctl start postgresql
```

### Create the database

```bash
# Connect as postgres superuser
psql -U postgres

# Inside psql shell:
CREATE DATABASE interview_db;
\q
```

> **Note:** The application automatically creates all required tables on first run — you do **not** need to run any SQL migration files manually.

### Tables created automatically

| Table | Purpose |
|---|---|
| `interviews` | One row per interview session |
| `answers` | Each Q&A pair with ASR transcript and score |
| `phase_events` | Timeline of interview phases for debugging |
| `errors` | DB write errors (for resilience) |

---

## 5 — Create Your `.env` File

Create a file named `.env` in the project root (copy `.env.example` and fill in your values):

```env
# ── LiveKit Cloud ──────────────────────────────────────────────────────────────
LIVEKIT_URL=wss://your-project-name.livekit.cloud
LIVEKIT_API_KEY=APIxxxxxxxxxxxx
LIVEKIT_API_SECRET=your_livekit_api_secret_here

# ── Deepgram (Speech-to-Text) ──────────────────────────────────────────────────
DEEPGRAM_API_KEY=your_deepgram_api_key_here

# ── Groq (LLM: question generation, scoring, evaluation) ──────────────────────
GROQ_API_KEY=gsk_your_groq_api_key_here

# ── PostgreSQL ─────────────────────────────────────────────────────────────────
POSTGRES_DSN=postgresql://postgres:your_password@localhost:5432/interview_db
```

> ⚠️ **IMPORTANT:** Never commit your `.env` file to git! It is already in `.gitignore`.

---

## 6 — Get API Keys

### LiveKit Cloud
1. Go to [cloud.livekit.io](https://cloud.livekit.io) → Sign up / Log in
2. Create a new **Project**
3. Go to **Settings → API Keys** → Create a new key
4. Copy `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` → paste into `.env`

### Deepgram (STT)
1. Go to [console.deepgram.com](https://console.deepgram.com) → Sign up
2. Create a new **API Key** with default permissions
3. Copy key → paste as `DEEPGRAM_API_KEY` in `.env`

### Groq (LLM)
1. Go to [console.groq.com](https://console.groq.com) → Sign up
2. Go to **API Keys** → Create a key
3. Copy key → paste as `GROQ_API_KEY` in `.env`
   - Uses `llama-3.3-70b-versatile` (free tier, fast)

---

## 7 — Run the System

You need **two terminals** running simultaneously.

### Terminal 1 — Start the Agent Worker

```bash
uv run db_based.py dev
```

This registers the interview agent with LiveKit Cloud. You'll see:
```
Starting worker...
[DB] Pool ready → postgresql://...
Registered agent 'simple-interviewer' with LiveKit Cloud
```

> Keep this running in the background. The agent starts a **new conversation** for each interview session dispatched to it.

### Terminal 2 — Start the Token Server

```bash
uv run token_server.py
```

This starts the FastAPI web server at `http://localhost:7880`. You'll see:
```
INFO: Uvicorn running on http://0.0.0.0:7880
```

### Open the Interview UI

Open your browser and navigate to:
```
http://localhost:7880/
```

---

## 8 — Use the Interface

1. **Fill in the setup form:**
   - **Your Name** — candidate's name (required)
   - **Job Title** — role being interviewed for (required, e.g. `AI Engineer`)
   - **Interviewer Name** — AI interviewer's name (default: `Lakshmi`)
   - **Resume / Background** — optional paste of resume text (AI tailors questions to it)

2. **Click "🚀 Start Interview"**
   - Browser requests microphone permission — allow it
   - A token is issued and the agent is dispatched
   - The mic is muted for **5 seconds** during the agent's opening greeting (prevents echo)
   - A toast notification appears when the mic goes live

3. **Answer the questions** — speak naturally after each question

4. **Interview ends automatically** after **10 minutes**
   - The agent says goodbye
   - Evaluation is generated and displayed as a card in the browser

### Interview flow

```
Agent connects → Generates 5 questions (Groq) → Asks Q1
→ You answer → Saved to DB → Agent asks Q2
→ ... (5 questions or 10-minute timer)
→ Timer expires → Goodbye TTS → Score all answers (Groq)
→ Generate full evaluation JSON (Groq) → Show evaluation card
```

---

## File Structure

```
livekit-voice-agent/
├── db_based.py          ← Main agent logic (EDIT THIS for agent behaviour)
├── token_server.py      ← FastAPI server: issues tokens, dispatches agent
├── interview.html       ← Browser UI: setup form, live session, eval card
├── pyproject.toml       ← Python dependencies
├── .env.example         ← Template for environment variables (safe to commit)
├── .env                 ← Your actual API keys — DO NOT COMMIT
├── audio/               ← Recorded answer WAV files (auto-created, gitignored)
│   └── <interview_id>/
│       ├── q1_20260225_080000.wav
│       └── q2_20260225_080045.wav
├── output/              ← Evaluation reports (auto-created, gitignored)
│   └── <interview_id>/
│       ├── interview_report_<id>_<ts>.json  ← Full eval JSON (sent to browser)
│       └── interview_report_<id>_<ts>.md    ← Human-readable markdown report
└── .venv/               ← Virtual environment (auto-created by uv)
```

---

## How It Works

### Question Generation
- On session start, `generate_questions()` calls Groq with the job title and (optionally) the resume
- Generates 5 role-tailored questions: 1 intro, 2 technical, 1 behavioural, 1 situational
- Falls back to 5 generic questions if Groq is unavailable

### Answer Capture
- Uses LiveKit Agents 1.x `on_user_turn_completed` hook (fires when the user stops speaking)
- Each committed turn is saved as the answer to the current question
- `MIN_COMMIT_WORDS = 4` — turns shorter than 4 words are silently skipped

### Scoring
- After all answers, `_run_scoring()` sends the entire Q&A transcript to Groq
- Returns a score (1–5) with a reason and depth tag (shallow/adequate/deep) per answer

### Full Evaluation
- `generate_full_evaluation()` sends the transcript to Groq again
- Returns a rich JSON with: overall score, verdict, skill assessment, strengths/weaknesses, improvement plan, learning recommendations, confidence feedback
- Published to the browser via LiveKit **DataChannel** before disconnect
- Browser renders it as an evaluation card

---

## Troubleshooting

### `Cannot reach token server`
- Make sure `uv run token_server.py` is running in another terminal
- Check `http://localhost:7880/token` returns JSON in your browser

### Agent doesn't join the room
- Make sure `uv run db_based.py dev` is running AND showing "Registered agent"
- The agent is dispatched 3 seconds after the browser connects — wait a moment

### `POSTGRES_DSN` connection error
- Verify PostgreSQL is running: `pg_isready` or `Get-Service postgresql*` on Windows
- Double-check your password and database name in `.env`
- Try connecting manually: `psql postgresql://postgres:yourpassword@localhost:5432/interview_db`

### `[EVAL] Skipping full evaluation (no GROQ_API_KEY or no answers)`
- Confirm `GROQ_API_KEY` is set in `.env`
- Make sure you answered at least one question (spoke for more than 4 words)

### Microphone echo/howling
- Use **headphones** — the system has a 5-second startup mute, but speakers at high volume can still cause feedback with headphones off
- Chrome/Edge have better built-in AEC than Firefox — recommend Chrome

### `0 answers collected` in logs
- This was a known bug — fixed in current version by using `on_user_turn_completed` hook
- Make sure you are running the latest `db_based.py`

### Agent speaks but nothing is transcribed
- Check your `DEEPGRAM_API_KEY` is valid
- Check browser console for WebSocket errors

---

## Environment Variables Reference

| Variable | Required | Example | Description |
|---|---|---|---|
| `LIVEKIT_URL` | ✅ | `wss://xxx.livekit.cloud` | LiveKit Cloud WebSocket URL |
| `LIVEKIT_API_KEY` | ✅ | `APIxxxxxxxx` | LiveKit API key |
| `LIVEKIT_API_SECRET` | ✅ | `abcdef...` | LiveKit API secret |
| `DEEPGRAM_API_KEY` | ✅ | `44bb22...` | Deepgram STT key |
| `GROQ_API_KEY` | ✅ | `gsk_xxx...` | Groq LLM key |
| `POSTGRES_DSN` | ✅ | `postgresql://user:pass@host/db` | PostgreSQL connection string |
| `CANDIDATE_NAME` | ❌ | `Candidate` | Default name if not in form |
| `INTERVIEW_ROLE` | ❌ | `Software Engineer` | Default role if not in form |
| `INTERVIEWER_NAME` | ❌ | `Lakshmi` | Default interviewer name |

---

## Contributing / Development Notes

- **Agent logic:** `db_based.py` — the `SimpleInterviewAgent` class handles all flow
- **Interview duration:** Change `INTERVIEW_DURATION_S = 600` (seconds) in `db_based.py` **and** `INTERVIEW_DURATION_S = 600` in `interview.html`
- **Number of questions:** `generate_questions()` generates 5 by default — change the prompt
- **Agent name:** Must match in both `db_based.py` (`agent_name="simple-interviewer"`) and `token_server.py` (`AGENT_NAME = "simple-interviewer"`)
- **Scoring model:** Uses `llama-3.3-70b-versatile` by default — can be changed to any Groq-supported model

---

*Built with ❤️ as part of the **PRISM** placement readiness platform — powered by LiveKit Agents 1.x, Deepgram, Groq, and PostgreSQL.*
