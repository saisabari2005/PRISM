"""
primEX — PRISM Exam Assessment Agent  (v2.0 — Refined)
=======================================================
Part of the PRISM placement readiness platform.

Assessment pipeline:
  1. Student submits: Roll Number + Domain + Sub-role + Resume
  2. 10 domain-specific voice questions generated via Groq LLM
  3. 15-minute voice assessment session via LiveKit
  4. Interview Score calculated (0–100) across 5 pillars
  5. Resume Score = 50 (constant placeholder — analyzer under development)
  6. PRISM Score = (Interview Score × 0.60) + (Resume Score × 0.40)
  7. Results stored in PostgreSQL + sent to browser via DataChannel

Key fixes in v2.0:
  - [FIX] TTS clarity: agent-speaking guard prevents silence watcher from
    firing while TTS is playing; timers only reset AFTER TTS audio drains
  - [FIX] Mid-answer interruption: silence watcher disabled while agent speaks;
    MIN_QUESTION_HOLD_S increased; answer buffer protected from premature flush
  - [FIX] AttributeError on session_closed — field added to PrimEXState
  - [FIX] started_at_utc / ended_at_utc now correctly stores datetime objects
  - [FIX] DB schema updated — spurious score columns removed from update call
  - [IMPROVE] Greeting shortened — TTS drains faster, less lag before Q1
  - [IMPROVE] Graceful section transition announcements (non-intrusive, spoken once)
  - [IMPROVE] Smarter silence thresholds per section (analytical Qs get more time)
  - [IMPROVE] Answer quality validation — near-empty answers trigger a reprompt
    (max 1 reprompt per question to avoid loops)

Run:
    python primex_agent.py dev
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import re
import time
import uuid
import wave
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import asyncpg
from dotenv import load_dotenv

from livekit import agents, rtc
from livekit.agents import AgentServer, AgentSession, Agent, JobContext
from livekit.plugins import deepgram, groq, silero

# ══════════════════════════════════════════════════════════════════════════════
# CONFIG
# ══════════════════════════════════════════════════════════════════════════════
_HERE = Path(__file__).parent
load_dotenv(_HERE / ".env")

logger = logging.getLogger("primex-agent")
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

ASSESSMENT_DURATION_S   = 900      # 15-minute wall-clock limit
TTS_DRAIN_BUFFER_S      = 1.5      # extra safety buffer after say() returns before resetting timers
TTS_GOODBYE_DRAIN_S     = 5.0      # let goodbye TTS finish before disconnecting

# ── Silence-advance thresholds per section ────────────────────────────────────
# Students get more thinking time on analytical/applied questions.
SILENCE_ADVANCE_BY_SECTION: dict[str, float] = {
    "general_foundation": 18.0,    # Q1-Q2: open-ended background questions
    "domain_core":        15.0,    # Q3-Q7: factual/technical questions
    "applied_thinking":   20.0,    # Q8-Q9: scenario questions need more thought
    "analytical_thinking": 22.0,   # Q10: design/trade-off — needs most time
}
SILENCE_ADVANCE_DEFAULT_S = 18.0   # fallback

MIN_COMMIT_WORDS       = 5         # minimum words to treat as a valid answer
MIN_QUESTION_HOLD_S    = 22.0      # min seconds after question TTS ends before ANY flush
MIN_REPROMPT_WORDS     = 3         # if answer < this AND hold > 30s → reprompt once
NUM_QUESTIONS          = 10        # questions per assessment

# PRISM Score weights
INTERVIEW_WEIGHT       = 0.60
RESUME_WEIGHT          = 0.40
RESUME_SCORE_CONSTANT  = 50.0      # placeholder until analyzer is integrated

POSTGRES_DSN  = os.getenv("POSTGRES_DSN")
GROQ_API_KEY  = os.getenv("GROQ_API_KEY", "")

AUDIO_DIR         = _HERE / "audio"
OUTPUT_DIR        = _HERE / "output"
AUDIO_SAMPLE_RATE = 16_000
AUDIO_CHANNELS    = 1

AGENT_VOICE_NAME  = "Priya"

# ── Fixed questions: Section 1 — General Foundation ──────────────────────────
_Q1_FIXED = (
    "Please briefly introduce yourself: your academic background "
    "and any experience in the selected domain."
)
_Q2_FIXED = (
    "Describe a challenging technical problem you have faced and explain "
    "your step-by-step approach to solving it."
)

# Section transition phrases — spoken once before the first Q of each new section.
# Describes what KIND of questions the student should expect.
_SECTION_TRANSITIONS = {
    "domain_core": (
        "Now we move into domain knowledge. "
        "I'll ask you a few technical and conceptual questions about {domain}. "
        "Just explain your thinking as clearly as you can."
    ),
    "applied_thinking": (
        "Good. We're now moving into applied thinking. "
        "I'll present a couple of real workplace scenarios "
        "and I'd like to hear how you'd approach them."
    ),
    "analytical_thinking": (
        "And for our final question, we'll do a bit of analytical reasoning. "
        "There's no single right answer here — I'm interested in how you think through trade-offs."
    ),
}

# Varied acknowledgment bridges — picked randomly so they don't repeat identically.
# Used after student answers before asking next question.
_ACKNOWLEDGMENTS = [
    "Thank you, that's helpful.",
    "Got it, I appreciate that.",
    "Noted, thank you.",
    "Understood, thank you for sharing that.",
    "Thank you, I have that.",
    "Good, I've noted your response.",
    "Alright, thank you.",
    "Thank you, let's continue.",
]

# Varied bridges after acknowledgment, before the next question.
_TRANSITIONS = [
    "Here's my next question.",
    "Let's move on.",
    "Moving forward.",
    "Next question.",
    "Here's the next one.",
]

# Conversational lead-ins for scenario questions (Q8, Q9)
_SCENARIO_INTRO = [
    "Here's a situation I'd like you to think through.",
    "Let me give you a scenario.",
    "I'd like you to consider the following situation.",
    "Here's a workplace scenario for you.",
]

# Keywords a student can say to signal they're done with their answer.
_DONE_KEYWORDS = {
    "i'm done", "im done", "i am done",
    "next question", "next please", "move on",
    "that's my answer", "thats my answer",
    "i'm finished", "im finished", "i am finished",
    "done", "finished",
}

# ══════════════════════════════════════════════════════════════════════════════
# DOMAIN → SUB-ROLE MAP
# ══════════════════════════════════════════════════════════════════════════════
DOMAIN_MAP: dict[str, list[str]] = {
    "Artificial Intelligence & Data Science": [
        "Data Scientist", "Machine Learning Engineer", "AI Engineer",
        "Generative AI Engineer", "NLP Engineer", "Computer Vision Engineer",
        "Data Analyst", "Business Intelligence Analyst", "MLOps Engineer", "LLM Engineer",
    ],
    "Software Engineering & Development": [
        "Software Engineer", "Full Stack Developer", "Backend Developer",
        "Frontend Developer", "Mobile App Developer", "Application Developer",
        "API Developer", "Systems Developer", "QA / Automation Engineer",
    ],
    "Cloud & DevOps Engineering": [
        "Cloud Engineer", "Cloud Architect", "DevOps Engineer",
        "Site Reliability Engineer (SRE)", "Platform Engineer",
        "AWS Engineer", "Azure Engineer", "GCP Engineer",
        "Infrastructure Engineer", "CI/CD Engineer",
    ],
    "Cybersecurity & Network Systems": [
        "Cybersecurity Analyst", "Ethical Hacker", "Penetration Tester",
        "SOC Analyst", "Security Engineer", "Network Security Engineer",
        "Information Security Analyst", "Cloud Security Engineer",
    ],
    "Core Engineering (Non-IT)": [
        "Design Engineer", "Production Engineer", "Maintenance Engineer",
        "Quality Engineer", "Electrical Design Engineer", "Power Systems Engineer",
        "Control Systems Engineer", "Site Engineer", "Structural Engineer",
        "Planning Engineer", "Embedded Systems Engineer", "VLSI Engineer",
        "PCB Design Engineer", "Communication Systems Engineer",
    ],
    "Business & Product Roles": [
        "Business Analyst", "Product Analyst", "Product Manager (Entry Level)",
        "Operations Analyst", "Strategy Analyst", "Marketing Analyst", "Growth Analyst",
    ],
    "Finance & Consulting": [
        "Financial Analyst", "Investment Analyst", "Risk Analyst",
        "Credit Analyst", "Management Consultant", "Business Consultant",
        "Equity Research Analyst",
    ],
    "Emerging Technologies": [
        "Blockchain Developer", "AR/VR Developer", "IoT Engineer",
        "Robotics Engineer", "Automation Engineer",
    ],
}

# ── Fallback questions for Q3–Q10 ────────────────────────────────────────────
_FALLBACK: dict[str, list[str]] = {
    "Artificial Intelligence & Data Science": [
        "What is the difference between classification and regression in machine learning?",
        "Can you explain how a neural network learns using backpropagation?",
        "What techniques do you use to prevent overfitting in a deep learning model?",
        "How does a transformer architecture differ from a recurrent neural network?",
        "What is the curse of dimensionality and how does it affect model performance?",
        "Imagine you are an AI engineer and your deployed model's accuracy drops by 15 percent in production. How would you handle this?",
        "Imagine you are working in data science and a client needs predictions in under 50 milliseconds. How would you design the solution?",
        "How would you decide between training a custom model versus using a pre-trained large language model for a domain-specific task?",
    ],
    "Software Engineering & Development": [
        "What is the difference between REST and GraphQL, and when would you choose one over the other?",
        "Can you explain what SOLID principles are and give an example of the single responsibility principle?",
        "How does database indexing work and what are the trade-offs of over-indexing?",
        "What is the difference between synchronous and asynchronous programming models?",
        "How do microservices differ from a monolithic architecture in terms of scalability and maintainability?",
        "Imagine you are a backend developer and a critical API endpoint has a response time of 10 seconds. How would you diagnose and fix it?",
        "Imagine you are a software engineer and a major production bug is reported during a release. What is your incident response process?",
        "How would you architect a system that needs to handle one million concurrent users with 99.9 percent uptime?",
    ],
    "Cloud & DevOps Engineering": [
        "What is the difference between containers and virtual machines, and when would you use each?",
        "Can you explain what Kubernetes is and describe its core components?",
        "What is infrastructure as code and what advantages does it provide over manual provisioning?",
        "How do blue-green deployments differ from canary deployments in a CI/CD pipeline?",
        "What is the CAP theorem and how does it apply to distributed cloud systems?",
        "Imagine you are a DevOps engineer and your production Kubernetes cluster is experiencing pod evictions. How would you investigate?",
        "Imagine you are a cloud architect and costs have unexpectedly doubled this month. How would you audit and optimise the infrastructure?",
        "How would you design a disaster recovery strategy for a critical cloud-hosted application with an RTO of 15 minutes?",
    ],
    "Cybersecurity & Network Systems": [
        "What is the difference between symmetric and asymmetric encryption and when is each used?",
        "Can you explain what SQL injection is and describe two ways to prevent it?",
        "What is the CIA triad and how does it guide security policy design?",
        "How does zero-trust architecture differ from traditional perimeter-based security?",
        "What is the difference between a vulnerability assessment and a penetration test?",
        "Imagine you are a security engineer and the SOC alerts you to unusual outbound traffic at 2 AM. What is your response process?",
        "Imagine you are an ethical hacker hired to test a web application. Walk me through your reconnaissance and attack surface mapping approach.",
        "How would you design a security incident response plan that minimises data loss and ensures regulatory compliance?",
    ],
    "Core Engineering (Non-IT)": [
        "What are the key principles of the engineering design process from concept to prototype?",
        "How do you approach failure mode and effects analysis in a manufacturing environment?",
        "What is the role of tolerances in mechanical design and how do they affect assembly?",
        "Can you explain the difference between preventive and predictive maintenance strategies?",
        "How do you apply quality control tools like control charts or Pareto analysis on the shop floor?",
        "Imagine you are a design engineer and a product fails a fatigue test three weeks before the launch. How do you proceed?",
        "Imagine you are a site engineer and a structural inspection reveals a crack in a load-bearing element. What are your immediate steps?",
        "How would you evaluate the trade-off between material strength and cost when selecting materials for a safety-critical component?",
    ],
    "Business & Product Roles": [
        "What is the difference between a product vision and a product strategy?",
        "How do you prioritise features in a product backlog when stakeholders have conflicting needs?",
        "What metrics would you use to evaluate the success of a newly launched product feature?",
        "Can you explain the difference between qualitative and quantitative user research methods?",
        "What is the product lifecycle and how does a product manager's role change across its stages?",
        "Imagine you are a product manager and engineering says a key feature will take six months but the market window closes in three. What do you do?",
        "Imagine you are a business analyst and two senior stakeholders have completely opposite priorities. How do you resolve the conflict?",
        "How would you design an A/B test to determine if a new checkout flow improves conversion rate significantly?",
    ],
    "Finance & Consulting": [
        "What is discounted cash flow and how is it used in investment valuation?",
        "Can you explain the difference between equity financing and debt financing?",
        "What are the three core financial statements and how are they interconnected?",
        "What is EBITDA and why is it commonly used as a business performance proxy?",
        "How do you assess a company's financial health using publicly available annual reports?",
        "Imagine you are a financial analyst and a client's cash flow model shows negative free cash flow for three consecutive quarters. What do you advise?",
        "Imagine you are a management consultant and your client wants to enter a new market in six months. How do you structure the engagement?",
        "How would you build a sensitivity analysis to test the robustness of a financial model under different economic scenarios?",
    ],
    "Emerging Technologies": [
        "How does a blockchain consensus mechanism ensure data integrity without a central authority?",
        "What are the core challenges in deploying IoT systems at industrial scale?",
        "What is a smart contract and how does it differ from a traditional legal contract?",
        "How does edge computing complement cloud computing in latency-sensitive IoT applications?",
        "What are the primary technical challenges in building a reliable augmented reality experience?",
        "Imagine you are an IoT engineer and sensors in a smart factory are sending inconsistent data. How would you troubleshoot the pipeline?",
        "Imagine you are a blockchain developer and a smart contract has a critical vulnerability post-deployment. What are your options?",
        "How would you evaluate whether to build a solution using blockchain versus a traditional distributed database for a supply chain use case?",
    ],
}
_FALLBACK_DEFAULT = _FALLBACK["Software Engineering & Development"]


# ══════════════════════════════════════════════════════════════════════════════
# QUESTION GENERATION
# ══════════════════════════════════════════════════════════════════════════════

async def generate_questions(domain: str, resume_text: str = "") -> list[str]:
    """
    Build the 10-question PRISM Assessment:
      Q1–Q2  : Fixed General Foundation (always identical)
      Q3–Q7  : Section 2 — Domain Core   (5 questions via Groq)
      Q8–Q9  : Section 3 — Applied Thinking (2 scenario questions via Groq)
      Q10    : Section 4 — Analytical Thinking (1 logic/design question via Groq)
    """
    fixed = [_Q1_FIXED, _Q2_FIXED]

    if not GROQ_API_KEY:
        logger.warning("[QGEN] No GROQ_API_KEY — using fallback questions.")
        return fixed + list(_FALLBACK.get(domain, _FALLBACK_DEFAULT))

    exp_note = ""
    if resume_text and resume_text.strip():
        exp_note = (
            f"\n\nResume context (calibrate Section 2 difficulty only — "
            f"Beginner/Intermediate/Advanced):\n{resume_text.strip()[:400]}"
        )

    prompt = f"""You are the PRISM Interview Engine. Generate exactly 8 voice interview questions for domain: '{domain}'.{exp_note}

