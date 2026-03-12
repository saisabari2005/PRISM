# Resume Analyzer

AI-powered resume analysis tool with ensemble NER, deterministic ATS scoring, skill gap detection, and personalized video course recommendations.

## Latest Updates (2026-02-28)

### Emoji & Windows Console Compatibility
- All backend `print()` emoji characters replaced with ASCII-safe text
- Eliminates `UnicodeEncodeError: 'charmap' codec can't encode character` on Windows

### LLM Architecture
- **Groq**: Ultra-fast cloud inference via `llama-3.1-8b-instant`

### Unified Entity Extraction Architecture
- **Entity Resolution Layer**: `EntityResolver` merges parser structure + NER entities — eliminates 3–5x duplication across services
- **Integrated Pipeline**: `ResumeParser.parse_with_ner()` runs parser → NER → resolve in one call
- **ATS Scorer Integration**: Consumes pre-parsed sections (no more redundant section re-parsing)
- **Seniority Analyzer Fix**: Fixed broken `check_alignment()` call → correct 3-step API

### Production-Grade Process Logger
- **JSONL Append-Only**: Crash-safe logging, no full-file rewrite
- **Async Safety**: `contextvars` instead of `threading.local()` (works with uvicorn/gunicorn)
- **PII Redaction**: Emails, phones, API keys, SSNs auto-redacted from logs
- **Log Levels**: Configurable `DEBUG` / `INFO` / `PRODUCTION` / `MINIMAL` modes
- **Log Rotation**: Auto-delete logs older than N days (configurable retention)
- **Buffered I/O**: Steps buffered in memory, flushed at session end (not per-step disk writes)
- **Performance Metrics**: Auto-computed LLM timing, cache hit rate, token usage at session end

### Previous Fixes
- **Score Normalization**: Frontend displays correct 0–100 scores
- **ATS Independence**: 100% rule-based, deterministic scoring (zero LLM contamination)
- **JSON Parsing**: Strict Pydantic validation with automatic LLM retry logic

**Result**: System is **deterministic**, **observable**, **production-hardened**, and **architecturally clean**!

---

## Features

- **Multi-format Resume Upload**: PDF, DOCX, TXT support with automatic text extraction
- **AI-Powered Analysis**: LLM-based fact extraction with deterministic scoring
- **Ensemble NER**: BERT + spaCy + pattern matching with weighted voting for entity extraction
- **3-Tier Scoring System**: 
  - **Overall Score** (0–1000 scale, holistic quality — deterministic Python computation)
  - **Job Match %** (0–100, JD alignment — rule-based matching)
  - **ATS Compatibility** (0–100, parser-friendly score — 100% rule-based)
- **Skill Gap Detection**: JD-centric analysis with taxonomy-aware matching
- **Video Course Recommendations**: Curated Udemy courses with personalized learning paths
- **Resume Optimization**: AI-powered ATS-optimized resume rewriting with hallucination detection
- **Modern UI**: Dark/light theme with glassmorphism design

---

## Architecture

### Unified Pipeline — Parse Once, Use Everywhere

```
                         RESUME TEXT (input)
                               │
              ┌────────────────┴────────────────┐
              │                                 │
     ┌────────▼────────┐            ┌───────────▼───────────┐
     │  ResumeParser    │            │  EnsembleNER           │
     │  (STRUCTURE)     │            │  (ENTITIES)            │
     │                  │            │                        │
     │ • Section detect │            │ • BERT NER (resume)    │
     │ • Contact regex  │            │ • spaCy NER            │
     │ • Name heuristic │            │ • Pattern matching     │
     │ • Experience     │            │ • Weighted voting      │
     │ • Education      │            │ • Span clustering      │
     └────────┬─────────┘            └───────────┬───────────┘
              │                                  │
     ┌────────▼──────────────────────────────────▼──────────┐
     │                EntityResolver                         │
     │                (MERGE + DEDUP)                         │
     │                                                       │
     │ • Contact: parser wins (anchored regex precision)     │
     │ • Name: NER wins if confident (>0.8)                  │
     │ • Skills: UNION (parser section + NER full-text)      │
     │ • Companies: NER fills parser gaps                     │
     │ • Sections: preserved in _sections_raw for downstream │
     └──────────────────────┬────────────────────────────────┘
                            │
                    ┌───────▼──────────┐
                    │  ParsedResume     │
                    │  (unified output) │
                    └──┬────────┬────┬──┘
                       │        │    │
          ┌────────────▼┐  ┌────▼────┴──────────────────┐
          │ ATS Scorer   │  │ Deterministic Scorer        │
          │              │  │                             │
          │ Uses pre-    │  │ Uses LLM-extracted facts    │
          │ parsed       │  │ for scoring computation     │
          │ sections     │  │                             │
          │ (no reparse) │  │ Same input → same output    │
          └──────────────┘  └─────────────────────────────┘
```

