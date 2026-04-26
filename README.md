# PRISM – Professional Readiness and Intelligence Student Management

**PRISM** is an all-in-one educational platform to assess, track, and rank student skills across multiple domains. It combines performance tracking, interactive learning, AI-powered resume analysis, and real-time AI mock interviews into one system.

---

## 🚀 Key Features

- **PRISM Engine Assessments**: Domain-specific assessments that generate a PRISM Score (0–1000).
- **Global & Department Rankings**: Leaderboards and podium-style rankings across the institution and within departments.
- **Peer Comparisons**: Side-by-side performance insights against departmental and system-wide averages.
- **AI Interview Simulator**: Real-time, voice-capable AI interviewer with grading and feedback.
- **AI Resume Analyzer**: Automated parsing and analysis of student resumes.
- **Aptitude Mastery**: AI-generated MCQ practice in Quant, Logical, and Verbal reasoning.
- **Mini-Games & Streak System**: Daily engagement through puzzles and code challenges.
- **Announcements Feed**: Broadcast updates for students, HODs, and admins.
- **Multi-Tier Dashboards**: Role-based dashboards for Students, HODs, and Administrators.

---

## 🛠 Tech Stack

### Frontend (`prism-ui`)
- **Core**: React, TypeScript, Vite
- **Styling**: Vanilla CSS
- **Charts**: `recharts`

### Backend (`prism-lambda`)
- **Compute**: AWS Lambda (Python 3.x)
- **Auth**: AWS Cognito
- **API**: AWS API Gateway (HTTP API v2)
- **Database**: AWS DynamoDB
- **Email**: AWS SES

### Local AI Services (`temp-sai`)
- FastAPI service for token minting and resume extraction.
- LiveKit Agents + Groq Llama 3.3 70B for AI interview sessions.
- PostgreSQL via `asyncpg`.

---

## 📂 Project Structure

```bash
PRISM/
├── prism-ui/       # React frontend
├── prism-lambda/   # AWS Lambda functions
└── temp-sai/       # Local AI interview services
```

---

## 🏃 Getting Started

### Frontend
```bash
cd prism-ui
npm install
npm run dev
```

### Backend
Deploy Lambda functions from `prism-lambda` to AWS and point the frontend `VITE_API_BASE_URL` to your API Gateway endpoint.

### AI Interview Services
This project uses [uv](https://github.com/astral-sh/uv) to manage the virtual environment and run Python services.
```bash
cd temp-sai
uv venv .venv
source .venv/bin/activate
uv pip install -r requirements.txt
```
Create a `.env` file with `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GROQ_API_KEY`, and `POSTGRES_DSN`.

Run services:
```bash
uv run token_server.py
uv run db_based.py dev
```

---

## 🔐 Security & Auth

PRISM uses AWS Cognito for identity federation with role-based access via groups (`ADMIN`, `HOD`, `STUDENT`). API Gateway validates JWT tokens before invoking Lambda functions.

---

*PRISM: Because placing students shouldn't feel like a shot in the dark.*