Return ONLY a JSON object with this exact structure:
{{"questions": ["Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8"]}}

Section 2 — Domain Core (5 questions):
- Q1: Foundational conceptual question about {domain} (under 20 words)
- Q2: Second conceptual understanding question about {domain} (under 20 words)
- Q3: Technical depth question requiring specific {domain} knowledge (under 20 words)
- Q4: Second technical depth question for {domain} (under 20 words)
- Q5: Advanced or edge-case question specific to {domain} (under 25 words)

Section 3 — Applied Thinking (2 questions):
- Q6: "Imagine you are working in {domain} and [realistic scenario]. How would you handle this?" (under 35 words)
- Q7: Second scenario question for {domain} in the same format (under 35 words)

Section 4 — Analytical Thinking (1 question):
- Q8: Logic, design trade-off, or architecture reasoning question relevant to {domain} (under 25 words)

Hard rules:
- Questions must be voice-friendly — no code writing or whiteboarding required
- Professional, neutral, evaluative tone
- Every question must end with a question mark
- Exactly 8 strings in the array. No extra text outside the JSON."""

    import groq as groq_sdk
    try:
        client = groq_sdk.AsyncGroq(api_key=GROQ_API_KEY)
        resp = await client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=1000,
            temperature=0.4,
            response_format={"type": "json_object"},
        )
        raw  = resp.choices[0].message.content.strip()
        data = json.loads(raw)
        qs   = [str(q).strip() for q in data.get("questions", []) if str(q).strip()]
        if len(qs) >= 6:
            all_qs = fixed + qs[:8]
            logger.info(f"[QGEN] {len(all_qs)} questions ready for domain='{domain}'")
            return all_qs
        logger.warning(f"[QGEN] Only {len(qs)} questions generated — using fallback.")
    except Exception as exc:
        logger.error(f"[QGEN] Failed: {exc} — using fallback.")

    return fixed + list(_FALLBACK.get(domain, _FALLBACK_DEFAULT))


# ══════════════════════════════════════════════════════════════════════════════
# PRISM SCORE CALCULATION
# ══════════════════════════════════════════════════════════════════════════════

def calculate_prism_score(
    interview_score_100: float,
    resume_score: float = RESUME_SCORE_CONSTANT,
) -> dict:
    interview_score_100 = round(max(0.0, min(100.0, interview_score_100)), 2)
    prism_score = round(
        interview_score_100 * INTERVIEW_WEIGHT + resume_score * RESUME_WEIGHT, 2
    )
    if prism_score >= 80:
        verdict = "Excellent"
    elif prism_score >= 65:
        verdict = "Good"
    elif prism_score >= 50:
        verdict = "Average"
    else:
        verdict = "Needs Improvement"

    return {
        "interview_score_100": interview_score_100,
        "resume_score":        resume_score,
        "interview_weight":    INTERVIEW_WEIGHT,
        "resume_weight":       RESUME_WEIGHT,
        "prism_score":         prism_score,
        "verdict":             verdict,
    }


# ══════════════════════════════════════════════════════════════════════════════
# POSTGRESQL
# ══════════════════════════════════════════════════════════════════════════════

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS assessments (
    id                     SERIAL        PRIMARY KEY,
    assessment_id          TEXT          NOT NULL UNIQUE,
    roll_number            TEXT          NOT NULL,
    domain                 TEXT          NOT NULL,
    sub_role               TEXT          NOT NULL,
    started_at             TIMESTAMPTZ,
    ended_at               TIMESTAMPTZ,
    status                 TEXT          NOT NULL DEFAULT 'in_progress',
    duration_s             INTEGER       NOT NULL,
    total_questions        INTEGER       NOT NULL,
    total_answers          INTEGER,
    pillar_concept         NUMERIC(4,2),
    pillar_technical       NUMERIC(4,2),
    pillar_problem_solving NUMERIC(4,2),
    pillar_logical         NUMERIC(4,2),
    pillar_communication   NUMERIC(4,2),
    interview_score        NUMERIC(5,2),
    resume_score           NUMERIC(5,2),
    prism_score            NUMERIC(5,2),
    verdict                TEXT,
    report_json_path       TEXT,
    created_at             TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assessment_answers (
    id               SERIAL        PRIMARY KEY,
    assessment_id    TEXT          NOT NULL REFERENCES assessments(assessment_id),
    question_num     INTEGER       NOT NULL,
    section          TEXT          NOT NULL DEFAULT 'domain_core',
    question         TEXT          NOT NULL,
    asr_text         TEXT          NOT NULL,
    word_count       INTEGER       NOT NULL,
    feedback         TEXT,
    answered_at      TIMESTAMPTZ   NOT NULL
);

CREATE TABLE IF NOT EXISTS assessment_events (
    id               SERIAL        PRIMARY KEY,
    assessment_id    TEXT          NOT NULL REFERENCES assessments(assessment_id),
    phase            TEXT          NOT NULL,
    detail           TEXT,
    occurred_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
"""