### Separation of Concerns

| Layer | Responsibility | Deterministic? |
|-------|---------------|----------------|
| **ResumeParser** (`parser.py`, 1224 lines) | Text extraction, section detection, structural parsing, `parse_with_ner()` integrated pipeline | Yes |
| **EnsembleNER** (`ensemble_ner.py`, 623 lines) | Entity extraction (BERT + spaCy + patterns, weighted voting, span clustering) | Yes |
| **EntityResolver** (`entity_resolver.py`, 336 lines) | Merge parser + NER outputs, deduplicate, resolve conflicts | Yes |
| **AI Analyzer** (`ai_analyzer.py`, 708 lines) | LLM fact extraction (skills, evidence, gaps, suggestions). Uses Groq API | No (LLM) |
| **Deterministic Scorer** (`deterministic_scorer.py`, 344 lines) | Overall score (0–1000) + job match % from LLM facts | Yes |
| **ATS Scorer** (`ats_scorer.py`, 1133 lines) | ATS compatibility estimate (100% rule-based, 5-component scoring) | Yes |
| **Seniority Analyzer** (`seniority_analyzer.py`, 447 lines) | Level detection, experience gap, hard-reject logic, score ceilings | Yes |
| **Skill Taxonomy** (`skill_taxonomy.py`, 560 lines) | Skill knowledge graph — synonyms, hierarchy, tool-concept matching | Yes |
| **Course Recommender** (`recommender.py`, 355 lines) | Skill gap → course mapping with learning paths | Yes |
| **LLM Response Validator** (`llm_response_validator.py`, 596 lines) | Pydantic schema enforcement, structural repair, type coercion | Yes |
| **LLM Retry Handler** (`llm_retry_handler.py`, 238 lines) | Retry with corrective prompts, exponential backoff | Yes |
| **LLM Skill Extractor** (`llm_skill_extractor.py`, 313 lines) | LLM-based skill extraction (fallback for JD/resume skills) | No (LLM) |
| **BERT NER** (`bert_ner.py`, 595 lines) | BERT-based NER using `yashpwr/resume-ner-bert-v2` (~91% F1) | Yes |
| **Local NER** (`local_ner.py`, 232 lines) | Regex/pattern fallback NER when BERT unavailable | Yes |
| **Process Logger** (`process_logger.py`, 844 lines) | Production-grade JSONL logging (PII redaction, async safety, buffered I/O, rotation) | Yes |

**Key Principle**: LLM extracts *facts*. Python computes *scores*. Same input → same score. Always.

---

## Project Structure

