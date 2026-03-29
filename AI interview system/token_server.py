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
from fastapi import FastAPI, HTTPException, BackgroundTasks, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel
import uvicorn
import io

from pypdf import PdfReader
from docx import Document

from livekit.api import AccessToken, VideoGrants, LiveKitAPI, CreateAgentDispatchRequest


# ── Request schema (BUG-T4: POST body instead of GET query) ───────────────────

class TokenRequest(BaseModel):
    identity:     str = "candidate"
    name:         str = "Candidate"
    job_title:    str = "Software Engineer"
    resume_text:  str = ""          # safe in POST body — not in logs / history
    candidate:    str = ""
    interviewer:  str = "Lakshmi"
    duration:     str = "10min"      # NEW
    difficulty:   str = "intermediate" # NEW
    # room is intentionally NOT a client field — BUG-T2: server always generates it


# ── FastAPI app ────────────────────────────────────────────────────────────────

app = FastAPI(title="LiveKit Interview Token Server", docs_url=None, redoc_url=None)

# Updated CORS to support React Dev server on :5173 and others
app.add_middleware(
    CORSMiddleware,
    allow_origins  = ["http://localhost:5173", "http://127.0.0.1:5173", "*"],
    allow_methods  = ["*"],
    allow_headers  = ["*"],
)


# ── Resume Extraction ─────────────────────────────────────────────────────────

def extract_text_from_pdf(stream: io.BytesIO) -> str:
    try:
        reader = PdfReader(stream)
        text = ""
        for page in reader.pages:
            content = page.extract_text()
            if content:
                text += content + "\n"
        return text.strip()
    except Exception as e:
        logger.error(f"PDF extraction error: {e}")
        return ""

def extract_text_from_docx(stream: io.BytesIO) -> str:
    try:
        doc = Document(stream)
        text = "\n".join([para.text for para in doc.paragraphs])
        return text.strip()
    except Exception as e:
        logger.error(f"Docx extraction error: {e}")
        return ""

@app.post("/extract-resume")
async def extract_resume(file: UploadFile = File(...)):
    """
    Extract readable text from a PDF or DOCX file.
    Returns JSON { "text": "..." }
    """
    try:
        content = await file.read()
        stream = io.BytesIO(content)
        filename = file.filename.lower() if file.filename else ""
        
        extracted_text = ""
        if filename.endswith(".pdf"):
            extracted_text = extract_text_from_pdf(stream)
        elif filename.endswith(".docx"):
            extracted_text = extract_text_from_docx(stream)
        elif filename.endswith(".txt"):
            extracted_text = content.decode("utf-8", errors="ignore")
        else:
            raise HTTPException(status_code=400, detail="Unsupported file type. Please upload PDF, DOCX, or TXT.")

        if not extracted_text:
            raise HTTPException(status_code=422, detail="Could not extract any text from the file.")

        return {"text": extracted_text}
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Resume extraction crash")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        await file.close()

# ── Token Endpoint ───────────────────────────────────────────────────────────────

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


# ── Routes & Endpoints ─────────────────────────────────────────────────────────


@app.get("/")
async def root():
    """Information page for the Interview Agent."""
    return HTMLResponse(content=f"""
    <html>
        <head>
            <title>Interview Agent Server</title>
            <style>
                body {{ font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #0f172a; color: white; margin: 0; }}
                .card {{ background: #1e293b; padding: 40px; border-radius: 12px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1); max-width: 500px; text-align: center; }}
                h1 {{ color: #38bdf8; margin-top: 0; }}
                p {{ color: #94a3b8; line-height: 1.6; }}
                .btn {{ display: inline-block; background: #38bdf8; color: #0f172a; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; margin-top: 20px; }}
                code {{ background: #334155; padding: 2px 6px; border-radius: 4px; color: #e2e8f0; }}
            </style>
        </head>
        <body>
            <div class="card">
                <h1>🎙 Interview Agent API</h1>
                <p>The Python backend is running successfully at <code>port 7880</code>.</p>
                <p>To access the modern React interface, please open your development server:</p>
                <a href="http://localhost:5173" class="btn">🚀 Open React App (Port 5173)</a>
                <p style="font-size: 0.8rem; margin-top: 24px;">Legacy UI is still available at <code>/legacy</code> if needed.</p>
            </div>
        </body>
    </html>
    """)


@app.get("/legacy")
async def legacy_ui():
    """Serve the legacy browser interview UI."""
    html_path = Path("interview.html")
    if html_path.exists():
        content = html_path.read_text(encoding="utf-8")
        return HTMLResponse(content=content, headers={"Content-Length": str(len(content.encode("utf-8")))})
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
    
    # LOGGING-FIX: check what we actually got from browser
    logger.info(f"[TOKEN] Raw request duration: '{req.duration}' | difficulty: '{req.difficulty}'")

    # Truncate resume at 3 000 chars so the metadata JSON stays small
    truncated_resume = req.resume_text[:3000]

    # PHASE 2: STEP 8 - Read and validate new params
    VALID_DURATIONS = {"3min", "5min", "10min", "15min"}
    VALID_DIFFICULTIES = {"beginner", "intermediate", "advanced"}

    duration = req.duration if req.duration in VALID_DURATIONS else "10min"
    difficulty = req.difficulty if req.difficulty in VALID_DIFFICULTIES else "intermediate"

    # Build metadata that the agent reads from ctx.job.metadata
    meta_dict = {
        "job_title":   req.job_title,
        "resume_text": truncated_resume,
        "candidate":   candidate_name,
        "interviewer": req.interviewer,
        "duration":    duration,
        "difficulty":  difficulty,
    }
    meta = json.dumps(meta_dict, ensure_ascii=False)

    # LOGIC-T1 FIX: JWT carries NO metadata (no participant-visible data leak)
    token = _make_token(
        room     = room,
        identity = req.identity,
        name     = candidate_name,
    )
    logger.info(
        f"[TOKEN] Issued | room={room} | candidate={candidate_name} | role={req.job_title} | "
        f"final_duration={duration} | final_difficulty={difficulty}"
    )
    logger.debug(f"[DISPATCH] Full metadata being sent: {meta}")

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
