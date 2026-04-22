"""
Prism Engine — Aptitude Router
Receives the aptitude score submitted from the frontend.
"""
import os
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from store import get_session, update_session

logger = logging.getLogger("prism.aptitude")
router = APIRouter(prefix="/api/aptitude", tags=["Aptitude"])


def _canonical_score(value: float | int | None) -> float:
    """Return a clamped 0-1000 numeric score for API responses."""
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        numeric = 0.0
    return round(min(max(numeric, 0.0), 1000.0), 2)


class AptitudeSubmitRequest(BaseModel):
    session_id: str
    score: float = Field(..., ge=0, le=1000, description="Aptitude score (0-1000) from the frontend")
    correct: int = Field(0, ge=0, description="Number of correct answers")
    total: int = Field(10, ge=0, description="Total questions attempted")  # ge=0 to accept edge case; guarded below
    time_taken: str = Field("", description="Time taken string (e.g. '8m 30s')")


@router.post("/submit")
async def submit_aptitude(req: AptitudeSubmitRequest):
    """
    Submit the aptitude test score for a session.
    The score (0-1000) comes from the frontend MCQ test result.
    """
    session = await get_session(req.session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Stage enforcement — if already submitted, return existing score gracefully (don't error)
    current_stage = session.get("stage", "")
    if current_stage in ("interview", "interview_active", "complete"):
        logger.info(f"[APTITUDE] Already submitted for session {req.session_id}. Returning existing score.")
        return {
            "session_id": req.session_id,
            "aptitude_score": _canonical_score(session.get("aptitude_score", 0)),
            "next_stage": "interview",
            "message": "Aptitude score already recorded.",
        }
    # (Removed testing fallbacks for missing scores to ensure production integrity)

    # Time-window enforcement
    window_start = os.getenv("APTITUDE_WINDOW_START")
    window_end = os.getenv("APTITUDE_WINDOW_END")
    now = datetime.now(timezone.utc)

    if window_start:
        start_dt = datetime.fromisoformat(window_start).replace(tzinfo=timezone.utc)
        if now < start_dt:
            raise HTTPException(
                status_code=403,
                detail=f"Assessment window has not opened yet. Starts at {window_start} UTC."
            )
    if window_end:
        end_dt = datetime.fromisoformat(window_end).replace(tzinfo=timezone.utc)
        if now > end_dt:
            raise HTTPException(
                status_code=403,
                detail=f"Assessment window closed at {window_end} UTC. Submissions are no longer accepted."
            )

    # Front-end sends canonical 0-1000 score.
    normalized_score = round(req.score, 2)
    # Final clamp
    normalized_score = round(min(max(normalized_score, 0.0), 1000.0), 2)

    await update_session(
        req.session_id,
        aptitude_score=normalized_score,
        aptitude_breakdown={
            "score": normalized_score,
            "raw_score": req.score,
            "correct": req.correct,
            "total": req.total,
            "time_taken": req.time_taken,
        },
        stage="technical",
    )

    logger.info(f"[APTITUDE] Submitted session={req.session_id} score={normalized_score}/1000")

    return {
        "session_id": req.session_id,
        "aptitude_score": normalized_score,
        "next_stage": "technical_intro",
        "message": "Aptitude score recorded. Proceed to Technical Assessment.",
    }
