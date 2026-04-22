"""
Prism Engine — Proctoring Router
Receives malpractice event logs from the frontend and exposes
an admin dashboard API for reviewing flagged sessions.
"""
import os
import logging
from datetime import datetime
from fastapi import APIRouter, HTTPException, Header
from pydantic import BaseModel
from typing import Optional
from store import get_session, update_session, list_sessions

logger = logging.getLogger("prism.proctor")
router = APIRouter(prefix="/api/proctor", tags=["Proctoring"])

# Admin auth — set PROCTOR_SECRET in .env; empty = dashboard disabled
PROCTOR_SECRET = os.getenv("PROCTOR_SECRET", "")


# ─────────────────────── Schemas ────────────────────────────────────────────

class MalpracticeEvent(BaseModel):
    session_id: str
    event_type: str
    timestamp: Optional[str] = None
    metadata: Optional[dict] = None


# ─────────────────────── Frontend-callable: log an event ────────────────────

@router.post("/log-event")
async def log_event(event: MalpracticeEvent):
    """
    Called by the frontend (fire-and-forget) every time a malpractice
    event is detected on the candidate's machine.
    """
    session = await get_session(event.session_id)
    if not session:
        # Don't raise — frontend fires this as background fetch, session may
        # have expired. Silently accept and discard.
        return {"status": "session_not_found"}

    ts = event.timestamp or datetime.utcnow().isoformat()

    # Append to event list
    events: list = session.get("malpractice_events", [])
    events.append({
        "type":      event.event_type,
        "timestamp": ts,
        "metadata":  event.metadata or {},
    })

    # Recalculate integrity score
    integrity = _calc_integrity(events)

    await update_session(
        event.session_id,
        malpractice_events=events,
        integrity_score=integrity,
    )

    logger.warning(
        f"[PROCTOR] session={event.session_id} event={event.event_type} "
        f"integrity={integrity}"
    )
    return {"status": "logged", "integrity_score": integrity}


# ─────────────────────── Admin endpoints ────────────────────────────────────

def _require_admin(x_proctor_key: Optional[str]):
    if PROCTOR_SECRET and x_proctor_key != PROCTOR_SECRET:
        raise HTTPException(
            status_code=403,
            detail="Invalid or missing X-Proctor-Key header.",
        )


@router.get("/sessions")
async def list_flagged_sessions(x_proctor_key: Optional[str] = Header(None)):
    """
    Admin: returns all sessions with malpractice summary.
    Requires X-Proctor-Key header matching PROCTOR_SECRET env var.
    """
    _require_admin(x_proctor_key)
    sessions = await list_sessions()
    return {
        "sessions": [
            {
                "session_id":        s["session_id"],
                "roll_no":           s["roll_no"],
                "domain":            s["domain"],
                "stage":             s.get("stage"),
                "integrity_score":   s.get("integrity_score", 100),
                "event_count":       len(s.get("malpractice_events", [])),
                "disqualified":      s.get("disqualified", False),
                "created_at":        s.get("created_at"),
                "completed_at":      s.get("completed_at"),
                "prism_score":       s.get("prism_score"),
            }
            for s in sessions
        ]
    }


@router.get("/session/{session_id}")
async def get_session_detail(
    session_id: str,
    x_proctor_key: Optional[str] = Header(None),
):
    """
    Admin: full malpractice event log for a single session.
    """
    _require_admin(x_proctor_key)
    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    return {
        "session_id":      session_id,
        "roll_no":         session["roll_no"],
        "domain":          session["domain"],
        "stage":           session.get("stage"),
        "integrity_score": session.get("integrity_score", 100),
        "disqualified":    session.get("disqualified", False),
        "prism_score":     session.get("prism_score"),
        "events":          session.get("malpractice_events", []),
        "created_at":      session.get("created_at"),
        "completed_at":    session.get("completed_at"),
    }


# ─────────────────────── Integrity formula ──────────────────────────────────

def _calc_integrity(events: list) -> int:
    """
    Starts at 100. Applies deductions per violation type.
    Returns clamped 0-100 value.
    """
    score = 100
    DEDUCTIONS = {
        "fullscreen_exit":    15,
        "tab_switch":         15,
        "visibility_hidden":  15,
        "focus_lost":         10,
        "devtools_open":      20,
        "copy_paste":         10,
        "keyboard_shortcut":   5,
        "disqualified":       100,  # zero out
    }
    for ev in events:
        score -= DEDUCTIONS.get(ev.get("type", ""), 5)
        if score <= 0:
            return 0
    return max(0, score)
