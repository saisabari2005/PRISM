# PRISM – Architecture

PRISM is an AI-powered institutional platform that assesses student placement readiness through resume analysis and voice-based interviews. It generates a standardised **PRISM Score**, provides personalised skill-gap recommendations, and exposes multi-level analytics dashboards for Students, HODs, and Administrators.

---

## Architecture Diagram

### Flow Diagram (Colour)

![PRISM Architecture Flow Diagram](architecture/architecture-flow.png)

---

### Black & White Image

![PRISM Architecture Diagram (B&W)](architecture/architecture-bw.png)

> Editable source: [`docs/architecture/diagram.mmd`](architecture/diagram.mmd)

---

### Interactive Mermaid (renders on GitHub)

```mermaid
%%{init: {"theme": "default", "flowchart": {"curve": "basis"}}}%%
flowchart TB
    %% ── User-Facing Clients ──────────────────────────────────────────────
    subgraph Clients["🖥️  User-Facing Clients  (React 19 + TypeScript + Vite)"]
        direction LR
        ST["👨‍🎓 Student Dashboard\nResume Upload · AI Interview\nAptitude Practice · Games\nPRISM Score · Peer Comparison"]
        HD["🏫 HOD Dashboard\nDepartment Rankings\nDomain Analytics"]
        AD["⚙️  Admin Dashboard\nSystem-wide Rankings\nUser & HOD Management\nFeed / Announcements"]
    end

    %% ── Auth ─────────────────────────────────────────────────────────────
    subgraph Auth["🔐  Authentication  (AWS Cognito)"]
        direction LR
        COG["Cognito User Pool\nOAuth 2.0 / OIDC\nGroups: STUDENT · HOD · ADMIN"]
        JWT["JWT Authorizer\n(API Gateway built-in)"]
    end

    %% ── API Layer ────────────────────────────────────────────────────────
    subgraph APIGW["🌐  API Layer  (AWS API Gateway — HTTP API v2)"]
        GW["API Gateway\nap-south-1\nRoute + JWT validation"]
    end

    %% ── Backend Services ─────────────────────────────────────────────────
    subgraph Lambda["⚡  Backend Services  (AWS Lambda — Python 3.x)"]
        direction TB
        US["user-service\nStudent & HOD profile\nAccount creation"]
        RS["resume-service\nS3 presigned-URL generation\nUpload confirmation\n→ DynamoDB Resumes"]
        AS["assessment-service\nAssessment pipeline orchestrator\nDomain scoring\nPeer comparison"]
        IS["interview-service\nAI interview session recording\n(stub scoring — LiveKit audio)"]
        PS["prism-score-service\nPer-domain PRISM score\nstorage & ranking keys"]
        ANS["admin-analytics-service\nRankings · Dept averages\nDomain cross-tab\nBadge enrichment"]
        GS["game-service\nGamification (Zip · Bug)\nDaily scores · Streaks\nGame leaderboard"]
        FS["feed-service\nAnnouncements · Media posts\nDept-targeted feed"]
        HS["prism-health\nHealth-check endpoint"]
    end

    %% ── Scoring / ML ─────────────────────────────────────────────────────
    subgraph Scoring["🤖  Scoring Engine"]
        direction LR
        STUB["Stub Scorer\n(hash-based, deterministic)\nReplaced by ML models\nwhen deployed — planned"]
    end

    %% ── Persistence ──────────────────────────────────────────────────────
    subgraph Persist["🗄️  Persistence Layer  (AWS)"]
        direction LR
        DDB[("DynamoDB\n──────────────\nUsers\nResumes\nAssessments\nUserDomainScores\nDomains · Departments\nInterviewSessions\nGameDailyScores\nprism-announcements")]
        S3[("S3\n──────────────\nprism-resumes-versions\nprism-media-bucket-\nannouncements")]
    end

    %% ── Real-time Voice ──────────────────────────────────────────────────
    subgraph RTC["🎙️  Real-time Audio  (LiveKit)"]
        LK["LiveKit Server\nWebRTC audio capture\nfor AI Interview module"]
    end

    %% ── Flows ────────────────────────────────────────────────────────────

    %% Client → Cognito
    ST & HD & AD -->|"Login (OAuth 2.0 / OIDC)"| COG
    COG -->|"Access token (JWT)"| ST & HD & AD

    %% Client → API GW
    ST & HD & AD -->|"HTTPS + Bearer JWT"| GW

    %% JWT Validation
    GW -->|"Validate JWT"| JWT

    %% API GW → Lambda
    GW -->|"/student/*"| US
    GW -->|"/student/resume/*"| RS
    GW -->|"/student/assessment/*\n/student/domain-scores\n/student/peer-comparison"| AS
    GW -->|"/student/interview/*"| IS
    GW -->|"/student/game/*\n/student/streak"| GS
    GW -->|"/feed"| FS
    GW -->|"/admin/*\n/hod/*\n/analytics/*"| ANS
    GW -->|"/health"| HS

    %% Assessment pipeline
    AS -->|"Invoke stub scorer"| STUB
    STUB -->|"prism_score"| AS
    AS -->|"Invoke"| PS

    %% Lambda → DynamoDB
    US & RS & AS & IS & PS & ANS & GS & FS -->|"Read / Write"| DDB

    %% Resume upload → S3
    RS -->|"Presigned PUT URL"| S3
    ST -->|"Direct upload (presigned URL)"| S3

    %% Feed media → S3
    FS -->|"Media storage"| S3

    %% LiveKit ↔ AI Interview
    ST <-->|"WebRTC audio"| LK
    IS -.->|"Session metadata\n(stub — full integration planned)"| LK
```