```
resume-analyzer/
├── backend/                              # Python FastAPI Backend
│   ├── main.py                          # FastAPI entry point + CORS config + lifespan
│   ├── requirements.txt                 # Python dependencies (16 packages)
│   ├── .env.example                     # Environment template
│   ├── .env                             # Actual environment configuration (gitignored)
│   │
│   ├── routers/
│   │   ├── __init__.py                  # Router package init
│   │   ├── upload.py                    # File upload + text extraction (2 endpoints)
│   │   └── analyze.py                   # Analysis pipeline orchestration (6 endpoints)
│   │
│   ├── services/
│   │   ├── __init__.py                  # Services package init
│   │   ├── parser.py                    # Resume text extraction (PDF/DOCX/TXT)
│   │   │                                  + structural parsing + section detection
│   │   │                                  + parse_with_ner() integrated pipeline
│   │   ├── ensemble_ner.py              # BERT + spaCy + pattern NER with weighted voting
│   │   ├── bert_ner.py                  # BERT-based named entity recognition (GPU-accelerated)
│   │   ├── local_ner.py                 # Local NER fallback (pattern-based)
│   │   ├── entity_resolver.py           # Merges parser + NER output (dedup + conflict resolution)
│   │   ├── skill_taxonomy.py            # Skill knowledge graph (synonyms, hierarchy, matching)
│   │   ├── ai_analyzer.py              # LLM integration (Groq)
│   │   │                                  + prompt engineering + caching + input sanitization
│   │   ├── ats_scorer.py                # Rule-based ATS scoring (100% deterministic, 5 components)
│   │   ├── seniority_analyzer.py        # Seniority detection + hard-reject logic
│   │   ├── deterministic_scorer.py      # Python-based score computation from LLM facts
│   │   ├── recommender.py              # Course recommendations + learning path generation
│   │   ├── llm_response_validator.py    # Pydantic schema validation for LLM output
│   │   │                                  + structural repair + type coercion
│   │   ├── llm_retry_handler.py         # Retry with corrective prompts + exponential backoff
│   │   ├── llm_skill_extractor.py       # LLM-based skill extraction (JD + resume)
│   │   └── process_logger.py            # Production-grade JSONL logging (PII redaction,
│   │                                      log levels, async safety, buffered I/O, rotation)
│   │
│   ├── models/
│   │   ├── __init__.py                  # Models package init
│   │   └── schemas.py                   # Pydantic models (17 classes: request/response schemas)
│   │
│   ├── data/
│   │   ├── courses.json                 # Curated Udemy course database (66 KB)
│   │   ├── skills_database.json         # Skills database for NER phrase matching (16 KB)
│   │   ├── keywords.json                # Keyword database for ATS matching (42 KB)
│   │   ├── demo.ipynb                   # Jupyter notebook demo
│   │   ├── cache/                       # LLM response cache (gitignored)
│   │   └── skill_cache/                 # LLM skill extraction cache
│   │
│   ├── logs/                            # Auto-managed log directory
│   │   └── process_logs/                # JSONL session logs + JSON summaries
│   │
│   ├── # Documentation
│   ├── ENTITY_ARCHITECTURE.md           # Entity extraction pipeline documentation
│   ├── ARCHITECTURAL_VIOLATION.md       # Architectural violation analysis
│   ├── ATS_INDEPENDENCE_FIX.md          # ATS scoring independence documentation
│   ├── SCORING_ANALYSIS.md              # Scoring system analysis
│   │
│   ├── # Tests
│   ├── test_entity_pipeline.py          # Entity pipeline integration tests
│   ├── test_process_logger.py           # Process logger test suite (8 tests)
│   ├── test_scoring.py                  # Score validation tests
│   ├── test_ats_determinism.py          # ATS determinism tests
│   ├── test_json_parsing.py             # JSON parsing robustness tests
│   ├── test_api_analyze.py              # API endpoint tests for /analyze
│   ├── test_quick.py                    # Quick smoke tests

│   ├── test_gpu.py                      # GPU availability test
│   │
│   ├── # Utilities
│   ├── check_gpu.py                     # GPU status check script
│   ├── show_fix_comparison.py           # Before/after fix comparison
│   ├── gpu_status.txt                   # GPU status output log
│   ├── test_api_output.txt              # API test output log
│   └── test_output.txt                  # Test output log
│
├── frontend/                             # HTML/CSS/JS Frontend
│   ├── index.html                       # Main application page (412 lines)
│   ├── styles/
│   │   ├── main.css                     # Design system + theme tokens (16 KB)
│   │   └── components.css               # Component styles (23 KB)
│   └── js/
│       ├── app.js                       # Main application logic (220 lines)
│       ├── api.js                       # Backend API client (174 lines)
│       └── ui.js                        # UI rendering + score display (524 lines)
│
├── # Root Documentation
├── ENTITY_ARCHITECTURE.md               # Entity pipeline arch documentation
├── ARCHITECTURAL_FIX_COMPLETE.md        # ATS independence fix documentation
├── BUGFIX_SCORE_NORMALIZATION.md        # Score display fix documentation
├── JSON_PARSING_FIX.md                  # Robust LLM parsing documentation
├── PRODUCTION_READY.md                  # Production readiness documentation
├── .gitignore                           # Git ignore rules
└── README.md                            # This file
```

