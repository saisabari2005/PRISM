"""
Simple Interview Agent — Groq question generation + PostgreSQL + LiveKit Agents 1.x
=====================================================================================

FIXES APPLIED (2026-02-25)
--------------------------
  ✅ FIX 1  — Read job_title, resume_text, candidate, interviewer from ctx.job.metadata
               (dispatched by token_server.py).  Falls back to env vars for local dev.
  ✅ FIX 2  — Generate 5 interview questions with Groq LLM from job_title + resume_text
               at session start. Fallback: generic questions when Groq fails.
  ✅ FIX 3  — ROOT CAUSE FIX: LiveKit Agents 1.x hook is on_user_TURN_COMPLETED
               (not on_user_speech_committed). Signature:
                 on_user_turn_completed(self, turn_ctx, new_message) -> None
               Each call receives the COMPLETE committed user turn.
               Answer is immediately saved and the next question is asked.
  ✅ FIX 4  — asyncpg pool created per job session, not globally.
               Avoids "Future attached to a different loop" crash.
  ✅ FIX 5  — Timer fires → say goodbye → disconnect agent from room.
               Browser UI receives ParticipantDisconnected and stops.
  ✅ FIX 6  — Scoring + full evaluation with Groq (free) instead of OpenAI.
  ✅ FIX 7  — Evaluation JSON published to browser via DataChannel before disconnect.
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import re
import time
import uuid
import wave
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import groq as groq_sdk          # BUG-8/9 FIX: top-level import, never shadowed

import asyncpg
from dotenv import load_dotenv

from livekit import agents, rtc
from livekit.agents import AgentServer, AgentSession, Agent, JobContext
from livekit.plugins import deepgram, groq as lk_groq, silero  # BUG-8 FIX: alias lk_groq
# NOTE: MultilingualModel removed — it times out on CPU-only machines.
# Turn detection is handled entirely by VAD (silero) + our SILENCE_ADVANCE_S timer.

# ══════════════════════════════════════════════════════════════════════════════
# CONFIG
# ══════════════════════════════════════════════════════════════════════════════
load_dotenv(".env")
logger = logging.getLogger("simple-interview")
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

INTERVIEW_DURATION_S = 140      # hard 10-minute wall-clock limit
TTS_DRAIN_S          = 4.0      # let goodbye TTS finish before disconnecting
SILENCE_ADVANCE_S    = 8.0      # flush answer after N seconds of silence
MIN_COMMIT_WORDS     = 4        # ignore buffers with fewer words than this
EOU_THRESHOLD        = 0.15     # unused (MultilingualModel removed)

# Env-var fallbacks (used when metadata from token_server is absent)
_DEFAULT_CANDIDATE   = os.getenv("CANDIDATE_NAME",  "Candidate")
_DEFAULT_ROLE        = os.getenv("INTERVIEW_ROLE",   "Software Engineer")
_DEFAULT_COMPANY     = os.getenv("COMPANY_NAME",     "the company")
_DEFAULT_INTERVIEWER = os.getenv("INTERVIEWER_NAME", "Lakshmi")

POSTGRES_DSN = os.getenv("POSTGRES_DSN")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")

AUDIO_DIR         = Path("audio")
OUTPUT_DIR        = Path("output")   # all JSON/MD reports land here
AUDIO_SAMPLE_RATE = 16_000
AUDIO_CHANNELS    = 1

_DONE_PHRASES = re.compile(
    r"\b(that('?s| is) (all|it)|done|finished|next( question)?|"
    r"go ahead|what('?s| is) next|anything else|skip( this)?)\b",
    re.IGNORECASE,
)

# ── Generic fallback questions (used if Groq question-gen fails) ──────────────
_FALLBACK_QUESTIONS = [
    "Can you start by telling me a bit about yourself and your technical background?",
    "What is a recent project you are proud of, and what was your specific role in it?",
    "How do you handle a situation where you strongly disagree with a technical decision your team made?",
    "What does good code quality mean to you, and how do you ensure it in practice?",
    "Where do you see yourself growing technically in the next two years?",
]


# ══════════════════════════════════════════════════════════════════════════════
# QUESTION GENERATION  (Groq LLM at session start)
# ══════════════════════════════════════════════════════════════════════════════

async def generate_questions(job_title: str, resume_text: str) -> list[str]:
    """
    Generate 5 interview questions tailored to the job and (optionally) resume.
    Uses the groq Python SDK directly with asyncio.to_thread so it doesn't block.
    Falls back to _FALLBACK_QUESTIONS on any error.
    """
    if not GROQ_API_KEY:
        logger.warning("[QGEN] No GROQ_API_KEY — using fallback questions.")
        return list(_FALLBACK_QUESTIONS)

    resume_section = (
        f"\nCandidate resume:\n{resume_text.strip()[:3000]}"
        if resume_text and resume_text.strip()
        else "\n(No resume provided — generate general questions for the role.)"
    )

    prompt = (
        f"You are a senior technical interviewer. "
        f"Generate exactly 5 interview questions for a {job_title} position."
        f"{resume_section}\n\n"
        "Requirements:\n"
        "- Questions must be open-ended and voice-friendly (no code on whiteboard).\n"
        "- Mix: 1 intro/background, 2 technical-depth, 1 behavioural, 1 situational.\n"
        "- If a resume is provided, make at least 2 questions specific to it.\n"
        "- Each question must be a single sentence ending with '?'.\n"
        "- Return ONLY a JSON object: {\"questions\": [\"...\", \"...\", \"...\", \"...\", \"...\"]}\n"
        "- No extra text, no markdown."
    )

    # BUG-8 FIX: groq_sdk already imported at top-level — no local import needed
    try:
        client = groq_sdk.AsyncGroq(api_key=GROQ_API_KEY)  # top-level groq_sdk
        resp   = await client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=600,
            temperature=0.4,
            response_format={"type": "json_object"},
        )
        raw  = resp.choices[0].message.content.strip()
        data = json.loads(raw)
        qs   = [str(q).strip() for q in data.get("questions", []) if str(q).strip()]
        if len(qs) >= 3:
            logger.info(f"[QGEN] Generated {len(qs)} questions for '{job_title}'")
            return qs[:5]
        logger.warning(f"[QGEN] Only {len(qs)} questions returned — using fallback.")
    except Exception as exc:
        logger.error(f"[QGEN] Failed: {exc} — using fallback questions.")

    return list(_FALLBACK_QUESTIONS)


# ══════════════════════════════════════════════════════════════════════════════
# POSTGRESQL  — per-session pool (FIX 4: avoids event-loop conflicts)
# ══════════════════════════════════════════════════════════════════════════════

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS interviews (
    id               SERIAL        PRIMARY KEY,
    interview_id     TEXT          NOT NULL UNIQUE,
    candidate_name   TEXT          NOT NULL,
    role_title       TEXT          NOT NULL,
    company_name     TEXT          NOT NULL,
    started_at       TIMESTAMPTZ,
    ended_at         TIMESTAMPTZ,
    status           TEXT          NOT NULL DEFAULT 'in_progress',
    duration_limit_s INTEGER       NOT NULL,
    total_questions  INTEGER       NOT NULL,
    total_answers    INTEGER,
    average_score    NUMERIC(4,2),
    recommendation   TEXT,
    report_json_path TEXT,
    report_md_path   TEXT,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS answers (
    id               SERIAL        PRIMARY KEY,
    interview_id     TEXT          NOT NULL REFERENCES interviews(interview_id),
    question_num     INTEGER       NOT NULL,
    phase            TEXT          NOT NULL DEFAULT 'interview',
    question         TEXT          NOT NULL,
    asr_text         TEXT          NOT NULL,
    word_count       INTEGER       NOT NULL,
    audio_path       TEXT,
    score            INTEGER       CHECK (score BETWEEN 1 AND 5),
    score_reason     TEXT,
    depth            TEXT,
    answered_at      TIMESTAMPTZ   NOT NULL,
    scored_at        TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS phase_events (
    id               SERIAL        PRIMARY KEY,
    interview_id     TEXT          NOT NULL REFERENCES interviews(interview_id),
    phase            TEXT          NOT NULL,
    detail           TEXT,
    occurred_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS errors (
    id               SERIAL        PRIMARY KEY,
    interview_id     TEXT,
    context          TEXT,
    error_message    TEXT          NOT NULL,
    occurred_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
"""

