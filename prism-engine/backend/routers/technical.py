"""
Prism Engine — Technical MCQ Router
Receives the technical score submitted from the frontend.
"""
import logging
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from store import get_session, update_session

logger = logging.getLogger("prism.technical")
router = APIRouter(prefix="/api/technical", tags=["Technical"])


def _canonical_score(value: float | int | None) -> float:
    """Return a clamped 0-1000 numeric score for API responses."""
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        numeric = 0.0
    return round(min(max(numeric, 0.0), 1000.0), 2)


class TechnicalSubmitRequest(BaseModel):
    session_id: str
    score: float = Field(..., ge=0, le=1000, description="Technical score (0-1000) from the frontend")
    correct: int = Field(0, ge=0, description="Number of correct answers")
    total: int = Field(20, ge=0, description="Total questions attempted")
    time_taken: str = Field("", description="Time taken string (e.g. '12m 30s')")
    breakdown: dict = Field({}, description="Topic-wise breakdown")


@router.post("/submit")
async def submit_technical(req: TechnicalSubmitRequest):
    """
    Submit the technical test score for a session.
    The score (0-1000) comes from the frontend Groq-based technical evaluation.
    """
    session = await get_session(req.session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Stage enforcement
    current_stage = session.get("stage", "")
    if current_stage in ("interview", "interview_active", "complete"):
        logger.info(f"[TECHNICAL] Already submitted for session {req.session_id}. Returning existing score.")
        return {
            "session_id": req.session_id,
            "technical_score": _canonical_score(session.get("technical_score", 0)),
            "next_stage": "interview",
            "message": "Technical score already recorded.",
        }

    # Front-end sends canonical 0-1000 score.
    normalized_score = round(req.score, 2)
    # Final clamp
    normalized_score = round(min(max(normalized_score, 0.0), 1000.0), 2)

    await update_session(
        req.session_id,
        technical_score=normalized_score,
        technical_breakdown={
            "score": normalized_score,
            "raw_score": req.score,
            "correct": req.correct,
            "total": req.total,
            "time_taken": req.time_taken,
            "topics": req.breakdown.get("topic_breakdown", []),
            "strengths": req.breakdown.get("strengths", []),
            "improvement_areas": req.breakdown.get("improvement_areas", []),
            "verdict": req.breakdown.get("overall_verdict", ""),
        },
        stage="interview",
    )

    logger.info(f"[TECHNICAL] Submitted session={req.session_id} score={normalized_score}/1000")

    return {
        "session_id": req.session_id,
        "technical_score": normalized_score,
        "next_stage": "interview",
        "message": "Technical score recorded. Proceed to AI Interview.",
    }
