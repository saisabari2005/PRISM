# Interview Token Server

The Interview Token Server issues LiveKit JWTs, dispatches the interview agent, and optionally extracts resume text. It runs as a FastAPI app locally and as a Lambda container in production.

## Responsibilities

- Issue LiveKit access tokens for interview rooms
- Dispatch the interview agent via LiveKit API
- Extract text from resume files (PDF, DOCX, TXT)

## Local Run

```bash
cd prism-lambda/interview-token
uvicorn token_server:app --host 0.0.0.0 --port 7880 --reload
```

## Environment Variables

- LIVEKIT_URL (must start with wss://)
- LIVEKIT_API_KEY
- LIVEKIT_API_SECRET
- AGENT_NAME

## Key Endpoints

- POST /token
- POST /extract-resume
- GET /health

## Notes

- POST /token dispatches the LiveKit agent asynchronously.
- Use the Interview Agent service for the long running worker process.
