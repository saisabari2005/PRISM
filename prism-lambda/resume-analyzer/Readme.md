# Resume Analyzer Service

Resume Analyzer is a FastAPI service that parses resumes and produces deterministic scores, ATS compatibility, and AI-driven recommendations. It runs locally in dev and is deployed as a Lambda container in production.

## Responsibilities

- Upload and validate resume files (PDF, DOCX, TXT)
- Extract and parse text into structured sections
- Compute deterministic resume scores (0-1000)
- Estimate ATS compatibility (0-100)
- Provide improvements, learning paths, and course recommendations
- Optional ATS optimized resume rewrite

## Local Run

```bash
cd prism-lambda/resume-analyzer
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

## Environment Variables

- GROQ_API_KEY

## Key Endpoints

- POST /api/upload
- POST /api/analyze
- POST /api/ats-score
- POST /api/parse
- POST /api/optimize
- GET /health

## Notes

- Max upload size is 10 MB.
- Scoring is deterministic; AI is used for structured insights and recommendations.
- In Lambda, the handler uses Mangum and adds CORS headers at multiple layers.
