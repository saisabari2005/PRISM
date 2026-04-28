# PRISM - Professional Readiness and Intelligence Student Management
PRISM is a full-stack assessment and student readiness platform that combines AI resume analysis, aptitude + technical MCQs, and live AI interviews to generate a unified PRISM Score (0-1000). It also provides rankings, analytics, announcements, and engagement via mini-games and streaks.

## What Is This Project

PRISM is a professional readiness and intelligence system built for colleges and training programs. It standardizes how students are assessed across domains, connects assessment results to real placement outcomes, and gives administrators a single view of performance, progress, and gaps.

## Why It Is Useful (Problem Solved)

Most institutions rely on fragmented or manual evaluation methods: separate aptitude tests, informal resume reviews, and unstructured interviews. This makes comparison inconsistent, feedback slow, and training priorities unclear. PRISM solves this by:

- Unifying multiple assessment stages into a single score and report
- Making evaluation repeatable, transparent, and auditable
- Giving students actionable feedback instead of raw marks
- Helping HODs and admins identify gaps by domain or department
- Enabling placements teams to track readiness at scale

## Key Features

- AI Resume Analyzer with ATS scoring and improvements
- Aptitude and technical MCQ assessments with difficulty control
- Live AI interview sessions with structured evaluation
- PRISM Score and detailed readiness report per student
- Department and global leaderboards with trends
- Announcements feed for placement and training updates
- Game-based engagement (streaks, coins, and leaderboards)

## What It Does

- Multi-stage assessment: Resume -> Aptitude -> Technical -> AI Interview -> PRISM Score
- Role-based dashboards: Student, HOD, Admin
- Analytics and rankings across departments and domains
- AI Resume Analyzer with ATS scoring and optimization
- Live AI Interview with LiveKit + STT/TTS
- Engagement features: games, streaks, leaderboards
- Announcements and media feed

## Architecture Overview

```mermaid
flowchart LR
	UI[React UI] -->|REST + JWT| API[API Gateway / Lambda Services]
	UI -->|REST| ENGINE[Prism Engine FastAPI]
	ENGINE -->|HTTP| RESUME[Resume Analyzer]
	ENGINE -->|HTTP| TOKEN[Interview Token Server]
	TOKEN -->|dispatch| AGENT[LiveKit Interview Agent]
	ENGINE -->|DynamoDB| SESSIONS[PrismSessions]
	API -->|DynamoDB| CORE[Users / Scores / Games / Feed]
	AGENT -->|Postgres| INTERVIEW_DB[(Interview DB)]
```

## Core Services

### Frontend
- React + TypeScript + Vite
- Auth: AWS Cognito (Hosted UI + JWT)
- LiveKit client for interview UI
- Recharts for analytics visualizations

### Prism Engine (FastAPI Orchestrator)
Manages assessment flow and session state (DynamoDB), proxies to resume analyzer and interview token server, and computes final score + report.

Key endpoints:
- `POST /api/session/start`
- `GET /api/session/domains`
- `POST /api/resume/analyze`
- `POST /api/aptitude/submit`
- `POST /api/technical/submit`
- `POST /api/interview/start`
- `POST /api/interview/complete`
- `POST /api/score/calculate`
- `GET /api/score/result/{session_id}`
- `POST /api/proctor/log-event`

### AWS Lambda Services (API Gateway)
- User + profile management
- Department/HOD/Student management
- Announcements feed + media uploads
- Global rankings + analytics
- Games + streaks
- Aptitude + technical MCQ generation (Groq)
- Performance trend analytics

### Resume Analyzer (Lambda Container)
- Upload + parse PDF/DOCX/TXT
- AI resume analysis + deterministic scoring
- ATS compatibility scoring + optimization
- Learning path and course recommendations

### Interview Token Server (Lambda Container)
- Issues LiveKit JWT
- Dispatches interview agent
- Resume text extraction

### Interview Agent (ECS Fargate)
- LiveKit voice interviewer (Groq + Deepgram)
- Dynamic question generation and evaluation
- Publishes JSON evaluation to the browser

## Scoring

PRISM Score is computed from four stages:

$$Score = 0.25 \cdot Resume + 0.20 \cdot Aptitude + 0.25 \cdot Technical + 0.30 \cdot Interview$$

All components are normalized to 0-1000.

## Local Development (Core Flow)

### 1) UI
```bash
cd prism-ui
npm install
npm run dev
```

### 2) Prism Engine
```bash
cd prism-engine/backend
uvicorn main:app --host 0.0.0.0 --port 9000 --reload
```

### 3) Resume Analyzer
```bash
cd prism-lambda/resume-analyzer
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

### 4) Interview Token Server
```bash
cd prism-lambda/interview-token
uvicorn token_server:app --host 0.0.0.0 --port 7880 --reload
```

### 5) Interview Agent (optional for local)
```bash
cd prism-lambda/interview-agent
python db_based.py start
```

## Environment Variables

### UI (Vite)
- `VITE_API_BASE_URL` - API Gateway base URL
- `VITE_COGNITO_DOMAIN`
- `VITE_COGNITO_CLIENT_ID`
- `VITE_RESUME_ANALYSER_API_URL` (optional if using Lambda)
- `VITE_INTERVIEW_API_URL` (token server)

### Prism Engine
- `RESUME_ANALYZER_URL` (default http://localhost:8000)
- `INTERVIEW_TOKEN_URL` (default http://localhost:7880)
- `CORS_ALLOWED_ORIGINS`
- `AWS_REGION`
- `SESSIONS_TABLE` (default PrismSessions)
- `DOMAINS_TABLE` (default Domains)
- `RESUME_BUCKET` (default prism-engine-resumes)
- `GROQ_API_KEY`
- `PROCTOR_SECRET` (for proctoring admin view)

### Resume Analyzer
- `GROQ_API_KEY`

### Interview Token Server
- `LIVEKIT_URL`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`
- `AGENT_NAME`

### Interview Agent
- `LIVEKIT_URL`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`
- `GROQ_API_KEY`
- `POSTGRES_DSN`

## Key Data Tables (DynamoDB)

- `Users`
- `Departments`
- `Domains`
- `UserDomainScores`
- `PrismSessions`
- `InterviewSessions`
- `Resumes`
- `prism-announcements`
- `GameDailyScores`

## API Highlights (Lambda)

- `POST /admin/create-hod`
- `POST /hod/create-student`
- `GET /user/profile`
- `PUT /student/profile`
- `POST /student/assessment/save`
- `GET /student/domain-scores`
- `GET /hod/department/ranking`
- `GET /admin/analytics/overview`
- `GET /analytics/global-rankings`
- `GET /admin/analytics/trend`
- `POST /student/game/submit-score`
- `GET /student/game/leaderboard`
- `GET /feed` / `POST /feed` / `PUT /feed/{id}` / `DELETE /feed/{id}`
- `POST /student/aptitude/generate`
- `POST /student/technical/generate`

## Deployment Notes (AWS)

- Lambda services are deployed via ZIP (core services) or Docker image (resume analyzer, interview token)
- Interview agent must run on ECS Fargate (long-running LiveKit worker)
- Cognito groups enforce role-based access: ADMIN, HOD, STUDENT

## Troubleshooting

- Resume analysis fails: verify `GROQ_API_KEY` and resume-analyzer health
- Interview token errors: check LiveKit env vars and WSS URL
- Missing CORS: validate `CORS_ALLOWED_ORIGINS` on Prism Engine
- No rankings: ensure `UserDomainScores` table and GSIs exist

## License

See LICENSE

