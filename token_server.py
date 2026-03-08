"""
LiveKit Token Server  +  Agent Dispatcher
==========================================
Two jobs:
  1. Mint a LiveKit JWT for the browser client.
  2. Fire-and-forget dispatch of the agent to the room.

FIXES APPLIED
-------------
BUG-T1  BackgroundTasks instead of asyncio.create_task (task survival on shutdown)
BUG-T2  Unique room name generated server-side (no collision between sessions)
BUG-T3  Retry loop (5 × 2 s) instead of fixed DISPATCH_DELAY_S sleep
BUG-T4  POST /token with JSON body (resume text was leaking in URLs / logs)
LOGIC-T1 JWT carries no metadata (only dispatch request carries it — no data leak)
LOGIC-T2 Startup warning when LIVEKIT_URL is not WSS (plain HTTP is insecure)
LOGIC-T3 AGENT_NAME sourced from .env so token_server + db_based stay in sync

Run:
    uv run token_server.py   (serves UI + issues tokens)
    uv run db_based.py dev   (registers agent worker with LiveKit cloud)

Then open:  http://localhost:7880/
"""

import asyncio
import json
import logging
import os
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv

load_dotenv(".env")

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("token-server")

# ── LiveKit credentials ────────────────────────────────────────────────────────
LIVEKIT_URL        = os.getenv("LIVEKIT_URL",        "")
LIVEKIT_API_KEY    = os.getenv("LIVEKIT_API_KEY",    "")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "")

# LOGIC-T3 FIX: read from .env so db_based.py and token_server.py never diverge.
# Must match @server.rtc_session(agent_name=...) in db_based.py.
AGENT_NAME = os.getenv("AGENT_NAME", "simple-interviewer")

TOKEN_TTL            = timedelta(hours=1)
DISPATCH_MAX_RETRIES = 5    # BUG-T3: retry up to 5 times
DISPATCH_RETRY_S     = 2.0  # BUG-T3: seconds between retries

# LOGIC-T2 FIX: warn early if not using WSS
if LIVEKIT_URL and not LIVEKIT_URL.startswith("wss://"):
    logger.warning(
        "LIVEKIT_URL does not start with wss:// — "
        "production deployments must use WSS/HTTPS to protect JWT tokens."
    )

# ── Imports ────────────────────────────────────────────────────────────────────
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel
import uvicorn

from livekit.api import AccessToken, VideoGrants, LiveKitAPI, CreateAgentDispatchRequest


# ── Request schema (BUG-T4: POST body instead of GET query) ───────────────────

class TokenRequest(BaseModel):
    identity:     str = "candidate"
    name:         str = "Candidate"
    job_title:    str = "Software Engineer"
    resume_text:  str = ""          # safe in POST body — not in logs / history
    candidate:    str = ""
    interviewer:  str = "Lakshmi"
    # room is intentionally NOT a client field — BUG-T2: server always generates it


# ── Token helper ───────────────────────────────────────────────────────────────

def _make_token(room: str, identity: str, name: str) -> str:
    """
    Mint a LiveKit JWT for a browser participant.

    LOGIC-T1 FIX: No metadata on the JWT.
    - Participant JWT metadata is visible to ALL room participants.
    - The agent reads session data from ctx.job.metadata (dispatch metadata).
    - Putting resume text in the JWT would leak it to every participant.
    """
    return (
        AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name(name)
        .with_ttl(TOKEN_TTL)
        .with_grants(VideoGrants(
            room_join        = True,
            room             = room,
            can_publish      = True,
            can_subscribe    = True,
            can_publish_data = True,
        ))
        .to_jwt()
    )


# ── Agent dispatch helper ──────────────────────────────────────────────────────

async def _dispatch_agent(room: str, meta: str) -> None:
    """
    BUG-T3 FIX: Retry up to DISPATCH_MAX_RETRIES times with DISPATCH_RETRY_S
    backoff instead of a single fixed sleep.

    The retry loop handles cold-start races where the browser hasn't called
    room.connect() yet (so the room doesn't exist when we first try).
    Each failed attempt is retried after a short sleep. Only the final
    failure is logged as an error.
    """
    last_exc: Optional[Exception] = None

    for attempt in range(1, DISPATCH_MAX_RETRIES + 1):
        await asyncio.sleep(DISPATCH_RETRY_S)
        try:
            async with LiveKitAPI(
                url        = LIVEKIT_URL,
                api_key    = LIVEKIT_API_KEY,
                api_secret = LIVEKIT_API_SECRET,
            ) as lkapi:
                dispatch = await lkapi.agent_dispatch.create_dispatch(
                    CreateAgentDispatchRequest(
                        room       = room,
                        agent_name = AGENT_NAME,
                        metadata   = meta,   # agent reads via ctx.job.metadata
                    )
                )
            logger.info(
                f"[DISPATCH] ✅ Agent dispatched | room={room} | "
                f"attempt={attempt} | dispatch_id={dispatch.id}"
            )
            return  # success — stop retrying
        except Exception as exc:
            last_exc = exc
            logger.warning(
                f"[DISPATCH] ⚠ Attempt {attempt}/{DISPATCH_MAX_RETRIES} failed: {exc}"
            )

    # All retries exhausted
    logger.error(
        f"[DISPATCH] ❌ All {DISPATCH_MAX_RETRIES} attempts failed for room={room}. "
        f"Last error: {last_exc}"
    )


