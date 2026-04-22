"""
Prism Engine — Resume Router
Proxies resume analysis to the Resume Analyzer service with domain-specific JD.
"""
import os
import logging
import httpx
import aioboto3
from fastapi import APIRouter, HTTPException, UploadFile, File, Form
from store import get_session, update_session
from services.domain_jd import get_jd_for_domain
from services.score_engine import normalize_resume_score

logger = logging.getLogger("prism.resume")
router = APIRouter(prefix="/api/resume", tags=["Resume"])

RESUME_ANALYZER_URL = os.getenv("RESUME_ANALYZER_URL", "http://localhost:8000")
TIMEOUT = 120.0  # Resume analysis can take up to 60s with BERT
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
RESUME_BUCKET = os.getenv("RESUME_BUCKET", "prism-engine-resumes")


async def _upload_resume_to_s3_pending(session_id: str, filename: str, file_bytes: bytes, content_type: str) -> str:
    """Upload resume PDF to S3 pending/ prefix. Returns the S3 key."""
    safe_filename = filename.replace(" ", "_")
    s3_key = f"pending/{session_id}/{safe_filename}"
    try:
        session = aioboto3.Session()
        async with session.client("s3", region_name=AWS_REGION) as s3:
            await s3.put_object(
                Bucket=RESUME_BUCKET,
                Key=s3_key,
                Body=file_bytes,
                ContentType=content_type or "application/pdf",
            )
        logger.info(f"[RESUME] Uploaded to S3: s3://{RESUME_BUCKET}/{s3_key}")
        return s3_key
    except Exception as e:
        logger.warning(f"[RESUME] S3 upload failed (non-fatal): {e}")
        return ""  # Non-fatal: continue assessment even if upload fails


@router.post("/analyze")
async def analyze_resume(
    session_id: str = Form(...),
    file: UploadFile = File(...),
):
    """
    Upload a resume and analyze it for the domain associated with the session.
    """
    # DEBUG PRINTS AS REQUESTED
    print("\n" + "="*50)
    print(f"DEBUG SESSION: {session_id}")
    print(f"DEBUG FILE: {file.filename if file else 'NO FILE'}")
    print(f"DEBUG CONTENT_TYPE: {file.content_type if file else 'N/A'}")
    print("="*50 + "\n")

    logger.info(f"[DEBUG] analyze_resume hit. session_id='{session_id}' file='{file.filename}'")
    
    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    domain = session["domain"]
    job_description = get_jd_for_domain(domain)

    logger.info(f"[RESUME] Analyzing for session={session_id} domain={domain}")

    # Step 1: Upload the resume and get extracted text
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            file_content = await file.read()
            upload_response = await client.post(
                f"{RESUME_ANALYZER_URL}/api/upload",
                files={"file": (file.filename, file_content, file.content_type)},
            )
            upload_response.raise_for_status()
            upload_result = upload_response.json()
            resume_text = upload_result.get("text_content", "")

            if not resume_text:
                raise HTTPException(status_code=422, detail="Could not extract text from resume file.")

    except httpx.HTTPStatusError as e:
        logger.error(f"[RESUME] Upload error: {e}")
        try:
            err_body = e.response.json()
            raw_detail = err_body.get("detail", "")
            if isinstance(raw_detail, dict):
                msg = raw_detail.get("error") or raw_detail.get("message") or str(raw_detail)
                details = raw_detail.get("details", "")
                if details:
                    msg = f"{msg} — {details}"
            else:
                msg = str(raw_detail) or e.response.text
        except Exception:
            msg = e.response.text or "Resume upload failed."
        raise HTTPException(status_code=422, detail=msg)
    except httpx.RequestError as e:
        logger.error(f"[RESUME] Connection error: {e}")
        raise HTTPException(
            status_code=503,
            detail="Resume Analyzer service is unavailable. Ensure it is running on port 8000.",
        )

    # Step 2: Analyze the resume text against the domain JD
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            analyze_response = await client.post(
                f"{RESUME_ANALYZER_URL}/api/analyze",
                json={
                    "resume_text": resume_text,
                    "job_description": job_description,
                },
            )
            analyze_response.raise_for_status()
            analysis_result = analyze_response.json()

    except httpx.HTTPStatusError as e:
        logger.error(f"[RESUME] Analysis error: {e}")
        try:
            err_body = e.response.json()
            raw_detail = err_body.get("detail", "")
            if isinstance(raw_detail, dict):
                msg = raw_detail.get("error") or raw_detail.get("message") or str(raw_detail)
            else:
                msg = str(raw_detail) or e.response.text
        except Exception:
            msg = e.response.text or "Resume analysis failed."
        raise HTTPException(status_code=422, detail=msg)
    except httpx.RequestError as e:
        logger.error(f"[RESUME] Connection error during analysis: {e}")
        raise HTTPException(
            status_code=503,
            detail="Resume Analyzer service is unavailable during analysis.",
        )

    # Step 3: Extract and normalize scores
    scores = analysis_result.get("scores", {})
    raw_overall = scores.get("overall_score", 0)
    job_match = scores.get("job_match_percentage", 0)
    ats_score = scores.get("ats_score", 0)

    normalized_score = normalize_resume_score(raw_overall)
    normalized_score = round(min(max(normalized_score, 0.0), 1000.0), 2)

    breakdown = {
        "overall_score_raw": raw_overall,
        "overall_score_normalized": normalized_score,
        "job_match_percentage": job_match,
        "ats_score": ats_score,
        "domain": domain,
    }

    # Step 4: Upload raw PDF to S3 pending/ (non-blocking, non-fatal)
    s3_pending_key = await _upload_resume_to_s3_pending(
        session_id=session_id,
        filename=file.filename or f"{session_id}.pdf",
        file_bytes=file_content,
        content_type=file.content_type or "application/pdf",
    )

    # Save to session — include s3 pending key and filename for finalization on completion
    await update_session(
        session_id,
        resume_score=normalized_score,
        resume_breakdown=breakdown,
        resume_filename=file.filename or f"{session_id}.pdf",
        resume_s3_pending_key=s3_pending_key,
        stage="aptitude",
    )

    logger.info(f"[RESUME] Completed session={session_id} score={normalized_score} s3_pending={s3_pending_key}")

    return {
        "session_id": session_id,
        "resume_score": normalized_score,
        "breakdown": breakdown,
        "skill_gaps": analysis_result.get("skill_gaps", []),
        "extracted_skills": analysis_result.get("extracted_skills", []),
        "improvements": analysis_result.get("improvements", []),
        "summary_text": (
            v if (v := analysis_result.get("summary_text"))
            and isinstance(v, str) and v.strip() and v.strip().lower() != "none"
            else None
        ),
        "next_stage": "aptitude",
    }

