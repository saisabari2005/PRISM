"""
Prism Engine — Interview Router
Proxies token requests to the AI Interviewer token server.
Also receives the final interview score from the frontend.
"""
import os
import logging
import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from store import get_session, update_session

logger = logging.getLogger("prism.interview")
router = APIRouter(prefix="/api/interview", tags=["Interview"])

# Load from env — never hardcode service URLs
TOKEN_SERVER_URL = os.getenv("INTERVIEW_TOKEN_URL", "http://localhost:7880")
TIMEOUT = float(os.getenv("INTERVIEW_TIMEOUT", "30"))


@router.post("/start")
async def start_interview(session_id: str):
    """
    Start an AI interview for a session.
    Fetches domain + roll_no from session, dispatches to LiveKit Token Server.
    Returns { token, livekit_url, room }.
    """
    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if session.get("aptitude_score") is None:
        logger.warning(f"Aptitude test missing for session {session_id}, defaulting to 50 for testing.")
        await update_session(session_id, aptitude_score=50)
        session["aptitude_score"] = 50

    domain = session["domain"]
    roll_no = session["roll_no"]

    # Determine interview difficulty based on earlier scores
    resume_score = session.get("resume_score", 50)
    aptitude_score = session.get("aptitude_score", 50)
    avg_so_far = (resume_score + aptitude_score) / 2

    if avg_so_far >= 650:
        difficulty = "advanced"
    elif avg_so_far >= 400:
        difficulty = "intermediate"
    else:
        difficulty = "beginner"

    logger.info(
        f"[INTERVIEW] Starting session={session_id} domain={domain} difficulty={difficulty}"
    )

    token_payload = {
        "identity": roll_no.lower().replace(" ", "-"),
        "name": roll_no,
        "job_title": domain,       # domain becomes the job title for question generation
        "resume_text": "",         # resume text not forwarded to keep payload small
        "candidate": roll_no,
        "interviewer": "Prism AI",
        "duration": "10min",
        "difficulty": difficulty,
        "domain": domain,          # explicit domain field (requires token_server update)
    }

    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            response = await client.post(
                f"{TOKEN_SERVER_URL}/token",
                json=token_payload,
            )
            response.raise_for_status()
            result = response.json()

    except httpx.HTTPStatusError as e:
        logger.error(f"[INTERVIEW] Token server error: {e}")
        raise HTTPException(
            status_code=502,
            detail=f"Interview token server error: {e.response.text}",
        )
    except httpx.RequestError as e:
        logger.error(f"[INTERVIEW] Connection error: {e}")
        raise HTTPException(
            status_code=503,
            detail="Interview token server is unavailable. Ensure it is running on port 7880.",
        )

    await update_session(session_id, interview_room=result.get("room"), stage="interview_active")

    return {
        "session_id": session_id,
        "token": result["token"],
        "livekit_url": result["livekit_url"],
        "room": result["room"],
        "difficulty": difficulty,
        "domain": domain,
    }


class InterviewCompleteRequest(BaseModel):
    session_id: str
    interview_score: float = Field(..., ge=0, le=1000, description="Interview score (0-1000)")
    duration_seconds: int = Field(0, ge=0)
    questions_answered: int = Field(0, ge=0)


@router.post("/complete")
async def complete_interview(req: InterviewCompleteRequest):
    """
    Record the final interview score for a session.
    Called by the frontend after the interview ends.
    """
    session = await get_session(req.session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Stage enforcement: prevent double-submission or out-of-order calls
    current_stage = session.get("stage", "")
    if current_stage == "complete":
        raise HTTPException(
            status_code=409,
            detail="Interview score has already been submitted for this session."
        )
    if current_stage not in ("interview_active", "interview"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot submit interview score. Current stage is '{current_stage}'. "
                   "Complete all prior stages first."
        )

    # Clamp score to valid range
    interview_score = round(min(max(float(req.interview_score), 0.0), 1000.0), 2)

    await update_session(
        req.session_id,
        interview_score=interview_score,
        interview_breakdown={
            "score": interview_score,
            "duration_seconds": req.duration_seconds,
            "questions_answered": req.questions_answered,
        },
        stage="complete",
    )

    logger.info(
        f"[INTERVIEW] Completed session={req.session_id} score={interview_score}"
    )

    return {
        "session_id": req.session_id,
        "interview_score": interview_score,
        "next_stage": "score",
        "message": "Interview score recorded. Ready to calculate Prism Score.",
    }