---

## Setup

### Prerequisites

- **Python 3.9+**
- **Groq API Key** — Get from https://console.groq.com
- **GPU** (optional, for BERT NER acceleration)
- Node.js (optional, for live server)

### Backend Setup

1. **Navigate to backend directory**:
   ```bash
   cd backend
   ```

2. **Create and activate conda environment**:
   ```bash
   conda create -n resume python=3.9
   conda activate resume
   ```

3. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   
   # Download spaCy model (required for NER)
   python -m spacy download en_core_web_sm
   ```

4. **Configure environment**:
   ```bash
   # Copy example env file
   cp .env.example .env
   
   # Edit .env and configure your LLM provider
   ```

   **Groq Configuration (ultra-fast, free tier available)**:
   ```env
   LLM_PROVIDER=groq
   GROQ_API_KEY=gsk_your_key_here
   GROQ_MODEL=llama-3.1-8b-instant
   ```

   **Logging configuration (optional)**:
   ```env
   LOG_MODE=info                  # debug | info | production | minimal
   LOG_RETENTION_DAYS=14          # Auto-delete logs older than this
   LOG_PII_REDACTION=true         # Redact emails, phones, API keys from logs
   ```

5. **Run the server**:
   ```bash
   python main.py
   ```
   
   Or with uvicorn:
   ```bash
   uvicorn main:app --reload --host 0.0.0.0 --port 8000
   ```

6. **Verify server is running**:
   - Backend: http://localhost:8000
   - API Docs: http://localhost:8000/docs
   - Health Check: http://localhost:8000/health

### Frontend Setup

1. **Open frontend in browser**:
   
   **Option A**: Use Live Server (VS Code extension)
   - Right-click `frontend/index.html`
   - Select "Open with Live Server"
   
   **Option B**: Open directly
   - Open `frontend/index.html` in your browser

2. **Ensure backend is running** on `http://localhost:8000`

---

## API Endpoints

### Root Endpoints

| Method | Endpoint | Description | Response |
|--------|----------|-------------|----------|
| `GET` | `/` | API health check | Status, version, docs link |
| `GET` | `/health` | Simple health status | `{"status": "ok"}` |

### Upload Router (`/api/upload`)

| Method | Endpoint | Description | Request | Response |
|--------|----------|-------------|---------|----------|
| `POST` | `/api/upload` | Upload resume file and extract text | `multipart/form-data` (PDF/DOCX/TXT, max 10MB) | `UploadResponse` (filename, text, word_count) |
| `POST` | `/api/upload/extract-contact` | Extract contact information | `multipart/form-data` (file) | Contact info + metadata |

### Analyze Router (`/api/analyze`)

| Method | Endpoint | Description | Request | Response |
|--------|----------|-------------|---------|----------|
| `POST` | `/api/analyze` | **Main endpoint** — Full pipeline analysis | `AnalyzeRequest` (resume_text, job_description) | `AnalysisResult` (scores, skills, gaps, courses) |
| `GET` | `/api/courses/{skill}` | Get course recommendations for a skill | Path param: `skill` name | `List[Course]` |
| `POST` | `/api/courses/learning-path` | Generate personalized learning path | Request: missing skills list | `List[LearningPath]` (weekly plan) |
| `POST` | `/api/optimize` | Optimize resume for ATS compatibility | Resume text + JD | Optimized resume text + validation warnings |
| `POST` | `/api/ats-score` | Calculate standalone ATS score | Resume text + JD | ATS score + detailed breakdown + probability bands |
| `POST` | `/api/parse` | Parse resume structure (with NER enrichment) | Resume text | Parsed sections + entities + metadata |

### Primary Workflow

```
1. POST /api/upload
   ↓ (get extracted text)
   
2. POST /api/analyze (resume_text + job_description)
   ↓
   Internal pipeline:
   ├─ Step 0: ResumeParser.parse_with_ner() — structural parse + NER enrichment
   ├─ Step 1: AI Analyzer — LLM fact extraction (skills, evidence, gaps)
   ├─ Step 2: Deterministic Scorer — Python-computed scores from LLM facts
   ├─ Step 3: ATS Scorer — rule-based ATS estimate (uses pre-parsed sections)
   ├─ Step 4: Course Recommender — skill gap → course mapping
   └─ Step 5: Learning Path — weekly breakdown
   
   Returns:
   ├─ Scores (overall: 0-1000, job_match: 0-100, ats: 0-100)
   ├─ Extracted skills with categories
   ├─ Skill gaps (mandatory vs optional)
   ├─ Improvements (prioritized)
   ├─ Course recommendations
   └─ Learning path (weekly breakdown)

3. Optional: POST /api/optimize (get ATS-optimized resume)
```

