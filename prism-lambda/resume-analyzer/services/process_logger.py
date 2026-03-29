"""
Process Logger Service — Production Grade
==========================================

Logs all backend operations with:
  ✅ JSONL append-only format (crash-safe, no full-file rewrite)
  ✅ contextvars for async/thread safety (works with uvicorn/gunicorn)
  ✅ Log rotation + retention (auto-delete logs older than N days)
  ✅ PII redaction layer (emails, phones, API keys, raw text)
  ✅ Configurable log levels (DEBUG, INFO, PRODUCTION, MINIMAL)
  ✅ Buffered writes (flush on session end, not every step)
  ✅ Atomic writes via temp-file swap for summary files
  ✅ Performance metrics auto-calculated at session end

Architecture:
    - Each session writes to a .jsonl file (one JSON object per line)
    - Steps are buffered in memory, flushed to disk at session end
    - Errors flush immediately (crash safety for critical events)
    - Summary file written atomically at session end
    - Old logs auto-cleaned on startup (configurable retention)

Usage:
    logger = get_process_logger(mode="production")
    logger.start_session()
    logger.log_file_upload(filename, size, filetype)
    ...
    logger.end_session(success=True)
"""
import json
import os
import re
import time
import logging
import tempfile
from contextvars import ContextVar
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional
from uuid import uuid4
from enum import IntEnum

# Standard Python logger for internal diagnostics
log_mode_env = os.environ.get("LOG_MODE", "info").lower()
log_level = logging.DEBUG if log_mode_env == "debug" else logging.INFO
logging.basicConfig(level=log_level)
_py_logger = logging.getLogger("resume_analyzer.process_logger")

# Backward-compatible export: other services import this as a standard Python logger
# e.g. `from .process_logger import logger`
logger = logging.getLogger("resume_analyzer")


# ============================================================================
# LOG LEVELS
# ============================================================================

class LogLevel(IntEnum):
    """
    Configurable verbosity levels.

    DEBUG:      Everything — LLM prompts, skill previews, raw data
    INFO:       Standard — steps, scores, timings (default for staging)
    PRODUCTION: Reduced — final scores, errors, warnings, perf metrics
    MINIMAL:    Bare minimum — session start/end, errors only
    """
    DEBUG = 0
    INFO = 1
    PRODUCTION = 2
    MINIMAL = 3


# Step-level classifications: which log level is needed to emit each step
_STEP_LEVELS: Dict[str, LogLevel] = {
    # Always logged (MINIMAL and above)
    "SESSION_START": LogLevel.MINIMAL,
    "SESSION_END": LogLevel.MINIMAL,
    "ERROR": LogLevel.MINIMAL,

    # PRODUCTION and above
    "AI_ANALYSIS_START": LogLevel.PRODUCTION,
    "AI_ANALYSIS_COMPLETE": LogLevel.PRODUCTION,
    "ATS_FINAL_SCORE": LogLevel.PRODUCTION,
    "LLM_FALLBACK": LogLevel.PRODUCTION,

    # INFO and above
    "FILE_UPLOAD": LogLevel.INFO,
    "TEXT_EXTRACTION": LogLevel.INFO,
    "SECTION_DETECTION": LogLevel.INFO,
    "CONTACT_EXTRACTION": LogLevel.INFO,
    "NAME_EXTRACTION": LogLevel.INFO,
    "LLM_REQUEST": LogLevel.INFO,
    "LLM_RESPONSE": LogLevel.INFO,
    "LLM_CACHE_HIT": LogLevel.INFO,
    "SKILL_MATCHING": LogLevel.INFO,
    "ATS_PENALTIES": LogLevel.INFO,
    "ATS_BONUSES": LogLevel.INFO,
    "SKILL_GAPS": LogLevel.INFO,
    "IMPROVEMENTS": LogLevel.INFO,

    # DEBUG only
    "JD_SKILL_EXTRACTION": LogLevel.DEBUG,
    "RESUME_SKILL_EXTRACTION": LogLevel.DEBUG,
    "ATS_COMPONENT": LogLevel.DEBUG,
}

# Default for unlisted steps
_DEFAULT_STEP_LEVEL = LogLevel.INFO


# ============================================================================
# PII REDACTION
# ============================================================================

# Compiled once, used on every sanitize call
_EMAIL_RE = re.compile(
    r'[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}',
)
_PHONE_RE = re.compile(
    r'(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}',
)
_API_KEY_RE = re.compile(
    r'(?:sk-|api[_-]?key|token|secret|password|bearer)\s*[:=]\s*\S+',
    re.IGNORECASE,
)
# SSN-like patterns
_SSN_RE = re.compile(r'\b\d{3}-\d{2}-\d{4}\b')