async def make_pool() -> asyncpg.Pool:
    pool = await asyncpg.create_pool(
        POSTGRES_DSN, min_size=1, max_size=8, command_timeout=10
    )
    async with pool.acquire() as conn:
        await conn.execute(_SCHEMA_SQL)
        await conn.execute(
            "ALTER TABLE assessment_answers "
            "ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT 'domain_core'"
        )
        for col, typ in [
            ("pillar_concept",         "NUMERIC(4,2)"),
            ("pillar_technical",       "NUMERIC(4,2)"),
            ("pillar_problem_solving", "NUMERIC(4,2)"),
            ("pillar_logical",         "NUMERIC(4,2)"),
            ("pillar_communication",   "NUMERIC(4,2)"),
        ]:
            try:
                await conn.execute(f"ALTER TABLE assessments ADD COLUMN {col} {typ}")
            except Exception:
                pass
    logger.info(f"[DB] Pool ready → {POSTGRES_DSN}")
    return pool


async def _safe_exec(
    pool: asyncpg.Pool, sql: str, *args,
    assessment_id: str = "unknown", context: str = ""
) -> None:
    try:
        async with pool.acquire() as conn:
            await conn.execute(sql, *args)
    except Exception as exc:
        logger.error(f"[DB-ERROR] {context}: {exc}")


# ══════════════════════════════════════════════════════════════════════════════
# HELPERS
# ══════════════════════════════════════════════════════════════════════════════

def _now_dt() -> datetime:
    return datetime.now(timezone.utc)

def _now() -> str:
    return _now_dt().isoformat()

def _audio_path(assessment_id: str, q_index: int) -> Path:
    ts   = datetime.now().strftime("%Y%m%d_%H%M%S")
    dir_ = AUDIO_DIR / assessment_id
    dir_.mkdir(parents=True, exist_ok=True)
    return dir_ / f"q{q_index + 1}_{ts}.wav"