---

## Scoring System

### 3-Tier Score Architecture

| Score | Range | Source | Purpose |
|-------|-------|--------|---------|
| **Overall Score** | 0–1000 | `deterministic_scorer.py` | Holistic resume quality (content, skills, experience, JD alignment) |
| **Job Match %** | 0–100 | `deterministic_scorer.py` | How well resume aligns with JD requirements |
| **ATS Compatibility** | 0–100 | `ats_scorer.py` | Estimated probability of passing automated screening |

### Overall Score Components (1000 points total)

| Component | Max Points | What It Measures |
|-----------|------------|------------------|
| **Content Quality** | 250 | Contact info, section structure, achievements, formatting |
| **Skills Richness** | 250 | Skill count (logarithmic), diversity, depth signals |
| **Experience Quality** | 250 | Years, progression, metrics, leadership indicators |
| **JD Alignment** | 250 | Match ratio (breadth), gap severity (depth), requirement coverage |

### ATS Score Components (100 points total) — 100% Rule-Based

| Component | Max Points | What It Measures |
|-----------|------------|------------------|
| **Core Skill Match** | 70 | Required skills from JD found in resume |
| **Skill Context Quality** | 5 | Skills used in context (not just listed) |
| **Experience Alignment** | 10 | Relevant experience vs JD requirements |
| **ATS Readability** | 10 | Parser-friendly formatting (no tables, images) |
| **Keyword Density** | 5 | Natural keyword usage (anti-spam) |
                                                                                                                                                                     
### Post-Scoring Constraints

| Constraint | Effect |
|-----------|--------|
| **Seniority Ceiling** | Junior applying for Senior → score capped at 55 |
| **Experience Gap** | 5+ years short → hard reject (cap at 30) |
| **Critical Skill Gap** | Missing >70% mandatory skills → hard reject |
| **Parser Confidence** | Poor formatting → multiplicative penalty |

### ATS Score Interpretation

| Score Range | ATS Pass Probability | Meaning |
|-------------|---------------------|---------| 
| **85-100** | 80-95% | Strong pass — well-optimized |
| **70-84** | 60-85% | Likely pass — minor improvements needed |
| **55-69** | 30-60% | Uncertain — significant gaps |
| **40-54** | 10-40% | Unlikely — major issues |
| **<40** | 0-10% | Low probability — fundamental mismatches |

**Note**: This is an **estimate** across common ATS systems (Workday, Greenhouse, Taleo, Lever). Actual results vary by vendor and employer configuration.

---

## NER System

### Ensemble Architecture

The NER system combines multiple extraction approaches with weighted voting:

| Component | Weight | Strengths |
|-----------|--------|-----------|
| **BERT NER** (`yashpwr/resume-ner-bert-v2`) | 1.0 | Contextual entity recognition, ~91% F1 |
| **spaCy NER** (`en_core_web_sm`) | 0.5 | Fast, general entity detection |
| **Pattern Matcher** (regex + PhraseMatcher) | 0.8 | Skills, emails, phones with high precision |

### Entity Types

| Entity | Primary Source | Fallback |
|--------|---------------|----------|
| **Skills** | Pattern Matcher + BERT | spaCy |
| **Names** | BERT + spaCy | Parser heuristic |
| **Companies** | BERT + spaCy | Parser section parse |
| **Emails** | Pattern Matcher | Parser regex |
| **Phones** | Pattern Matcher | Parser regex |

### How Voting Works

1. Each NER component extracts entities with spans
2. Overlapping spans are clustered (fuzzy gap tolerance)
3. Each cluster is reconciled: weighted votes per label → highest wins
4. Semantic conflicts resolved (same text, different labels across document)
5. EntityResolver merges NER output with parser structure

### BERT NER Features

