# pyre-ignore-all-errors
# pyright: reportMissingImports=false, reportIndexIssue=false, reportArgumentType=false, reportCallIssue=false, reportGeneralTypeIssues=false, reportOverlappingOverload=false
"""
Simple Interview Agent — Groq question generation + PostgreSQL + LiveKit Agents 1.x
=====================================================================================

FIXES APPLIED (2026-02-25)
--------------------------
  ✅ FIX 1  — Read job_title, resume_text, candidate, interviewer from ctx.job.metadata
               (dispatched by token_server.py).  Falls back to env vars for local dev.
    ✅ FIX 2  — Generate interview questions with Groq LLM from job_title + resume_text
                             at session start.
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

from __future__ import annotations  # type: ignore # pyre-ignore

import asyncio  # type: ignore # pyre-ignore
import hashlib  # type: ignore # pyre-ignore
import json  # type: ignore # pyre-ignore
import logging  # type: ignore # pyre-ignore
import math  # type: ignore # pyre-ignore
import os  # type: ignore # pyre-ignore
import random  # type: ignore # pyre-ignore
import re  # type: ignore # pyre-ignore
import time  # type: ignore # pyre-ignore
import uuid  # type: ignore # pyre-ignore
from dataclasses import dataclass, field  # type: ignore # pyre-ignore
from datetime import datetime, timezone  # type: ignore # pyre-ignore
from pathlib import Path  # type: ignore # pyre-ignore
from typing import Optional, Any  # type: ignore # pyre-ignore

import groq as groq_sdk          # BUG-8/9 FIX: top-level import, never shadowed  # type: ignore # pyre-ignore

import asyncpg  # type: ignore # pyre-ignore
from dotenv import load_dotenv  # type: ignore # pyre-ignore

from livekit import agents, rtc  # type: ignore # pyre-ignore
from livekit.agents import AgentServer, AgentSession, Agent, JobContext  # type: ignore # pyre-ignore
from livekit.plugins import deepgram, groq as lk_groq, silero, bey  # BUG-8 FIX: alias lk_groq  # type: ignore # pyre-ignore
# NOTE: MultilingualModel removed — it times out on CPU-only machines.
# Turn detection is handled entirely by VAD (silero) + our SILENCE_ADVANCE_S timer.

# ══════════════════════════════════════════════════════════════════════════════n
# CONFIG
# ══════════════════════════════════════════════════════════════════════════════
load_dotenv(".env")
logger = logging.getLogger("simple-interview")
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

# INTERVIEW_DURATION_S = 720      # REMOVED: now dynamic based on duration config
TTS_DRAIN_S          = 4.0      # let goodbye TTS finish before disconnecting
# SILENCE_ADVANCE_S    = 8.0      # REMOVED: now dynamic
# MIN_COMMIT_WORDS     = 4        # REMOVED: now dynamic
EOU_THRESHOLD        = 0.15     # unused (MultilingualModel removed)

# PHASE 3: STEP 10 - Updated Config Lookup Tables
QUESTION_COUNT = {
    "10min": 8,
    "15min": 10
}

SILENCE_THRESHOLD = {
    "10min": 5.0,
    "15min": 5.0
}

MIN_ANSWER_WORDS = {
    "10min": 12,
    "15min": 15
}

INTERVIEW_SECONDS = {
    "10min": 600,
    "15min": 900
}

# Env-var fallbacks (used when metadata from token_server is absent)
_DEFAULT_CANDIDATE   = os.getenv("CANDIDATE_NAME",  "Candidate")
_DEFAULT_ROLE        = os.getenv("INTERVIEW_ROLE",   "Software Engineer")
_DEFAULT_COMPANY     = os.getenv("COMPANY_NAME",     "the company")
_DEFAULT_INTERVIEWER = os.getenv("INTERVIEWER_NAME", "Lakshmi")

POSTGRES_DSN = os.getenv("POSTGRES_DSN")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip().strip('"').strip("'")

if GROQ_API_KEY:
    try:
        _groq_fp = hashlib.sha256(GROQ_API_KEY.encode("utf-8")).hexdigest()[:8]
        logger.info(
            f"[BOOT] GROQ_API_KEY loaded len={len(GROQ_API_KEY)} fp={_groq_fp}"
        )
    except Exception:
        logger.info(f"[BOOT] GROQ_API_KEY loaded len={len(GROQ_API_KEY)}")
else:
    logger.warning("[BOOT] GROQ_API_KEY is empty")

GROQ_MAX_RETRIES = int(os.getenv("GROQ_MAX_RETRIES", "3"))
GROQ_RETRY_BASE_S = float(os.getenv("GROQ_RETRY_BASE_S", "1.5"))
GROQ_REQUEST_TIMEOUT_S = float(os.getenv("GROQ_REQUEST_TIMEOUT_S", "30"))
GROQ_MAX_RETRY_AFTER_S = float(os.getenv("GROQ_MAX_RETRY_AFTER_S", "15"))

AUDIO_DIR         = Path("/tmp/audio")
OUTPUT_DIR        = Path("/tmp/output")   # all JSON/MD reports land here
AUDIO_SAMPLE_RATE = 16_000
AUDIO_CHANNELS    = 1

_DONE_PHRASES = re.compile(
    r"\b(that('?s| is) (all|it)|done|finished|next( question)?|"
    r"go ahead|what('?s| is) next|anything else|skip( this)?)\b",
    re.IGNORECASE,
)

# #5.3: varied acknowledgements (randomly chosen per question transition)
_ACKNOWLEDGEMENTS = [
    "Thank you for sharing that.",
    "Appreciated — let's keep going.",
    "Got it, great context.",
    "Thanks, that's helpful.",
    "Noted — moving on.",
    "Good, I've captured that.",
    "Interesting perspective — thank you.",
    "Understood, let's continue.",
    "Thanks for elaborating.",
    "Perfect, let's move to the next one.",
]

# #5.6: freeze detection thresholds (seconds of silence AFTER the question TTS finishes)
FREEZE_GENTLE_S  = 25  # "Take your time…" — only after a genuinely long silence
FREEZE_SKIP_S    = 40  # "You can say 'skip'…"
FREEZE_ADVANCE_S = 60  # auto-advance, log no_response

# ── PHASE 3: STEP 17 - Hire Readiness Labels ──────────────────────────────────
HIRE_LABELS = {
    "beginner": ["Not Ready", "Growth Trainee", "Intern Ready", "Entry-Level Ready"],
    "intermediate": ["Needs Training", "Junior Ready", "Mid-Level Ready", "Strong Mid-Level"],
    "advanced": ["Not Senior Yet", "Senior Ready", "Lead Material", "Principal/Architect"]
}

def get_hire_label(difficulty: str, score: float) -> str:
    """Map a score (0-1000) to a difficulty-appropriate label."""
    labels = HIRE_LABELS.get(difficulty, HIRE_LABELS["intermediate"])
    if score < 400: return labels[0]
    if score < 650: return labels[1]
    if score < 850: return labels[2]
    return labels[3]

_QGEN_JSON_KEYS = {
    "questions",
    "question_list",
    "interview_questions",
    "generated_questions",
    "items",
}

_QGEN_STOPWORDS = {
    "about", "above", "after", "again", "against", "all", "also", "am", "an", "and",
    "any", "are", "as", "at", "be", "because", "been", "before", "being", "below",
    "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing",
    "during", "each", "few", "for", "from", "further", "had", "has", "have", "having",
    "he", "her", "here", "hers", "herself", "him", "himself", "his", "how", "i", "if",
    "in", "into", "is", "it", "its", "itself", "just", "me", "more", "most", "my",
    "myself", "no", "nor", "not", "of", "off", "on", "once", "only", "or", "other",
    "our", "ours", "ourselves", "out", "over", "own", "same", "she", "should", "so",
    "some", "such", "than", "that", "the", "their", "theirs", "them", "themselves",
    "then", "there", "these", "they", "this", "those", "through", "to", "too", "under",
    "until", "up", "very", "was", "we", "were", "what", "when", "where", "which",
    "while", "who", "whom", "why", "will", "with", "you", "your", "yours", "yourself",
    "yourselves",
}


def _normalize_duration_type(duration_type: str) -> str:
    value = (duration_type or "").strip().lower()
    if value in QUESTION_COUNT:
        return value
    return "10min"


def _normalize_difficulty_level(difficulty: str) -> str:
    value = (difficulty or "").strip().lower()
    if value in ("beginner", "intermediate", "advanced"):
        return value
    return "intermediate"


def _normalize_question_text(value: Any) -> str:
    text = str(value or "").strip()
    text = re.sub(r"^[\-\*\s]*\d+[\)\.]\s*", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return ""
    if not text.endswith("?"):
        text = text.rstrip(".! ") + "?"
    return text


def _merge_unique_questions(existing: list[str], incoming: list[Any], limit: int) -> None:
    seen = {q.lower().strip() for q in existing}
    for raw in incoming:
        q = _normalize_question_text(raw)
        if not q:
            continue
        key = q.lower().strip()
        if key in seen:
            continue
        seen.add(key)
        existing.append(q)
        if len(existing) >= limit:
            return


def _extract_questions_from_payload(payload: Any) -> list[str]:
    questions: list[str] = []
    queue: list[Any] = [payload]

    while queue and len(questions) < 50:
        current = queue.pop(0)

        if isinstance(current, list):
            _merge_unique_questions(questions, current, 50)
            continue

        if isinstance(current, str):
            if "\n" in current:
                lines = [line.strip() for line in current.splitlines() if line.strip()]
                _merge_unique_questions(questions, lines, 50)
            else:
                _merge_unique_questions(questions, [current], 50)
            continue

        if not isinstance(current, dict):
            continue

        qdict_items: list[tuple[str, Any]] = []
        for key, value in current.items():
            k = str(key).strip().lower()
            if k in _QGEN_JSON_KEYS:
                if isinstance(value, list):
                    _merge_unique_questions(questions, value, 50)
                elif isinstance(value, str):
                    _merge_unique_questions(questions, [value], 50)
                elif isinstance(value, dict):
                    queue.append(value)
            elif k in ("data", "result", "output", "payload") and isinstance(value, (dict, list, str)):
                queue.append(value)
            elif re.fullmatch(r"(?:q|question)_?\d+", k):
                qdict_items.append((k, value))

        if qdict_items:
            qdict_items.sort(key=lambda item: item[0])
            _merge_unique_questions(questions, [v for _, v in qdict_items], 50)

    return questions


def _extract_resume_keywords(job_title: str, resume_text: str, max_terms: int) -> list[str]:
    source = f"{job_title} {resume_text}".lower()
    tokens = re.findall(r"[a-z][a-z0-9_+.#-]{2,}", source)
    counts: dict[str, int] = {}
    for token in tokens:
        clean = token.strip(".-")
        if not clean or clean in _QGEN_STOPWORDS:
            continue
        if clean.isdigit():
            continue
        counts[clean] = counts.get(clean, 0) + 1

    if not counts:
        role_tokens = [t for t in re.split(r"\W+", job_title.lower()) if len(t) >= 3]
        return role_tokens[:max_terms]

    ranked = sorted(counts.items(), key=lambda item: (-item[1], len(item[0]), item[0]))
    return [token.replace("_", " ") for token, _ in ranked[:max_terms]]


def _build_adaptive_local_questions(
    *,
    job_title: str,
    resume_text: str,
    difficulty: str,
    question_count: int,
) -> list[str]:
    role = (job_title or _DEFAULT_ROLE).strip()
    diff = _normalize_difficulty_level(difficulty)
    terms = _extract_resume_keywords(role, resume_text, max_terms=max(question_count * 3, 15))
    if not terms:
        terms = ["problem solving", "debugging", "testing", "system design", "communication"]

    rng = random.Random(f"{role}|{diff}|{len(resume_text)}|{time.time_ns()}")
    rng.shuffle(terms)

    templates_by_diff = {
        "beginner": [
            "What is {topic}, and where is it commonly used in {role} work?",
            "Can you explain the basics of {topic} to someone new to {role}?",
            "What first steps would you take to learn {topic} for a {role} role?",
            "How would you check whether your understanding of {topic} is correct?",
            "What simple example best demonstrates {topic} in practice?",
            "Which mistakes do beginners make with {topic}, and how would you avoid them?",
        ],
        "intermediate": [
            "In a real {role} project, how would you apply {topic} to solve a practical issue?",
            "Describe a debugging workflow you would use when {topic} fails in production.",
            "How would you balance speed and quality when implementing {topic}?",
            "What trade-offs do you evaluate before choosing an approach for {topic}?",
            "How would you validate and test a solution built around {topic}?",
            "How would you explain your {topic} decisions to a cross-functional team?",
        ],
        "advanced": [
            "For a large-scale {role} system, what architecture decisions matter most for {topic}?",
            "What are the key trade-offs between reliability, cost, and latency for {topic}?",
            "How would you design observability and incident response around {topic}?",
            "What failure modes do you expect with {topic}, and how would you mitigate them?",
            "How would you review and challenge an existing implementation of {topic}?",
            "What long-term scaling constraints should be anticipated when using {topic}?",
        ],
    }

    templates = templates_by_diff[diff]
    generated: list[str] = []
    max_iterations = max(question_count * 10, 30)
    for idx in range(max_iterations):
        if len(generated) >= question_count:
            break
        term = terms[idx % len(terms)]
        template = templates[idx % len(templates)]
        candidate = _normalize_question_text(template.format(topic=term, role=role))
        _merge_unique_questions(generated, [candidate], question_count)

    while len(generated) < question_count:
        next_idx = len(generated) + 1
        generic = _normalize_question_text(
            f"Can you walk through a recent {role} problem you solved, including your approach and lessons learned (part {next_idx})?"
        )
        _merge_unique_questions(generated, [generic], question_count)

    return generated[:question_count]


def _extract_json_object(raw_text: str) -> dict:
    """Best-effort JSON object extraction from LLM output."""
    txt = (raw_text or "").strip()
    if not txt:
        raise ValueError("Empty model response")

    # Fast path: pure JSON object
    try:
        parsed = json.loads(txt)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    # If wrapped in markdown/code fences, pull object content
    if "```" in txt:
        parts = txt.split("```")
        for chunk in parts:
            chunk = chunk.strip()
            if chunk.startswith("json"):
                chunk = chunk[4:].strip()
            if chunk.startswith("{") and chunk.endswith("}"):
                try:
                    parsed = json.loads(chunk)
                    if isinstance(parsed, dict):
                        return parsed
                except Exception:
                    pass

    # Last resort: take largest {...} block
    match = re.search(r"\{[\s\S]*\}", txt)
    if not match:
        raise ValueError("No JSON object found in model response")

    parsed = json.loads(match.group(0))
    if not isinstance(parsed, dict):
        raise ValueError("Extracted JSON is not an object")
    return parsed


def _extract_status_code(exc: Exception) -> Optional[int]:
    """Best-effort HTTP status extraction from Groq SDK exceptions."""
    for attr in ("status_code", "status"):
        val = getattr(exc, attr, None)
        if isinstance(val, int):
            return val
        if isinstance(val, str) and val.isdigit() and len(val) == 3:
            try:
                return int(val)
            except Exception:
                pass

    response = getattr(exc, "response", None)
    if response is not None:
        for attr in ("status_code", "status"):
            val = getattr(response, attr, None)
            if isinstance(val, int):
                return val
            if isinstance(val, str) and val.isdigit() and len(val) == 3:
                try:
                    return int(val)
                except Exception:
                    pass

    msg = str(exc)
    match = re.search(r"\b(?:status|code)\D*(\d{3})\b", msg, re.IGNORECASE)
    if not match:
        # Fallback for SDK strings that include a bare HTTP code.
        match = re.search(r"\b([1-5]\d{2})\b", msg)
    if match:
        try:
            return int(match.group(1))
        except Exception:
            return None
    return None


def _is_auth_error(exc: Exception, status_code: Optional[int]) -> bool:
    """Return True for non-retryable auth/config problems."""
    if status_code in (401, 403):
        return True

    msg = str(exc).lower()
    auth_markers = (
        "invalid_api_key",
        "invalid api key",
        "incorrect api key",
        "authentication",
        "unauthorized",
        "forbidden",
        "permission denied",
    )
    return any(marker in msg for marker in auth_markers)


def _extract_retry_after_seconds(exc: Exception) -> Optional[float]:
    """Read retry-after header (or message hint) when present."""
    header_sources: list[Any] = []

    direct_headers = getattr(exc, "headers", None)
    if direct_headers is not None:
        header_sources.append(direct_headers)

    response = getattr(exc, "response", None)
    if response is not None:
        response_headers = getattr(response, "headers", None)
        if response_headers is not None:
            header_sources.append(response_headers)

    for headers in header_sources:
        if not hasattr(headers, "get"):
            continue
        retry_after = headers.get("retry-after") or headers.get("Retry-After")
        if retry_after is None:
            continue
        try:
            return float(retry_after)
        except Exception:
            pass

    msg = str(exc)
    match = re.search(r"retry[-_\s]?after\D*([0-9]+(?:\.[0-9]+)?)", msg, re.IGNORECASE)
    if match:
        try:
            return float(match.group(1))
        except Exception:
            return None
    return None


def _repair_json_wrapper_once(raw_text: str) -> Optional[str]:
    """Single repair pass for malformed wrapper text around a JSON object."""
    txt = (raw_text or "").strip()
    if not txt:
        return None

    if "```" in txt:
        chunks = [chunk.strip() for chunk in txt.split("```") if chunk.strip()]
        json_like = [c[4:].strip() if c.startswith("json") else c for c in chunks]
        json_like = [c for c in json_like if "{" in c]
        if json_like:
            txt = max(json_like, key=len)

    first_obj = txt.find("{")
    if first_obj < 0:
        return None

    candidate = txt[first_obj:]
    last_obj = candidate.rfind("}")
    if last_obj >= 0:
        candidate = candidate[: last_obj + 1]

    open_sq = candidate.count("[")
    close_sq = candidate.count("]")
    if close_sq < open_sq:
        candidate += "]" * (open_sq - close_sq)

    open_curly = candidate.count("{")
    close_curly = candidate.count("}")
    if close_curly < open_curly:
        candidate += "}" * (open_curly - close_curly)

    candidate = candidate.strip()
    if not candidate or candidate == txt:
        return None
    return candidate


def _is_retryable_status(status_code: Optional[int]) -> bool:
    if status_code is None:
        return True
    if status_code == 429:
        return True
    return status_code in (408, 425, 500, 502, 503, 504)


async def _groq_json_completion(
    *,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int,
    temperature: float,
    context_tag: str,
) -> dict:
    """Groq completion with retries and robust JSON extraction."""
    if not GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY is not configured")

    last_error: Exception | None = None
    client = groq_sdk.AsyncGroq(api_key=GROQ_API_KEY)
    started_at = time.monotonic()

    for attempt in range(1, GROQ_MAX_RETRIES + 1):
        attempt_started = time.monotonic()
        try:
            resp = await asyncio.wait_for(
                client.chat.completions.create(
                    model=model,
                    messages=messages,
                    max_tokens=max_tokens,
                    temperature=temperature,
                    response_format={"type": "json_object"},
                ),
                timeout=GROQ_REQUEST_TIMEOUT_S,
            )
            raw = (resp.choices[0].message.content or "").strip()

            try:
                return _extract_json_object(raw)
            except Exception as decode_exc:
                repaired = _repair_json_wrapper_once(raw)
                if repaired is None:
                    raise RuntimeError(f"decode.parse_failed: {decode_exc}") from decode_exc

                logger.warning(
                    f"[{context_tag}] decode.parse_failed on attempt {attempt}; "
                    "running single JSON wrapper repair pass"
                )
                try:
                    parsed = _extract_json_object(repaired)
                    logger.info(
                        f"[{context_tag}] decode.repair_pass succeeded on attempt {attempt}"
                    )
                    return parsed
                except Exception as repair_exc:
                    raise RuntimeError(f"decode.repair_failed: {repair_exc}") from repair_exc
        except asyncio.TimeoutError as exc:
            last_error = RuntimeError(
                f"request.timeout after {GROQ_REQUEST_TIMEOUT_S:.1f}s"
            )
            elapsed_ms = int((time.monotonic() - attempt_started) * 1000)
            logger.warning(
                f"[{context_tag}] Groq attempt {attempt}/{GROQ_MAX_RETRIES} failed "
                f"stage=request status=timeout elapsed_ms={elapsed_ms}: {last_error}"
            )
            if attempt < GROQ_MAX_RETRIES:
                delay = min(8.0, GROQ_RETRY_BASE_S * (1.8 ** (attempt - 1)))
                await asyncio.sleep(delay)
                continue
            break
        except Exception as exc:
            last_error = exc
            status_code = _extract_status_code(exc)
            elapsed_ms = int((time.monotonic() - attempt_started) * 1000)
            stage = "decode" if "decode." in str(exc) else "request"
            is_auth = _is_auth_error(exc, status_code)
            logger.warning(
                f"[{context_tag}] Groq attempt {attempt}/{GROQ_MAX_RETRIES} failed "
                f"stage={stage} status={status_code if status_code is not None else 'unknown'} "
                f"elapsed_ms={elapsed_ms}: {exc}"
            )

            if is_auth:
                raise RuntimeError(
                    f"[{context_tag}] Groq authentication failed. "
                    "Check interview-agent GROQ_API_KEY env value in ECS task definition/service."
                ) from exc

            can_retry = attempt < GROQ_MAX_RETRIES and _is_retryable_status(status_code)
            if can_retry:
                retry_after = _extract_retry_after_seconds(exc) if status_code == 429 else None
                if retry_after is not None:
                    delay = min(GROQ_MAX_RETRY_AFTER_S, max(0.0, retry_after))
                else:
                    delay = min(8.0, GROQ_RETRY_BASE_S * (1.8 ** (attempt - 1)))
                await asyncio.sleep(delay)
                continue
            break

    total_ms = int((time.monotonic() - started_at) * 1000)
    raise RuntimeError(
        f"[{context_tag}] Groq failed after {GROQ_MAX_RETRIES} attempts "
        f"(elapsed_ms={total_ms}): {last_error}"
    )


# ══════════════════════════════════════════════════════════════════════════════
# QUESTION GENERATION  (Groq LLM at session start)
# ══════════════════════════════════════════════════════════════════════════════

async def generate_questions(job_title: str, resume_text: str, difficulty: str, duration_type: str) -> list[str]:
    """
    Generate interview questions tailored to the job, resume, and difficulty level.
    """
    duration_key = _normalize_duration_type(duration_type)
    difficulty_key = _normalize_difficulty_level(difficulty)
    question_count = QUESTION_COUNT.get(duration_key, QUESTION_COUNT["10min"])

    resume_section = (
        f"\nCandidate resume keywords/summary:\n{resume_text.strip()[:3000]}"  # type: ignore # pyre-ignore
        if resume_text and resume_text.strip()
        else "\n(No resume provided — generate general questions for the role.)"
    )

    # Difficulty rules
    difficulty_rules = {
        "beginner": (
            "- Ask foundational, definitional questions.\n"
            "- No system design. Simple language.\n"
            "- Format: 'What is X?', 'How does Y work?'"
        ),
        "intermediate": (
            "- Ask applied, practical questions.\n"
            "- Include scenario-based debugging.\n"
            "- Expect specific examples from their experience."
        ),
        "advanced": (
            "- Ask architectural and system design questions.\n"
            "- Focus on trade-offs, scaling, and high-level reasoning.\n"
            "- Expect depth and maturity."
        )
    }[difficulty_key]

    # Build an example JSON array for the prompt to ensure parsing works
    json_example = '{"questions": ["Question 1?", "Question 2?", "Question 3?"]}'

    prompt = (
        f"You are a senior technical recruiter. Carefully analyze the {job_title} role and the provided resume keywords.\n"
        f"Generate exactly {question_count} interview questions.\n"
        f"Target Session: {duration_key} | Target Difficulty: {difficulty_key.upper()}\n\n"
        f"DIFFICULTY CONTROLS:\n{difficulty_rules}\n\n"
        f"CANDIDATE CONTEXT:\n{resume_section}\n\n"
        "STRICT REQUIREMENTS:\n"
        f"- You MUST generate exactly {question_count} questions.\n"
        "- Tailor EVERY question to the specific skills found in the resume or the job title.\n"
        "- Avoid generic questions; use keywords like specific languages, frameworks, or tools mentioned.\n"
        "- Each question must be a single, natural-sounding sentence ending with '?'.\n"
        f"- Format the output as a valid JSON object: {json_example}\n"
        "- No markdown, no pre-text, no post-text."
    )

    generated_questions: list[str] = []

    if not GROQ_API_KEY:
        logger.error("[QGEN] GROQ_API_KEY missing. Cannot generate questions.")
        return []

    try:
        initial_payload = await _groq_json_completion(
            model="llama-3.3-70b-versatile",
            messages=[
                {
                    "role": "system",
                    "content": "Return only a strict JSON object with the key 'questions' as an array of interview questions.",
                },
                {"role": "user", "content": prompt},
            ],
            max_tokens=2048,
            temperature=0.55,
            context_tag="QGEN",
        )
        _merge_unique_questions(
            generated_questions,
            _extract_questions_from_payload(initial_payload),
            question_count,
        )
    except Exception as exc:
        logger.error(f"[QGEN] Groq generation failed: {exc}")
        return []

    if len(generated_questions) < question_count:
        logger.warning(
            f"[QGEN] Groq returned fewer questions than requested: "
            f"{len(generated_questions)}/{question_count}."
        )

    final_questions = generated_questions[:question_count]
    logger.info(
        f"[QGEN] Generated {len(final_questions)} questions for '{job_title}' "
        f"({duration_key}/{difficulty_key})"
    )
    return final_questions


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
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    duration         TEXT          DEFAULT '10min',      -- NEW
    difficulty       TEXT          DEFAULT 'intermediate' -- NEW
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
    # FIX 10: Redact password from logs
    safe_dsn = re.sub(r":([^@]+)@", ":***@", POSTGRES_DSN or "")
    logger.info(f"[DB] Pool ready → {safe_dsn}")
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
                    interview_id, context, str(exc)[:1000],  # type: ignore # pyre-ignore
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

# ══════════════════════════════════════════════════════════════════════════════
# HELPERS
# ══════════════════════════════════════════════════════════════════════════════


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

# Recording disabled by request.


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
    duration:       str   = "10min"         # "3min" | "5min" | "10min" | "15min"
    difficulty:     str   = "intermediate"  # "beginner" | "intermediate" | "advanced"

    # derived runtime values
    duration_s:          int   = 600
    total_questions_req: int   = 5
    silence_advance_s:    float = 12.0
    min_answer_words:     int   = 15

    # Per-session FREEZE thresholds (scaled dynamically in session_handler)
    freeze_gentle_s:  float = 25.0   # seconds of silence before gentle nudge
    freeze_skip_s:    float = 40.0   # seconds before skip suggestion
    freeze_advance_s: float = 60.0   # seconds before auto-advance

    questions:       list[str]        = field(default_factory=list)
    question_index:  int              = 0

    # answer_buffer accumulates raw STT fragments; flushed as ONE answer per question
    answer_buffer:   list[str]        = field(default_factory=list)
    last_speech_at:  float            = 0.0
    # Driven by user_input_transcribed event (the ONLY reliable mechanism in Agents 1.4.4)
    user_currently_speaking: bool     = False
    # Set to True while the agent is generating or speaking a question/nudge.
    # Silence watcher MUST NOT fire while this is True.
    agent_generating: bool            = False
    # FIX 4: reliable flag for llm_node intercept — avoids fragile string search
    manual_reply_active: bool         = False

    # Race condition protection
    flushed_for_q:            int   = -1   # question index that was last fully flushed
    short_answer_nudge_for_q: int   = -1   # question index that already got the "say more" nudge
    is_counting_down: bool            = True  # Ignore user turns during startup/beep
    entered:          bool            = False # Prevent duplicate on_enter runs
    greeting_sent:    bool            = False
    q_asked_at:       float           = 0.0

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
             started_at, status, duration_limit_s, total_questions,
             duration, difficulty)
        VALUES ($1,$2,$3,$4,$5,'in_progress',$6,$7,$8,$9)
        """,
        state.interview_id, state.candidate_name, state.role_title,
        state.company_name, _now_dt(), state.duration_s, len(state.questions),
        state.duration, state.difficulty,
        interview_id=state.interview_id, context="interviews_insert",
    )
    logger.info(f"[DB] Interview row created | id={state.interview_id} | {state.duration}/{state.difficulty}")