def _section_label(q_num: int) -> str:
    """Map 1-based question number to its section label."""
    if q_num <= 2:  return "general_foundation"
    if q_num <= 7:  return "domain_core"
    if q_num <= 9:  return "applied_thinking"
    return "analytical_thinking"

def _silence_threshold(q_num: int) -> float:
    """Return the silence-advance threshold (seconds) for this question."""
    return SILENCE_ADVANCE_BY_SECTION.get(
        _section_label(q_num), SILENCE_ADVANCE_DEFAULT_S
    )


# ══════════════════════════════════════════════════════════════════════════════
# AUDIO RECORDER  (best-effort)
# ══════════════════════════════════════════════════════════════════════════════

class AnswerAudioRecorder:
    def __init__(self, room: rtc.Room, path: Path) -> None:
        self._room  = room
        self._path  = path
        self._frames: list[bytes] = []
        self._task: Optional[asyncio.Task] = None
        self._stop_event = asyncio.Event()

    async def start(self) -> None:
        self._task = asyncio.create_task(self._capture())

    async def stop(self) -> str:
        self._stop_event.set()
        if self._task:
            try:
                await asyncio.wait_for(self._task, timeout=3.0)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                pass
        if self._frames:
            self._write_wav()
            return str(self._path)
        return ""

    async def _capture(self) -> None:
        try:
            audio_stream: Optional[rtc.AudioStream] = None
            for part in self._room.remote_participants.values():
                for pub in part.track_publications.values():
                    if pub.kind == rtc.TrackKind.KIND_AUDIO and pub.track:
                        audio_stream = rtc.AudioStream(pub.track)
                        break
                if audio_stream:
                    break
            if not audio_stream:
                return
            async for event in audio_stream:
                if self._stop_event.is_set():
                    break
                if isinstance(event, rtc.AudioFrameEvent):
                    self._frames.append(bytes(event.frame.data))
        except Exception as exc:
            logger.error(f"[AUDIO] Capture error: {exc}")

    def _write_wav(self) -> None:
        try:
            with wave.open(str(self._path), "wb") as wf:
                wf.setnchannels(AUDIO_CHANNELS)
                wf.setsampwidth(2)
                wf.setframerate(AUDIO_SAMPLE_RATE)
                wf.writeframes(b"".join(self._frames))
            logger.info(f"[AUDIO] Saved {self._path.name}")
        except Exception as exc:
            logger.error(f"[AUDIO] WAV write failed: {exc}")


# ══════════════════════════════════════════════════════════════════════════════
# SESSION STATE
# ══════════════════════════════════════════════════════════════════════════════

@dataclass
class AnswerRecord:
    assessment_id: str
    question_num:  int
    question:      str
    asr_text:      str
    word_count:    int
    audio_path:    str
    timestamp:     str


@dataclass
class PrimEXState:
    roll_number:    str
    domain:         str
    sub_role:       str
    resume_text:    str
    assessment_id:  str                 = field(default_factory=lambda: str(uuid.uuid4()))
    questions:      list[str]           = field(default_factory=list)
    question_index: int                 = 0
    answers:        list[AnswerRecord]  = field(default_factory=list)
    answer_buffer:  list[str]           = field(default_factory=list)
    started_at:     float               = field(default_factory=time.monotonic)
    started_at_utc: Optional[datetime]  = None
    ended_at_utc:   Optional[datetime]  = None
    ended:          bool                = False
    session_closed: bool                = False          # ← FIX: was missing in v1

    # ── Timing guards ────────────────────────────────────────────────────────
    # agent_speaking: True while TTS is actively playing.
    # The silence watcher MUST NOT fire while this is True.
    agent_speaking:     bool  = False
    # tts_end_at: monotonic time when TTS fully finished + drain buffer.
    # Timer resets happen here, not when say() returns.
    tts_end_at:         float = 0.0
    last_speech_at:     float = field(default_factory=time.monotonic)
    question_asked_at:  float = field(default_factory=time.monotonic)
    reprompt_given:     bool  = False   # track if we already reprompted this Q

    pool: object = None  # asyncpg Pool


# ══════════════════════════════════════════════════════════════════════════════
# DB WRITE HELPERS
# ══════════════════════════════════════════════════════════════════════════════

async def db_create_assessment(s: PrimEXState) -> None:
    await _safe_exec(
        s.pool,
        """INSERT INTO assessments
               (assessment_id, roll_number, domain, sub_role,
                started_at, status, duration_s, total_questions)
           VALUES ($1,$2,$3,$4,$5,'in_progress',$6,$7)""",
        s.assessment_id, s.roll_number, s.domain, s.sub_role,
        s.started_at_utc, ASSESSMENT_DURATION_S, len(s.questions),
        assessment_id=s.assessment_id, context="assessment_insert",
    )
    logger.info(f"[DB] Assessment row created | id={s.assessment_id}")


async def db_save_answer(s: PrimEXState, r: AnswerRecord) -> None:
    await _safe_exec(
        s.pool,
        """INSERT INTO assessment_answers
               (assessment_id, question_num, section, question,
                asr_text, word_count, answered_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7)""",
        r.assessment_id, r.question_num, _section_label(r.question_num),
        r.question, r.asr_text, r.word_count, _now_dt(),
        assessment_id=r.assessment_id,
        context=f"answer_insert_q{r.question_num}",
    )


async def db_log_event(s: PrimEXState, phase: str, detail: str = "") -> None:
    await _safe_exec(
        s.pool,
        "INSERT INTO assessment_events (assessment_id, phase, detail) VALUES ($1,$2,$3)",
        s.assessment_id, phase, detail,
        assessment_id=s.assessment_id, context=f"event_{phase}",
    )


async def db_finalize(s: PrimEXState, pillars: dict, scores: dict, json_path: str) -> None:
    await _safe_exec(
        s.pool,
        """UPDATE assessments
           SET ended_at=$1, status='completed', total_answers=$2,
               pillar_concept=$3, pillar_technical=$4, pillar_problem_solving=$5,
               pillar_logical=$6, pillar_communication=$7,
               interview_score=$8, resume_score=$9, prism_score=$10,
               verdict=$11, report_json_path=$12
           WHERE assessment_id=$13""",
        _now_dt(), len(s.answers),
        pillars["concept_accuracy"], pillars["technical_depth"],
        pillars["problem_solving"],  pillars["logical_structure"],
        pillars["communication_clarity"],
        scores["interview_score_100"], scores["resume_score"],
        scores["prism_score"], scores["verdict"], json_path,
        s.assessment_id,
        assessment_id=s.assessment_id, context="assessment_finalize",
    )
    logger.info(
        f"[DB] Finalized | PRISM={scores['prism_score']} | verdict={scores['verdict']} | "
        f"pillars: concept={pillars['concept_accuracy']} tech={pillars['technical_depth']} "
        f"ps={pillars['problem_solving']} logic={pillars['logical_structure']} "
        f"comm={pillars['communication_clarity']}"
    )


# ══════════════════════════════════════════════════════════════════════════════
# SCORING  — 5-pillar holistic evaluation
# ══════════════════════════════════════════════════════════════════════════════