async def make_pool() -> asyncpg.Pool:
    """Create a fresh per-session DB pool in the current event loop."""
    pool = await asyncpg.create_pool(
        POSTGRES_DSN,
        min_size=2,
        max_size=8,
        command_timeout=10,
    )
    async with pool.acquire() as conn:
        await conn.execute(_SCHEMA_SQL)
    logger.info(f"[DB] Pool ready → {POSTGRES_DSN}")
    return pool


async def _safe_exec(pool: Optional[asyncpg.Pool], sql: str, *args,
                     interview_id: str = "unknown", context: str = "") -> None:
    # BUG-4 FIX: guard against None pool (pool not yet ready)
    if pool is None:
        logger.error(f"[DB-ERROR] {context}: pool is None — DB write skipped")
        return
    try:
        async with pool.acquire() as conn:
            await conn.execute(sql, *args)
    except Exception as exc:
        logger.error(f"[DB-ERROR] {context}: {exc}")
        try:
            async with pool.acquire() as conn:
                await conn.execute(
                    "INSERT INTO errors (interview_id, context, error_message) VALUES ($1,$2,$3)",
                    interview_id, context, str(exc)[:1000],
                )
        except Exception:
            pass


# ══════════════════════════════════════════════════════════════════════════════
# HELPERS
# ══════════════════════════════════════════════════════════════════════════════

def _now_dt() -> datetime:
    return datetime.now(timezone.utc)

def _now() -> str:
    return _now_dt().isoformat()

def _make_id() -> str:
    return str(uuid.uuid4())

def _audio_path(interview_id: str, q_index: int) -> Path:
    ts   = datetime.now().strftime("%Y%m%d_%H%M%S")
    dir_ = AUDIO_DIR / interview_id
    dir_.mkdir(parents=True, exist_ok=True)
    return dir_ / f"q{q_index + 1}_{ts}.wav"


async def _publish_dc(room: rtc.Room, payload: dict) -> None:
    """Fire-and-forget DataChannel message to all browser participants."""
    try:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        await room.local_participant.publish_data(data, reliable=True)
    except Exception as exc:
        logger.debug(f"[DC] publish failed ({payload.get('type','?')}): {exc}")

# ══════════════════════════════════════════════════════════════════════════════
# AUDIO RECORDER  (best-effort — skipped gracefully if no WebRTC track)
# ══════════════════════════════════════════════════════════════════════════════

class AnswerAudioRecorder:
    def __init__(self, room: rtc.Room, path: Path) -> None:
        self._room       = room
        self._path       = path
        self._frames:    list[bytes] = []
        self._task:      Optional[asyncio.Task] = None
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
        logger.debug(f"[AUDIO] No frames for {self._path.name} — skipped.")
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
                logger.warning("[AUDIO] No remote audio track — recording skipped (normal in dev mode).")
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
            logger.info(f"[AUDIO] Saved {self._path.name} ({len(self._frames)} frames)")
        except Exception as exc:
            logger.error(f"[AUDIO] WAV write failed: {exc}")


# ══════════════════════════════════════════════════════════════════════════════
# SESSION STATE
# ══════════════════════════════════════════════════════════════════════════════

@dataclass
class AnswerRecord:
    interview_id: str
    question_num: int
    question:     str
    asr_text:     str       # final committed transcript — concatenated segments
    word_count:   int
    audio_path:   str       # "" when no WebRTC audio track
    timestamp:    str
    phase:        str = "interview"
    score:        int = 0
    score_reason: str = ""
    depth:        str = ""


@dataclass
class SessionState:
    interview_id:   str   = field(default_factory=_make_id)
    candidate_name: str   = _DEFAULT_CANDIDATE
    role_title:     str   = _DEFAULT_ROLE
    company_name:   str   = _DEFAULT_COMPANY
    interviewer:    str   = _DEFAULT_INTERVIEWER
    resume_text:    str   = ""

    questions:       list[str]        = field(default_factory=list)
    question_index:  int              = 0

    # answer_buffer accumulates raw STT fragments; flushed as ONE answer per question
    answer_buffer:   list[str]        = field(default_factory=list)
    last_speech_at:  float            = 0.0

    # BUG-6 FIX: track which question index has already been flushed
    # so that on_user_speech_committed and _silence_watcher can't
    # both flush the same question (race condition).
    flushed_for_q:   int              = -1

    answers:         list[AnswerRecord] = field(default_factory=list)
    started_at:      float            = 0.0
    started_at_utc:  str              = ""
    ended_at_utc:    str              = ""
    ended:           bool             = False
    session_closed:  bool             = False

    pool:            Optional[asyncpg.Pool] = None  # per-session pool


# ══════════════════════════════════════════════════════════════════════════════
# DB WRITE HELPERS
# ══════════════════════════════════════════════════════════════════════════════

async def db_create_interview(state: SessionState) -> None:
    await _safe_exec(
        state.pool,
        """
        INSERT INTO interviews
            (interview_id, candidate_name, role_title, company_name,
             started_at, status, duration_limit_s, total_questions)
        VALUES ($1,$2,$3,$4,$5,'in_progress',$6,$7)
        """,
        state.interview_id, state.candidate_name, state.role_title,
        state.company_name, _now_dt(), INTERVIEW_DURATION_S, len(state.questions),
        interview_id=state.interview_id, context="interviews_insert",
    )
    logger.info(f"[DB] Interview row created | id={state.interview_id}")


async def db_save_answer(state: SessionState, record: AnswerRecord) -> None:
    await _safe_exec(
        state.pool,
        """
        INSERT INTO answers
            (interview_id, question_num, phase, question,
             asr_text, word_count, audio_path, answered_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        """,
        record.interview_id, record.question_num, record.phase,
        record.question, record.asr_text, record.word_count,
        record.audio_path or None, _now_dt(),
        interview_id=record.interview_id,
        context=f"answers_insert_q{record.question_num}",
    )
    logger.info(f"[DB] Answer saved | Q{record.question_num} | {record.word_count}w | '{record.asr_text[:60]}'")