async def db_save_answer(state: SessionState, record: AnswerRecord) -> None:
    await _safe_exec(
        state.pool,
        """
        INSERT INTO answers
            (interview_id, question_num, phase, question,
             asr_text, word_count, answered_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        """,
        record.interview_id, record.question_num, record.phase,
        record.question, record.asr_text, record.word_count,
        _now_dt(),
        interview_id=record.interview_id,
        context=f"answers_insert_q{record.question_num}",
    )
    logger.info(f"[DB] Answer saved | Q{record.question_num} | {record.word_count}w | '{record.asr_text[:60]}'")  # type: ignore # pyre-ignore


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
        _now_dt(), len(state.answers), round(avg, 2), rec,  # type: ignore # pyre-ignore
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
            return skills[:4] + ["communication"]  # type: ignore # pyre-ignore
    return _DEFAULT_SKILLS[:4] + ["communication"]  # fallback  # type: ignore # pyre-ignore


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
    # #5.9: pad missing skills with 1.0 (minimal observed) instead of 5.0 to avoid inflating partial sessions
    scores  = (skill_scores + [1.0] * 5)[:5]   # pad to 5 in case of missing  # type: ignore # pyre-ignore
    raw = sum(s * w for s, w in zip(scores, weights)) / sum(weights)
    return round(raw, 1)  # type: ignore # pyre-ignore


