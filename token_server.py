"""
LiveKit Token Server  +  Agent Dispatcher
==========================================
Two jobs:
  1. Mint a LiveKit JWT for the browser client.
  2. Fire-and-forget dispatch of 'simple-interviewer' to the room.

WHY EXPLICIT DISPATCH IS REQUIRED
-----------------------------------
LiveKit Agents 1.x registers workers with the LiveKit Cloud, but the
cloud will NOT auto-dispatch an agent to every room — it needs an
explicit CreateAgentDispatch call (our approach) OR a dashboard rule.

DISPATCH TIMING
---------------
create_dispatch blocks until the room exists. So we:
  1. Return the token immediately → browser's room.connect() creates the room
  2. After a short delay (DISPATCH_DELAY_S), fire create_dispatch in the
     background → LiveKit cloud routes the job to the registered worker

Run:
    uv run token_server.py   (serves UI + issues tokens)
    uv run db_based.py dev   (registers agent worker with LiveKit cloud)

Then open:  http://localhost:7880/
"""

import asyncio
import json
import logging
import os
from datetime import timedelta
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(".env")

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("token-server")

# ── LiveKit credentials ────────────────────────────────────────────────────────
LIVEKIT_URL        = os.getenv("LIVEKIT_URL",        "")
LIVEKIT_API_KEY    = os.getenv("LIVEKIT_API_KEY",    "")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "")

AGENT_NAME      = "simple-interviewer"  # must match @server.rtc_session(agent_name=...)
TOKEN_TTL       = timedelta(hours=1)
DISPATCH_DELAY_S = 3.0   # seconds to wait after token issued before dispatching
                          # gives the browser time to call room.connect() which creates the room

# ── Imports ────────────────────────────────────────────────────────────────────
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
import uvicorn

from livekit.api import AccessToken, VideoGrants, LiveKitAPI, CreateAgentDispatchRequest

# ── Token helper ───────────────────────────────────────────────────────────────

def _make_token(room: str, identity: str, name: str, metadata: str = "") -> str:
    """Mint a LiveKit JWT for a browser participant."""
    builder = (
        AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name(name)
        .with_ttl(TOKEN_TTL)
        .with_grants(VideoGrants(
            room_join       = True,
            room            = room,
            can_publish     = True,
            can_subscribe   = True,
            can_publish_data= True,
        ))
    )
    if metadata:
        builder = builder.with_metadata(metadata)
    return builder.to_jwt()


# ── Agent dispatch helper ──────────────────────────────────────────────────────

async def _dispatch_agent(room: str, meta: str) -> None:
    """
    Wait briefly for the browser to create the room, then dispatch the agent.
    create_dispatch blocks until the room exists, so we delay first.
    This runs as a background asyncio task (fire-and-forget).
    """
    await asyncio.sleep(DISPATCH_DELAY_S)   # let browser's room.connect() run first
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
        logger.info(f"[DISPATCH] ✅ Agent dispatched | room={room} | dispatch_id={dispatch.id}")
    except Exception as exc:
        # Possible causes: agent already dispatched, room closed, network error.
        logger.warning(f"[DISPATCH] ⚠ create_dispatch: {exc}")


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
    return {"status": "ok", "livekit_url": LIVEKIT_URL, "agent": AGENT_NAME}


@app.get("/token")
async def get_token(
    room:         str = "interview-room",
    identity:     str = "candidate",
    name:         str = "Candidate",
    job_title:    str = "Software Engineer",
    resume_text:  str = "",
    candidate:    str = "",
    interviewer:  str = "Lakshmi",
):
    """
    1. Mint a LiveKit JWT for the browser participant.
    2. Dispatch the 'simple-interviewer' agent to the room.
    3. Return the token + LiveKit URL to the browser.
    """
    if not LIVEKIT_API_KEY or not LIVEKIT_API_SECRET:
        raise HTTPException(500, "LIVEKIT_API_KEY / LIVEKIT_API_SECRET not set in .env")
    if not LIVEKIT_URL:
        raise HTTPException(500, "LIVEKIT_URL not set in .env")

    candidate_name = (candidate or name).strip() or "Candidate"

    # Build metadata that the agent can read from ctx.job.metadata
    meta = json.dumps({
        "job_title":     job_title,
        "resume_text":   resume_text,
        "candidate":     candidate_name,
        "interviewer":   interviewer,
    })

    # Step 1: mint JWT
    token = _make_token(
        room     = room,
        identity = identity,
        name     = candidate_name,
        metadata = meta,
    )
    logger.info(f"[TOKEN] Issued | room={room} | identity={identity} | candidate={candidate_name}")

    # Step 2: schedule agent dispatch as background task (fire-and-forget).
    # We do NOT await it here — the browser needs the token NOW to call
    # room.connect(), which creates the room. Only then can create_dispatch succeed.
    asyncio.create_task(_dispatch_agent(room=room, meta=meta))
    logger.info(f"[DISPATCH] Scheduled for room={room} in {DISPATCH_DELAY_S}s")

    # Step 3: return token immediately
    return {
        "token":       token,
        "livekit_url": LIVEKIT_URL,
        "room":        room,
    }


@app.get("/favicon.ico")
async def favicon():
    return JSONResponse({}, status_code=204)


# ── Entry point ────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print(f"""
╔══════════════════════════════════════════════════════╗
║      LiveKit Interview Token Server  v2              ║
╠══════════════════════════════════════════════════════╣
║  UI  URL   :  http://localhost:7880/                 ║
║  Token URL :  http://localhost:7880/token            ║
║  Health    :  http://localhost:7880/health           ║
║  Agent     :  {AGENT_NAME:<38} ║
║  LiveKit   :  {LIVEKIT_URL:<38} ║
╚══════════════════════════════════════════════════════╝

⚠  Make sure the agent is also running:
   uv run db_based.py dev
""")
    uvicorn.run(app, host="0.0.0.0", port=7880, log_level="info")
