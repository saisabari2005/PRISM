# PRISM Scoring Engine

Resume analysis scoring system with three core metrics:
- **Overall Score** (0-1000): Deterministic scoring based on LLM-extracted facts
- **Job Match %** (0-100%): How well the resume matches the job description
- **ATS Pass Estimate** (0-100): ATS compatibility score (rule-based, no LLM)

## Architecture

```
scoring-engine/
├── main.py                          # FastAPI app entry point
├── routers/
│   └── analyze.py                   # POST /api/analyze endpoint
├── services/
│   ├── ai_analyzer.py               # LLM orchestration (Groq/Ollama/OpenRouter)
│   ├── deterministic_scorer.py      # Overall score + Job match (Python-only)
│   ├── ats_scorer.py                # ATS scoring (100% rule-based)
│   ├── llm_response_validator.py    # JSON parsing + Pydantic validation
│   ├── llm_retry_handler.py         # Retry logic for LLM failures
│   ├── llm_skill_extractor.py       # Skill extraction from JD/resume
│   ├── seniority_analyzer.py        # Seniority level detection
│   ├── skill_taxonomy.py            # Skill normalization + taxonomy
│   ├── parser.py                    # Resume text extraction
│   └── process_logger.py           # Structured logging
├── models/
│   └── schemas.py                   # Pydantic request/response models
├── requirements.txt
└── .env.example
```

## API Endpoint

### `POST /api/analyze`

**Request:**
```json
{
  "resume_text": "John Doe - Python Developer...",
  "job_description": "Looking for a Senior Python Developer..."
}
```

**Response:**
```json
{
  "scores": {
    "overall_score": 545,
    "job_match_percentage": 62,
    "ats_score": 7
  },
  "extracted_skills": [...],
  "skill_gaps": [...],
  "improvements": [...],
  "summary": {...}
}
```

## Setup

```bash
# 1. Install dependencies
pip install -r requirements.txt

# 2. Configure environment
cp .env.example .env
# Edit .env with your Groq API key

# 3. Run server
python main.py
# Server starts at http://localhost:8000
```

## Scoring Logic

### Overall Score (deterministic_scorer.py)
- Calculated by Python based on LLM-extracted facts
- LLM extracts skills, evidence, gaps → Python computes the score
- Scale: 0-1000 points

### Job Match % (deterministic_scorer.py)
- Percentage of JD requirements met by the resume
- Based on skill matching and experience alignment

### ATS Score (ats_scorer.py)
- 100% rule-based (no LLM dependency)
- Checks: keyword matching, formatting, sections, contact info
- Deterministic: same input → same output always

## LLM Provider

Currently using **Groq** (`llama-3.1-8b-instant`) for ultra-fast inference (~2 seconds).
Supports fallback to local Ollama or OpenRouter. Set `LLM_PROVIDER` in `.env`.