async def db_update_score(state: SessionState, record: AnswerRecord) -> None:
    await _safe_exec(
        state.pool,
        """
        UPDATE answers
        SET score=$1, score_reason=$2, depth=$3, scored_at=$4
        WHERE interview_id=$5 AND question_num=$6
        """,
        record.score, record.score_reason, record.depth, _now_dt(),
        record.interview_id, record.question_num,
        interview_id=record.interview_id,
        context=f"answers_score_q{record.question_num}",
    )
    logger.info(f"[DB] Score updated | Q{record.question_num} | {record.score}/5")


async def db_log_phase(state: SessionState, phase: str, detail: str = "") -> None:
    await _safe_exec(
        state.pool,
        "INSERT INTO phase_events (interview_id, phase, detail) VALUES ($1,$2,$3)",
        state.interview_id, phase, detail,
        interview_id=state.interview_id, context=f"phase_{phase}",
    )


async def db_finalize(state: SessionState, avg: float, rec: str,
                      json_path: str, md_path: str) -> None:
    await _safe_exec(
        state.pool,
        """
        UPDATE interviews
        SET ended_at=$1, status='completed', total_answers=$2,
            average_score=$3, recommendation=$4,
            report_json_path=$5, report_md_path=$6
        WHERE interview_id=$7
        """,
        _now_dt(), len(state.answers), round(avg, 2), rec,
        json_path, md_path, state.interview_id,
        interview_id=state.interview_id, context="interviews_finalize",
    )
    logger.info(f"[DB] Interview finalized | {rec} | avg={avg:.1f}")


# ══════════════════════════════════════════════════════════════════════════════
# ROLE → SKILL MAPPING  (role-aware evaluation)
# ══════════════════════════════════════════════════════════════════════════════
# Rules:
#   • Ordered MOST-SPECIFIC first. First matching entry wins.
#     e.g. "computer vision" must appear before "ai", "mlops" before "machine learning".
#   • Each entry: (list-of-lowercase-fragments) → (4 domain skills).
#   • 'communication' is always appended as the mandatory 5th skill.
#   • Skills ordered by importance for that specific role.

_ROLE_SKILLS: list[tuple[list[str], list[str]]] = [

    # ── Computer Vision (before generic 'ai') ──────────────────────────────────
    (["computer vision", "cv engineer"],
     ["computer_vision", "deep_learning", "model_evaluation", "python_programming"]),

    # ── NLP (before generic 'ai') ────────────────────────────────────────────
    (["nlp engineer", "natural language"],
     ["natural_language_processing", "deep_learning", "text_preprocessing", "python_programming"]),

    # ── Generative AI / LLM / Prompt Engineering (before 'ai') ────────────
    (["generative ai", "llm engineer", "large language model", "prompt engineer"],
     ["large_language_models", "prompt_engineering", "rag_and_fine_tuning", "python_programming"]),

    # ── MLOps (before 'machine learning') ────────────────────────────────
    (["mlops"],
     ["model_deployment", "ci_cd_for_ml", "experiment_tracking", "python_programming"]),

    # ── AI Platform / AI Infrastructure (before 'ai') ───────────────────
    (["ai platform engineer", "ai infrastructure"],
     ["distributed_systems", "model_serving", "cloud_services", "python_programming"]),

    # ── ML Engineer (before generic 'ai') ──────────────────────────────
    (["machine learning engineer", "ml engineer"],
     ["machine_learning", "model_deployment", "feature_engineering", "python_programming"]),

    # ── AI Engineer ────────────────────────────────────────────────────
    (["ai engineer"],
     ["machine_learning", "deep_learning", "ai_system_design", "python_programming"]),

    # ── Applied / Research Scientist ───────────────────────────────────
    (["applied scientist", "research scientist"],
     ["research_methodology", "machine_learning", "statistical_analysis", "experimentation"]),

    # ── Data Scientist / Decision Scientist (before 'data analyst') ────────
    (["data scientist", "decision scientist"],
     ["statistical_analysis", "machine_learning", "python_programming", "data_visualization"]),

    # ── Data Engineer / Analytics Engineer (before 'data analyst') ────────
    (["data engineer", "analytics engineer", "etl engineer"],
     ["data_pipeline", "sql_querying", "cloud_services", "python_programming"]),

    # ── Data Analyst / BI Engineer ───────────────────────────────────
    (["data analyst", "business analyst", "business intelligence", "bi engineer"],
     ["sql_querying", "data_visualization", "statistical_analysis", "excel_and_reporting"]),

    # ── Software Architect / Technical Lead (before 'software engineer') ─────
    (["software architect", "technical lead"],
     ["system_design", "architecture_patterns", "technical_leadership", "code_review"]),

    # ── Systems Engineer / Embedded ───────────────────────────────────
    (["systems engineer", "embedded software", "firmware"],
     ["low_level_programming", "operating_systems", "hardware_interfaces", "real_time_systems"]),

    # ── Desktop Application Engineer ──────────────────────────────────
    (["desktop application", "desktop engineer"],
     ["application_architecture", "ui_frameworks", "performance_optimization", "debugging_and_testing"]),

    # ── Backend Engineer ──────────────────────────────────────────────
    (["backend", "back end", "back-end"],
     ["api_design", "database_design", "system_design", "debugging_and_testing"]),

    # ── Frontend Engineer ────────────────────────────────────────────
    (["frontend", "front end", "front-end", "ui engineer"],
     ["javascript", "ui_ux_principles", "performance_optimization", "accessibility"]),

    # ── Full Stack Engineer ───────────────────────────────────────────
    (["full stack", "full-stack", "fullstack"],
     ["api_design", "javascript", "database_design", "system_design"]),

    # ── Site Reliability Engineer (before 'sre' could match elsewhere) ──────
    (["site reliability", "sre"],
     ["monitoring_and_observability", "incident_management", "performance_tuning", "cloud_services"]),

    # ── DevOps Engineer ───────────────────────────────────────────────
    (["devops"],
     ["ci_cd", "infrastructure_as_code", "containerization", "monitoring_and_observability"]),

    # ── Cloud Engineer ────────────────────────────────────────────────
    (["cloud engineer"],
     ["cloud_services", "infrastructure_as_code", "networking", "security_best_practices"]),

    # ── Platform Engineer ────────────────────────────────────────────
    (["platform engineer"],
     ["ci_cd", "infrastructure_as_code", "developer_tooling", "cloud_services"]),

    # ── Security / AppSec (before generic 'engineer') ────────────────────
    (["security engineer", "application security", "appsec", "cybersecurity", "penetration"],
     ["vulnerability_assessment", "secure_coding", "cryptography", "network_security"]),

    # ── QA / SDET ───────────────────────────────────────────────────
    (["qa engineer", "quality assurance", "test engineer", "sdet"],
     ["test_design", "automation_frameworks", "bug_reporting", "performance_testing"]),

    # ── Mobile (Android / iOS / Flutter / React Native) ──────────────────
    (["mobile", "android", "ios", "flutter", "react native"],
     ["mobile_architecture", "ui_ux_principles", "api_integration", "performance_optimization"]),

    # ── Game Developer ───────────────────────────────────────────────
    (["game developer", "game engineer"],
     ["game_development", "graphics_programming", "physics_simulation", "performance_optimization"]),

    # ── AR / VR Engineer ─────────────────────────────────────────────
    (["ar/vr", "ar engineer", "vr engineer", "augmented reality", "virtual reality", "xr"],
     ["3d_graphics", "spatial_computing", "performance_optimization", "hardware_integration"]),

    # ── Generic Software Engineer / SWE (broadest — must be last SWE entry) ──
    ([
        "software engineer", "swe", "software developer",
    ],
     ["problem_solving", "system_design", "code_quality", "debugging_and_testing"]),
]