def _redact_pii(text: str) -> str:
    """
    Redact PII from a string in-place.

    Replaces:
      - Emails → [EMAIL_REDACTED]
      - Phone numbers → [PHONE_REDACTED]
      - API keys/tokens → [KEY_REDACTED]
      - SSN-like patterns → [SSN_REDACTED]
    """
    if not isinstance(text, str):
        return text
    text = _EMAIL_RE.sub("[EMAIL_REDACTED]", text)
    text = _PHONE_RE.sub("[PHONE_REDACTED]", text)
    text = _API_KEY_RE.sub("[KEY_REDACTED]", text)
    text = _SSN_RE.sub("[SSN_REDACTED]", text)
    return text


# ============================================================================
# CONTEXT VARIABLES (async-safe session tracking)
# ============================================================================

# contextvars work correctly with asyncio, uvicorn, gunicorn, and threading.
# Unlike threading.local(), they properly isolate state across async tasks.
_ctx_session: ContextVar[Optional[Dict]] = ContextVar("process_logger_session", default=None)
_ctx_buffer: ContextVar[Optional[List]] = ContextVar("process_logger_buffer", default=None)
_ctx_session_file: ContextVar[Optional[Path]] = ContextVar("process_logger_session_file", default=None)
_ctx_timers: ContextVar[Optional[Dict]] = ContextVar("process_logger_timers", default=None)


# ============================================================================
# MAIN LOGGER CLASS
# ============================================================================