def _heuristic_answer_score(text: str, word_count: int) -> int:
    """Fallback 1-5 score when LLM scoring is unavailable."""
    cleaned = (text or "").strip().lower()
    if not cleaned or cleaned in ("(no answer)", "skip", "don't know", "dont know"):
        return 1

    if word_count >= 60:
        return 5
    if word_count >= 35:
        return 4
    if word_count >= 18:
        return 3
    if word_count >= 8:
        return 2
    return 1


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
        data = await _groq_json_completion(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=2048,
            temperature=0,
            context_tag="SCORE",
        )

        items = data.get("scores", [])
        if not isinstance(items, list) or len(items) == 0:
            raise ValueError("schema.scores_array_missing")

        for i, record in enumerate(state.answers):
            entry = items[i] if i < len(items) else {}
            if not isinstance(entry, dict):
                entry = {}
            record.score = max(1, min(5, int(entry.get("score", 3))))
            record.score_reason = str(entry.get("reason", "")).strip() or "Scored by LLM"
            depth_value = str(entry.get("depth", "adequate")).strip().lower()
            record.depth = depth_value if depth_value in ("shallow", "adequate", "deep") else "adequate"
            await db_update_score(state, record)
            scored_dicts.append(_rec_dict(record))

        logger.info(f"[SCORE] Done — {len(scored_dicts)} scored.")
    except Exception as exc:
        logger.error(f"[SCORE] Hard failure (no fallback): {exc}")
        raise

    return scored_dicts