# Absolute fallback when no pattern matches
_DEFAULT_SKILLS = ["problem_solving", "system_design", "code_quality", "debugging_and_testing"]


def _skills_for_role(role_title: str) -> list[str]:
    """
    Return 5 skills (4 domain + communication) relevant to role_title.
    The first entry in _ROLE_SKILLS whose keyword list appears anywhere in the
    job title wins — so list entries from most-specific to least-specific.
    """
    rt = role_title.lower()
    for keywords, skills in _ROLE_SKILLS:
        if any(kw in rt for kw in keywords):
            return skills[:4] + ["communication"]
    return _DEFAULT_SKILLS[:4] + ["communication"]  # fallback


# ── Experience-level skill weight tables (Fix 4) ─────────────────────────────
# Multiplier applied to each skill's raw score when computing the final
# weighted score.  The fifth skill is always 'communication' (index 4).
# Weights must sum to 5.0 so the output stays in the same range.

_EXPERIENCE_WEIGHTS: dict[str, list[float]] = {
    # Fresher: communication + foundational knowledge matter most
    "Fresher": [0.8, 0.8, 0.8, 0.8, 1.8],
    # Junior: balanced, slight emphasis on communication
    "Junior":  [0.9, 0.9, 0.9, 0.9, 1.4],
    # Mid: all skills weighted equally
    "Mid":     [1.0, 1.0, 1.0, 1.0, 1.0],
    # Senior: deep technical skills weighted heavier than communication
    "Senior":  [1.2, 1.2, 1.2, 1.0, 0.4],
}
_EXPERIENCE_WEIGHTS["default"] = _EXPERIENCE_WEIGHTS["Mid"]


def _weighted_score(skill_scores: list[float], experience_level: str) -> float:
    """Compute weighted final score (0-10) from 5 skill scores using experience weights."""
    weights = _EXPERIENCE_WEIGHTS.get(experience_level, _EXPERIENCE_WEIGHTS["default"])
    scores  = (skill_scores + [5.0] * 5)[:5]   # pad to 5 in case of missing
    raw = sum(s * w for s, w in zip(scores, weights)) / sum(weights)
    return round(raw, 1)


# ══════════════════════════════════════════════════════════════════════════════
# SCORING  (Groq when OpenAI absent)
# ══════════════════════════════════════════════════════════════════════════════

async def _run_scoring(state: SessionState) -> list[dict]:
    if not state.answers:
        logger.warning("[SCORE] No answers to score.")
        return []

    logger.info(f"[SCORE] Scoring {len(state.answers)} answer(s)...")

    qa_block = "\n\n".join(
        f"Q{i+1}: {r.question}\nA{i+1}: {r.asr_text}"
        for i, r in enumerate(state.answers)
    )
    prompt = (
        "You are evaluating answers from a technical voice interview.\n\n"
        f"{qa_block}\n\n"
        "Score each answer 1-5 (1=very poor, 3=adequate, 5=excellent).\n"
        "Consider: technical accuracy, depth, clarity, and relevance.\n"
        "Speech transcripts may be imperfect — be fair and generous.\n\n"
        'Return ONLY a JSON object:\n'
        '{"scores": [{"score": <int>, "reason": "<one sentence>", '
        '"depth": "<shallow|adequate|deep>"}, ...]}'
    )

    scored_dicts: list[dict] = []
    try:
        # BUG-8 FIX: use top-level groq_sdk
        client = groq_sdk.AsyncGroq(api_key=GROQ_API_KEY)
        resp   = await client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=800,
            temperature=0,
            response_format={"type": "json_object"},
        )
        raw   = resp.choices[0].message.content.strip()
        data  = json.loads(raw)
        items = data.get("scores", [])

        for i, record in enumerate(state.answers):
            entry = items[i] if i < len(items) else {}
            record.score        = max(1, min(5, int(entry.get("score", 3))))
            record.score_reason = str(entry.get("reason", ""))
            record.depth        = str(entry.get("depth", "adequate"))
            await db_update_score(state, record)
            scored_dicts.append(_rec_dict(record))

        logger.info(f"[SCORE] Done — {len(scored_dicts)} scored.")

    except Exception as exc:
        logger.error(f"[SCORE] Pipeline failed: {exc}")
        for record in state.answers:
            record.score = 0
            record.score_reason = f"Scoring error: {exc}"
            record.depth = "unknown"
            await db_update_score(state, record)
            scored_dicts.append(_rec_dict(record))

    return scored_dicts


def _rec_dict(r: AnswerRecord) -> dict:
    return {
        "question_num": r.question_num,
        "question":     r.question,
        "answer":       r.asr_text,
        "audio_path":   r.audio_path,
        "word_count":   r.word_count,
        "score":        r.score,
        "reason":       r.score_reason,
        "depth":        r.depth,
    }


# ══════════════════════════════════════════════════════════════════════════════
# FILE REPORT
# ══════════════════════════════════════════════════════════════════════════════