class ProcessLogger:
    """
    Production-grade process logger with JSONL output, PII redaction,
    configurable log levels, buffered writes, and log rotation.
    """

    # Default retention: 14 days
    DEFAULT_RETENTION_DAYS = 14

    def __init__(
        self,
        log_dir: str = None,
        mode: str = "info",
        retention_days: int = None,
        pii_redaction: bool = True,
    ):
        """
        Args:
            log_dir: Directory for log files. Defaults to backend/logs/process_logs
            mode: One of "debug", "info", "production", "minimal"
            retention_days: Auto-delete logs older than this. 0 = disabled.
            pii_redaction: Whether to redact emails, phones, API keys from logs
        """
        if log_dir is None:
            # Must use /tmp in AWS Lambda
            log_dir = Path("/tmp/process_logs")
        else:
            log_dir = Path(log_dir)

        self.log_dir = log_dir
        self.log_dir.mkdir(parents=True, exist_ok=True)

        # Parse log level
        mode_map = {
            "debug": LogLevel.DEBUG,
            "info": LogLevel.INFO,
            "production": LogLevel.PRODUCTION,
            "minimal": LogLevel.MINIMAL,
        }
        self.log_level = mode_map.get(mode.lower(), LogLevel.INFO)
        self.pii_redaction = pii_redaction
        self.retention_days = retention_days if retention_days is not None else self.DEFAULT_RETENTION_DAYS

        # Run retention cleanup on initialization (non-blocking)
        self._cleanup_old_logs()

    # ==================================================================
    # SESSION LIFECYCLE
    # ==================================================================

    def start_session(self, resume_id: str = None) -> str:
        """
        Start a new logging session for a resume analysis.

        Returns:
            session_id (str): Unique session identifier
        """
        session_id = resume_id or str(uuid4())[:8]
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")

        session = {
            "session_id": session_id,
            "timestamp": timestamp,
            "start_time": datetime.now().isoformat(),
            "steps": [],
            "errors": [],
            "metadata": {},
        }

        # Store in context vars (async-safe)
        _ctx_session.set(session)
        _ctx_buffer.set([])  # In-memory buffer for JSONL lines
        _ctx_session_file.set(self.log_dir / f"{timestamp}_{session_id}.jsonl")
        _ctx_timers.set({"session_start": time.monotonic()})

        self._log_step("SESSION_START", {"session_id": session_id})
        return session_id

    def end_session(self, success: bool = True, summary: Dict = None):
        """
        End logging session, flush buffer, write summary, compute metrics.
        """
        session = _ctx_session.get()
        if session is None:
            return

        timers = _ctx_timers.get() or {}
        session_start_mono = timers.get("session_start", time.monotonic())

        session["end_time"] = datetime.now().isoformat()
        session["success"] = success
        session["summary"] = summary or {}
        session["total_steps"] = len(session["steps"])
        session["total_errors"] = len(session["errors"])

        # Duration
        start = datetime.fromisoformat(session["start_time"])
        end = datetime.fromisoformat(session["end_time"])
        session["duration_seconds"] = round((end - start).total_seconds(), 3)

        # Performance metrics
        session["performance"] = self._compute_performance_metrics(session, timers)

        self._log_step("SESSION_END", {
            "success": success,
            "duration_seconds": session["duration_seconds"],
            "total_steps": session["total_steps"],
            "total_errors": session["total_errors"],
            "performance": session["performance"],
        })

        # Flush buffer to disk
        self._flush_buffer()

        # Write atomic summary file (JSON, not JSONL) for easy reading
        self._write_summary(session)

        # Clear context
        _ctx_session.set(None)
        _ctx_buffer.set(None)
        _ctx_session_file.set(None)
        _ctx_timers.set(None)

    # ==================================================================
    # CORE LOGGING ENGINE
    # ==================================================================

    def _log_step(self, step_name: str, data: Dict[str, Any], status: str = "success"):
        """
        Log a single processing step.

        - Checks log level to decide if this step should be recorded
        - Sanitizes data (truncation + PII redaction)
        - Buffers the step in memory (no disk write per step!)
        - Errors flush immediately (crash safety)
        """
        # Check if this step should be logged at current level
        required_level = _STEP_LEVELS.get(step_name, _DEFAULT_STEP_LEVEL)
        if required_level < self.log_level:
            return  # Skip — below current verbosity

        session = _ctx_session.get()
        if session is None:
            self.start_session()
            session = _ctx_session.get()

        step = {
            "step": step_name,
            "timestamp": datetime.now().isoformat(),
            "status": status,
            "data": self._sanitize_data(data),
        }

        session["steps"].append(step)

        # Buffer the JSONL line
        buffer = _ctx_buffer.get()
        if buffer is not None:
            buffer.append(json.dumps(step, ensure_ascii=False, default=str))

        # Errors flush immediately (crash safety)
        if status == "error":
            self._flush_buffer()

    def _sanitize_data(self, data: Any, max_length: int = 500) -> Any:
        """
        Sanitize data for logging:
          1. Truncate long strings
          2. Limit list sizes
          3. Redact PII (emails, phones, API keys)
        """
        if isinstance(data, dict):
            return {k: self._sanitize_data(v, max_length) for k, v in data.items()}
        elif isinstance(data, list):
            return [self._sanitize_data(item, max_length) for item in data[:20]]
        elif isinstance(data, str):
            # PII redaction first (before truncation)
            if self.pii_redaction:
                data = _redact_pii(data)
            # Then truncate
            if len(data) > max_length:
                return data[:max_length] + f"... [truncated, total {len(data)} chars]"
        return data

    # ==================================================================
    # I/O — BUFFERED WRITES
    # ==================================================================

    def _flush_buffer(self):
        """
        Flush the in-memory buffer to the JSONL file.

        JSONL format: one JSON object per line.
        Append-only — crash-safe, no full-file rewrite.
        """
        buffer = _ctx_buffer.get()
        session_file = _ctx_session_file.get()

        if not buffer or not session_file:
            return

        try:
            with open(session_file, 'a', encoding='utf-8') as f:
                for line in buffer:
                    f.write(line + '\n')
            buffer.clear()
        except Exception as e:
            _py_logger.warning(f"Failed to flush log buffer: {e}")

    def _write_summary(self, session: Dict):
        """
        Write atomic summary file at session end.

        Uses temp-file + rename for atomicity:
        - Write to temp file first
        - Rename to final path
        - If process crashes during write, no corrupted summary file

        Summary file is regular JSON (not JSONL) for easy human reading.
        """
        session_file = _ctx_session_file.get()
        if not session_file:
            return

        summary_path = session_file.with_suffix('.summary.json')

        # Build summary (exclude per-step data — that's in the .jsonl)
        summary_data = {
            "session_id": session.get("session_id"),
            "start_time": session.get("start_time"),
            "end_time": session.get("end_time"),
            "duration_seconds": session.get("duration_seconds"),
            "success": session.get("success"),
            "total_steps": session.get("total_steps"),
            "total_errors": session.get("total_errors"),
            "metadata": session.get("metadata", {}),
            "errors": session.get("errors", []),
            "performance": session.get("performance", {}),
            "summary": session.get("summary", {}),
        }

        try:
            # Atomic write via temp file
            fd, tmp_path = tempfile.mkstemp(
                dir=self.log_dir, suffix='.tmp', prefix='summary_'
            )
            try:
                with os.fdopen(fd, 'w', encoding='utf-8') as f:
                    json.dump(summary_data, f, indent=2, ensure_ascii=False, default=str)
                # Atomic rename (same filesystem)
                os.replace(tmp_path, summary_path)
            except Exception:
                # Clean up temp file on failure
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass
                raise
        except Exception as e:
            _py_logger.warning(f"Failed to write summary: {e}")

    # ==================================================================
    # LOG ROTATION & RETENTION
    # ==================================================================

    def _cleanup_old_logs(self):
        """
        Delete log files older than retention_days.

        Called once on initialization.
        Scans the log directory for .jsonl and .summary.json files.
        """
        if self.retention_days <= 0:
            return  # Disabled

        cutoff = datetime.now() - timedelta(days=self.retention_days)
        deleted_count = 0

        try:
            for f in self.log_dir.iterdir():
                if f.suffix in ('.jsonl', '.json') and f.is_file():
                    try:
                        # Use file modification time
                        mtime = datetime.fromtimestamp(f.stat().st_mtime)
                        if mtime < cutoff:
                            f.unlink()
                            deleted_count += 1
                    except (OSError, ValueError):
                        continue

            if deleted_count > 0:
                _py_logger.info(
                    f"Log retention: deleted {deleted_count} files older than "
                    f"{self.retention_days} days"
                )
        except Exception as e:
            _py_logger.warning(f"Log cleanup failed: {e}")

    # ==================================================================
    # PERFORMANCE METRICS
    # ==================================================================

    def _compute_performance_metrics(self, session: Dict, timers: Dict) -> Dict:
        """
        Auto-compute performance summary at session end.

        Calculates:
          - Total wall time
          - LLM call count and total time
          - Cache hit rate
          - Parsing time estimate
          - Steps per second
        """
        steps = session.get("steps", [])
        metrics: Dict[str, Any] = {}

        # Total wall time
        session_start = timers.get("session_start")
        if session_start:
            metrics["total_wall_time_ms"] = round(
                (time.monotonic() - session_start) * 1000, 1
            )

        # LLM metrics
        llm_requests = [s for s in steps if s["step"] == "LLM_REQUEST"]
        llm_responses = [s for s in steps if s["step"] == "LLM_RESPONSE"]
        llm_cache_hits = [s for s in steps if s["step"] == "LLM_CACHE_HIT"]

        metrics["llm_call_count"] = len(llm_requests)
        metrics["llm_cache_hits"] = len(llm_cache_hits)
        metrics["llm_cache_hit_rate"] = (
            round(len(llm_cache_hits) / (len(llm_requests) + len(llm_cache_hits)), 2)
            if (llm_requests or llm_cache_hits) else 0.0
        )

        # LLM total response time
        total_llm_ms = sum(
            s.get("data", {}).get("response_time_ms", 0) or 0
            for s in llm_responses
        )
        metrics["llm_total_time_ms"] = total_llm_ms

        # Total tokens
        total_tokens = sum(
            s.get("data", {}).get("tokens_used", 0) or 0
            for s in llm_responses
        )
        metrics["llm_total_tokens"] = total_tokens

        # Step throughput
        total_steps = len(steps)
        wall_ms = metrics.get("total_wall_time_ms", 1)
        metrics["steps_per_second"] = round(total_steps / (wall_ms / 1000), 1) if wall_ms > 0 else 0

        # Error rate
        error_steps = [s for s in steps if s["status"] == "error"]
        metrics["error_count"] = len(error_steps)
        metrics["error_rate"] = round(len(error_steps) / total_steps, 3) if total_steps > 0 else 0

        return metrics

    # ==================================================================
    # TIMER HELPERS (for performance tracking)
    # ==================================================================

    def start_timer(self, name: str):
        """Start a named timer for performance measurement."""
        timers = _ctx_timers.get()
        if timers is not None:
            timers[name] = time.monotonic()

    def stop_timer(self, name: str) -> float:
        """Stop a named timer and return elapsed milliseconds."""
        timers = _ctx_timers.get()
        if timers and name in timers:
            elapsed_ms = (time.monotonic() - timers[name]) * 1000
            del timers[name]
            return round(elapsed_ms, 2)
        return 0.0

    # ==================================================================
    # PARSING LOGS
    # ==================================================================

    def log_file_upload(self, filename: str, file_size: int, file_type: str):
        """Log file upload — filename is redacted to basename only."""
        self._log_step("FILE_UPLOAD", {
            "filename": Path(filename).name if filename else "",
            "file_size_bytes": file_size,
            "file_type": file_type,
        })

    def log_text_extraction(self, text_length: int, word_count: int, file_type: str):
        """Log text extraction from file."""
        self._log_step("TEXT_EXTRACTION", {
            "text_length": text_length,
            "word_count": word_count,
            "file_type": file_type,
            "extraction_method": f"extract_from_{file_type.replace('.', '')}",
        })

    def log_section_detection(self, sections_found: List[str]):
        """Log detected resume sections."""
        self._log_step("SECTION_DETECTION", {
            "sections_found": sections_found,
            "section_count": len(sections_found),
        })

    def log_contact_extraction(self, contact_data: Dict[str, str]):
        """Log contact info extraction — values NOT logged, only field presence."""
        self._log_step("CONTACT_EXTRACTION", {
            "fields_found": list(contact_data.keys()),
            "has_email": bool(contact_data.get("email")),
            "has_phone": bool(contact_data.get("phone")),
            "has_linkedin": bool(contact_data.get("linkedin")),
        })

    def log_name_extraction(self, name: str):
        """Log name extraction — actual name NOT logged."""
        self._log_step("NAME_EXTRACTION", {
            "name_found": bool(name),
            "name_length": len(name) if name else 0,
        })

    # ==================================================================
    # LLM LOGS
    # ==================================================================

    def log_llm_request(self, model: str, prompt_type: str, input_length: int):
        """Log LLM API request."""
        self.start_timer(f"llm_{prompt_type}")
        self._log_step("LLM_REQUEST", {
            "model": model,
            "prompt_type": prompt_type,
            "input_length": input_length,
        })

    def log_llm_response(
        self,
        model: str,
        prompt_type: str,
        output_length: int,
        tokens_used: int = None,
        response_time_ms: int = None,
    ):
        """Log LLM API response with auto-timing if timer was started."""
        if response_time_ms is None:
            response_time_ms = self.stop_timer(f"llm_{prompt_type}")

        self._log_step("LLM_RESPONSE", {
            "model": model,
            "prompt_type": prompt_type,
            "output_length": output_length,
            "tokens_used": tokens_used,
            "response_time_ms": response_time_ms,
        })

    def log_llm_cache_hit(self, cache_key: str, prompt_type: str):
        """Log LLM cache hit."""
        self._log_step("LLM_CACHE_HIT", {
            "cache_key": cache_key,
            "prompt_type": prompt_type,
        })

    def log_llm_fallback(self, reason: str, fallback_method: str):
        """Log fallback to rule-based extraction."""
        self._log_step("LLM_FALLBACK", {
            "reason": reason,
            "fallback_method": fallback_method,
        }, status="warning")

    # ==================================================================
    # SKILL EXTRACTION LOGS
    # ==================================================================

    def log_jd_skill_extraction(
        self,
        skills: List[Dict],
        mandatory_count: int,
        optional_count: int,
    ):
        """Log JD skill extraction results."""
        self._log_step("JD_SKILL_EXTRACTION", {
            "total_skills": len(skills),
            "mandatory_count": mandatory_count,
            "optional_count": optional_count,
            "skills_preview": [s.get("name", "") for s in skills[:10]],
        })

    def log_resume_skill_extraction(
        self, skills: List, by_section: Dict[str, int] = None
    ):
        """Log resume skill extraction results."""
        # Handle skills being either list of dicts or list of strings
        preview = []
        for s in skills[:10]:
            if isinstance(s, dict):
                preview.append(s.get("name", ""))
            elif isinstance(s, str):
                preview.append(s)

        self._log_step("RESUME_SKILL_EXTRACTION", {
            "total_skills": len(skills),
            "by_section": by_section or {},
            "skills_preview": preview,
        })

    def log_skill_matching(
        self,
        matched_mandatory: List[str],
        missing_mandatory: List[str],
        matched_optional: List[str],
    ):
        """Log skill matching results."""
        total = len(matched_mandatory) + len(missing_mandatory)
        self._log_step("SKILL_MATCHING", {
            "matched_mandatory": matched_mandatory,
            "missing_mandatory": missing_mandatory,
            "matched_optional": matched_optional,
            "match_rate": round(len(matched_mandatory) / total, 2) if total > 0 else 0,
        })

    # ==================================================================
    # ATS SCORING LOGS
    # ==================================================================

    def log_ats_component(
        self,
        component_name: str,
        score: float,
        max_score: float,
        details: Dict = None,
    ):
        """Log individual ATS score component."""
        self._log_step("ATS_COMPONENT", {
            "component": component_name,
            "score": score,
            "max_score": max_score,
            "percentage": round(score / max_score * 100, 1) if max_score > 0 else 0,
            "details": details or {},
        })

    def log_ats_penalties(self, penalties: List[str], total_penalty: float):
        """Log ATS penalties applied."""
        self._log_step("ATS_PENALTIES", {
            "penalties": penalties,
            "total_penalty": total_penalty,
            "penalty_count": len(penalties),
        })

    def log_ats_bonuses(self, bonuses: List[str], total_bonus: float):
        """Log ATS bonuses applied."""
        self._log_step("ATS_BONUSES", {
            "bonuses": bonuses,
            "total_bonus": total_bonus,
            "bonus_count": len(bonuses),
        })

    def log_ats_final_score(
        self, total_score: float, interpretation: str, breakdown: Dict
    ):
        """Log final ATS score."""
        self._log_step("ATS_FINAL_SCORE", {
            "total_score": total_score,
            "interpretation": interpretation,
            "breakdown": breakdown,
        })

    # ==================================================================
    # AI ANALYSIS LOGS
    # ==================================================================

    def log_ai_analysis_start(self, has_jd: bool, resume_length: int):
        """Log AI analysis start."""
        self.start_timer("ai_analysis")
        self._log_step("AI_ANALYSIS_START", {
            "has_job_description": has_jd,
            "resume_length": resume_length,
        })

    def log_ai_analysis_complete(
        self, overall_score: float, job_match: float, ats_score: float
    ):
        """Log AI analysis completion with auto-timing."""
        analysis_time = self.stop_timer("ai_analysis")
        self._log_step("AI_ANALYSIS_COMPLETE", {
            "overall_score": overall_score,
            "job_match_percentage": job_match,
            "ats_score": ats_score,
            "analysis_time_ms": analysis_time,
        })

    def log_skill_gaps(self, gaps: List[Dict]):
        """Log identified skill gaps."""
        self._log_step("SKILL_GAPS", {
            "total_gaps": len(gaps),
            "gaps_preview": [g.get("category", "") for g in gaps[:5]],
        })

    def log_improvements(self, improvements: List[Dict]):
        """Log suggested improvements."""
        self._log_step("IMPROVEMENTS", {
            "total_improvements": len(improvements),
            "by_priority": {
                "high": sum(1 for i in improvements if i.get("priority") == "high"),
                "medium": sum(
                    1 for i in improvements if i.get("priority") == "medium"
                ),
                "low": sum(1 for i in improvements if i.get("priority") == "low"),
            },
        })

    # ==================================================================
    # ERROR LOGGING
    # ==================================================================

    def log_error(self, error_type: str, error_message: str, context: Dict = None):
        """
        Log an error. Errors flush immediately for crash safety.
        """
        error = {
            "type": error_type,
            "message": error_message,
            "timestamp": datetime.now().isoformat(),
            "context": context or {},
        }

        session = _ctx_session.get()
        if session:
            session["errors"].append(error)

        self._log_step("ERROR", error, status="error")

    # ==================================================================
    # METADATA
    # ==================================================================

    def set_metadata(self, key: str, value: Any):
        """
        Set session metadata. Buffered — no immediate disk write.
        """
        session = _ctx_session.get()
        if session:
            session["metadata"][key] = value
            # NO _save_session() call — metadata stored in memory,
            # written at session end via flush + summary

    def get_session_file(self) -> Optional[str]:
        """Get current session log file path."""
        f = _ctx_session_file.get()
        return str(f) if f else None


# ============================================================================
# SINGLETON ACCESSOR
# ============================================================================

_logger: Optional[ProcessLogger] = None


def get_process_logger(mode: str = None) -> ProcessLogger:
    """
    Get or create process logger singleton.

    Args:
        mode: Log level override ("debug", "info", "production", "minimal").
              Only used on first call (when creating the singleton).
              Subsequent calls return the existing instance.
    """
    global _logger
    if _logger is None:
        env_mode = os.environ.get("LOG_MODE", "info")
        effective_mode = mode or env_mode
        retention = int(os.environ.get("LOG_RETENTION_DAYS", "14"))
        pii_redact = os.environ.get("LOG_PII_REDACTION", "true").lower() != "false"
        _logger = ProcessLogger(
            mode=effective_mode,
            retention_days=retention,
            pii_redaction=pii_redact,
        )
    return _logger