async def _run_scoring(state: PrimEXState) -> tuple[dict, list[dict]]:
    """
    Evaluate the full transcript across 5 PRISM pillars (total 100 points):
      1. Concept Accuracy           (0–25)
      2. Technical Depth            (0–25)
      3. Problem Solving & Application (0–20)
      4. Logical Structure          (0–15)
      5. Communication Clarity      (0–15)
    """
    _empty = {
        "concept_accuracy": 0, "technical_depth": 0,
        "problem_solving": 0,  "logical_structure": 0,
        "communication_clarity": 0, "interview_score": 0,
    }
    if not state.answers:
        return _empty, []

    logger.info(f"[SCORE] Starting 5-pillar scoring | {len(state.answers)} answers")

    qa_block = "\n\n".join(
        f"Q{i+1} [{_section_label(r.question_num)}]: {r.question}\n"
        f"A{i+1}: {r.asr_text}"
        for i, r in enumerate(state.answers)
    )

    prompt = f"""You are the PRISM Interview Evaluation Engine.
Objectively evaluate this {state.domain} assessment transcript and return a single JSON object.

Return format (json):
{{"concept_accuracy": <int 0-25>, "technical_depth": <int 0-25>, "problem_solving": <int 0-20>, "logical_structure": <int 0-15>, "communication_clarity": <int 0-15>, "per_answer": [{{"question_num": 1, "observation": "<12 words max>"}}, ...]}}

TRANSCRIPT:
{qa_block}

Scoring rubric:
1. Concept Accuracy (0-25): correctness and precision of domain concepts explained
2. Technical Depth (0-25): specificity and depth of {state.domain} technical knowledge shown
3. Problem Solving & Application (0-20): application of concepts to real scenarios and problems
4. Logical Structure (0-15): coherence, organisation, and reasoning flow across answers
5. Communication Clarity (0-15): how clearly and concisely ideas were expressed

Important: ASR transcripts may contain speech-to-text errors — interpret charitably and score based on demonstrated knowledge, not perfect wording.
Include a neutral 1-line observation (max 12 words) per answer in per_answer.
Do NOT include suggestions, feedback, or improvement tips."""

    import groq as groq_sdk
    try:
        client = groq_sdk.AsyncGroq(api_key=GROQ_API_KEY)
        resp   = await client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=900,
            temperature=0,
            response_format={"type": "json_object"},
        )
        data = json.loads(resp.choices[0].message.content.strip())
        pillars = {
            "concept_accuracy":      max(0, min(25, int(data.get("concept_accuracy", 0)))),
            "technical_depth":       max(0, min(25, int(data.get("technical_depth", 0)))),
            "problem_solving":       max(0, min(20, int(data.get("problem_solving", 0)))),
            "logical_structure":     max(0, min(15, int(data.get("logical_structure", 0)))),
            "communication_clarity": max(0, min(15, int(data.get("communication_clarity", 0)))),
        }
        pillars["interview_score"] = sum(v for k, v in pillars.items() if k != "interview_score")
        obs_map = {p["question_num"]: p.get("observation", "") for p in data.get("per_answer", [])}
        breakdown = [
            {
                "question_num": r.question_num,
                "section":      _section_label(r.question_num),
                "question":     r.question,
                "answer":       r.asr_text,
                "word_count":   r.word_count,
                "observation":  obs_map.get(r.question_num, ""),
            }
            for r in state.answers
        ]
        logger.info(
            f"[SCORE] concept={pillars['concept_accuracy']} tech={pillars['technical_depth']} "
            f"ps={pillars['problem_solving']} logic={pillars['logical_structure']} "
            f"comm={pillars['communication_clarity']} TOTAL={pillars['interview_score']}/100"
        )
        return pillars, breakdown

    except Exception as exc:
        logger.error(f"[SCORE] Failed: {exc} — returning zero scores.")
        breakdown = [
            {
                "question_num": r.question_num,
                "section":      _section_label(r.question_num),
                "question":     r.question,
                "answer":       r.asr_text,
                "word_count":   r.word_count,
                "observation":  "Scoring unavailable",
            }
            for r in state.answers
        ]
        return _empty, breakdown


# ══════════════════════════════════════════════════════════════════════════════
# FULL EVALUATION  (rich JSON for browser result card)
# ══════════════════════════════════════════════════════════════════════════════

async def generate_full_evaluation(
    state: PrimEXState,
    scored: list[dict],
    prism_scores: dict,
) -> dict:
    """Generate the rich evaluation JSON published to the browser via DataChannel."""
    if not GROQ_API_KEY or not state.answers:
        return {}

    qa_block      = "\n\n".join(
        f"Q{i+1}: {r.question}\nA{i+1}: {r.asr_text}"
        for i, r in enumerate(state.answers)
    )
    num_q         = len(state.questions)
    num_a         = len(state.answers)
    coverage_pct  = f"{int(num_a / max(1, num_q) * 100)}%"

    prompt = f"""You are PRISM, an AI academic assessor. Evaluate the assessment below and return a single valid JSON object.

ASSESSMENT DETAILS:
- Domain: {state.domain}
- Sub-role: {state.sub_role}
- Roll Number: {state.roll_number}
- Assessment ID: {state.assessment_id}
- Questions: {num_q} | Answered: {num_a} | Coverage: {coverage_pct}
- Duration: {ASSESSMENT_DURATION_S // 60} minutes | Timestamp: {_now()}

PRISM SCORE BREAKDOWN:
- Interview Score: {prism_scores['interview_score_100']} / 100
- Resume Score: {prism_scores['resume_score']} / 100 (constant placeholder)
- PRISM Score: {prism_scores['prism_score']} / 100

PILLAR BREAKDOWN:
- Concept Accuracy: {prism_scores.get('pillars', {}).get('concept_accuracy', 0)} / 25
- Technical Depth: {prism_scores.get('pillars', {}).get('technical_depth', 0)} / 25
- Problem Solving: {prism_scores.get('pillars', {}).get('problem_solving', 0)} / 20
- Logical Structure: {prism_scores.get('pillars', {}).get('logical_structure', 0)} / 15
- Communication Clarity: {prism_scores.get('pillars', {}).get('communication_clarity', 0)} / 15

FULL TRANSCRIPT:
{qa_block}

Return a JSON object with exactly these keys:

"assessment_metadata": {{assessment_id, domain, sub_role, roll_number, total_questions (int), answered_questions (int), coverage_percentage, timestamp}}

"prism_score_breakdown": {{interview_score, resume_score, prism_score, interview_weight, resume_weight, verdict, pillars: {{concept_accuracy, technical_depth, problem_solving, logical_structure, communication_clarity}}}}

"domain_skill_assessment": object with 4 domain-relevant skill keys (snake_case), each having: score (1-10), notes (one sentence from transcript)

"overall_performance": {{confidence_level (Low/Medium/High), communication_quality (Low/Medium/High), technical_depth (Low/Medium/High), domain_readiness (Not Ready / Beginner / Developing / Proficient / Expert)}}

"strengths": array of exactly 3 specific strength strings observed from the transcript

"areas_for_improvement": array of exactly 3 specific gap strings observed from the transcript

"learning_roadmap": {{immediate (array of 2 strings), short_term (array of 2 strings), resources (array of 2 strings relevant to {state.domain})}}

"answer_breakdown": array where each item has: question_num, question, answer_summary (15 words max), score (1-5), depth (Shallow/Moderate/Deep), feedback (one sentence)

"final_summary": {{paragraph (2-3 sentences on overall performance), next_step (one actionable recommendation)}}

RULES: Base all observations on the transcript. Be charitable about ASR errors. Return ONLY the JSON — no markdown fences, no preamble."""

    import groq as groq_sdk
    try:
        client = groq_sdk.AsyncGroq(api_key=GROQ_API_KEY)
        resp   = await client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=3000,
            temperature=0,
            response_format={"type": "json_object"},
        )
        data = json.loads(resp.choices[0].message.content.strip())
        logger.info(f"[EVAL] Generated | PRISM={prism_scores['prism_score']} | coverage={coverage_pct}")
        return data
    except Exception as exc:
        logger.error(f"[EVAL] Failed: {exc}")
        return {}


