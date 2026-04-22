# PRISM – Performance Ranking & Intelligence System for student Management

**PRISM** is an all-in-one educational web platform designed to assess, track, and rank student skills across multiple domains. It brings together performance tracking, interactive learning, AI-powered resume analysis, and real-time AI mock interviews into a unified, premium user experience.

---

## 🚀 Key Features

* **PRISM Engine Assessments**: Domain-specific assessments generating a PRISM Score (0-1000) that represents student performance.
* **Global & Department Rankings**: Olympic-style podiums and comprehensive leaderboards comparing students system-wide and within their own departments.
* **Peer Comparisons**: Side-by-side performance insights comparing an individual's score to departmental and system-wide averages.
* **AI Interview Simulator**: A real-time, voice-capable AI interviewer (powered by LiveKit & Groq Llama-3.3-70b) providing mock interviews and comprehensive grading/feedback.
* **AI Resume Analyser**: Automated parsing and analysis of student resumes.
* **Aptitude Mastery**: AI-generated MCQ practice covering Quant, Logical, and Verbal reasoning with a customized analytics breakdown.
* **Mini-Games & Streak System**: "ZIP" maze puzzles and "Bug Hunt" code challenges to encourage daily engagement. Rewards include XP, coins, streak flames, and milestone badges.
* **Announcements Feed**: Global communication channel allowing Admins and HODs to broadcast messages directly to student dashboards.
* **Multi-Tier Dashboards**: Distinct, tailor-made interfaces and permission scopes for Students, Heads of Department (HODs), and Administrators.

---

## 🛠 Tech Stack

### Frontend (`prism-ui`)
* **Core**: React 18, TypeScript (TSX), Vite
* **Styling**: Vanilla CSS with custom property systems (No Tailwind) – fully responsive, glassmorphism-enabled interface.
* **Charts**: `recharts` library for analytics visualization.

### Backend (`prism-lambda`)
* **Computing**: AWS Lambda (Python 3.x + `boto3`)
* **Auth**: AWS Cognito (Hosted UI + JWT-based access tokens)
* **API Routing**: AWS API Gateway (HTTP API v2)
* **Database**: AWS DynamoDB
* **Emails**: AWS SES

### Local AI Services (`temp-sai`)
* Includes a local FastAPI server (`token_server.py`) for minting LiveKit tokens and handling resume extraction.
* Includes an asynchronous Python worker (`db_based.py`) leveraging **LiveKit Agents** and **Groq (Llama 3.3 70B)** to act as the live AI interviewer.
* Backed locally by a PostgreSQL database via `asyncpg`.

---

## 📂 Project Structure

```bash
PRISM/
├── prism-ui/                        # React Frontend
│   ├── src/api/                     # Axios API clients categorised by role
│   ├── src/components/              # Shared UI like ScoreCard, NavBar, GamesTab
│   ├── src/pages/                   # Dashboards for Students, HODs, Admins
│   ├── src/data/                    # Static verified puzzles and datasets
│   └── src/index.css                # Global Design System
│
├── prism-lambda/                    # AWS Backend Functions
│   ├── user-service.py              # User profiles, auth, DB cascading deletes
│   ├── assessment-service.py        # PRISM scoring & metrics calculation
│   ├── game-service.py              # Daily streak checks, XP, and game leaderboards
│   ├── admin-analytics-service.py   # Heavy charting analytics payloads
│   └── ... (feed, hod, resume, interview services)
│
└── temp-sai/                        # Local AI Interview Backend (Python)
    ├── token_server.py              # FastAPI Web portal & Token minter
    └── db_based.py                  # LiveKit Voice Agent Worker
```

---

## 🏃 Getting Started

### 1. Frontend Setup
Navigate to the frontend folder, install dependencies, and run the Vite server.
```bash
cd prism-ui
npm install
npm run dev
```

### 2. Backend (AWS Lambda)
The Python files within `prism-lambda` are designed to be deployed directly to AWS Lambda functions in the `ap-south-1` (Mumbai) region, exposed via API Gateway. Configuration elements like `VITE_API_BASE_URL` in the frontend should point to your active API Gateway endpoint.

### 3. AI Interview Service Configuration
The conversational AI module requires a local environment.
```bash
cd temp-sai
uv venv
source .venv/bin/activate
uv pip install -r requirements.txt
```
Create a `.env` file detailing your `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GROQ_API_KEY`, and a valid PostgreSQL DSN.

**Run the service:**
Terminal 1: Start the API
```bash
uv run token_server.py
```
Terminal 2: Start the LiveKit Agent Worker
```bash
uv run python db_based.py dev
```

---

## 🔐 Security & Auth

PRISM utilizes AWS Cognito for all identity federation.
- **Roles:** Handled via Cognito Groups (`ADMIN`, `HOD`, `STUDENT`). 
- **APIs:** AWS API Gateway handles JWT token validation natively before executing any Lambda functions.
- **Data Deletion:** Supports hard cascading-deletes enforced by DB partition querying to thoroughly scrub users exiting the ecosystem.

---

*PRISM: Because placing students shouldn't feel like a shot in the dark.*
