"""
Prism Engine — Session Router
Handles starting a new assessment session.
"""
import re
import logging
from typing import Optional, Any
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, model_validator
from store import create_session, get_domain_ids_from_db
from services.domain_jd import get_jd_for_domain, get_all_domains

logger = logging.getLogger("prism.session")
router = APIRouter(prefix="/api/session", tags=["Session"])

# Only allow alphabetic characters and spaces for student name
STUDENT_NAME_PATTERN = re.compile(r'^[A-Za-z][A-Za-z ]{0,48}[A-Za-z]$|^[A-Za-z]{2,50}$')

class StartSessionRequest(BaseModel):
    """
    Permissive model that accepts both legacy 'roll_no' and new 'student_name'.
    Fields are Optional in the schema to prevent 422 errors before our manual check.
    """
    student_name: str | None = None
    user_id: str | None = None
    domain: str | None = None

    @model_validator(mode="before")
    @classmethod
    def resolve_identity_before(cls, data: Any) -> Any:
        if isinstance(data, dict):
            # Resolve name from any source
            name = (data.get("student_name") or data.get("roll_no") or "").strip()
            if name:
                data["student_name"] = name
            
            # user_id is the Cognito sub, crucial for DynamoDB sync
            uid = (data.get("user_id") or data.get("user_id_test") or "").strip()
            if uid:
                data["user_id"] = uid
        return data

print("\n" + "!"*50)
print("DEBUG: session.py router module LOADED")
print("DEBUG: StartSessionRequest Schema:", StartSessionRequest.model_json_schema())
print("!"*50 + "\n")

class StartSessionResponse(BaseModel):
    session_id: str
    roll_no: str
    student_name: str
    user_id: str
    domain: str
    message: str

@router.post("/start", response_model=StartSessionResponse)
async def start_session(request: Request, req: StartSessionRequest):
    """
    Start a new assessment session.
    """
    # Log raw data for deep debugging
    try:
        raw_body = await request.json()
        logger.info(f"Session start request: {raw_body}")
    except:
        pass

    # Explicit checks following the user's request for better error messages
    if not req.student_name:
        raise HTTPException(status_code=422, detail="Student Name is required.")
    
    if not req.domain:
        raise HTTPException(status_code=422, detail="Assessment Domain is required.")

    # Fetch valid domain IDs live from DynamoDB so newly-added admin domains work immediately
    valid_domains = await get_domain_ids_from_db()
    if req.domain not in valid_domains:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid domain '{req.domain}'. Must be one of: {valid_domains}",
        )

    # Use the name resolved by the validator
    name = req.student_name or req.roll_no or "Candidate"
    user_id = req.user_id or ""
    
    session_id = await create_session(roll_no=name, domain=req.domain, user_id=user_id)

    return StartSessionResponse(
        session_id=session_id,
        roll_no=name,
        student_name=name,
        user_id=user_id,
        domain=req.domain,
        message=f"Assessment session started for {name} in {req.domain} domain.",
    )

@router.get("/domains")
async def get_domains():
    """Return the list of all supported assessment domain IDs from DynamoDB."""
    domains = await get_domain_ids_from_db()
    return {"domains": domains}