# ══════════════════════════════════════════════════════════════════════════════
# REPORT SAVE
# ══════════════════════════════════════════════════════════════════════════════

def _save_report(state: PrimEXState, scored: list[dict], prism_scores: dict) -> str:
    ts      = datetime.now().strftime("%Y%m%d_%H%M%S")
    iid     = state.assessment_id[:8]
    out_dir = OUTPUT_DIR / state.assessment_id
    out_dir.mkdir(parents=True, exist_ok=True)

    report = {
        "assessment_id":         state.assessment_id,
        "roll_number":           state.roll_number,
        "domain":                state.domain,
        "sub_role":              state.sub_role,
        "started_at":            state.started_at_utc.isoformat() if state.started_at_utc else None,
        "ended_at":              state.ended_at_utc.isoformat()   if state.ended_at_utc   else None,
        "duration_s":            ASSESSMENT_DURATION_S,
        "total_answers":         len(scored),
        "prism_score_breakdown": prism_scores,
        "answers":               scored,
    }
    json_path = str(out_dir / f"primex_report_{iid}_{ts}.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    logger.info(f"[REPORT] Saved → {json_path}")
    return json_path


# ══════════════════════════════════════════════════════════════════════════════
# AGENT
# ══════════════════════════════════════════════════════════════════════════════

class PrimEXAgent(Agent):
    """
    PRISM Interview Agent — conducts a structured 10-question voice assessment.

    Core design decisions:
      • agent_speaking flag: blocks silence watcher while TTS is playing so that
        the agent's own voice cannot prematurely advance to the next question.
      • Timers reset only after TTS + TTS_DRAIN_BUFFER_S, not on say() return,
        ensuring the student's silence is measured from when they actually heard
        the question — not from when the TTS call was awaited.
      • Per-section silence thresholds give analytical questions extra response time.
      • One soft reprompt per question if the student appears silent after 30 s.
      • Section transition announcements are spoken once before the first question
        of each new section, giving the student context without verbose preambles.
    """

    def __init__(self, state: PrimEXState, room: rtc.Room) -> None:
        self._state    = state
        self._room     = room
        self._lock     = asyncio.Lock()
        self._recorder: Optional[AnswerAudioRecorder] = None

        super().__init__(
            instructions=(
                f"You are {AGENT_VOICE_NAME}, the PRISM Interview Evaluation Engine. "
                "Conduct a structured, professional voice interview. "
                "Ask each question exactly as written — word for word. "
                "Keep every spoken utterance to one or two short sentences. "
                "Never give feedback, hints, compliments, or commentary on answers. "
                "Maintain a calm, neutral, evaluative tone throughout. "
                "After asking a question, remain completely silent and wait for the student."
            ),
            # allow_interruptions=False: Priya always finishes speaking before
            # the student can respond. This prevents overlap where both speak
            # simultaneously, which is the most jarring UX issue.
            allow_interruptions=False,
        )

    # ─────────────────────────────────────────────────────────────────────────
    # INTERNAL: guarded say() that sets agent_speaking around TTS
    # ─────────────────────────────────────────────────────────────────────────
    async def _say(
        self,
        text: str,
        *,
        allow_interruptions: bool = False,
        reset_timers: bool = False,
    ) -> None:
        """
        Guarded TTS wrapper.
        - Sets agent_speaking=True around every say() call so the silence
          watcher ignores this period entirely.
        - reset_timers=True: resets last_speech_at and question_asked_at AFTER
          TTS completes (used only for actual questions, not for acks or bridges).
        """
        state = self._state
        state.agent_speaking = True
        t0 = time.monotonic()
        try:
            # session.say() is fully awaitable — blocks until the avatar confirms
            # PlaybackFinished. No extra sleep needed here.
            await self.session.say(text, allow_interruptions=allow_interruptions)
            t1 = time.monotonic()
            logger.debug(f"[TTS] Say completed in {t1-t0:.2f}s")
        finally:
            state.agent_speaking = False
            state.tts_end_at     = time.monotonic()
            if reset_timers:
                _t = time.monotonic()
                state.last_speech_at    = _t
                state.question_asked_at = _t
                state.reprompt_given    = False

    # ── Block LLM auto-replies ─────────────────────────────────────────────
    # PrimEXAgent manages ALL speech via explicit _say() calls.
    # Without this override the AgentSession would route every user turn through
    # Groq LLM → token stream → Deepgram TTS chunks → lip-sync, producing
    # 50-300 ms micro-silences between token batches that cause stutter.
    def llm_node(self, chat_ctx, tools, model_settings):
        async def _empty():
            if False: yield ""
        return _empty()


    async def on_enter(self) -> None:
        state = self._state
        state.started_at     = time.monotonic()
        state.started_at_utc = _now_dt()           # ← FIX: store datetime, not str
        state.last_speech_at = time.monotonic()

        state.pool = await make_pool()
        await db_create_assessment(state)
        await db_log_event(state, "started", f"domain={state.domain}")

        if not state.questions:
            state.questions = await generate_questions(state.domain, state.resume_text)

        asyncio.create_task(self._timer())
        asyncio.create_task(self._silence_watcher())
        await self._start_recording()

        # ── Warm, informative opening greeting ───────────────────────────
        await self._say(
            f"Hello, and welcome to your PRISM assessment. "
            f"I'm Priya, your AI interviewer for {state.domain}. "
            "Today we'll go through ten questions across four sections: "
            "general background, domain knowledge, applied thinking, and analytical reasoning. "
            "Please speak naturally and take your time with each answer. "
            "You can also say 'next question' whenever you're ready to move on. "
            "Let's get started."
        )
        await asyncio.sleep(1.0)

        # ── Section 1 brief ───────────────────────────────────────────────
        await self._say(
            "Section one is about your background. "
            "I'd like to understand where you're coming from before we get into the technical questions."
        )
        await asyncio.sleep(0.8)

        # ── Q1 ─────────────────────────────────────────────────────────────
        q = state.questions[0]
        await self._say(q, reset_timers=True)   # timers start AFTER Q1 TTS finishes
        await self._send_question_event(1, q)
        state.question_index = 0
        logger.info(f"[Q1][general_foundation] Asked | id={state.assessment_id}")

    # ─────────────────────────────────────────────────────────────────────────
    # USER TURN — accumulate into buffer only, never flush here
    # ─────────────────────────────────────────────────────────────────────────
    async def on_user_turn_completed(
        self,
        turn_ctx: agents.llm.ChatContext,
        new_message: agents.llm.ChatMessage,
    ) -> None:
        if self._state.ended or self._state.agent_speaking:
            return

        content = new_message.content
        if isinstance(content, list):
            text = " ".join(
                part if isinstance(part, str) else getattr(part, "text", "")
                for part in content
            ).strip()
        else:
            text = str(content).strip()

        if not text:
            return

        state = self._state
        state.last_speech_at = time.monotonic()
        state.answer_buffer.append(text)

        buffered_words = sum(len(s.split()) for s in state.answer_buffer)
        logger.info(
            f"[BUFFER] Q{state.question_index+1} | +{len(text.split())}w "
            f"| total={buffered_words}w | '{text[:80]}'"
        )

        # ── Keyword detection: student signals they're done ────────────────
        # Check last 6 words of this turn for done-signal keywords.
        tail = " ".join(text.lower().split()[-6:])
        if any(kw in tail for kw in _DONE_KEYWORDS):
            held_for = time.monotonic() - state.question_asked_at
            if held_for >= 8.0:  # at least 8s after question to avoid echo false triggers
                logger.info(
                    f"[DONE-SIGNAL] Q{state.question_index+1} — student said done keyword: '{tail}'"
                )
                async with self._lock:
                    if not state.ended and not state.agent_speaking:
                        await self._flush_and_advance()

    # ─────────────────────────────────────────────────────────────────────────
    # SILENCE WATCHER  — sole mechanism for advancing questions
    # ─────────────────────────────────────────────────────────────────────────
    async def _silence_watcher(self) -> None:
        """
        Fires every 2 s. Advances to the next question when ALL conditions met:
          • Agent is NOT currently speaking (guard against TTS echo)
          • Minimum hold period has elapsed since TTS finished
          • Student has been silent for the section-appropriate threshold

        Special case — reprompt:
          If hold > 30 s AND student has spoken < MIN_REPROMPT_WORDS AND
          no reprompt given yet → gently prompt once without advancing.
        """
        while not self._state.ended:
            await asyncio.sleep(2.0)
            state = self._state
            if state.ended or state.agent_speaking:
                continue

            now           = time.monotonic()
            silent_for    = now - state.last_speech_at
            held_for      = now - state.question_asked_at
            buffer_words  = sum(len(s.split()) for s in state.answer_buffer)
            silence_thresh = _silence_threshold(state.question_index + 1)

            # ── Reprompt: student seems stuck (>30 s hold, very few words) ──
            if (
                not state.reprompt_given
                and held_for > 30.0
                and buffer_words < MIN_REPROMPT_WORDS
                and silent_for > 12.0
            ):
                state.reprompt_given = True
                logger.info(
                    f"[REPROMPT] Q{state.question_index+1} | "
                    f"{held_for:.0f}s hold | {buffer_words}w | reprompting"
                )
                asyncio.create_task(
                    self._say("Please take your time and share your thoughts whenever you're ready.")
                )
                continue

            # ── Advance: hold period passed + silence threshold reached ─────
            if held_for >= MIN_QUESTION_HOLD_S and silent_for >= silence_thresh:
                async with self._lock:
                    if not state.ended and not state.agent_speaking:
                        logger.info(
                            f"[SILENCE] {silent_for:.1f}s silent | hold={held_for:.1f}s | "
                            f"thresh={silence_thresh}s | Q{state.question_index+1} | "
                            f"{buffer_words}w buffered → advancing"
                        )
                        await self._flush_and_advance()

    # ─────────────────────────────────────────────────────────────────────────
    # FLUSH BUFFER → SAVE ANSWER → ADVANCE
    # ─────────────────────────────────────────────────────────────────────────
    async def _flush_and_advance(self) -> None:
        state    = self._state
        combined = re.sub(r"\s+", " ", " ".join(state.answer_buffer).strip())
        words    = combined.split()
        state.answer_buffer = []

        audio_path = await self._stop_recording()

        if len(words) >= MIN_COMMIT_WORDS:
            q_num  = state.question_index + 1
            record = AnswerRecord(
                assessment_id = state.assessment_id,
                question_num  = q_num,
                question      = state.questions[state.question_index],
                asr_text      = combined,
                word_count    = len(words),
                audio_path    = audio_path,
                timestamp     = _now(),
            )
            state.answers.append(record)
            await db_save_answer(state, record)
            logger.info(f"[ANSWER] Q{q_num} saved | {len(words)}w | '{combined[:80]}'")
        else:
            logger.warning(
                f"[SKIP] Q{state.question_index+1} — only {len(words)}w "
                f"(< {MIN_COMMIT_WORDS}) — advancing without saving"
            )

        await self._advance_question()

    # ─────────────────────────────────────────────────────────────────────────
    # ADVANCE TO NEXT QUESTION
    # ─────────────────────────────────────────────────────────────────────────
    async def _advance_question(self) -> None:
        state    = self._state
        next_idx = state.question_index + 1

        if next_idx >= len(state.questions) or state.ended:
            logger.info("[FLOW] All questions answered — finalizing.")
            await db_log_event(state, "all_questions_done")
            state.ended        = True
            state.ended_at_utc = _now_dt()

            # Warm, professional closing
            await asyncio.sleep(1.2)  # natural pause after last answer
            await self._say(
                f"{random.choice(_ACKNOWLEDGMENTS)} "
                "That brings us to the end of the assessment. "
                "You've answered all ten questions, and I really appreciate your time and effort today. "
                "Your responses are being evaluated now. "
                "Your PRISM score and a full breakdown will appear on screen in just a moment. "
                "Thank you, and all the best."
            )
            asyncio.create_task(self._finalize())
            return

        state.question_index = next_idx
        state.answer_buffer  = []

        await self._start_recording()

        q       = state.questions[next_idx]
        q_num   = next_idx + 1           # 1-based
        section = _section_label(q_num)
        await db_log_event(state, "question_asked", f"Q{q_num} [{section}]")

        # ── Silence guard: wait until student truly stopped speaking ──────
        # The silence watcher fires after SILENCE_ADVANCE_S of silence, but
        # between then and now (asyncio scheduling + DB call + sleep) the
        # student may have started speaking again. Don't speak over them.
        for _ in range(20):  # up to 40 s guard
            if time.monotonic() - state.last_speech_at >= 2.5:
                break
            logger.info(
                f"[GUARD] Student spoke recently — waiting before acknowledging Q{q_num}"
            )
            await asyncio.sleep(2.0)

        # ── Natural pause before Priya speaks ────────────────────────────
        await asyncio.sleep(random.uniform(0.8, 1.4))

        # ── Acknowledgment bridge ─────────────────────────────────────────
        ack = random.choice(_ACKNOWLEDGMENTS)
        await self._say(ack)          # no reset_timers — ack is not the question
        await asyncio.sleep(0.4)

        # ── Section transition (spoken once per new section) ─────────────
        prev_section = _section_label(next_idx)  # 1-based previous index
        if section != prev_section and section in _SECTION_TRANSITIONS:
            transition_text = _SECTION_TRANSITIONS[section].format(domain=state.domain)
            await self._say(transition_text)  # no reset_timers
            await asyncio.sleep(0.8)

        # ── Ask the question (conversationally framed) ────────────────────
        # No "Question X." prefix — real interviewers don't announce numbers.
        # Scenario questions get a context-setter intro.
        # reset_timers=True: student timers only start AFTER question is heard.
        if section in ("applied_thinking", "analytical_thinking"):
            intro = random.choice(_SCENARIO_INTRO)
            await self._say(f"{intro} {q}", reset_timers=True)
        else:
            await self._say(q, reset_timers=True)

        await self._send_question_event(q_num, q)
        logger.info(f"[Q{q_num}][{section}] Asked | id={state.assessment_id}")

    # ─────────────────────────────────────────────────────────────────────────
    # 15-MINUTE HARD TIMER
    # ─────────────────────────────────────────────────────────────────────────
    async def _timer(self) -> None:
        await asyncio.sleep(ASSESSMENT_DURATION_S)
        state = self._state
        if state.ended:
            return

        logger.info("[TIMER] 15-minute limit reached — ending assessment.")
        await db_log_event(state, "timer_fired", "15-minute limit reached")

        async with self._lock:
            if state.ended:
                return
            state.ended        = True
            state.ended_at_utc = _now_dt()

            # Flush any partial buffer before finalizing
            if state.answer_buffer:
                combined   = re.sub(r"\s+", " ", " ".join(state.answer_buffer).strip())
                words      = combined.split()
                audio_path = await self._stop_recording()
                state.answer_buffer = []
                if len(words) >= MIN_COMMIT_WORDS:
                    record = AnswerRecord(
                        assessment_id = state.assessment_id,
                        question_num  = state.question_index + 1,
                        question      = state.questions[state.question_index],
                        asr_text      = combined,
                        word_count    = len(words),
                        audio_path    = audio_path,
                        timestamp     = _now(),
                    )
                    state.answers.append(record)
                    await db_save_answer(state, record)
            else:
                await self._stop_recording()

        logger.info(f"[TIMER] Collected {len(state.answers)} answers.")
        await asyncio.sleep(1.0)  # brief pause before speaking
        await self._say(
            "We've reached the fifteen-minute mark, so we'll stop here. "
            "Thank you for the time and effort you put in today. "
            "Your PRISM score and full breakdown will appear on screen shortly. "
            "All the best."
        )
        asyncio.create_task(self._finalize())

    # ─────────────────────────────────────────────────────────────────────────
    # FINALIZE
    # ─────────────────────────────────────────────────────────────────────────
    async def _finalize(self) -> None:
        state = self._state
        if not state.ended_at_utc:
            state.ended_at_utc = _now_dt()

        try:
            # 1. 5-pillar holistic scoring
            pillars, breakdown = await _run_scoring(state)

            # 2. Compute PRISM Score
            prism_scores = calculate_prism_score(
                pillars["interview_score"], RESUME_SCORE_CONSTANT
            )

            # 3. Save report JSON
            json_path = _save_report(state, breakdown, prism_scores)

            # 4. Persist to DB
            await db_finalize(state, pillars, prism_scores, json_path)
            await db_log_event(
                state, "completed",
                f"prism={prism_scores['prism_score']} verdict={prism_scores['verdict']}"
            )

            # 5. Inject pillars into prism_scores for evaluation prompt
            prism_scores["pillars"] = {
                "concept_accuracy":      pillars["concept_accuracy"],
                "technical_depth":       pillars["technical_depth"],
                "problem_solving":       pillars["problem_solving"],
                "logical_structure":     pillars["logical_structure"],
                "communication_clarity": pillars["communication_clarity"],
            }

            # 6. Generate rich evaluation for browser (runs in background)
            evaluation = await generate_full_evaluation(state, breakdown, prism_scores)

            # 7. Broadcast to browser via DataChannel
            payload_data = {
                "type": "primex_result",
                "data": evaluation if evaluation else {
                    "prism_score_breakdown": prism_scores,
                    "answer_breakdown":      breakdown,
                },
            }

            try:
                payload = json.dumps(payload_data, ensure_ascii=False).encode("utf-8")
                await self._room.local_participant.publish_data(payload, reliable=True)
                logger.info("[EVAL] Result sent to browser via DataChannel")
            except Exception as exc:
                logger.warning(f"[EVAL] DataChannel send failed: {exc}")

        except Exception as exc:
            logger.error(f"[FINALIZE] Error: {exc}")

        # Drain goodbye TTS before disconnecting
        await asyncio.sleep(TTS_GOODBYE_DRAIN_S)

        if state.session_closed:    # ← FIX: attribute now exists in PrimEXState
            return
        state.session_closed = True
        try:
            await self.session.aclose()
        except Exception as exc:
            logger.warning(f"[SHUTDOWN] aclose: {exc}")
        try:
            await self._room.disconnect()
        except Exception as exc:
            logger.warning(f"[SHUTDOWN] disconnect: {exc}")
        logger.info("[DONE] Assessment complete and session closed.")

    # ─────────────────────────────────────────────────────────────────────────
    # DATACHANNEL HELPERS
    # ─────────────────────────────────────────────────────────────────────────
    async def _send_question_event(self, q_num: int, q_text: str) -> None:
        try:
            payload = json.dumps({
                "type":          "primex_question",
                "question_num":  q_num,
                "question_text": q_text,
                "total":         len(self._state.questions),
                "section":       _section_label(q_num),
            }, ensure_ascii=False).encode("utf-8")
            await self._room.local_participant.publish_data(payload, reliable=True)
        except Exception as exc:
            logger.warning(f"[UI] question_event send failed: {exc}")

    # ─────────────────────────────────────────────────────────────────────────
    # AUDIO HELPERS
    # ─────────────────────────────────────────────────────────────────────────
    async def _start_recording(self) -> None:
        path = _audio_path(self._state.assessment_id, self._state.question_index)
        self._recorder = AnswerAudioRecorder(self._room, path)
        await self._recorder.start()

    async def _stop_recording(self) -> str:
        if self._recorder is None:
            return ""
        try:
            path = await self._recorder.stop()
            self._recorder = None
            return path
        except Exception as exc:
            logger.error(f"[AUDIO] Stop failed: {exc}")
            self._recorder = None
            return ""


# ══════════════════════════════════════════════════════════════════════════════
# SERVER
# ══════════════════════════════════════════════════════════════════════════════
server = AgentServer()


@server.rtc_session(agent_name="primex-assessor")
async def session_handler(ctx: JobContext) -> None:
    meta: dict = {}
    raw_meta = getattr(ctx.job, "metadata", None) or ""
    if raw_meta:
        try:
            meta = json.loads(raw_meta)
        except Exception:
            logger.warning(f"[META] Could not parse metadata: {raw_meta[:200]}")

    state = PrimEXState(
        roll_number = meta.get("roll_number", "STUDENT").strip(),
        domain      = meta.get("domain", "Software Engineering & Development").strip(),
        sub_role    = meta.get("sub_role", "Software Engineer").strip(),
        resume_text = meta.get("resume_text", "").strip(),
    )

    logger.info(
        f"[SESSION] room={ctx.room.name} | id={state.assessment_id} | "
        f"roll={state.roll_number} | domain={state.domain} | sub_role={state.sub_role}"
    )

    # Generate questions before session starts (uses resume for difficulty calibration)
    state.questions = await generate_questions(state.domain, state.resume_text)
    logger.info(f"[QGEN] {len(state.questions)} questions ready for domain='{state.domain}'")

    session = AgentSession[PrimEXState](
    stt=deepgram.STT(
        model="nova-3",
        language="en-US",
        smart_format=True,
        interim_results=False,
    ),
    llm=groq.LLM(
        model="llama-3.1-8b-instant",
        temperature=0.1,
    ),
    tts=deepgram.TTS(
        model="aura-2-stella-en",
        encoding="linear16",    # raw PCM — cleanest audio
        sample_rate=24000,      # matches Aura 2 native rate
    ),
    # min_silence_duration=1.2 s guards against AEC bleed:
    # the agent's own voice leaks through the echo canceller and can fire
    # false VAD "user speaking" events mid-sentence. 1.2 s suppresses this
    # without adding perceptible latency to turn detection.
    vad=silero.VAD.load(
        min_silence_duration=1.2,
        min_speech_duration=0.4,
        activation_threshold=0.70,
    ),
    userdata=state,
    )

    await session.start(
        room=ctx.room,
        agent=PrimEXAgent(state, ctx.room),
    )


if __name__ == "__main__":
    agents.cli.run_app(server)