def _rec_dict(r: AnswerRecord) -> dict:
    return {
        "question_num": r.question_num,
        "question":     r.question,
        "answer":       r.asr_text,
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
    iid = state.interview_id[:8]  # type: ignore # pyre-ignore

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
    # User Request: Lower gate to 1 answer to allow partial scoring
    MIN_ANSWERS_FOR_VERDICT = 1
    MIN_COVERAGE_FOR_VERDICT = 0.10   # 10 % (allows 1/8 questions)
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
        "duration_s":     state.duration_s,
        "total_answers":  len(scored),
        "answers_scored": num_ans,
        "coverage_ratio": round(coverage_ratio, 2),  # type: ignore # pyre-ignore
        "raw_average_score":        round(raw_avg, 2),  # type: ignore # pyre-ignore
        "normalised_average_score": round(normalised_avg, 2),  # type: ignore # pyre-ignore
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
    Generates a structured evaluation payload.
    """
    if not state.answers:
        raise RuntimeError("[EVAL] No answers present for evaluation")

    if not GROQ_API_KEY:
        raise RuntimeError("[EVAL] GROQ_API_KEY missing")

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
    # Thresholds relaxed to allow 1/8 question scoring
    enough_data = num_a >= 1 and coverage_ratio >= 0.10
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

    # PHASE 3: STEP 16 - Difficulty-specific Rubrics
    rubric = {
        "beginner": (
            "SCORING RUBRIC (BEGINNER LEVEL):\n"
            "- 1.0-4.0: Struggles with basic definitions or syntax.\n"
            "- 5.0-7.0: Understands 'how' things work but lacks practical 'why'.\n"
            "- 8.0-10.0: Strong foundational knowledge, ready for entry-level tasks."
        ),
        "intermediate": (
            "SCORING RUBRIC (INTERMEDIATE LEVEL):\n"
            "- 1.0-4.0: Technical gaps in core tools or lack of specific project examples.\n"
            "- 5.0-7.5: Good practical knowledge, can solve problems but maybe not architectural ones.\n"
            "- 8.0-10.0: Excellent depth, strong problem-solving and debugging experience."
        ),
        "advanced": (
            "SCORING RUBRIC (ADVANCED LEVEL):\n"
            "- 1.0-5.0: Fails to discuss trade-offs, architecture, or scaling correctly.\n"
            "- 6.0-8.0: Solid senior profile; understands system design but might miss edge cases.\n"
            "- 9.0-10.0: Expert level; deep trade-off reasoning, high architectural maturity."
        )
    }[state.difficulty]

    # PHASE 3: STEP 17 - Contextual hire labels 
    allowed_hire_labels = ", ".join(HIRE_LABELS[state.difficulty] + ["Undetermined"])

    # BUG-5 FIX: Build prompt with string concatenation to avoid f-string brace
    # conflicts. The JSON field descriptions contain { } which Python's f-string
    # tries to interpolate, causing KeyError or malformed prompts.
    # We use a plain string with explicit variable substitution only where needed.
    prompt = (
        "You are a senior technical interviewer. Evaluate the following interview "
        "and return a single valid JSON object.\n\n"
        "INTERVIEW DETAILS:\n"
        f"- Role: {state.role_title} | Difficulty: {state.difficulty.upper()}\n"
        f"- Candidate: {state.candidate_name}\n"
        f"- Interview ID: {state.interview_id}\n"
        f"- Total questions: {num_q} | Answered: {num_a} | Coverage: {coverage_pct}\n"
        f"- Duration: {state.duration_s // 60} minutes | Timestamp: {now}\n"
        f"{rubric}\n"
        + (gating_note + "\n" if gating_note else "")
        + "\nFULL TRANSCRIPT:\n"
        f"{qa_block}\n\n"
        "Return a JSON object with exactly these 10 top-level keys:\n\n"
        '"interview_metadata": object with keys: '
        f'interview_id (string "{state.interview_id}"), '
        f'candidate_role (string "{state.role_title}"), '
        f'interviewer_difficulty (string "{state.difficulty}"), '
        "experience_level (one of: Fresher, Junior, Mid, Senior — infer from the transcript), "
        f"interview_duration_minutes (integer {state.duration_s // 60}), "
        f"total_questions (integer {num_q}), answered_questions (integer {num_a}), "
        f'coverage_percentage (string "{coverage_pct}"), '
        f'evaluation_timestamp (string "{now}")\n\n'
        '"evaluation_status": string — use "ok" if coverage >= 50%, "partial" if coverage is between 10% and 50%, or "insufficient_data" if no answers were given.\n\n'
        '"overall_evaluation": object with keys: '
        "final_score (number 0.0-10.0 — score quality and depth only from the transcript; "
        "do not scale by question count because coverage penalty is applied later), "
        "verdict (one of: Needs Improvement, Average, Good, Excellent, Partial, Undetermined — "
        "use Partial if evaluation_status is partial, and Undetermined if insufficient_data), "
        f"hire_readiness (one of: {allowed_hire_labels}), "
        "confidence_level (one of: Low, Medium, High), "
        "communication_level (one of: Low, Medium, High), "
        "technical_depth (one of: Low, Medium, High)\n\n"
        f'"skill_assessment": object with EXACTLY these 5 snake_case keys: {skills_desc}. '
        "Each value is: score (integer 1-10, use null if there is no evidence), "
        "notes (string with one sentence based only on what was said)\n\n"
        '"strengths": array of exactly 3 strings — specific strengths from the transcript '
        '(write "Limited data" if partial, "Insufficient data" if not enough answers)\n\n'
        '"weaknesses": array of exactly 3 strings — specific weaknesses from the transcript '
        '(write "Limited data" if partial, "Insufficient data" if not enough answers)\n\n'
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
        "2. SCORING FOCUS: Evaluate reasoning quality, communication clarity, and technical depth shown in the transcript.\n"
        f"3. The skill_assessment must use EXACTLY these 5 keys and no others: {skills_desc}\n"
        "4. Speech has ASR errors — be fair and generous in scoring.\n"
        '5. If evaluation_status is partial, verdict must be "Partial". If insufficient_data, set verdict to "Undetermined".\n'
        "6. Keep final_score proportional to both quality and coverage; partial coverage should not receive top-end scores.\n"
        "7. Return ONLY the JSON object. No markdown, no code fences, no commentary.\n"
        "8. Every JSON object closes with a curly brace. Every array closes with a square bracket."
    )

    try:
        data = await _groq_json_completion(
            model="llama-3.3-70b-versatile",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=2500,
            temperature=0,
            context_tag="EVAL",
        )

        if not isinstance(data, dict):
            raise ValueError("schema.root_not_object")
        if not isinstance(data.get("interview_metadata"), dict):
            raise ValueError("schema.missing_interview_metadata")
        if "overall_evaluation" not in data or not isinstance(data.get("overall_evaluation"), dict):
            raise ValueError("schema.missing_overall_evaluation")
        if not isinstance(data.get("skill_assessment"), dict):
            raise ValueError("schema.missing_skill_assessment")

        # ── Fix 4: Apply experience-level weighting post-hoc ─────────────────
        exp_level = (
            data.get("interview_metadata", {})
                .get("experience_level", "Mid")
        )
        sa = data.get("skill_assessment", {})
        skill_raw_scores = [
            (sa.get(sk, {}) or {}).get("score") or 1
            for sk in role_skills
        ]
        weighted = _weighted_score(skill_raw_scores, exp_level)

        # Inject the weighted score and gating status into the returned data
        if "overall_evaluation" in data:
            # ── Quality-first scoring with gentle coverage damping ────────────────
            # coverage_damping uses sqrt so a 3/8 session (37%) gets 0.61× penalty,
            # not a harsh linear 0.37×. This rewards quality on partial sessions.
            # Full session (8/8) = 1.0× (no penalty).
            coverage_damping = math.sqrt(coverage_ratio)  # 0.0 – 1.0
            quality_score    = weighted * coverage_damping  # 0.0 – 10.0

            # Scale individual skill scores to 0-1000
            for sk in sa:
                if isinstance(sa[sk], dict) and "score" in sa[sk]:
                    if sa[sk]["score"] is not None:
                        sa[sk]["score"] = round(float(sa[sk]["score"]) * 100)

            final_score_1000 = round(quality_score * 100)
            data["overall_evaluation"]["final_score"]          = final_score_1000
            data["overall_evaluation"]["weighted_skill_score"] = weighted
            data["overall_evaluation"]["coverage_damping"]     = round(coverage_damping, 3)
            data["overall_evaluation"]["hire_readiness_label"] = get_hire_label(state.difficulty, final_score_1000)
            
        data["evaluation_status"]  = data.get("evaluation_status", "ok" if enough_data else "insufficient_data")
        data["coverage_ratio"]     = round(coverage_ratio, 2)  # type: ignore # pyre-ignore
        data["role_skills_used"]   = role_skills
        data["experience_weights"] = _EXPERIENCE_WEIGHTS.get(exp_level, _EXPERIENCE_WEIGHTS["default"])

        logger.info(
            f"[EVAL] Generated for '{state.candidate_name}' | "
            f"exp={exp_level} | weighted={weighted:.2f} | "
            f"coverage={coverage_pct} | damping={data.get('overall_evaluation',{}).get('coverage_damping','?')} | "
            f"final_score={data.get('overall_evaluation',{}).get('final_score','?')}/1000 | "
            f"status={data['evaluation_status']}"
        )
        # NOTE: hire_readiness_label already set correctly above — no second pass needed.

        # FIX: Include individual answers for the frontend Answer Review section
        data["individual_answers"] = [
            {"question": a.question, "answer": a.asr_text, "score": a.score}
            for a in state.answers
        ]
        return data
    except Exception as exc:
        logger.error(f"[EVAL] Hard failure (no fallback): {exc}")
        raise


# ══════════════════════════════════════════════════════════════════════════════
# AGENT
# ══════════════════════════════════════════════════════════════════════════════




class SimpleInterviewAgent(Agent):

    def __init__(self, state: SessionState, room: rtc.Room) -> None:
        self._state    = state
        self._room     = room
        self._lock     = asyncio.Lock()
        self._finalize_task: Optional[asyncio.Task] = None  # FIX 5: prevent GC

        super().__init__(
            instructions=(  # type: ignore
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
            allow_interruptions=True,  # type: ignore
        )

    # ─────────────────────────────────────────────────────────────────────────
    # INTERNAL: guarded say() that sets agent_generating around TTS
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
        - Sets agent_generating=True around every say() call so the silence
          watcher ignores this period entirely.
        - Catches RuntimeError (AgentSession is closing) and logs it instead
          of crashing the entire agent process.
        """
        state = self._state
        state.agent_generating = True
        t0 = time.monotonic()
        try:
            # session.say() is fully awaitable — it blocks until the avatar
            # confirms playback is finished (PlaybackFinished event). No extra
            # sleep needed. Adding one would only race with the live pipeline.
            await self.session.say(text, allow_interruptions=allow_interruptions)
            t1 = time.monotonic()
            logger.debug(f"[TTS] Say completed in {t1-t0:.2f}s")
        except RuntimeError as exc:
            # Raised by LiveKit Agents when the session is closing/closed.
            # This is a transient race — log it and continue gracefully.
            logger.warning(f"[TTS] AgentSession closing during say(), skipping: {exc}")
        except Exception as exc:
            logger.error(f"[TTS] Unexpected error in say(): {exc}")
        finally:
            state.agent_generating = False
            if reset_timers:
                _t = time.monotonic()
                state.last_speech_at = _t
                state.q_asked_at     = _t

    # ── Master LLM Override (FIX 4 — clean flag-based intercept) ─────────────
    # We exclusively manage interview flow via manual say calls.
    # We do not want the LLM to auto-reply to user turns.
    def llm_node(self, chat_ctx, tools, model_settings):
        # Always block LLM auto-replies because we use _say for all agent speech
        async def _empty_gen():
            if False: yield ""
        return _empty_gen()

    # ── Entry ──────────────────────────────────────────────────────────────────
    async def on_enter(self) -> None:
        state = self._state
        if state.entered: return
        state.entered = True
        state.started_at     = time.monotonic()

        # NEW: initialize DB entry here (before backup question generation)
        await db_create_interview(state)
        await db_log_phase(state, "greeting", "Session started")

        # Ensure correct questions if not already generated
        if not state.questions:
            state.questions = await generate_questions(
                state.role_title, state.resume_text, state.difficulty, state.duration
            )
        total_qs = len(state.questions)

        # Sound-check logic
        logger.info("[SOUND-CHECK] Triggering beep + audio check")
        
        # Room stability check: wait for local participant to be available.
        # This prevents "local participant not found" errors during start-up speech.
        logger.info("[SOUND-CHECK] Waiting for local participant...")
        for i in range(20):
            try:
                if self._room.local_participant: 
                    logger.info(f"[SOUND-CHECK] Local participant found on attempt {i+1}")
                    break
            except Exception:
                pass
            await asyncio.sleep(0.25)
        
        # Give a small 1s buffer for things to settle after connection
        await asyncio.sleep(1.0)

        # Reset silence timer before first speech
        state.last_speech_at = time.monotonic()

        await self._say(
            "Let's do a quick sound check. Please say something after the beep.", 
            reset_timers=True
        )

        # Give a small pause for the user to grasp the instruction
        await asyncio.sleep(1.2)

        # Beep for sound-check
        try:
            await _publish_dc(self._room, {"type": "beep", "duration_ms": 500})
            await asyncio.sleep(0.8)
        except Exception as e:
            logger.warning(f"[SOUND-CHECK] DC beep failed: {e}")
        
        await asyncio.sleep(3.5)
        # Retry logic: the Bey avatar's PlaybackFinished event can cause a brief
        # session-closing race condition right after the first TTS finishes.
        # Retrying with a short delay reliably works around this timing issue.
        for _attempt in range(3):
            try:
                await self.session.say(
                    f"Great! I can hear you loud and clear. "
                    f"Welcome, {state.candidate_name} — I'm excited to get started. "
                    f"We'll be covering {len(state.questions)} questions tailored to the "
                    f"{state.role_title} role today. Take your time with each answer, "
                    f"and feel free to think out loud. Let's begin!",
                    allow_interruptions=False,
                )
                self._state.last_speech_at = time.monotonic()
                self._state.q_asked_at = time.monotonic()
                break
            except RuntimeError as exc:
                logger.warning(f"[ON-ENTER] say() attempt {_attempt+1}/3 failed: {exc}. Retrying in 2s...")
                await asyncio.sleep(2.0)
            except Exception as exc:
                logger.error(f"[ON-ENTER] say() attempt {_attempt+1}/3 unexpected error: {exc}")
                break
        await asyncio.sleep(1.0)

        # Countdown overlay
        await _publish_dc(self._room, {"type": "countdown", "seconds": 5})
        await asyncio.sleep(5.5)
        
        # CRITICAL FIX: reset timers AFTER countdown before the user starts speaking
        state.is_counting_down = False 
        state.last_speech_at   = time.monotonic()
        state.q_asked_at       = time.monotonic()

        # Start background tasks ONLY after countdown
        asyncio.create_task(self._timer())
        # Added a 15s stability delay before silence watcher starts checking for real
        async def _delayed_watcher():
            await asyncio.sleep(15.0)
            await self._silence_watcher()
        asyncio.create_task(_delayed_watcher())

        # FIX 1: Subscribe to user_input_transcribed — the ONLY hook that fires
        # during active speech in LiveKit Agents 1.4.4. on_user_started_speaking
        # does NOT exist in 1.4.4 and was silently ignored (never called).
        # This keeps last_speech_at fresh so the silence watcher never fires mid-answer.
        @self.session.on("user_input_transcribed")
        def _on_raw_transcript(ev) -> None:
            if self._state.ended or self._state.is_counting_down:
                return
            transcript = (getattr(ev, "transcript", "") or "").strip()
            if transcript:
                self._state.last_speech_at = time.monotonic()
                self._state.user_currently_speaking = True
                logger.debug(f"[STT-RAW] speech detected, last_speech_at updated")

        # FIX: Subscribe to data_received on the ROOM level (Session level doesn't emit this)
        @self._room.on("data_received")
        def _on_data_received(data: rtc.DataPacket) -> None:
            """Handle commands sent from the frontend via DataChannel."""
            try:
                payload = json.loads(data.data.decode("utf-8"))
                p_type = payload.get("type")
                
                logger.info(f"[DC] Packet received: type={p_type}")

                if p_type == "interrupt":
                    logger.info("[DC] Interrupt signal received — stopping agent speech")
                    asyncio.create_task(self.session.interrupt())
                
                elif p_type == "finish":
                    if self._state.ended:
                        return
                    logger.info("[DC] Finish signal received — forcing evaluation")
                    self._state.ended = True
                    self._state.ended_at_utc = datetime.now(timezone.utc).isoformat()
                    self._finalize_task = asyncio.create_task(self._finalize())

            except Exception as exc:
                logger.error(f"[DC-ERROR] Failed to process incoming packet: {exc}")

        # Give progress update to frontend (SYNC INITIAL UI)
        await _publish_dc(self._room, {
            "type": "session_config",
            "duration": state.duration,
            "difficulty": state.difficulty,
            "total_questions": total_qs,
            "interview_seconds": state.duration_s
        })
        await _publish_dc(self._room, {"type": "progress", "answered": 0, "total": total_qs})

        # Start Q1 (recording disabled)

        q = state.questions[0]
        state.last_speech_at   = time.monotonic()
        state.agent_generating = True
        state.greeting_sent    = True
        greeting = (
            f"Hello {state.candidate_name}, welcome to your interview. "
            f"This will be a {state.duration_s // 60}-minute session with {total_qs} questions. "
            f"Let's begin. {q}"
        )
        await self._say(greeting, reset_timers=True)
        logger.info(f"[Q1] Asked | id={state.interview_id}")

        # Removed _on_raw_transcript as we now rely on native VAD min_silence_duration

    # ── FIX 8: Removed on_user_started_speaking / on_user_stopped_speaking ──────
    # These methods do NOT exist in LiveKit Agents 1.4.4 — they are 2.x API only.
    # They were silently ignored (never called), so user_currently_speaking was
    # always False and last_speech_at was never updated during speech.
    # FIX 1 (user_input_transcribed event) now correctly drives both.

    # ── User turn handler ───────────────────────────────────────────────────────
    async def on_user_turn_completed(
        self,
        turn_ctx: agents.llm.ChatContext,
        new_message: agents.llm.ChatMessage,
    ) -> None:
        state = self._state
        
        # Guard: don't process if agent is generating/speaking or interview ended
        if state.ended or state.is_counting_down or state.agent_generating:
            return

        # Min-time guard: wait at least 8 seconds after asking before accepting any turn.
        # This prevents the candidate's first filler words from being counted as a full answer
        # if they spoke immediately over the TTS.
        if time.monotonic() - state.q_asked_at < 8.0:
            logger.debug(f"[TURN] Ignored (too soon after q_asked_at): {time.monotonic() - state.q_asked_at:.1f}s")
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

        state.last_speech_at = time.monotonic()
        
        logger.info(
            f"[TURN] Q{state.question_index+1} | "
            f"{len(text.split())}w | '{text[:80]}'"  # type: ignore # pyre-ignore
        )

        async with self._lock:
            if not state.ended:
                state.answer_buffer.append(text)
                
                # Keyword detection: check if student explicitly signaled they're done
                tail = " ".join(text.lower().split()[-6:])  # type: ignore
                is_skip_explicit = _DONE_PHRASES.search(text) is not None
                
                if is_skip_explicit or any(kw in tail for kw in ["i'm done", "im done", "next question"]):
                     # Only allow keyword advance if it's been at least 8s since Q was asked
                     if time.monotonic() - state.q_asked_at >= 8.0:
                         logger.info(f"[DONE-SIGNAL] Q{state.question_index+1} — student said done keyword")
                         await self._flush_and_advance()

    # ── Silence watcher (safety-net fallback) ──────────────────────────────────
    async def _silence_watcher(self) -> None:
        # Track which nudge stage we've delivered per question
        freeze_stage: dict = {}  # q_idx -> max stage delivered (0/1/2)

        while not self._state.ended:
            await asyncio.sleep(2.0)
            state = self._state
            if state.ended:
                break

            # CRITICAL: If agent is generating or speaking, block silence watcher entirely
            if state.agent_generating:
                continue

            # If user is actively speaking (handled by user_input_transcribed), skip
            if state.user_currently_speaking:
                state.last_speech_at = time.monotonic()
                
                # Reset the flag so it only stays true if transcription events keep firing
                # (LiveKit 1.4.4 doesn't fire stopped_speaking, so we clear it here manually
                # and let the next on_raw_transcript set it to True again if they are still talking)
                state.user_currently_speaking = False 
                continue

            silent_for   = time.monotonic() - state.last_speech_at
            held_for     = time.monotonic() - state.q_asked_at
            buffer_words = sum(len(s.split()) for s in state.answer_buffer)
            q_idx        = state.question_index
            stage        = freeze_stage.get(q_idx, 0)

            # Must wait at least 8s from when the question was asked before nudging
            min_wait     = time.monotonic() - state.q_asked_at
            if min_wait < 8.0:
                continue

            gentle_thresh  = state.freeze_gentle_s
            skip_thresh    = state.freeze_skip_s
            advance_thresh = state.freeze_advance_s

            # Stage 0 → 1: gentle nudge — ONLY if no words in buffer at all
            if stage < 1 and buffer_words == 0 and silent_for >= gentle_thresh:
                if self._state.ended or self._state.session_closed: break
                freeze_stage[q_idx] = 1
                logger.info(f"[FREEZE-1] Q{q_idx+1} — {silent_for:.0f}s silence, gentle prompt")
                try:
                    await self._say("Take your time, there's no rush.")
                    self._state.last_speech_at = time.monotonic()
                except RuntimeError: break
                continue

            # Stage 1 → 2: suggest skip
            if stage < 2 and buffer_words == 0 and silent_for >= skip_thresh:
                if self._state.ended or self._state.session_closed: break
                freeze_stage[q_idx] = 2
                logger.info(f"[FREEZE-2] Q{q_idx+1} — {silent_for:.0f}s silence, suggest skip")
                try:
                    await self._say("If you'd like to skip this one, just say skip.")
                    self._state.last_speech_at = time.monotonic()
                except RuntimeError: break
                continue

            # Stage X → Advance: Either they blew past the max wait time (advance_thresh) with 0 words,
            # OR they gave a valid answer (>min words) and then went silent for the gentle_thresh.
            if held_for >= 15.0: # Minimum hold time before any advancement
                should_advance = False
                
                # Case A: They answered fully, then stopped talking
                if buffer_words >= state.min_answer_words and silent_for >= gentle_thresh:
                    should_advance = True
                
                # Case B: They gave a partial/short answer, but have been silent for skip_thresh
                elif 0 < buffer_words < state.min_answer_words and silent_for >= skip_thresh:
                    should_advance = True
                    
                # Case C: They never answered at all (0 words) and hit the absolute max timeout
                elif buffer_words == 0 and silent_for >= advance_thresh:
                    should_advance = True

                if should_advance:
                    async with self._lock:
                        if not state.ended and not state.agent_generating:
                            logger.info(
                                f"[SILENCE] {silent_for:.1f}s silent | Q{state.question_index+1} | "
                                f"{buffer_words}w buffered → advancing"
                            )
                            # Only advance if we haven't already
                            if state.flushed_for_q != q_idx:
                                await self._flush_and_advance()


    # ── FIX 3 (corrected): Flush buffer → DB → (maybe) next question ───────────
    async def _flush_and_advance(self) -> None:
        state = self._state
        q_idx = state.question_index

        # Mark this question as in-flight immediately to stop the silence watcher
        # from scheduling a second call before this coroutine finishes.
        state.flushed_for_q = q_idx

        # Snapshot and clear the buffer before any await to prevent double-reads
        buffer_snapshot  = state.answer_buffer.copy()
        state.answer_buffer = []

        combined = re.sub(r"\s+", " ", " ".join(buffer_snapshot).strip())
        words    = combined.split()

        # Detect skipping intent
        is_skip = any(kw in combined.lower() for kw in ["don't know", "skip", "next question"])

        # ── Decide: full answer, soft-accept (already nudged), or first nudge ──
        #
        # Case A: Enough words OR explicit skip → save & advance immediately.
        # Case B: Short answer BUT we already gave one elaboration nudge for this
        #         question → accept whatever we have and advance (don't loop).
        # Case C: Short answer, first time → ask once to elaborate, then wait.

        already_nudged = (state.short_answer_nudge_for_q == q_idx)
        should_commit  = (len(words) >= state.min_answer_words) or is_skip or already_nudged

        logger.info(
            f"[FLUSH] Q{q_idx+1} | {len(words)}w | min={state.min_answer_words} | "
            f"skip={is_skip} | already_nudged={already_nudged} | commit={should_commit}"
        )

        if should_commit:
            # ── Case A/B: Save to DB + advance ───────────────────────────────
            q_num  = q_idx + 1
            record = AnswerRecord(
                interview_id = state.interview_id,
                question_num = q_num,
                question     = state.questions[q_idx],
                asr_text     = combined if combined else "(no answer)",
                word_count   = len(words),
                timestamp    = _now(),
            )
            state.answers.append(record)
            t_db = time.monotonic()
            await db_save_answer(state, record)
            logger.info(
                f"[LATENCY] db_save_answer took {time.monotonic()-t_db:.2f}s | "
                f"Q{q_num} | {len(words)}w"
            )
            logger.info(f"[ANSWER] Q{q_num} committed | {len(words)}w | audio=no")

            # Tell frontend: show "Answer N saved" toast + live Q&A display
            await _publish_dc(self._room, {"type": "answer_saved", "q_num": q_num})
            await _publish_dc(self._room, {
                "type":       "answer_data",
                "q_num":      q_num,
                "question":   record.question,
                "answer":     record.asr_text,
                "word_count": record.word_count,
            })
            await self._advance_question()

        else:
            # ── Case C: first short-answer nudge ─────────────────────────────
            # Mark as nudged so the NEXT silence-watcher call accepts whatever
            # the user says (Case B above) — breaks the re-nudge loop.
            state.short_answer_nudge_for_q = q_idx
            # Restore buffer so new words get appended.
            state.answer_buffer = buffer_snapshot
            # Un-block silence watcher so it can fire again for this question.
            state.flushed_for_q = -1

            logger.warning(
                f"[NUDGE] Q{q_idx+1} short ({len(words)}w < {state.min_answer_words}) "
                "— asking once to elaborate"
            )
            await db_log_phase(
                state, "answer_too_short",
                f"Q{q_idx+1}: {len(words)}w — first elaboration nudge"
            )
            try:
                await self._say("Could you tell me a bit more about that?")
            except Exception:
                pass
            # Reset timers so the user gets a FRESH window after hearing the nudge.
            state.last_speech_at = time.monotonic()
            state.q_asked_at     = time.monotonic()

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
            try:
                await self._say(
                    "Thank you \u2014 I have everything I need. "
                    "Just a moment while I compile your responses."
                )
            except Exception:
                pass
            # #2.6: mark all answered
            await _publish_dc(self._room, {"type": "progress", "answered": total_qs, "total": total_qs})
            # FIX 5: Store reference to prevent GC
            self._finalize_task = asyncio.create_task(self._finalize())
            return

        state.question_index  = next_idx
        state.last_speech_at  = time.monotonic()
        state.agent_generating = True  # Block silence watcher during generation

        # #2.6: send updated progress dot state
        await _publish_dc(self._room, {"type": "progress", "answered": next_idx, "total": total_qs})

        # 2. Skip next recording (removed)
        t_rec_start = time.monotonic()
        t_rec_done = time.monotonic()
        logger.info(f"[LATENCY] start_recording took {t_rec_done - t_rec_start:.2f}s")

        q = state.questions[next_idx]
        await db_log_phase(state, "question_asked", f"Q{next_idx+1}")
        ack = random.choice(_ACKNOWLEDGEMENTS)
        
        await asyncio.sleep(0.4)  # Brief natural pause before next question
        
        # 3. Ask Question (TTS)
        t_tts_start = time.monotonic()
        await self._say(f"{ack} {q}", reset_timers=True)
        t_tts_done = time.monotonic()
        
        # Overall latency for this transition
        logger.info(f"[LATENCY] Total transition to Q{next_idx+1} took {t_tts_done - t_rec_start:.2f}s (TTS playback check: {t_tts_done - t_tts_start:.2f}s)")
        # `_say` with `reset_timers=True` will set `q_asked_at` and `last_speech_at` appropriately.
        logger.info(f"[Q{next_idx+1}] Asked | id={state.interview_id}")

    # ── Hard 2-minute timer ────────────────────────────────────────────────────
    async def _timer(self) -> None:
        await asyncio.sleep(self._state.duration_s)

        state = self._state
        if state.ended:
            return

        logger.info(f"[TIMER] {state.duration_s // 60} minutes up — ending interview.")
        await db_log_phase(state, "timer_fired", f"{state.duration_s // 60}-minute limit reached")

        async with self._lock:
            if state.ended:
                return
            state.ended        = True
            state.ended_at_utc = _now()

            # FIX 3: Force-flush last in-flight answer
            if state.answer_buffer:
                combined   = re.sub(r"\s+", " ", " ".join(state.answer_buffer).strip())
                words      = combined.split()
                state.answer_buffer = []

                if len(words) >= state.min_answer_words:
                    record = AnswerRecord(
                        interview_id = state.interview_id,
                        question_num = state.question_index + 1,
                        question     = state.questions[state.question_index],
                        asr_text     = combined,
                        word_count   = len(words),
                        timestamp    = _now(),
                    )
                    state.answers.append(record)
                    await db_save_answer(state, record)
                    logger.info(f"[TIMER-FLUSH] Last answer saved | {len(words)}w")
            else:
                pass

        logger.info(f"[TIMER] Collected {len(state.answers)} answers.")

        # #5.7: eliminate dead air before scoring — immediately bridge
        await _publish_dc(self._room, {"type": "compiling"})
        await self._say("Thank you — I have everything I need. Just a moment while I compile your responses.")
        await asyncio.sleep(1.0)
        await self._say(
            f"The {state.duration_s // 60}-minute interview is now complete. "
            "Thank you very much for your time today. "
            "Your responses will be evaluated and you will hear back from us soon. Goodbye!"
        )

        # FIX 5: Store reference to prevent GC
        self._finalize_task = asyncio.create_task(self._finalize())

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

            try:
                payload = json.dumps(
                    {"type": "evaluation", "data": evaluation},
                    ensure_ascii=False,
                ).encode("utf-8")
                await self._room.local_participant.publish_data(payload, reliable=True)
                logger.info("[EVAL] Evaluation sent to browser via DataChannel")
            except Exception as exc:
                logger.warning(f"[EVAL] Could not send evaluation to browser: {exc}")
        except Exception as exc:
            logger.error(f"[FINALIZE] Error: {exc}")
            try:
                error_payload = {
                    "type": "evaluation",
                    "data": {
                        "evaluation_status": "error",
                        "error_code": "EVAL_GENERATION_FAILED",
                        "error_message": str(exc)[:500],
                    },
                }
                await self._room.local_participant.publish_data(
                    json.dumps(error_payload, ensure_ascii=False).encode("utf-8"),
                    reliable=True,
                )
                logger.info("[EVAL] Error payload sent to browser")
            except Exception as send_exc:
                logger.warning(f"[EVAL] Could not send error payload: {send_exc}")

        # FIX 5: Send eval FIRST, wait for browser to receive and render it,
        # THEN disconnect the session. A longer wait ensures the DataChannel
        # message is fully received before the room closes.
        await asyncio.sleep(3.0)  # Give browser time to receive & render eval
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

    # ── Audio helpers (Recording disabled) ─────────────────────────────────────


# ══════════════════════════════════════════════════════════════════════════════
# SERVER
# ══════════════════════════════════════════════════════════════════════════════
server = AgentServer()

# LOGIC-T3 FIX: read from .env — stays in sync with token_server.py's AGENT_NAME
_AGENT_NAME = os.getenv("AGENT_NAME", "simple-interviewer")


@server.rtc_session(agent_name=_AGENT_NAME)
async def session_handler(ctx: JobContext) -> None:
    # DIAGNOSTIC: log all attributes of job to ensure we're reading metadata correctly
    job_attrs = {a: str(getattr(ctx.job, a))[:100] for a in dir(ctx.job) if not a.startswith('_')}  # type: ignore # pyre-ignore
    logger.info(f"[JOB-DEBUG] Attributes: {json.dumps(job_attrs)}")

    meta: dict = {}
    raw_meta = getattr(ctx.job, "metadata", None) or ""
    if not raw_meta and hasattr(ctx.job, "metadata"):
        raw_meta = ctx.job.metadata
    
    if raw_meta:
        try:
            meta = json.loads(raw_meta)
        except Exception:
            logger.warning(f"[META] Could not parse job metadata: {raw_meta[:200]}")  # type: ignore # pyre-ignore

    candidate_name = meta.get("candidate", "").strip() or _DEFAULT_CANDIDATE
    role_title     = meta.get("job_title", "").strip() or _DEFAULT_ROLE
    resume_text    = meta.get("resume_text", "").strip()
    interviewer    = meta.get("interviewer", "").strip() or _DEFAULT_INTERVIEWER
    duration       = meta.get("duration", "10min")
    difficulty     = meta.get("difficulty", "intermediate")

    logger.info(f"[META] Raw metadata: {raw_meta}")
    logger.info(f"[META] Parsed: duration={duration}, difficulty={difficulty}")

    state = SessionState(
        candidate_name = candidate_name,
        role_title     = role_title,
        company_name   = _DEFAULT_COMPANY,
        interviewer    = interviewer,
        resume_text    = resume_text,
        duration       = duration,
        difficulty     = difficulty,
    )

    # PHASE 3: STEP 11 - Derived values
    state.duration_s          = INTERVIEW_SECONDS.get(duration, 600)
    state.total_questions_req = QUESTION_COUNT.get(duration, 5)
    state.silence_advance_s   = SILENCE_THRESHOLD.get(duration, 12.0)
    state.min_answer_words    = MIN_ANSWER_WORDS.get(duration, 15)

    # FIX 2: Fixed absolute silence thresholds — feel natural for 10/15-min sessions.
    # The old proportional formula (35% of time-per-Q) produced 26-31s waits which
    # made the agent feel completely broken after every answer.
    # New values:
    #   gentle  =  7s — advance after a COMPLETE answer + short natural pause
    #   skip    = 14s — advance after a SHORT/partial answer + longer pause
    #   advance = 25s — advance when candidate said nothing at all
    state.freeze_gentle_s  = 7.0
    state.freeze_skip_s    = 6.0   # was 14s — after partial answer, 6s silence is enough to advance
    state.freeze_advance_s = 25.0
    logger.info(
        f"[FREEZE] Fixed thresholds for {duration}: "
        f"gentle={state.freeze_gentle_s:.0f}s skip={state.freeze_skip_s:.0f}s "
        f"advance={state.freeze_advance_s:.0f}s"
    )

    logger.info(
        f"[SESSION] room={ctx.room.name} | interview_id={state.interview_id} | "
        f"{candidate_name} → {role_title} | resume={'yes' if resume_text else 'no'}"
    )

    # FIX 2: Generate questions BEFORE starting session (no event-loop conflict here)
    state.questions = await generate_questions(role_title, resume_text, difficulty, duration)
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

    # FIX 6: VAD min_silence_duration reduced from 3.0 → 1.2s
    # 3s added 9s of dead air per interview (3 Qs × 3s delay).
    # 1.2s is the sweet spot: catches natural breathing pauses without
    # cutting off mid-thought. Compensated by 1.5s delay in _advance_question.
    session = AgentSession[SessionState](
        stt=deepgram.STT(model="nova-3", language="en-US", smart_format=True),
        llm=lk_groq.LLM(model="llama-3.3-70b-versatile", temperature=0.1),
        tts=deepgram.TTS(model="aura-2-arcas-en"),
        vad=silero.VAD.load(min_silence_duration=1.2),
        userdata=state,
    )

    # Avatar is optional. If BEY_API_KEY is missing or avatar startup fails,
    # continue in voice-only mode instead of crashing the whole interview.
    bey_api_key = (os.getenv("BEY_API_KEY") or "").strip()
    avatar_id = os.getenv("BEY_AVATAR_ID")
    if not bey_api_key:
        logger.warning("[AVATAR] BEY_API_KEY is not set. Running interview in voice-only mode.")
    else:
        try:
            avatar = bey.AvatarSession(
                avatar_id=avatar_id,
                api_key=bey_api_key,
            )
            await avatar.start(session, room=ctx.room)   # MUST be before session.start()
            logger.info(f"[AVATAR] Beyond Presence avatar joined | avatar_id={avatar_id}")
        except Exception as avatar_exc:
            logger.warning(
                f"[AVATAR] Failed to start avatar session ({avatar_exc}). "
                "Falling back to voice-only mode."
            )

    # BUG-2: Set is_counting_down=True securely before start()
    state.is_counting_down = True

    # LATENCY & CONNECTION-FIX: Retry loop for room connection.
    # The 'region fetch timeout' in logs indicates unstable network.
    # We retry up to 5 times with exponential backoff.
    max_room_retries = 5
    for attempt in range(1, max_room_retries + 1):
        try:
            logger.info(f"[SESSION] Attempt {attempt}/{max_room_retries} to start session...")
            await session.start(
                room=ctx.room,
                agent=SimpleInterviewAgent(state, ctx.room),
            )
            logger.info(f"[SESSION] ✅ Success on attempt {attempt}")
            break
        except Exception as e:
            if attempt == max_room_retries:
                logger.error(f"[SESSION] ❌ Final attempt failed: {e}")
                raise
            wait_time = attempt * 2  # 2s, 4s, 6s, 8s
            logger.warning(f"[SESSION] ⚠ Attempt {attempt} failed: {e}. Retrying in {wait_time}s...")
            await asyncio.sleep(wait_time)


# ── Entry ──────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    agents.cli.run_app(server)