# ── FastAPI app ────────────────────────────────────────────────────────────────

app = FastAPI(title="LiveKit Interview Token Server", docs_url=None, redoc_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins  = ["*"],
    allow_methods  = ["GET", "POST", "OPTIONS"],
    allow_headers  = ["*"],
)


@app.get("/")
async def root():
    """Serve the browser interview UI."""
    html = Path("interview.html")
    if html.exists():
        # Read fresh on every request — FileResponse caches file size at open
        # time, causing 'Response content longer than Content-Length' when the
        # HTML file grows after server start.
        content = html.read_bytes()
        return HTMLResponse(content=content)
    return JSONResponse({"error": "interview.html not found"}, status_code=404)


@app.get("/health")
async def health():
    return {
        "status":      "ok",
        "livekit_url": LIVEKIT_URL,
        "agent":       AGENT_NAME,
        "wss_ok":      LIVEKIT_URL.startswith("wss://"),
    }


@app.post("/token")
async def post_token(req: TokenRequest, background_tasks: BackgroundTasks):
    """
    POST /token — accepts a JSON body with interview metadata.

    BUG-T4 FIX: Changed from GET to POST.
      - Resume text can be thousands of chars — too long for GET URLs.
      - GET params appear in server access logs, browser history, and
        Referer headers — a privacy violation for candidate PII.

    BUG-T2 FIX: Room name is generated server-side (uuid4 hex).
      - Prevents two simultaneous candidates from sharing a room.

    BUG-T1 FIX: Uses FastAPI BackgroundTasks instead of asyncio.create_task.
      - create_task tasks are dropped on shutdown if not awaited.
      - BackgroundTasks runs after the response is sent, within ASGI lifecycle.
    """
    if not LIVEKIT_API_KEY or not LIVEKIT_API_SECRET:
        raise HTTPException(500, "LIVEKIT_API_KEY / LIVEKIT_API_SECRET not set in .env")
    if not LIVEKIT_URL:
        raise HTTPException(500, "LIVEKIT_URL not set in .env")

    # BUG-T2 FIX: always generate a unique room per session
    room = f"interview-{uuid.uuid4().hex[:12]}"

    candidate_name = (req.candidate or req.name).strip() or "Candidate"

    # Truncate resume at 3 000 chars so the metadata JSON stays small
    truncated_resume = req.resume_text[:3000]

    # Build metadata that the agent reads from ctx.job.metadata
    meta = json.dumps({
        "job_title":   req.job_title,
        "resume_text": truncated_resume,
        "candidate":   candidate_name,
        "interviewer": req.interviewer,
    }, ensure_ascii=False)

    # LOGIC-T1 FIX: JWT carries NO metadata (no participant-visible data leak)
    token = _make_token(
        room     = room,
        identity = req.identity,
        name     = candidate_name,
    )
    logger.info(
        f"[TOKEN] Issued | room={room} | identity={req.identity} | "
        f"candidate={candidate_name} | role={req.job_title}"
    )

    # BUG-T1 FIX: BackgroundTasks — survives across ASGI lifecycle; no dropped tasks.
    # BUG-T3 FIX: _dispatch_agent now retries up to 5× instead of single fixed delay.
    background_tasks.add_task(_dispatch_agent, room=room, meta=meta)
    logger.info(f"[DISPATCH] Scheduled for room={room} (retry loop, max {DISPATCH_MAX_RETRIES}×)")

    return {
        "token":       token,
        "livekit_url": LIVEKIT_URL,
        "room":        room,
    }


# ── Backward-compat GET /token (deprecated — redirects callers to POST) ────────

@app.get("/token")
async def get_token_deprecated():
    """
    BUG-T4: GET /token is now deprecated.
    Return a clear error so old callers see what to change.
    """
    return JSONResponse(
        {
            "error": "GET /token is deprecated. Use POST /token with a JSON body.",
            "example": {
                "method": "POST",
                "url": "/token",
                "body": {
                    "identity":    "candidate-abc12",
                    "name":        "Jane Doe",
                    "job_title":   "ML Engineer",
                    "resume_text": "...",
                    "interviewer": "Lakshmi",
                },
            },
        },
        status_code=405,
    )


@app.get("/favicon.ico")
async def favicon():
    return JSONResponse({}, status_code=204)


# ── Entry point ────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print(f"""
╔══════════════════════════════════════════════════════╗
║      LiveKit Interview Token Server  v3              ║
╠══════════════════════════════════════════════════════╣
║  UI  URL   :  http://localhost:7880/                 ║
║  Token URL :  POST http://localhost:7880/token       ║
║  Health    :  http://localhost:7880/health           ║
║  Agent     :  {AGENT_NAME:<38} ║
║  LiveKit   :  {LIVEKIT_URL:<38} ║
╚══════════════════════════════════════════════════════╝

⚠  Make sure the agent is also running:
   uv run db_based.py dev
""")
    uvicorn.run(app, host="0.0.0.0", port=7880, log_level="info")
