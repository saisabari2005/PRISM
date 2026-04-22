import os
import aioboto3
import logging
from fastapi import APIRouter, HTTPException
from store import get_session, update_session
from services.score_engine import calculate_prism_score, get_grade, RESUME_WEIGHT, APTITUDE_WEIGHT, TECHNICAL_WEIGHT, INTERVIEW_WEIGHT
from services.report_gen import generate_report
from datetime import datetime

AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
RESUME_BUCKET = os.getenv("RESUME_BUCKET", "prism-engine-resumes")


def _integrity_label(score: int) -> dict:
    """Return label + color for an integrity score (0-100)."""
    if score >= 100:
        return {"label": "High Integrity",       "color": "#10b981", "icon": "✅"}
    elif score >= 70:
        return {"label": "Moderate Concern",     "color": "#f59e0b", "icon": "⚠️"}
    elif score >= 40:
        return {"label": "Integrity Flagged",    "color": "#ef4444", "icon": "🔴"}
    else:
        return {"label": "Disqualified",         "color": "#7f1d1d", "icon": "❌"}

logger = logging.getLogger("prism.score")
router = APIRouter(prefix="/api/score", tags=["Score"])


def _canonical_score(value) -> float:
    """Return a clamped 0-1000 numeric score for stage outputs and calculations."""
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        numeric = 0.0
    return round(min(max(numeric, 0.0), 1000.0), 2)


async def _finalize_s3_resume(session: dict) -> str:
    """Move resume from pending/ to completed/ in S3."""
    pending_key = session.get("resume_s3_pending_key")
    if not pending_key:
        return ""
    
    roll_no = session["roll_no"]
    session_id = session["session_id"]
    completed_key = f"completed/{roll_no}/{session_id}.pdf"
    
    try:
        aws_session = aioboto3.Session()
        async with aws_session.client("s3", region_name=AWS_REGION) as s3:
            # 1. Copy the object
            await s3.copy_object(
                Bucket=RESUME_BUCKET,
                CopySource={'Bucket': RESUME_BUCKET, 'Key': pending_key},
                Key=completed_key
            )
            # 2. Delete the pending object
            await s3.delete_object(Bucket=RESUME_BUCKET, Key=pending_key)
            
        logger.info(f"[SCORE] Finalized S3 resume: {pending_key} -> {completed_key}")
        return completed_key
    except Exception as e:
        logger.error(f"[SCORE] Failed to finalize S3 resume: {e}")
        return ""


@router.post("/calculate")
async def calculate_score(session_id: str):
    """
    Calculate the final Prism Score for a completed assessment session.
    Requires all 3 stage scores to be saved. Generates LLM report.
    """
    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    resume_score = session.get("resume_score")
    aptitude_score = session.get("aptitude_score")
    technical_score = session.get("technical_score")
    interview_score = session.get("interview_score")

    missing = []
    if resume_score is None:
        missing.append("resume_score")
    if aptitude_score is None:
        missing.append("aptitude_score")
    if technical_score is None:
        missing.append("technical_score")
    if interview_score is None:
        missing.append("interview_score")

    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot calculate Prism Score. Missing: {missing}",
        )

    resume_score = _canonical_score(resume_score)
    aptitude_score = _canonical_score(aptitude_score)
    technical_score = _canonical_score(technical_score)
    interview_score = _canonical_score(interview_score)

    prism_score = calculate_prism_score(resume_score, aptitude_score, technical_score, interview_score)
    grade = get_grade(prism_score)

    logger.info(
        f"[SCORE] Computing Prism Score for session={session_id}: "
        f"resume={resume_score} aptitude={aptitude_score} tech={technical_score} interview={interview_score} "
        f"→ prism={prism_score} grade={grade['grade']}"
    )

    # Generate LLM report
    report = await generate_report(
        roll_no=session["roll_no"],
        domain=session["domain"],
        prism_score=prism_score,
        grade=grade,
        resume_score=resume_score,
        resume_breakdown=session.get("resume_breakdown"),
        aptitude_score=aptitude_score,
        technical_score=technical_score,
        interview_score=interview_score,
    )

    # Finalize S3 Resume (move from pending to completed)
    resume_s3_key = await _finalize_s3_resume(session)

    completed_at = datetime.utcnow().isoformat()
    await update_session(
        session_id,
        prism_score=prism_score,
        grade=grade,
        report=report,
        resume_s3_key=resume_s3_key,
        stage="complete",
        completed_at=completed_at,
    )

    integrity_score = session.get("integrity_score", 100)

    return {
        "session_id": session_id,
        "roll_no": session["roll_no"],
        "domain": session["domain"],
        "prism_score": prism_score,
        "grade": grade,
        "integrity_score": integrity_score,
        "integrity_label": _integrity_label(integrity_score),
        "malpractice_events": len(session.get("malpractice_events", [])),
        "score_breakdown": {
            "resume": {"score": resume_score,   "weight": f"{int(RESUME_WEIGHT*100)}%", "weighted": round(float(resume_score * RESUME_WEIGHT), 2)},
            "aptitude": {"score": aptitude_score, "weight": f"{int(APTITUDE_WEIGHT*100)}%", "weighted": round(float(aptitude_score * APTITUDE_WEIGHT), 2)},
            "technical": {"score": technical_score, "weight": f"{int(TECHNICAL_WEIGHT*100)}%", "weighted": round(float(technical_score * TECHNICAL_WEIGHT), 2)},
            "interview": {"score": interview_score, "weight": f"{int(INTERVIEW_WEIGHT*100)}%", "weighted": round(float(interview_score * INTERVIEW_WEIGHT), 2)},
        },
        "report": report,
        "completed_at": completed_at,
    }


@router.get("/result/{session_id}")
async def get_result(session_id: str):
    """
    Retrieve the full Prism result for a completed session.
    """
    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if session.get("prism_score") is None:
        raise HTTPException(
            status_code=400,
            detail="Prism Score has not been calculated yet. Complete all stages (Resume, Aptitude, Technical, and Interview) for this session first.",
        )

    return {
        "session_id": session_id,
        "roll_no": session["roll_no"],
        "domain": session["domain"],
        "prism_score": _canonical_score(session["prism_score"]),
        "grade": session.get("grade"),
        "resume_score": _canonical_score(session["resume_score"]),
        "aptitude_score": _canonical_score(session["aptitude_score"]),
        "technical_score": _canonical_score(session.get("technical_score")),
        "interview_score": _canonical_score(session["interview_score"]),
        "integrity_score": session.get("integrity_score", 100),
        "report": session.get("report"),
        "completed_at": session.get("completed_at"),
    }