- **GPU Acceleration**: Auto-detects CUDA GPUs for fast inference
- **Direct Model Inference**: Eliminates `decode drift` and double-tokenization issues
- **Batch Processing**: Supports multi-resume batch extraction
- **Overlap Resolution**: Robust Non-Maximum Suppression (NMS) for overlapping entities
- **Content Validation**: Regex guardrails ensure entity content matches label type
- **Graceful Fallback**: Falls back to regex extraction when BERT is unavailable

---

## LLM Integration

### Multi-Provider Architecture

```
┌──────────────────────────────────────────┐
│              AIAnalyzer                   │
│                                          │
│  ┌─────────────┐  ┌──────────────────┐   │
│  │ Input        │  │ Security         │   │
│  │ Sanitization │──│ (prompt injection │   │
│  │              │  │  prevention)     │   │
│  └──────┬──────┘  └──────────────────┘   │
│         │                                │
│  ┌──────▼──────┐                         │
│  │ LLM Provider│  LLM_PROVIDER env var   │
│  │ Selection   │  ┌─────────────────┐    │
│  │             ├──│ groq (default)   │    │
│  └──────┬──────┘  └─────────────────┘    │
│         │                                │
│  ┌──────▼──────┐  ┌──────────────────┐   │
│  │ Response     │──│ Pydantic Schema  │   │
│  │ Validation   │  │ Enforcement      │   │
│  └──────┬──────┘  └──────────────────┘   │
│         │                                │
│  ┌──────▼──────┐                         │
│  │ Retry Logic  │  Up to 3 retries       │
│  │ + Backoff    │  with corrective       │
│  │              │  prompts               │
│  └──────┬──────┘                         │
│         │                                │
│  ┌──────▼──────┐                         │
│  │ Caching      │  SHA256 key includes   │
│  │              │  model + prompt version │
│  └─────────────┘                         │
└──────────────────────────────────────────┘
```

### Provider Configuration

| Provider | Speed | Cost | Setup |
|----------|-------|------|-------|
| **Groq** | Ultra-fast (~1s) | Free tier, then pay-per-token | `GROQ_API_KEY` |

### Response Validation Pipeline

1. **Raw LLM response** → JSON extraction (handles markdown wrappers, truncation)
2. **Pydantic validation** → `ResumeAnalysisResponse` schema (17 nested models)
3. **Structural repair** → Auto-healing missing lists, null fields, type coercion
4. **Retry on failure** → Corrective prompts with specific error feedback

---

## Process Logger

### Production-Grade Observability

| Feature | Implementation |
|---------|---------------|
| **Format** | JSONL (append-only, crash-safe) |
| **Async Safety** | `contextvars` (works with uvicorn, gunicorn, asyncio) |
| **PII Redaction** | Emails, phones, API keys, SSNs auto-masked |
| **Log Levels** | `DEBUG` → `INFO` → `PRODUCTION` → `MINIMAL` |
| **Retention** | Auto-delete logs older than N days (default: 14) |
| **Buffering** | Steps buffered in memory, flushed at session end |
| **Crash Safety** | Errors flush immediately, summary uses atomic temp-file swap |
| **Performance** | Auto-computed metrics at session end (LLM timing, cache rate, tokens) |

### Configuration

```bash
# Environment variables
LOG_MODE=info                  # debug | info | production | minimal
LOG_RETENTION_DAYS=14          # 0 = disabled
LOG_PII_REDACTION=true         # false to disable redaction
```

### Log Levels

| Level | What Gets Logged |
|-------|-----------------| 
| `DEBUG` | Everything — LLM prompts, skill previews, ATS component details |
| `INFO` | Standard — steps, scores, timings (default) |
| `PRODUCTION` | Final scores, errors, warnings, LLM fallbacks only |
| `MINIMAL` | Session start/end + errors only |

---

## Skill Taxonomy

### Intelligent Skill Matching

The skill taxonomy provides semantic understanding beyond keyword matching:

| Feature | Description |
|---------|-------------|
| **Synonyms** | "React.js" = "ReactJS" = "React" |
| **Hierarchy** | "PyTorch" → "Deep Learning" → "Machine Learning" |
| **Tool-Concept** | "TensorFlow" is a tool for "Deep Learning" |
| **Prerequisites** | "Kubernetes" requires "Docker" |
| **Related Skills** | "Python" relates to "FastAPI", "Flask", "Django" |