> The standalone Mermaid source is also available at [`docs/architecture/diagram.mmd`](architecture/diagram.mmd).

---

## Main Request Flows

### 1. Resume Upload & Scoring

```
Student (browser)
  → POST /student/resume/upload-url   → resume-service
      ← presigned S3 PUT URL
  → PUT <presigned URL>               → S3 (prism-resumes-versions)
  → POST /student/resume/confirm-upload → resume-service
      → DynamoDB: Resumes + Users (resume_version++)
```

After uploading a resume the student starts an assessment:

```
Student
  → POST /student/assessment/start {domain_id}  → assessment-service
      → DynamoDB: Resumes (fetch latest S3 key)
      → Stub Scorer  →  prism_score
      → DynamoDB: Assessments (record)
      → DynamoDB: UserDomainScores (per-domain score + ranking key)
      ← { assessment_id, prism_score }
```

### 2. AI Interview

```
Student (browser)
  ↔ LiveKit Server (WebRTC audio stream)
  → POST /student/interview/submit    → interview-service
      → DynamoDB: InterviewSessions (stub score stored)
      ← { session_id, interview_score }
```

> Full NLP/LLM-based scoring of the audio is **planned** — the current implementation records the session and stores a stub score.

### 3. Dashboard Viewing (Analytics)

```
HOD / Admin (browser)
  → GET /admin/analytics/overview?domain=&department=  → admin-analytics-service
      → DynamoDB: UserDomainScores (scan + filter)
      → DynamoDB: Users (batch-fetch badge/streak data)
      ← { ranked students, dept averages, domain averages, cross-tab }

Student (browser)
  → GET /student/domain-scores        → assessment-service → UserDomainScores
  → GET /student/peer-comparison      → assessment-service → UserDomainScores (aggregates)
```

---

## Key Technologies

| Layer | Technology | Notes |
|---|---|---|
| **Frontend** | React 19, TypeScript, Vite | SPA, role-based routing |
| **UI / Charts** | Recharts, Lucide React, Framer Motion | Analytics visualisations, animations |
| **HTTP Client** | Axios | JWT Bearer token interceptor |
| **Real-time Audio** | LiveKit Client (WebRTC) | AI Interview voice capture |
| **Authentication** | AWS Cognito (OAuth 2.0 / OIDC) | Groups: STUDENT · HOD · ADMIN |
| **API Layer** | AWS API Gateway (HTTP API v2) | JWT Authorizer, CORS, routing |
| **Backend** | AWS Lambda (Python 3.x) | 9 microservice functions |
| **Database** | AWS DynamoDB | 9 tables across services |
| **Object Storage** | AWS S3 | Resumes + media assets |
| **Cloud Region** | ap-south-1 (Mumbai) | All AWS services |
| **ML Scoring** | Stub (hash-based) — **planned** | Will be replaced by NLP/LLM pipeline |

---

## DynamoDB Tables Reference

| Table | Primary Key | Used By |
|---|---|---|
| `Users` | `user_id` (PK) | user-service, assessment-service, all |
| `Resumes` | `user_id` (PK), `version_number` (SK) | resume-service, assessment-service |
| `Assessments` | `user_id` (PK), `assessment_id` (SK) | assessment-service |
| `UserDomainScores` | `user_id` (PK), `domain_id` (SK) | assessment-service, prism-score-service, admin-analytics-service |
| `Domains` | `domain_id` (PK) | assessment-service, admin-analytics-service |
| `Departments` | `department_id` (PK) | admin-analytics-service |
| `InterviewSessions` | `user_id` (PK), `created_at` (SK) | interview-service |
| `GameDailyScores` | `user_id` (PK) | game-service |
| `prism-announcements` | `post_id` (PK) | feed-service |