def _save_report(state: SessionState, scored: list[dict]) -> tuple[str, str, float, str]:
    ts  = datetime.now().strftime("%Y%m%d_%H%M%S")
    iid = state.interview_id[:8]

    valid    = [a for a in scored if a.get("score", 0) > 0]
    num_total = len(state.questions) if state.questions else max(1, len(scored))
    num_ans   = len(valid)

    # ── Fix 2: Normalise by coverage ratio ─────────────────────────────────
    coverage_ratio = num_ans / num_total  # 0.0 – 1.0
    raw_avg = sum(a["score"] for a in valid) / max(1, num_ans) if valid else 0.0
    # Normalised avg penalises partial completion gently:
    #   full interview  (1.0) → no penalty
    #   half interview  (0.5) → 0.71× penalty   (sqrt damping)
    #   zero answers    (0.0) → 0.0
    # BUG-9 FIX: math imported at top-level now
    normalised_avg = raw_avg * math.sqrt(coverage_ratio)

    # ── Fix 3: Evaluation gating ────────────────────────────────────────────
    MIN_ANSWERS_FOR_VERDICT = 2
    MIN_COVERAGE_FOR_VERDICT = 0.30   # 30 %
    enough_data = (
        num_ans >= MIN_ANSWERS_FOR_VERDICT
        and coverage_ratio >= MIN_COVERAGE_FOR_VERDICT
    )

    if not enough_data:
        rec = "Insufficient Data"
    elif normalised_avg >= 4.0:
        rec = "Strong Hire"
    elif normalised_avg >= 3.0:
        rec = "Lean Hire"
    elif normalised_avg > 0.0:
        rec = "No Hire"
    else:
        rec = "Incomplete"

    report = {
        "interview_id":   state.interview_id,
        "candidate_name": state.candidate_name,
        "role_title":     state.role_title,
        "started_at":     state.started_at_utc,
        "ended_at":       state.ended_at_utc,
        "duration_s":     INTERVIEW_DURATION_S,
        "total_answers":  len(scored),
        "answers_scored": num_ans,
        "coverage_ratio": round(coverage_ratio, 2),
        "raw_average_score":        round(raw_avg, 2),
        "normalised_average_score": round(normalised_avg, 2),
        "recommendation": rec,
        "evaluation_status": "ok" if enough_data else "insufficient_data",
        "answers":        scored,
    }

    # ── Output directory: output/<interview_id>/ ─────────────────────────────
    out_dir = OUTPUT_DIR / state.interview_id
    out_dir.mkdir(parents=True, exist_ok=True)

    json_path = str(out_dir / f"interview_report_{iid}_{ts}.json")
    md_path   = str(out_dir / f"interview_report_{iid}_{ts}.md")

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    lines = [
        "# Interview Report",
        f"**Candidate:** {state.candidate_name}",
        f"**Role:** {state.role_title}",
        f"**Date:** {datetime.now().strftime('%Y-%m-%d %H:%M')} UTC",
        "",
        "## Summary",
        f"| Total questions    | {num_total} |",
        f"| Answers collected  | {num_ans} |",
        f"| Coverage           | {coverage_ratio*100:.0f}% |",
        f"| Raw avg score      | {raw_avg:.1f} / 5.0 |",
        f"| Normalised score   | {normalised_avg:.1f} / 5.0 |",
        f"| **Recommendation** | **{rec}** |",
        f"| Evaluation status  | {'✅ Sufficient data' if enough_data else '⚠️ Insufficient data'} |",
        "",
        "## Answer Breakdown",
    ]
    for a in scored:
        lines.append(
            f"\n### Q{a['question_num']}: {a['question']}\n"
            f"**Answer ({a['word_count']} words):** {a['answer']}\n"
            f"**Score:** {a['score']}/5 | **Depth:** {a['depth']}\n"
            f"**Reason:** {a['reason']}"
        )

    with open(md_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    logger.info(f"[REPORT] {json_path}  |  {md_path}")
    logger.info(f"[REPORT] {rec} | normalised={normalised_avg:.1f} | raw={raw_avg:.1f} | coverage={coverage_ratio:.0%} | answers={num_ans}/{num_total}")
    return json_path, md_path, normalised_avg, rec


# ══════════════════════════════════════════════════════════════════════════════
# FULL EVALUATION  (Groq LLM — detailed JSON for browser evaluation page)
# ══════════════════════════════════════════════════════════════════════════════

async def generate_full_evaluation(state: SessionState, scored: list[dict]) -> dict:
    """
    Generate the rich evaluation JSON (the format shown in the UI evaluation card).
    Uses llama-3.3-70b-versatile via Groq for free scoring.
    Returns {} on failure — the browser handles missing evaluation gracefully.
    """
    if not GROQ_API_KEY or not state.answers:
        logger.warning("[EVAL] Skipping full evaluation (no GROQ_API_KEY or no answers).")
        return {}

    qa_block = "\n\n".join(
        f"Q{i+1}: {r.question}\nA{i+1}: {r.asr_text}"
        for i, r in enumerate(state.answers)
    )

    num_q = len(state.questions)
    num_a = len(state.answers)
    now   = _now()

    # Role-aware skills
    role_skills = _skills_for_role(state.role_title)
    skills_desc = ", ".join(role_skills)

    # Coverage ratio (BUG-9 FIX: math imported at top-level)
    coverage_ratio = num_a / max(1, num_q)
    coverage_pct   = f"{coverage_ratio * 100:.0f}%"

    # ── Fix 3: Evaluation gating ─────────────────────────────────────────────
    enough_data = num_a >= 2 and coverage_ratio >= 0.30
    gating_note = (
        ""
        if enough_data
        else (
            f"\nWARNING: Only {num_a} of {num_q} questions were answered ({coverage_pct} coverage). "
            "Set evaluation_status to 'insufficient_data'. "
            "Keep verdict and hire_readiness as 'Undetermined' — do NOT guess. "
            "Lower your confidence in all scores accordingly."
        )
    )

    # BUG-5 FIX: Build prompt with string concatenation to avoid f-string brace
    # conflicts. The JSON field descriptions contain { } which Python's f-string
    # tries to interpolate, causing KeyError or malformed prompts.
    # We use a plain string with explicit variable substitution only where needed.
    prompt = (
        "You are a senior technical interviewer. Evaluate the following interview "
        "and return a single valid JSON object.\n\n"
        "INTERVIEW DETAILS:\n"
        f"- Role: {state.role_title}\n"
        f"- Candidate: {state.candidate_name}\n"
        f"- Interview ID: {state.interview_id}\n"
        f"- Total questions: {num_q} | Answered: {num_a} | Coverage: {coverage_pct}\n"
        f"- Duration: {INTERVIEW_DURATION_S // 60} minutes | Timestamp: {now}\n"
        + (gating_note + "\n" if gating_note else "")
        + "\nFULL TRANSCRIPT:\n"
        f"{qa_block}\n\n"
        "Return a JSON object with exactly these 10 top-level keys:\n\n"
        '"interview_metadata": object with keys: '
        f'interview_id (string "{state.interview_id}"), '
        f'candidate_role (string "{state.role_title}"), '
        "experience_level (one of: Fresher, Junior, Mid, Senior — infer from the transcript), "
        f"interview_duration_minutes (integer {INTERVIEW_DURATION_S // 60}), "
        f"total_questions (integer {num_q}), answered_questions (integer {num_a}), "
        f'coverage_percentage (string "{coverage_pct}"), '
        f'evaluation_timestamp (string "{now}")\n\n'
        '"evaluation_status": string — use "ok" if enough data exists to judge, '
        'or "insufficient_data" if fewer than 2 answers were given or coverage < 30%\n\n'
        '"overall_evaluation": object with keys: '
        "final_score (number 0.0-10.0 — scale DOWN proportionally if coverage < 100%), "
        "verdict (one of: Needs Improvement, Average, Good, Excellent, Undetermined — "
        "use Undetermined if evaluation_status is insufficient_data), "
        "hire_readiness (one of: Not Ready, Intern Ready, Entry-Level Ready, Mid-Level Ready, Undetermined), "
        "confidence_level (one of: Low, Medium, High), "
        "communication_level (one of: Low, Medium, High), "
        "technical_depth (one of: Low, Medium, High)\n\n"
        f'"skill_assessment": object with EXACTLY these 5 snake_case keys: {skills_desc}. '
        "Each value is: score (integer 1-10, use null if there is no evidence), "
        "notes (string with one sentence based only on what was said)\n\n"
        '"strengths": array of exactly 3 strings — specific strengths from the transcript '
        '(write "Insufficient data" if not enough answers)\n\n'
        '"weaknesses": array of exactly 3 strings — specific weaknesses from the transcript '
        '(write "Insufficient data" if not enough answers)\n\n'
        '"improvement_plan": object with keys: immediate_actions (array of 2 strings), '
        "short_term_goals (array of 2 strings), long_term_goals (array of 2 strings)\n\n"
        f'"learning_recommendations": object with keys: focus_topics (array of 3 strings '
        f'relevant to {state.role_title}), practice_methods (array of 3 strings)\n\n'
        '"confidence_feedback": object with keys: current_level (one of: Low, Medium, High), '
        "observed_issues (array of 2 strings), confidence_building_tips (array of 3 strings)\n\n"
        '"final_feedback": object with keys: summary (string 2-3 sentences based on actual answers), '
        "next_step (string one specific actionable step)\n\n"
        "CRITICAL RULES:\n"
        "1. Base ALL observations on what was actually said in the transcript — never invent facts.\n"
        f"2. The skill_assessment must use EXACTLY these 5 keys and no others: {skills_desc}\n"
        "3. Speech has ASR errors — be fair and generous in scoring.\n"
        '4. If evaluation_status is insufficient_data, set verdict and hire_readiness to "Undetermined".\n'
        "5. final_score must reflect BOTH quality AND coverage: excellent answers on 2/5 questions should NOT score 9/10.\n"
        "6. Return ONLY the JSON object. No markdown, no code fences, no commentary.\n"
        "7. Every JSON object closes with a curly brace. Every array closes with a square bracket."
    )

    # BUG-8 FIX: use top-level groq_sdk alias (never re-import inside function)
    try:
        client = groq_sdk.AsyncGroq(api_key=GROQ_API_KEY)  # top-level groq_sdk
        resp   = await client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=2500,
            temperature=0,
            response_format={"type": "json_object"},
        )
        raw  = resp.choices[0].message.content.strip()
        data = json.loads(raw)

        # ── Fix 4: Apply experience-level weighting post-hoc ─────────────────
        exp_level = (
            data.get("interview_metadata", {})
                .get("experience_level", "Mid")
        )
        sa = data.get("skill_assessment", {})
        skill_raw_scores = [
            (sa.get(sk, {}) or {}).get("score") or 5
            for sk in role_skills
        ]
        weighted = _weighted_score(skill_raw_scores, exp_level)

        # Inject the weighted score and gating status into the returned data
        if "overall_evaluation" in data:
            data["overall_evaluation"]["weighted_skill_score"] = weighted
        data["evaluation_status"]  = data.get("evaluation_status", "ok" if enough_data else "insufficient_data")
        data["coverage_ratio"]     = round(coverage_ratio, 2)
        data["role_skills_used"]   = role_skills
        data["experience_weights"] = _EXPERIENCE_WEIGHTS.get(exp_level, _EXPERIENCE_WEIGHTS["default"])

        logger.info(
            f"[EVAL] Generated for '{state.candidate_name}' | "
            f"exp={exp_level} | weighted={weighted} | "
            f"status={data['evaluation_status']} | coverage={coverage_pct}"
        )
        return data
    except Exception as exc:
        logger.error(f"[EVAL] Generation failed: {exc}")
        return {}