### Match Types & Confidence

| Match Type | Confidence | Example |
|-----------|-----------|---------|
| **Exact** | 1.0 | JD: "Python" → Resume: "Python" |
| **Synonym** | 0.95 | JD: "React.js" → Resume: "ReactJS" |
| **Hierarchy** | 0.7 | JD: "Machine Learning" → Resume: "PyTorch" |
| **Tool** | 0.7 | JD: "Deep Learning" → Resume: "TensorFlow" |
| **Related** | 0.3 | JD: "Docker" → Resume: "Kubernetes" |

---

## Pydantic Schema Models

### Request/Response Hierarchy

```
AnalyzeRequest
  ├── resume_text: str (required)
  └── job_description: Optional[str]

AnalysisResult
  ├── scores: ScoreSummary
  │   ├── overall_score: int (0-1000)
  │   ├── job_match_percentage: int (0-100)
  │   ├── ats_score: int (0-100)
  │   ├── score_interpretation: Optional[str]
  │   └── pass_probability: Optional[dict]
  ├── extracted_skills: List[Skill]
  ├── skill_gaps: List[SkillGap]
  ├── experience_gap: Optional[ExperienceGap]
  ├── improvements: List[Improvement]
  ├── course_recommendations: List[Course]
  ├── learning_path: List[LearningPath]
  ├── summary: Optional[DetailedSummary]
  └── summary_text: Optional[str]
```

### LLM Response Validation Models

The `llm_response_validator.py` enforces strict schema validation on LLM output:

| Model | Purpose | Auto-Healing |
|-------|---------|-------------|
| `ExtractedSkill` | Skill with name, category, evidence | Name normalization |
| `Requirement` | JD requirement with evidence | Requirement normalization |
| `ExperienceEvidence` | Work history signals | Years-to-string coercion, boolean sync |
| `ContentQuality` | Resume structure indicators | Contact flag aggregation |
| `SkillGap` | Gap with matched/missing skills | Priority normalization, consistency check |
| `Improvement` | Issue + suggestion pair | Priority normalization |
| `Summary` | Analysis summary | List-to-string coercion |
| `ResumeAnalysisResponse` | Root schema (strict) | Empty-object skill filtering |

---

## Testing

### Run All Tests

```bash
cd backend

# Entity pipeline integration (parser + NER + resolver + ATS)
python test_entity_pipeline.py

# Process logger (JSONL, async safety, PII, levels, buffering, rotation)
python test_process_logger.py

# Score validation (boundary conditions, determinism)
python test_scoring.py

# ATS determinism (10 runs → identical scores)
python test_ats_determinism.py

# JSON parsing robustness (handles LLM output errors gracefully)
python test_json_parsing.py

# API endpoint tests
python test_api_analyze.py

# Quick smoke test
python test_quick.py

# GPU availability check
python check_gpu.py
```

### Manual Testing

1. Start the backend server
2. Open frontend in browser
3. Upload a sample resume (or paste text)
4. (Optional) Paste a job description
5. Click "Analyze Resume"
6. Verify:
   - Scores display correctly (0-100 for match/ATS, 0-1000 for overall)
   - Same resume → same scores on re-upload
   - Skill gaps are accurate
   - Course recommendations are relevant

---

## Getting API Keys

### Option 1: Groq (Recommended — Ultra-Fast)

