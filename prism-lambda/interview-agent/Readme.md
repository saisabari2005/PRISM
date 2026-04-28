# Interview Agent Service

The Interview Agent is a long running LiveKit worker. It joins interview rooms, asks questions, evaluates responses, and publishes a final JSON evaluation back to the UI.

## Responsibilities

- Generate interview questions based on domain and resume context
- Use STT and TTS for real time interview flow
- Score answers and publish evaluation via LiveKit DataChannel
- Store interview artifacts in Postgres

## Local Run

```bash
cd prism-lambda/interview-agent
python db_based.py start
```

## Environment Variables

- LIVEKIT_URL
- LIVEKIT_API_KEY
- LIVEKIT_API_SECRET
- AGENT_NAME
- GROQ_API_KEY
- POSTGRES_DSN

## Notes

- This service must run on ECS Fargate in production, not Lambda.
- It keeps a persistent connection to LiveKit, so it needs a long running process.