# ══════════════════════════════════════════════════════════════════════════════
# AGENT
# ══════════════════════════════════════════════════════════════════════════════

class SimpleInterviewAgent(Agent):

    def __init__(self, state: SessionState, room: rtc.Room) -> None:
        self._state    = state
        self._room     = room
        self._lock     = asyncio.Lock()
        self._recorder: Optional[AnswerAudioRecorder] = None

        super().__init__(
            instructions=(
                "You are a professional technical interviewer conducting a short voice interview.\n"
                "STRICT RULES:\n"
                "1. Keep every response to 1-2 sentences maximum.\n"
                "2. ONLY say what the instructions tell you to say.\n"
                "3. NEVER ask a question not explicitly given in the instructions.\n"
                "4. NEVER invent, assume, or rephrase candidate answers.\n"
                "5. NEVER score or evaluate answers aloud.\n"
                "6. NEVER give hints or example answers.\n"
                "7. When given a question to ask, say it word-for-word.\n"
                "8. After asking, stay SILENT and wait for the candidate."
            ),
            allow_interruptions=True,
        )

    # ── Entry ──────────────────────────────────────────────────────────────────
    async def on_enter(self) -> None:
        state = self._state
        state.started_at     = time.monotonic()
        state.started_at_utc = _now()
        state.last_speech_at = time.monotonic()

        # BUG-3 FIX: pool is now created in session_handler() before session.start()
        # so it is guaranteed non-None here. We only create interview row.
        await db_create_interview(state)
        await db_log_phase(state, "greeting", "Session started")

        # Generate questions if not already done (already done in session_handler)
        if not state.questions:
            state.questions = await generate_questions(state.role_title, state.resume_text)

        total_qs = len(state.questions)

        # Start background tasks
        asyncio.create_task(self._timer())
        asyncio.create_task(self._silence_watcher())

        # #5.1: Sound-check — play beep, wait 3 s, then greet + ask Q1
        # Keeps mic muted naturally during the 3 s wait, trains AEC,
        # and confirms audio is working for the candidate.
        logger.info("[SOUND-CHECK] Triggering beep + 3s audio check")
        await _publish_dc(self._room, {"type": "beep", "duration_ms": 500})
        await asyncio.sleep(0.6)   # let the beep play
        await self.session.generate_reply(
            instructions="Say exactly this: 'Let's do a quick sound check. Please say something after the beep.'"
        )
        await asyncio.sleep(3.5)   # candidate has time to say something; AEC trains
        await self.session.generate_reply(
            instructions="Say exactly this one sentence: 'Great, audio sounds good — let’s begin your interview.'"
        )
        await asyncio.sleep(1.0)   # brief breath before first question

        # #2.1: Countdown overlay before Q1
        await _publish_dc(self._room, {"type": "countdown", "seconds": 5})
        await asyncio.sleep(5.5)   # let countdown finish

        # #2.6: Initial progress dots (0 answered)
        await _publish_dc(self._room, {"type": "progress", "answered": 0, "total": total_qs})

        # Start Q1 recording (best-effort)
        await self._start_recording()

        q = state.questions[0]
        await self.session.generate_reply(
            instructions=(
                f"Warmly greet {state.candidate_name} in one sentence. "
                f"Tell them this is a {INTERVIEW_DURATION_S // 60}-minute interview "
                f"with {total_qs} questions. "
                f"Then ask this question exactly as written: '{q}'"
            )
        )
        logger.info(f"[Q1] Asked | interview_id={state.interview_id}")

        # ── Raw-transcript subscription ──────────────────────────────────────────────
        # on_user_turn_completed only fires *after* EOU is confident enough.
        # When EOU is slow (high speech rate, non-native speaker), the first
        # hint that the candidate is speaking is the interim/final transcript
        # stream.  We subscribe here so the silence-watcher buffer is populated
        # even before the turn is formally committed.
        @self.session.on("user_input_transcribed")
        def _on_raw_transcript(ev) -> None:  # pragma: no cover
            if self._state.ended:
                return
            transcript = (getattr(ev, "transcript", "") or "").strip()
            if transcript and getattr(ev, "is_final", False):
                self._state.answer_buffer.append(transcript)
                self._state.last_speech_at = time.monotonic()
                logger.debug(
                    f"[STT-RAW] +{len(transcript.split())}w | "
                    f"buf={sum(len(s.split()) for s in self._state.answer_buffer)}w total"
                )

    # ── User turn handler ─────────────────────────────────────────────────────────
    # on_user_turn_completed is the correct hook when generate_reply() is used.
    # Evidence: prior run captured 4/5 answers with this hook.
    # on_user_speech_committed + super() triggered the default LLM pipeline
    # which competed with our generate_reply() calls, causing
    # "speech scheduling is paused" and 0 answers saved.
    #
    # We do NOT call super() — we manage every reply via generate_reply().
    # Calling super() would queue a second LLM reply in parallel.
    async def on_user_turn_completed(
        self,
        turn_ctx: agents.llm.ChatContext,
        new_message: agents.llm.ChatMessage,
    ) -> None:
        if self._state.ended:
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

        logger.info(
            f"[TURN] Q{state.question_index+1} | "
            f"{len(text.split())}w | '{text[:80]}'"
        )

        # Replace any raw-transcript fragments with the authoritative committed text.
        # The raw-transcript subscription may have already partially filled the buffer;
        # the committed turn is the ground truth, so we replace, not append.
        async with self._lock:
            if not state.ended and state.flushed_for_q != state.question_index:
                state.answer_buffer = [text]  # replace fragments with committed turn
                await self._flush_and_advance()

    # ── Silence watcher (safety-net fallback) ──────────────────────────────────
    # Catches STT segments that arrive late or are never committed.
    # BUG-6 FIX: checks flushed_for_q to avoid double-flushing.
    async def _silence_watcher(self) -> None:
        while not self._state.ended:
            await asyncio.sleep(2.0)
            state = self._state
            if state.ended:
                break
            silent_for   = time.monotonic() - state.last_speech_at
            buffer_words = sum(len(s.split()) for s in state.answer_buffer)

            if (
                silent_for >= SILENCE_ADVANCE_S
                and buffer_words >= MIN_COMMIT_WORDS
                and state.flushed_for_q != state.question_index  # BUG-6 FIX
            ):
                async with self._lock:
                    if (
                        not state.ended
                        and state.answer_buffer
                        and state.flushed_for_q != state.question_index  # double-check
                    ):
                        logger.info(
                            f"[SILENCE-FALLBACK] {silent_for:.1f}s → "
                            f"flush Q{state.question_index+1} ({buffer_words}w)"
                        )
                        await self._flush_and_advance()

    # ── Flush buffer → DB → (maybe) next question ──────────────────────────────
    async def _flush_and_advance(self) -> None:
        state = self._state
        combined = re.sub(r"\s+", " ", " ".join(state.answer_buffer).strip())
        words    = combined.split()

        # Mark this question as flushed BEFORE awaits so neither the silence
        # watcher nor a concurrent speech event double-flushes it (BUG-6 FIX).
        state.flushed_for_q = state.question_index

        # Clear buffer BEFORE any await (prevents double-commit on re-entry)
        state.answer_buffer = []

        audio_path = await self._stop_recording()

        if len(words) >= MIN_COMMIT_WORDS:
            q_num  = state.question_index + 1
            record = AnswerRecord(
                interview_id = state.interview_id,
                question_num = q_num,
                question     = state.questions[state.question_index],
                asr_text     = combined,
                word_count   = len(words),
                audio_path   = audio_path,
                timestamp    = _now(),
            )
            state.answers.append(record)
            await db_save_answer(state, record)
            logger.info(
                f"[ANSWER] Q{q_num} committed | {len(words)}w | "
                f"audio={'yes' if audio_path else 'transcript-only'}"
            )
            # BUG-7 FIX: only advance to next question when we actually accepted an answer
            await self._advance_question()
        else:
            # BUG-7 FIX: answer too short — do NOT advance. Ask the candidate to elaborate.
            logger.warning(
                f"[SKIP] Q{state.question_index+1} buffer too short "
                f"({len(words)}w < {MIN_COMMIT_WORDS}) — asking to elaborate"
            )
            await db_log_phase(
                state, "answer_too_short",
                f"Q{state.question_index+1}: {len(words)}w — prompting to elaborate"
            )
            # Reset flush tracker so this question can be retried
            state.flushed_for_q = state.question_index - 1
            await self.session.generate_reply(
                instructions=(
                    "The candidate's answer was very brief. "
                    "Politely ask them to elaborate or expand on their answer. "
                    "Example: 'Could you tell me a bit more about that?'"
                )
            )

    # ── Advance to next question (or wrap up if all done) ─────────────────────
    async def _advance_question(self) -> None:
        state    = self._state
        next_idx = state.question_index + 1
        total_qs = len(state.questions)

        if next_idx >= total_qs or state.ended:
            logger.info("[FLOW] All questions answered or interview ended.")
            await db_log_phase(state, "all_questions_done")
            # #5.7: eliminate dead air — immediately bridge before scoring
            await _publish_dc(self._room, {"type": "compiling"})
            await self.session.generate_reply(
                instructions=(
                    "Say exactly this one sentence: "
                    "'Thank you — I have everything I need. "
                    "Just a moment while I compile your responses.'"
                )
            )
            # #2.6: mark all answered
            await _publish_dc(self._room, {"type": "progress", "answered": total_qs, "total": total_qs})
            asyncio.create_task(self._finalize())
            return

        state.question_index  = next_idx
        state.last_speech_at  = time.monotonic()

        # #2.6: send updated progress dot state
        await _publish_dc(self._room, {"type": "progress", "answered": next_idx, "total": total_qs})

        await self._start_recording()

        q = state.questions[next_idx]
        await db_log_phase(state, "question_asked", f"Q{next_idx+1}")
        await self.session.generate_reply(
            instructions=(
                "Say 'Thank you.' then ask this next question exactly as written: "
                f"'{q}'"
            )
        )
        logger.info(f"[Q{next_idx+1}] Asked | interview_id={state.interview_id}")

    # ── Hard 2-minute timer ────────────────────────────────────────────────────
    async def _timer(self) -> None:
        await asyncio.sleep(INTERVIEW_DURATION_S)

        state = self._state
        if state.ended:
            return

        logger.info("[TIMER] 10 minutes up — ending interview.")
        await db_log_phase(state, "timer_fired", "10-minute limit reached")

        async with self._lock:
            if state.ended:
                return
            state.ended        = True
            state.ended_at_utc = _now()

            # FIX 3: Force-flush last in-flight answer
            if state.answer_buffer:
                combined   = re.sub(r"\s+", " ", " ".join(state.answer_buffer).strip())
                words      = combined.split()
                audio_path = await self._stop_recording()
                state.answer_buffer = []

                if len(words) >= MIN_COMMIT_WORDS:
                    record = AnswerRecord(
                        interview_id = state.interview_id,
                        question_num = state.question_index + 1,
                        question     = state.questions[state.question_index],
                        asr_text     = combined,
                        word_count   = len(words),
                        audio_path   = audio_path,
                        timestamp    = _now(),
                    )
                    state.answers.append(record)
                    await db_save_answer(state, record)
                    logger.info(f"[TIMER-FLUSH] Last answer saved | {len(words)}w")
            else:
                await self._stop_recording()

        logger.info(f"[TIMER] Collected {len(state.answers)} answers.")

        # #5.7: eliminate dead air before scoring — immediately bridge
        await _publish_dc(self._room, {"type": "compiling"})
        # Say goodbye immediately (no more dead silence for 3-5s)
        await self.session.generate_reply(
            instructions=(
                "Say exactly this one sentence: "
                "'Thank you — I have everything I need. "
                "Just a moment while I compile your responses.'"
            )
        )
        await asyncio.sleep(1.0)  # brief pause before goodbye
        await self.session.generate_reply(
            instructions=(
                "The 10-minute interview is now complete. "
                "Thank the candidate warmly in 1-2 sentences. "
                "Tell them their responses will be evaluated and they will hear back soon. "
                "Do NOT mention any scores."
            )
        )

        asyncio.create_task(self._finalize())

    # ── Finalize → score → report → close ─────────────────────────────────────
    async def _finalize(self) -> None:
        state = self._state
        try:
            scored = await _run_scoring(state)
            json_path, md_path, avg, rec = _save_report(state, scored)
            await db_finalize(state, avg, rec, json_path, md_path)
            await db_log_phase(state, "ended", f"rec={rec}")

            # Generate detailed evaluation JSON and push to browser via DataChannel
            evaluation = await generate_full_evaluation(state, scored)
            if evaluation:
                try:
                    payload = json.dumps(
                        {"type": "evaluation", "data": evaluation},
                        ensure_ascii=False,
                    ).encode("utf-8")
                    # Use reliable=True (works in all LiveKit Python SDK versions).
                    # kind=rtc.DataPacketKind.RELIABLE fails because the enum
                    # value is 'KIND_RELIABLE' not 'RELIABLE' in this SDK.
                    await self._room.local_participant.publish_data(
                        payload,
                        reliable=True,
                    )
                    logger.info("[EVAL] Evaluation sent to browser via DataChannel")
                except Exception as exc:
                    logger.warning(f"[EVAL] Could not send evaluation to browser: {exc}")
        except Exception as exc:
            logger.error(f"[FINALIZE] Error: {exc}")

        # FIX 5: Let goodbye TTS finish, then HARD CLOSE the session
        await asyncio.sleep(TTS_DRAIN_S)
        logger.info("[SHUTDOWN] Disconnecting agent from room...")
        if state.session_closed:
            return
        state.session_closed = True
        try:
            # This causes the browser's ParticipantDisconnected event to fire
            await self.session.aclose()
        except Exception as exc:
            logger.warning(f"[SHUTDOWN] aclose: {exc}")
        try:
            await self._room.disconnect()
        except Exception as exc:
            logger.warning(f"[SHUTDOWN] disconnect: {exc}")
        logger.info("[DONE] Session complete.")

    # ── Audio helpers ──────────────────────────────────────────────────────────
    async def _start_recording(self) -> None:
        state = self._state
        path  = _audio_path(state.interview_id, state.question_index)
        self._recorder = AnswerAudioRecorder(self._room, path)
        await self._recorder.start()
        logger.debug(f"[AUDIO] Recording → {path.name}")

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

