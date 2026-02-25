"""
Real Interviewer Voice Agent — Final Production Build
=====================================================
LiveKit Agents 1.x  |  Deepgram STT/TTS  |  Ollama LLM (llama3.2)

ARCHITECTURE PRINCIPLES (from previous iteration):
  - LLM has ZERO tools. It only speaks.
  - Python state machine drives all flow via on_user_speech_committed.
  - asyncio.Lock enforces one question-answer cycle at a time.
  - Only raw STT text is ever stored. LLM output is never recorded.
  - Hard word-count gate filters filler responses.
  - Phase counters are Python ints, not LLM decisions.

NEW FIXES IN THIS BUILD (8 termination + scoring bugs + hard time limit):
  Bug 1  (no termination)         → session.aclose() called after TTS finishes goodbye
  Bug 2  (no END state)           → Phase.ENDED added; all STT input blocked after it
  Bug 3  (score not stored)       → ScoreRecord dataclass with structured JSON output
  Bug 4  (score only spoken)      → score comes ONLY from gpt-4o-mini JSON, never LLM speech
  Bug 5  (no scoring pipeline)    → _run_scoring_pipeline() evaluates every answer programmatically
  Bug 6  (no session cleanup)     → _shutdown() cancels session after TTS drain delay
  Bug 7  (user talks forever)     → Phase.ENDED causes on_user_speech_committed to return immediately
  Bug 8  (report/feedback gap)    → report reads from ScoreRecord objects, same source as evaluation
  Time limit                      → _time_limit_watchdog() forces CLOSING after INTERVIEW_TIME_LIMIT_S seconds

SETUP
-----
pip install "livekit-agents[deepgram,silero,turn-detector,openai]~=1.0" openai python-dotenv

Ollama must be running locally:
  ollama serve
  ollama pull llama3.2

.env variables:
  LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET
  DEEPGRAM_API_KEY
  OPENAI_API_KEY      <- scoring pipeline (gpt-4o-mini). If missing, scores default to 3.
  OLLAMA_BASE_URL     <- default: http://localhost:11434/v1
  COMPANY_NAME, INTERVIEW_ROLE, INTERVIEW_CANDIDATE
  INTERVIEW_TIME_LIMIT_S  <- seconds, default 900 (15 min)
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from dataclasses import asdict, dataclass, field
from datetime import datetime
from enum import Enum, auto
from typing import Optional

import time
from dotenv import load_dotenv
from openai import AsyncOpenAI

from livekit import agents
from livekit.agents import AgentServer, AgentSession, Agent, JobContext
from livekit.plugins import deepgram, openai as lk_openai, silero
from livekit.plugins.turn_detector.multilingual import MultilingualModel

# ── Env & Logging ─────────────────────────────────────────────────────────────
load_dotenv(".env")
logger = logging.getLogger("real-interviewer")

# ── Ollama ─────────────────────────────────────────────────────────────────────
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1")
OLLAMA_MODEL    = "llama3.2:3b"

# ── Interview identity ─────────────────────────────────────────────────────────
INTERVIEWER_NAME  = "Lakshmi"
COMPANY_NAME      = os.getenv("COMPANY_NAME",        "InfoSys")
ROLE_TITLE        = os.getenv("INTERVIEW_ROLE",      "Python Developer")
CANDIDATE_NAME    = os.getenv("INTERVIEW_CANDIDATE", "Sai sabarinath")
# ── Scoring client ─────────────────────────────────────────────────────────────
# gpt-4o-mini is used ONLY for programmatic scoring — never for voice output.
_scorer = AsyncOpenAI(api_key=os.getenv("OPENAI_API_KEY", "sk-placeholder"))

# ── Thresholds ─────────────────────────────────────────────────────────────────
MIN_ANSWER_WORDS       = 8      # reject filler responses below this word count
TTS_DRAIN_SECONDS      = 6.0    # wait after goodbye TTS before killing session
INTERVIEW_TIME_LIMIT_S = int(os.getenv("INTERVIEW_TIME_LIMIT_S", "180"))  # default 15 min

# ── Phase question counts (Python enforces, LLM has no say) ───────────────────
WARMUP_Q_COUNT     = 2
TECHNICAL_Q_COUNT  = 3
BEHAVIORAL_Q_COUNT = 2

# ── Keyword gate for ending candidate Q&A phase ────────────────────────────────
_NO_MORE_QS = re.compile(
    r"\b(no (more )?questions?|that'?s? all|nothing (else|more)|"
    r"i'?m? good|nope|no thanks|i think (i'?m?|that'?s?)|"
    r"all good|i('?m| am) (fine|set|done|good))\b",
    re.IGNORECASE,
)

# ── Affirmatives for greeting ──────────────────────────────────────────────────
_READY = re.compile(
    r"\b(yes|yeah|yep|sure|ready|go ahead|let'?s? go|okay|ok|"
    r"absolutely|of course|sounds good|i'?m? ready|start)\b",
    re.IGNORECASE,
)


# ═══════════════════════════════════════════════════════════════════════════════
# PHASE STATE MACHINE
# ═══════════════════════════════════════════════════════════════════════════════

class Phase(Enum):
    GREETING     = auto()
    WARMUP       = auto()
    TECHNICAL    = auto()
    BEHAVIORAL   = auto()
    CANDIDATE_QA = auto()
    CLOSING      = auto()
    ENDED        = auto()   # ← Bug 2 fix: explicit terminal state


# ═══════════════════════════════════════════════════════════════════════════════
# QUESTION BANK  (Python owns selection, LLM never sees the bank)
# ═══════════════════════════════════════════════════════════════════════════════

QUESTION_BANK: dict[str, list[dict]] = {
    "warmup": [
        {"q": f"Can you give me a brief overview of your background and what led you to apply for this {ROLE_TITLE} role?", "used": False},
        {"q": "What does a typical workday look like for you in your current role?", "used": False},
    ],
    "technical": [
        {"q": "Can you walk me through how you'd design a URL-shortening service like Bit.ly at scale?", "used": False},
        {"q": "Explain the difference between a process and a thread, and when you'd choose one over the other.", "used": False},
        {"q": "How does a distributed cache like Redis handle cache invalidation?", "used": False},
        {"q": "What is the time complexity of searching a balanced BST and why?", "used": False},
        {"q": "How would you implement rate limiting on a REST API?", "used": False},
        {"q": "Describe a situation where you chose SQL over NoSQL and what drove that decision.", "used": False},
    ],
    "behavioral": [
        {"q": "Tell me about a time you had a significant technical disagreement with a teammate. How did you resolve it?", "used": False},
        {"q": "Describe the most complex system you have ever debugged in production. What was your approach?", "used": False},
        {"q": "Give me an example of a project where you had to balance speed and quality. What trade-offs did you make?", "used": False},
        {"q": "Tell me about a time you had to deliver bad news to a stakeholder.", "used": False},
    ],
    "company_qa": [
        {"topic": "team_size",  "a": "The backend team is about 12 engineers across 3 squads."},
        {"topic": "stack",      "a": "We primarily use Python and Go, Postgres and Redis for data, and Kubernetes on AWS."},
        {"topic": "onboarding", "a": "New engineers pair-program with a buddy for the first two weeks and typically ship their first feature within the first month."},
        {"topic": "growth",     "a": "We have bi-annual reviews with clear leveling rubrics. Most engineers at your level move to staff within 18 to 24 months."},
        {"topic": "culture",    "a": "We operate with high autonomy. Teams own their services end to end, from design through on-call."},
    ],
}


def _pick_question(bank_key: str) -> Optional[str]:
    """Return next unused question and mark it used. Returns None when exhausted."""
    for item in QUESTION_BANK[bank_key]:
        if not item["used"]:
            item["used"] = True
            return item["q"]
    return None


# ═══════════════════════════════════════════════════════════════════════════════
# DATA MODELS
# Bug 3 fix: Structured ScoreRecord — score lives here, not in LLM speech
# Bug 8 fix: Report reads from the same ScoreRecord objects used in evaluation
# ═══════════════════════════════════════════════════════════════════════════════

@dataclass
class ScoreRecord:
    """
    One record per scored answer.
    All fields are populated by the scoring pipeline from gpt-4o-mini JSON output.
    Nothing here ever comes from LLM voice output.
    """
    phase:           str
    question:        str
    answer:          str        # raw STT text only
    word_count:      int
    score:           int        # 1-5, set by _run_scoring_pipeline()
    score_reason:    str        # one-sentence rationale from scorer
    depth:           str        # "shallow" | "adequate" | "deep"
    probe_warranted: bool       # True if scorer says a follow-up probe is needed
    probe_asked:     bool = False
    timestamp:       str  = field(default_factory=lambda: datetime.now().isoformat())

    def as_dict(self) -> dict:
        return asdict(self)


@dataclass
class InterviewState:
    # Identity
    candidate_name:   str   = CANDIDATE_NAME
    role_title:       str   = ROLE_TITLE
    company_name:     str   = COMPANY_NAME
    interviewer_name: str   = INTERVIEWER_NAME

    # State machine — Python owns this
    phase: Phase = Phase.GREETING

    # Hard counters — Python increments, Python checks limits
    warmup_done:     int = 0
    technical_done:  int = 0
    behavioral_done: int = 0

    # Currently active question (set before asking, cleared after accepting)
    current_question:    str  = ""
    waiting_for_answer:  bool = False

    # Probe state (at most one probe per question)
    probe_pending: bool = False
    probe_text:    str  = ""

    # Bug 3/8 fix: ALL evaluation data lives in ScoreRecord list
    # This is the single source of truth for both the pipeline and the report
    scores: list[ScoreRecord] = field(default_factory=list)

    # Difficulty 1-5, adapted from scores
    difficulty:         int = 2
    consecutive_strong: int = 0
    consecutive_weak:   int = 0

    # Background scoring tasks — awaited before report
    scoring_tasks: list = field(default_factory=list)

    # Time limit — set to epoch seconds when interview starts
    started_at:     float = 0.0

    # Report output
    report_path:    str  = ""
    session_closed: bool = False   # guard against double-close


# ═══════════════════════════════════════════════════════════════════════════════
# SCORING PIPELINE
# Bug 4 fix: Score comes ONLY from gpt-4o-mini JSON — never from LLM speech
# Bug 5 fix: Every accepted answer runs through this pipeline
# ═══════════════════════════════════════════════════════════════════════════════

async def _run_scoring_pipeline(
    state: InterviewState,
    phase: str,
    question: str,
    answer: str,
    word_count: int,
) -> ScoreRecord:
    """
    Evaluate one answer programmatically.
    Returns a fully populated ScoreRecord.
    Called via asyncio.create_task() so it never blocks the voice pipeline.

    Score schema returned by gpt-4o-mini:
      {
        "score": 1-5,
        "reason": "<one sentence>",
        "depth": "shallow|adequate|deep",
        "probe": true|false
      }
    """
    # Default record in case scoring fails or key is missing
    record = ScoreRecord(
        phase=phase, question=question, answer=answer, word_count=word_count,
        score=3, score_reason="Scoring unavailable", depth="adequate",
        probe_warranted=False,
    )

    if not os.getenv("OPENAI_API_KEY"):
        logger.warning("[SCORE] OPENAI_API_KEY not set — defaulting score to 3")
        state.scores.append(record)
        return record

    prompt = (
        f"You are evaluating a technical interview answer.\n"
        f"Role: {state.role_title}\n"
        f"Phase: {phase}\n"
        f"Question: {question}\n"
        f"Candidate answer: {answer}\n\n"
        "Evaluate the answer on these criteria:\n"
        "  - Correctness and technical accuracy\n"
        "  - Depth and specificity\n"
        "  - Communication clarity\n\n"
        "Respond ONLY with valid JSON, no markdown, no explanation:\n"
        '{"score": <int 1-5>, "reason": "<one sentence>", '
        '"depth": "<shallow|adequate|deep>", "probe": <true|false>}'
    )

    try:
        resp = await _scorer.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=150,
            temperature=0,
            response_format={"type": "json_object"},   # force JSON output
        )
        raw  = resp.choices[0].message.content.strip()
        data = json.loads(raw)

        record.score           = max(1, min(5, int(data.get("score", 3))))
        record.score_reason    = str(data.get("reason", ""))
        record.depth           = str(data.get("depth", "adequate"))
        record.probe_warranted = bool(data.get("probe", False))

        logger.info(
            f"[SCORE] {phase} | score={record.score}/5 depth={record.depth} "
            f"probe={record.probe_warranted} | {record.score_reason}"
        )

        # Adapt difficulty based on consecutive scores
        _adapt_difficulty(state, record.score)

        # Queue probe for next turn if warranted
        if record.probe_warranted and not record.probe_asked:
            _queue_probe(state, phase)

    except Exception as exc:
        logger.error(f"[SCORE] Pipeline error: {exc}")
        record.score_reason = f"Scoring error: {exc}"

    state.scores.append(record)
    return record


def _adapt_difficulty(state: InterviewState, score: int) -> None:
    if score >= 4:
        state.consecutive_strong += 1
        state.consecutive_weak    = 0
        if state.consecutive_strong >= 2 and state.difficulty < 5:
            state.difficulty         += 1
            state.consecutive_strong  = 0
            logger.info(f"[DIFFICULTY] Up -> {state.difficulty}")
    elif score <= 2:
        state.consecutive_weak   += 1
        state.consecutive_strong  = 0
        if state.consecutive_weak >= 2 and state.difficulty > 1:
            state.difficulty      -= 1
            state.consecutive_weak = 0
            logger.info(f"[DIFFICULTY] Down -> {state.difficulty}")
    else:
        state.consecutive_strong = 0
        state.consecutive_weak   = 0


def _queue_probe(state: InterviewState, phase: str) -> None:
    technical_probes = [
        "How would that hold up under very high traffic?",
        "Can you walk me through a concrete example of that?",
        "What are the main trade-offs with that design?",
        "How would you monitor and alert on that in production?",
    ]
    behavioral_probes = [
        "What was the final outcome of that situation?",
        "What specifically did you personally do to resolve it?",
        "What would you do differently if you faced that again?",
    ]
    pool  = technical_probes if phase == "technical" else behavioral_probes
    probe = pool[len(state.scores) % len(pool)]
    state.probe_pending = True
    state.probe_text    = probe


# ═══════════════════════════════════════════════════════════════════════════════
# REPORT GENERATOR
# Bug 8 fix: Report reads from ScoreRecord list — same source as the pipeline.
# "No scored answers" is now impossible if the pipeline ran.
# ═══════════════════════════════════════════════════════════════════════════════

def _build_report(state: InterviewState) -> dict:
    """
    Build a structured report dict.
    Also writes a Markdown file and a JSON file.
    Returns the dict so callers can inspect programmatically.
    """
    scored  = state.scores
    avg     = (sum(r.score for r in scored) / len(scored)) if scored else 0.0
    by_phase: dict[str, list[ScoreRecord]] = {}
    for r in scored:
        by_phase.setdefault(r.phase, []).append(r)

    if avg >= 4.0:
        recommendation = "Strong Hire"
        rationale      = "Consistently excellent across technical and behavioral dimensions."
    elif avg >= 3.0:
        recommendation = "Lean Hire"
        rationale      = "Solid performance with some gaps. Panel review recommended."
    elif avg > 0:
        recommendation = "No Hire"
        rationale      = "Significant gaps in core competencies."
    else:
        recommendation = "Incomplete"
        rationale      = "Interview ended before scoring could complete."

    report = {
        "meta": {
            "candidate":   state.candidate_name,
            "role":        state.role_title,
            "company":     state.company_name,
            "interviewer": state.interviewer_name,
            "date":        datetime.now().isoformat(),
        },
        "summary": {
            "total_answers":    len(scored),
            "average_score":    round(avg, 2),
            "max_difficulty":   state.difficulty,
            "recommendation":   recommendation,
            "rationale":        rationale,
        },
        "answers": [r.as_dict() for r in scored],
    }

    # ── Markdown report ───────────────────────────────────────────────────────
    ts       = datetime.now().strftime("%Y%m%d_%H%M%S")
    safe     = state.candidate_name.replace(" ", "_")
    md_path  = f"report_{safe}_{ts}.md"
    json_path= f"report_{safe}_{ts}.json"

    md_lines = [
        f"# Interview Report — {state.candidate_name}",
        f"**Role:** {state.role_title} at {state.company_name}",
        f"**Date:** {datetime.now().strftime('%Y-%m-%d %H:%M')}",
        f"**Interviewer:** {state.interviewer_name}",
        "",
        "---",
        "",
        "## Score Summary",
        "",
        f"| Metric | Value |",
        f"|--------|-------|",
        f"| Total answers | {len(scored)} |",
        f"| Average score | {avg:.1f} / 5.0 |",
        f"| Max difficulty reached | {state.difficulty} / 5 |",
        f"| **Recommendation** | **{recommendation}** |",
        f"| Rationale | {rationale} |",
        "",
        "---",
        "",
        "## Per-Answer Breakdown",
        "",
        "| # | Phase | Score | Depth | Question | Reason |",
        "|---|-------|-------|-------|----------|--------|",
    ]
    for i, r in enumerate(scored, 1):
        q = (r.question[:45] + "...") if len(r.question) > 45 else r.question
        q = q.replace("|", "/")
        probe_flag = " *(probe asked)*" if r.probe_asked else ""
        md_lines.append(
            f"| {i} | {r.phase} | {r.score}/5 | {r.depth} | {q}{probe_flag} | {r.score_reason} |"
        )

    if by_phase:
        md_lines += ["", "---", "", "## Phase Averages", ""]
        for phase_name, records in by_phase.items():
            phase_avg = sum(r.score for r in records) / len(records)
            md_lines.append(f"- **{phase_name.title()}:** {phase_avg:.1f} / 5.0 ({len(records)} answers)")

    md_lines += ["", "---", "*(All scores generated by gpt-4o-mini scoring pipeline — not by LLM voice output)*"]

    with open(md_path,   "w", encoding="utf-8") as f:
        f.write("\n".join(md_lines))
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, default=str)

    state.report_path = md_path
    logger.info(f"[REPORT] Markdown -> {md_path}")
    logger.info(f"[REPORT] JSON     -> {json_path}")
    logger.info(f"\n{'='*60}\n" + "\n".join(md_lines) + f"\n{'='*60}")

    return report


# ═══════════════════════════════════════════════════════════════════════════════
# KNOWLEDGE BASE (injected into system prompt, never invented by LLM)
# ═══════════════════════════════════════════════════════════════════════════════

_KB = "\n".join(
    f"  - {item['topic']}: {item['a']}"
    for item in QUESTION_BANK["company_qa"]
)


def _system_prompt(state: InterviewState) -> str:
    return (
        f"You are {state.interviewer_name}, a professional technical interviewer "
        f"at {state.company_name}, interviewing {state.candidate_name} for the "
        f"{state.role_title} position.\n\n"
        "STRICT RULES:\n"
        "1. Keep every spoken response to 1-3 sentences. This is a live voice call.\n"
        "2. NEVER invent or assume what the candidate said.\n"
        "3. NEVER ask a question unless the instructions explicitly say to ask one.\n"
        "4. NEVER give hints, example answers, or reveal what a good answer looks like.\n"
        "5. No bullet points, lists, or markdown — speak in natural sentences only.\n"
        "6. Maintain a calm, neutral, professional tone.\n"
        "7. When told to ask a specific question, ask it verbatim.\n"
        "8. NEVER generate scores or evaluations aloud. Scoring is done internally.\n\n"
        "COMPANY Q&A KNOWLEDGE BASE (use ONLY in Q&A phase, do not invent):\n"
        f"{_KB}\n"
    )


# ═══════════════════════════════════════════════════════════════════════════════
# INTERVIEWER AGENT
# Single agent. LLM has no tools. Python drives all flow.
# ═══════════════════════════════════════════════════════════════════════════════

class InterviewerAgent(Agent):

    def __init__(self, state: InterviewState, ctx: JobContext) -> None:
        self._state = state
        self._ctx   = ctx                   # needed for session shutdown
        self._lock  = asyncio.Lock()        # one question-answer cycle at a time

        super().__init__(
            instructions=_system_prompt(state),
            allow_interruptions=True,
        )

    # ── Greeting ──────────────────────────────────────────────────────────────
    async def on_enter(self) -> None:
        state = self._state
        state.phase              = Phase.GREETING
        state.waiting_for_answer = True
        state.started_at         = time.monotonic()
        # Launch hard time-limit watchdog — fires regardless of interview progress
        asyncio.create_task(self._time_limit_watchdog())
        await self.session.generate_reply(
            instructions=(
                f"Greet {state.candidate_name} warmly by name. "
                f"Introduce yourself as {state.interviewer_name} from {state.company_name}. "
                f"Say this is the {state.role_title} interview covering background, technical, "
                "and situational questions. The session has a 15-minute time limit. "
                "End with: 'Are you ready to begin?'"
            )
        )

    # ── SOLE FLOW CONTROLLER ──────────────────────────────────────────────────
    async def on_user_speech_committed(self, message: agents.llm.ChatMessage) -> None:
        """
        The ONLY function that drives interview flow.
        Receives raw STT text. LLM output never reaches here.

        Bug 7 fix: Returns immediately if phase is ENDED — user can't extend session.
        """
        # Bug 7 fix: hard block on all post-interview speech
        if self._state.phase == Phase.ENDED:
            logger.debug("[ENDED] Ignoring post-interview speech.")
            return

        async with self._lock:   # one cycle at a time, no race conditions
            text = str(message.content).strip()
            if not text:
                return
            logger.info(f"[STT] {self._state.phase.name} | '{text}'")
            await self._route(text)

    # ── Router ────────────────────────────────────────────────────────────────
    async def _route(self, stt: str) -> None:
        p = self._state.phase
        if   p == Phase.GREETING:     await self._handle_greeting(stt)
        elif p == Phase.WARMUP:       await self._handle_answer(stt, "warmup")
        elif p == Phase.TECHNICAL:    await self._handle_answer(stt, "technical")
        elif p == Phase.BEHAVIORAL:   await self._handle_answer(stt, "behavioral")
        elif p == Phase.CANDIDATE_QA: await self._handle_candidate_qa(stt)
        elif p in (Phase.CLOSING, Phase.ENDED): pass   # ignore speech

    # ── GREETING ──────────────────────────────────────────────────────────────
    async def _handle_greeting(self, text: str) -> None:
        if not _READY.search(text):
            await self.session.generate_reply(
                instructions=(
                    "The candidate hasn't clearly confirmed readiness. "
                    "Acknowledge politely and ask: 'Just let me know when you are ready to start.'"
                )
            )
            return
        self._state.phase = Phase.WARMUP
        await self._ask_question("warmup")

    # ── ANSWER HANDLER (warmup / technical / behavioral) ─────────────────────
    async def _handle_answer(self, text: str, bank_key: str) -> None:
        """
        Gate 1: word count.
        Gate 2: active question must exist.
        Accept -> score in background -> probe or advance.
        Only raw STT text is ever stored.
        """
        state = self._state
        words = text.split()

        # Gate 1: reject filler
        if len(words) < MIN_ANSWER_WORDS:
            await self.session.generate_reply(
                instructions=(
                    f"The candidate gave a very brief response: '{text}'. "
                    "Do not advance. Ask them to elaborate: "
                    "'Could you tell me a bit more about that?'"
                )
            )
            return

        # Gate 2: must have active question
        if not state.current_question:
            logger.warning("[FLOW] Answer received with no active question — ignoring.")
            return

        captured_question        = state.current_question
        state.current_question   = ""
        state.waiting_for_answer = False

        # Bug 4/5 fix: scoring pipeline runs in background, result stored in ScoreRecord
        task = asyncio.create_task(
            _run_scoring_pipeline(state, bank_key, captured_question, text, len(words))
        )
        state.scoring_tasks.append(task)

        # Check probe queued by PREVIOUS answer's score
        if state.probe_pending:
            state.probe_pending    = False
            probe                  = state.probe_text
            # mark probe on the most recently added record (if any)
            if state.scores:
                state.scores[-1].probe_asked = True
            state.current_question   = probe
            state.waiting_for_answer = True
            await self.session.generate_reply(
                instructions=(
                    "Give a brief neutral acknowledgement (one sentence, no praise). "
                    f"Then ask this follow-up probe exactly: '{probe}'"
                )
            )
            return

        # Advance counters
        if bank_key == "warmup":
            state.warmup_done += 1
            if state.warmup_done < WARMUP_Q_COUNT:
                await self._ack_and_ask("warmup")
            else:
                await self._transition(Phase.TECHNICAL)

        elif bank_key == "technical":
            state.technical_done += 1
            if state.technical_done < TECHNICAL_Q_COUNT:
                await self._ack_and_ask("technical")
            else:
                await self._transition(Phase.BEHAVIORAL)

        elif bank_key == "behavioral":
            state.behavioral_done += 1
            if state.behavioral_done < BEHAVIORAL_Q_COUNT:
                await self._ack_and_ask("behavioral")
            else:
                await self._transition(Phase.CANDIDATE_QA)

    # ── CANDIDATE Q&A ─────────────────────────────────────────────────────────
    async def _handle_candidate_qa(self, text: str) -> None:
        if _NO_MORE_QS.search(text):
            await self._transition(Phase.CLOSING)
            return
        await self.session.generate_reply(
            instructions=(
                f"The candidate asked: '{text}'. "
                "Answer using ONLY the COMPANY Q&A KNOWLEDGE BASE in your system prompt. "
                "If the topic is not covered, say exactly: "
                "'That is a great question — I will follow up with the team on that one.' "
                "Never invent facts. Keep to 2-3 sentences. "
                "Then ask: 'Do you have any other questions for me?'"
            )
        )

    # ── Helpers ───────────────────────────────────────────────────────────────
    async def _ask_question(self, bank_key: str) -> None:
        state = self._state
        q = _pick_question(bank_key) or "Tell me about a challenging project you worked on recently."
        state.current_question   = q
        state.waiting_for_answer = True
        await self.session.generate_reply(
            instructions=f"Ask this question exactly as written, no preamble: '{q}'"
        )

    async def _ack_and_ask(self, bank_key: str) -> None:
        state = self._state
        q = _pick_question(bank_key) or "Describe another technical challenge you faced."
        state.current_question   = q
        state.waiting_for_answer = True
        await self.session.generate_reply(
            instructions=(
                "Give a brief neutral acknowledgement — one sentence, no praise or criticism. "
                f"Then ask this next question exactly: '{q}'"
            )
        )

    # ── Phase transitions ─────────────────────────────────────────────────────
    async def _transition(self, next_phase: Phase) -> None:
        state       = self._state
        state.phase = next_phase

        if next_phase == Phase.TECHNICAL:
            q = _pick_question("technical") or "How would you design a fault-tolerant distributed service?"
            state.current_question   = q
            state.waiting_for_answer = True
            await self.session.generate_reply(
                instructions=(
                    "Say one transitional sentence: 'Great, let me move on to some technical questions.' "
                    f"Then ask this question exactly: '{q}'"
                )
            )

        elif next_phase == Phase.BEHAVIORAL:
            q = _pick_question("behavioral") or "Tell me about a challenging project you delivered under pressure."
            state.current_question   = q
            state.waiting_for_answer = True
            await self.session.generate_reply(
                instructions=(
                    "Say one transitional sentence: 'Thanks for those. I have a couple of situational questions now.' "
                    f"Then ask this question exactly: '{q}'"
                )
            )

        elif next_phase == Phase.CANDIDATE_QA:
            state.current_question   = ""
            state.waiting_for_answer = False
            await self.session.generate_reply(
                instructions=(
                    "That concludes the formal interview questions. "
                    "Thank the candidate briefly (one sentence). "
                    "Then ask: 'Now it is your turn — do you have any questions for me "
                    "about the role, the team, or the company?'"
                )
            )

        elif next_phase == Phase.CLOSING:
            await self._run_closing()

    # ── Closing — the only correct termination path ───────────────────────────
    async def _run_closing(self) -> None:
        """
        Bug 1 fix: session.aclose() is called after TTS finishes.
        Bug 2 fix: Phase.ENDED is set before shutdown — blocks all further input.
        Bug 6 fix: _shutdown() cancels STT/TTS/LLM loops cleanly.
        Bug 9 fix: all scoring tasks are awaited before report so scores are guaranteed.
        """
        state = self._state

        # Step 1: await all background scoring tasks so report has real scores
        if state.scoring_tasks:
            logger.info(f"[CLOSING] Waiting for {len(state.scoring_tasks)} scoring task(s)...")
            await asyncio.gather(*state.scoring_tasks, return_exceptions=True)
            state.scoring_tasks.clear()

        # Step 2: build and save report (Markdown + JSON)
        # Bug 8 fix: report reads from state.scores — same list the pipeline wrote to
        _build_report(state)

        # Step 3: speak goodbye
        await self.session.generate_reply(
            instructions=(
                f"Thank {state.candidate_name} genuinely for their time. "
                "Tell them the hiring team will review everything and be in touch within a week. "
                "Wish them a great day. Keep it warm and brief — 2-3 sentences only. "
                "Do NOT mention any scores or evaluations."
            )
        )

        # Step 4: set ENDED — all future STT input is blocked immediately (Bug 7 fix)
        state.phase = Phase.ENDED
        logger.info("[CLOSING] Phase set to ENDED — all input blocked.")

        # Step 5: schedule actual session teardown after TTS drains (Bug 1/6 fix)
        asyncio.create_task(self._shutdown())

    async def _time_limit_watchdog(self) -> None:
        """
        Hard time limit enforcer.
        Sleeps until the interview time limit is reached, then forces CLOSING
        regardless of which phase the interview is currently in.

        This is the ONLY way the interview ends if the candidate never runs out
        of questions or the conversation stalls.

        Guaranteed behavior:
          - scoring tasks are awaited      (scores finalized)
          - report is saved (MD + JSON)    (always written)
          - goodbye is spoken              (audio finishes cleanly)
          - Phase.ENDED is set             (input blocked)
          - session.aclose() is called     (STT/TTS/LLM loops stop)
        """
        await asyncio.sleep(INTERVIEW_TIME_LIMIT_S)

        state = self._state

        # Do nothing if already closing or ended
        if state.phase in (Phase.CLOSING, Phase.ENDED):
            return

        elapsed = int(time.monotonic() - state.started_at)
        logger.warning(
            f"[TIMER] Time limit reached ({elapsed}s / {INTERVIEW_TIME_LIMIT_S}s). "
            f"Forcing close from phase={state.phase.name}."
        )

        # Acquire the lock so we don't interrupt a mid-cycle question
        async with self._lock:
            # Re-check after acquiring lock — another path may have beaten us
            if state.phase in (Phase.CLOSING, Phase.ENDED):
                return
            state.phase = Phase.CLOSING
            await self._run_closing()

    async def _shutdown(self) -> None:
        """
        Bug 1 fix: stops STT, TTS, LLM loops by closing the session.
        Bug 6 fix: gives TTS enough time to finish speaking before teardown.
        Guard against double-close with session_closed flag.
        """
        state = self._state
        if state.session_closed:
            return
        state.session_closed = True

        # Wait for TTS to finish delivering goodbye speech
        await asyncio.sleep(TTS_DRAIN_SECONDS)

        try:
            logger.info("[SHUTDOWN] Closing agent session — STT/TTS/LLM loops stopping.")
            await self.session.aclose()
        except Exception as exc:
            logger.warning(f"[SHUTDOWN] session.aclose() raised: {exc}")

        logger.info("[SHUTDOWN] Session closed. Interview complete.")


# ═══════════════════════════════════════════════════════════════════════════════
# SERVER & SESSION ENTRY POINT
# ═══════════════════════════════════════════════════════════════════════════════

server = AgentServer()


@server.rtc_session(agent_name="real-interviewer")
async def session_handler(ctx: JobContext) -> None:
    """
    One session per candidate room.
    Room metadata JSON (optional):
      {"candidate": "Jane Doe", "role": "Staff Engineer", "company": "Acme Corp"}
    """
    try:
        meta = json.loads(ctx.room.metadata or "{}")
    except json.JSONDecodeError:
        meta = {}

    state = InterviewState(
        candidate_name   = meta.get("candidate",   CANDIDATE_NAME),
        role_title       = meta.get("role",         ROLE_TITLE),
        company_name     = meta.get("company",      COMPANY_NAME),
        interviewer_name = meta.get("interviewer",  INTERVIEWER_NAME),
    )

    logger.info(
        f"[SESSION] room={ctx.room.name} | "
        f"{state.candidate_name} -> {state.role_title} at {state.company_name}"
    )

    session = AgentSession[InterviewState](
        stt=deepgram.STT(
            model="nova-3",
            language="en-US",
            smart_format=True,
        ),
        llm=lk_openai.LLM.with_ollama(
            model=OLLAMA_MODEL,
            base_url=OLLAMA_BASE_URL,
            temperature=0.3,
        ),
        tts=deepgram.TTS(
            model="aura-2-thalia-en",
            # "aura-2-orion-en" -> male  |  "aura-2-luna-en" -> softer female
        ),
        vad=silero.VAD.load(),
        turn_detection=MultilingualModel(),
        userdata=state,
    )

    await session.start(
        room=ctx.room,
        agent=InterviewerAgent(state, ctx),
    )


# ── Entry Point ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    agents.cli.run_app(server)