1. Go to [Groq Console](https://console.groq.com/)
2. Sign in or create an account
3. Navigate to "API Keys"
4. Create a new API key
5. Add to `.env` as `GROQ_API_KEY`

**Recommended Model**: `llama-3.1-8b-instant` (fast, free tier available)


---

## Production Deployment

### Environment Variables

```bash
# LLM Provider
LLM_PROVIDER=groq

# Groq Configuration
GROQ_API_KEY=gsk_...
GROQ_MODEL=llama-3.1-8b-instant

# Server
HOST=0.0.0.0                          # Bind to all interfaces
PORT=8000                              # Server port
CORS_ORIGINS=https://yourdomain.com    # Allowed origins

# GPU (for BERT NER acceleration)
GPU_DEVICE_ID=0                        # 0 for first GPU

# Logging
LOG_MODE=production                    # Reduced logging in production
LOG_RETENTION_DAYS=30                  # Keep logs for 30 days
LOG_PII_REDACTION=true                 # ALWAYS true in production
```

### Docker Deployment (Coming Soon)

```bash
# Build image
docker build -t resume-analyzer .

# Run container
docker run -p 8000:8000 \
  -e LLM_PROVIDER=groq \
  -e GROQ_API_KEY=your_key \
  -e LOG_MODE=production \
  resume-analyzer
```

---

## Performance

### Response Times

| Endpoint | Average Time | Notes |
|----------|--------------|-------|
| `/api/upload` | 200-500ms | Depends on file size |
| `/api/analyze` | 2-5s | Parser + NER + LLM + scoring |
| `/api/ats-score` | 100-300ms | Pure rule-based (fast!) |
| `/api/parse` | 500ms-2s | Parser + NER enrichment |
| `/api/optimize` | 3-6s | LLM rewrite generation |

### Reliability

- **LLM Retry Logic**: Up to 3 retries with corrective prompts + exponential backoff
- **NER Fallback**: If BERT fails → spaCy → pattern matching
- **Success Rate**: ~100% (with graceful degradation at every layer)
- **Determinism**: ATS scores are 100% reproducible
- **Crash Safety**: JSONL logging survives process crashes
- **Uptime**: Backend works even if LLM is down (rule-based scoring still functions)

### Codebase Statistics

| Component | Files | Lines of Code |
|-----------|-------|---------------|
| **Backend Services** | 15 | ~7,600 |
| **Backend Routers** | 2 | ~740 |
| **Backend Models** | 1 | ~128 |
| **Backend Tests** | 7 | ~61,000+ bytes |
| **Frontend** | 4 | ~1,330 |
| **Data Files** | 3 | ~124 KB |
| **Total** | 32+ | ~10,000+ lines |

---

## Frontend Architecture

### Single-Page Application (Vanilla JS)

| File | Lines | Responsibility |
|------|-------|---------------|
| `index.html` | 412 | Page structure, SVG gradients, upload zone, results layout |
| `app.js` | 220 | Application orchestration, event handlers, file validation |
| `api.js` | 174 | Backend API client (6 endpoints), error handling |
| `ui.js` | 524 | DOM manipulation, score animations, theme toggle |
| `main.css` | 16 KB | Design system, CSS custom properties, theme tokens |
| `components.css` | 23 KB | Component styles, glassmorphism, responsive layout |

### Features

- Dark/light theme toggle with localStorage persistence
- Drag-and-drop file upload with validation
- Animated score circles (SVG with gradient fills)
- Responsive grid layout
- Loading overlay with progress messages
- Error handling with user-friendly messages

---

## Documentation

- **API Docs**: http://localhost:8000/docs (Swagger UI)
- **ReDoc**: http://localhost:8000/redoc (Alternative docs)
- **Architecture**:
  - [ENTITY_ARCHITECTURE.md](./backend/ENTITY_ARCHITECTURE.md) — Entity extraction pipeline
  - [ARCHITECTURAL_FIX_COMPLETE.md](./ARCHITECTURAL_FIX_COMPLETE.md) — ATS independence
  - [JSON_PARSING_FIX.md](./JSON_PARSING_FIX.md) — Robust LLM parsing
  - [BUGFIX_SCORE_NORMALIZATION.md](./BUGFIX_SCORE_NORMALIZATION.md) — Score display fix
  - [PRODUCTION_READY.md](./PRODUCTION_READY.md) — Production readiness

---

## Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Run tests (`python test_*.py`)
4. Commit changes (`git commit -m 'Add amazing feature'`)
5. Push to branch (`git push origin feature/amazing-feature`)
6. Open a Pull Request

---

## License

MIT License — see LICENSE file for details

---

## Acknowledgments

- **Groq** for ultra-fast LLM inference
- **FastAPI** for the backend framework
- **Pydantic** for robust data validation
- **Hugging Face Transformers** — BERT NER model (`yashpwr/resume-ner-bert-v2`)
- **spaCy** — NER and NLP pipeline
- **Udemy** for course data integration

---

**Built with care for job seekers everywhere**