# LOGIC-T3 FIX: read from .env — stays in sync with token_server.py's AGENT_NAME
_AGENT_NAME = os.getenv("AGENT_NAME", "simple-interviewer")


@server.rtc_session(agent_name=_AGENT_NAME)
async def session_handler(ctx: JobContext) -> None:
    # ── FIX 1: Read metadata dispatched by token_server.py ───────────────────
    meta: dict = {}
    raw_meta = getattr(ctx.job, "metadata", None) or ""
    if raw_meta:
        try:
            meta = json.loads(raw_meta)
        except Exception:
            logger.warning(f"[META] Could not parse job metadata: {raw_meta[:200]}")

    candidate_name = meta.get("candidate", "").strip() or _DEFAULT_CANDIDATE
    role_title     = meta.get("job_title", "").strip() or _DEFAULT_ROLE
    resume_text    = meta.get("resume_text", "").strip()
    interviewer    = meta.get("interviewer", "").strip() or _DEFAULT_INTERVIEWER

    state = SessionState(
        candidate_name = candidate_name,
        role_title     = role_title,
        company_name   = _DEFAULT_COMPANY,
        interviewer    = interviewer,
        resume_text    = resume_text,
    )

    logger.info(
        f"[SESSION] room={ctx.room.name} | interview_id={state.interview_id} | "
        f"{candidate_name} → {role_title} | resume={'yes' if resume_text else 'no'}"
    )

    # FIX 2: Generate questions BEFORE starting session (no event-loop conflict here)
    state.questions = await generate_questions(role_title, resume_text)
    logger.info(f"[QGEN] Using questions: {state.questions}")

    # BUG-3 FIX: Create and validate DB pool BEFORE session.start().
    # If PostgreSQL is down, we log clearly and disable DB (pool=None).
    # The interview still runs; _safe_exec handles None pool gracefully (BUG-4 FIX).
    try:
        state.pool = await make_pool()
    except Exception as pool_exc:
        logger.error(
            f"[DB] Could not connect to PostgreSQL: {pool_exc}\n"
            "Interview will run WITHOUT database persistence."
        )
        state.pool = None

    # BUG-8 FIX: use lk_groq alias (not the groq_sdk alias used for direct API calls)
    # Turn detection: use VAD-only (no MultilingualModel) to avoid TimeoutError on CPU.
    # The silero VAD handles end-of-speech detection; our SILENCE_ADVANCE_S timer
    # in _silence_watcher provides the final answer-flush safety net.
    session = AgentSession[SessionState](
        stt=deepgram.STT(model="nova-3", language="en-US", smart_format=True),
        llm=lk_groq.LLM(model="llama-3.3-70b-versatile", temperature=0.3),
        tts=deepgram.TTS(model="aura-2-pluto-en"),
        vad=silero.VAD.load(),
        userdata=state,
    )

    await session.start(
        room=ctx.room,
        agent=SimpleInterviewAgent(state, ctx.room),
    )


# ── Entry ──────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    agents.cli.run_app(server)