"""
LiveKit Interview Token Server — AWS Lambda Edition
====================================================
Wraps the original token_server.py for AWS Lambda using Mangum.

Changes from local version:
  - Replaced uvicorn.run() with Mangum handler
  - Added triple-layer CORS safety net (same pattern as resume-analyzer)
  - All temp file writes (if any) redirected to /tmp
"""
import asyncio
import json
import logging
import os
import uuid
import io
import traceback
from datetime import timedelta
from typing import Optional

from dotenv import load_dotenv
load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("token-server")

# ── LiveKit credentials ──────────────────────────────────────────────────────
LIVEKIT_URL        = os.getenv("LIVEKIT_URL", "")
LIVEKIT_API_KEY    = os.getenv("LIVEKIT_API_KEY", "")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "")
AGENT_NAME         = os.getenv("AGENT_NAME", "simple-interviewer")

TOKEN_TTL            = timedelta(hours=1)
DISPATCH_MAX_RETRIES = 5
DISPATCH_RETRY_S     = 2.0

if LIVEKIT_URL and not LIVEKIT_URL.startswith("wss://"):
    logger.warning("LIVEKIT_URL does not start with wss:// — use WSS in production.")

# ── Imports ──────────────────────────────────────────────────────────────────
from fastapi import FastAPI, HTTPException, BackgroundTasks, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response
from pydantic import BaseModel
from mangum import Mangum

from pypdf import PdfReader
from docx import Document

from livekit.api import AccessToken, VideoGrants, LiveKitAPI, CreateAgentDispatchRequest


# ── Pydantic schema ──────────────────────────────────────────────────────────
class TokenRequest(BaseModel):
    identity:     str = "candidate"
    name:         str = "Candidate"
    job_title:    str = "Software Engineer"
    resume_text:  str = ""
    candidate:    str = ""
    interviewer:  str = "Lakshmi"
    duration:     str = "10min"
    difficulty:   str = "intermediate"


# ── FastAPI app ──────────────────────────────────────────────────────────────
app = FastAPI(
    title="PRISM Interview Token Server",
    description="Issues LiveKit JWTs and dispatches AI interview agents.",
    version="2.0.0",
    docs_url=None,
    redoc_url=None,
)


# === TRIPLE-LAYER CORS SAFETY NET ===
# Layer 1: Raw ASGI middleware — runs outermost, catches ALL crashes including
# those inside route handlers, and always injects CORS headers into the response.
class CORSAlwaysMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # Handle preflight OPTIONS immediately
        if request.method == "OPTIONS":
            return Response(
                status_code=200,
                headers={
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
                    "Access-Control-Allow-Headers": "*",
                    "Access-Control-Max-Age": "86400",
                }
            )
        try:
            response = await call_next(request)
        except Exception as exc:
            tb = traceback.format_exc()
            logger.error(f"FATAL: Unhandled exception in middleware: {exc}\n{tb}")
            response = JSONResponse(
                status_code=500,
                content={
                    "detail": str(exc),
                    "type": type(exc).__name__,
                    "message": "Internal Server Error",
                }
            )
        # Always inject CORS headers
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "*"
        return response


# Apply outer middleware first
app.add_middleware(CORSAlwaysMiddleware)

# Layer 2: FastAPI's built-in CORS (standard requests fallback)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Layer 3: Global exception handler for unhandled route-level exceptions
@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    tb = traceback.format_exc()
    logger.error(f"ERROR: Unhandled exception: {exc}\n{tb}")
    return JSONResponse(
        status_code=500,
        content={
            "detail": str(exc),
            "type": type(exc).__name__,
            "message": "Internal Server Error",
        }
    )


# ── Resume extraction helpers ────────────────────────────────────────────────
def extract_text_from_pdf(stream: io.BytesIO) -> str:
    try:
        reader = PdfReader(stream)
        return "\n".join(
            p.extract_text().strip()
            for p in reader.pages
            if p.extract_text()
        ).strip()
    except Exception as e:
        logger.error(f"PDF extraction error: {e}")
        return ""


def extract_text_from_docx(stream: io.BytesIO) -> str:
    try:
        doc = Document(stream)
        return "\n".join(para.text for para in doc.paragraphs).strip()
    except Exception as e:
        logger.error(f"Docx extraction error: {e}")
        return ""


# ── Token helper ─────────────────────────────────────────────────────────────
def _make_token(room: str, identity: str, name: str) -> str:
    return (
        AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name(name)
        .with_ttl(TOKEN_TTL)
        .with_grants(VideoGrants(
            room_join=True,
            room=room,
            can_publish=True,
            can_subscribe=True,
            can_publish_data=True,
        ))
        .to_jwt()
    )


# ── Agent dispatch helper ────────────────────────────────────────────────────
async def _dispatch_agent(room: str, meta: str) -> None:
    last_exc: Optional[Exception] = None
    for attempt in range(1, DISPATCH_MAX_RETRIES + 1):
        await asyncio.sleep(DISPATCH_RETRY_S)
        try:
            async with LiveKitAPI(
                url=LIVEKIT_URL,
                api_key=LIVEKIT_API_KEY,
                api_secret=LIVEKIT_API_SECRET,
            ) as lkapi:
                dispatch = await lkapi.agent_dispatch.create_dispatch(
                    CreateAgentDispatchRequest(
                        room=room,
                        agent_name=AGENT_NAME,
                        metadata=meta,
                    )
                )
            logger.info(f"[DISPATCH] ✅ Agent dispatched | room={room} | attempt={attempt} | id={dispatch.id}")
            return
        except Exception as exc:
            last_exc = exc
            logger.warning(f"[DISPATCH] ⚠ Attempt {attempt}/{DISPATCH_MAX_RETRIES} failed: {exc}")

    logger.error(f"[DISPATCH] ❌ All {DISPATCH_MAX_RETRIES} attempts failed for room={room}. Last: {last_exc}")


# ── Routes ───────────────────────────────────────────────────────────────────
@app.get("/health")
async def health():
    return {
        "status": "ok",
        "livekit_url": LIVEKIT_URL,
        "agent": AGENT_NAME,
        "wss_ok": LIVEKIT_URL.startswith("wss://"),
    }


@app.post("/extract-resume")
async def extract_resume(file: UploadFile = File(...)):
    try:
        content = await file.read()
        stream = io.BytesIO(content)
        filename = (file.filename or "").lower()

        if filename.endswith(".pdf"):
            text = extract_text_from_pdf(stream)
        elif filename.endswith(".docx"):
            text = extract_text_from_docx(stream)
        elif filename.endswith(".txt"):
            text = content.decode("utf-8", errors="ignore")
        else:
            raise HTTPException(status_code=400, detail="Unsupported file type. Use PDF, DOCX, or TXT.")

        if not text:
            raise HTTPException(status_code=422, detail="Could not extract any text from the file.")

        return {"text": text}
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Resume extraction crash")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        await file.close()


@app.post("/token")
async def post_token(req: TokenRequest, background_tasks: BackgroundTasks):
    if not LIVEKIT_API_KEY or not LIVEKIT_API_SECRET:
        raise HTTPException(500, "LIVEKIT_API_KEY / LIVEKIT_API_SECRET not set.")
    if not LIVEKIT_URL:
        raise HTTPException(500, "LIVEKIT_URL not set.")

    room = f"interview-{uuid.uuid4().hex[:12]}"
    candidate_name = (req.candidate or req.name).strip() or "Candidate"

    VALID_DURATIONS   = {"3min", "5min", "10min", "15min"}
    VALID_DIFFICULTIES = {"beginner", "intermediate", "advanced"}

    duration   = req.duration if req.duration in VALID_DURATIONS else "10min"
    difficulty = req.difficulty if req.difficulty in VALID_DIFFICULTIES else "intermediate"

    meta = json.dumps({
        "job_title":   req.job_title,
        "resume_text": req.resume_text[:3000],
        "candidate":   candidate_name,
        "interviewer": req.interviewer,
        "duration":    duration,
        "difficulty":  difficulty,
    }, ensure_ascii=False)

    token = _make_token(room=room, identity=req.identity, name=candidate_name)
    logger.info(f"[TOKEN] Issued | room={room} | candidate={candidate_name} | role={req.job_title}")

    background_tasks.add_task(_dispatch_agent, room=room, meta=meta)
    return {"token": token, "livekit_url": LIVEKIT_URL, "room": room}


@app.get("/token")
async def get_token_deprecated():
    return JSONResponse(
        {"error": "GET /token is deprecated. Use POST /token with a JSON body."},
        status_code=405,
    )


@app.get("/favicon.ico")
async def favicon():
    return JSONResponse({}, status_code=204)


# ── Lambda handler with CORS safety net (Layer 3) ───────────────────────────
_mangum_handler = Mangum(app, lifespan="off")


def handler(event, context):
    """AWS Lambda entry point."""
    try:
        response = _mangum_handler(event, context)
    except Exception as exc:
        tb = traceback.format_exc()
        logger.error(f"CRITICAL: Mangum handler crashed: {exc}\n{tb}")
        response = {
            "statusCode": 500,
            "headers": {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "*",
                "Access-Control-Allow-Headers": "*",
            },
            "body": json.dumps({
                "detail": str(exc),
                "type": type(exc).__name__,
                "message": "Lambda handler crashed",
            })
        }

    # Always ensure CORS headers on every Lambda response
    if isinstance(response, dict) and "headers" in response:
        response["headers"]["Access-Control-Allow-Origin"] = "*"
        response["headers"]["Access-Control-Allow-Methods"] = "*"
        response["headers"]["Access-Control-Allow-Headers"] = "*"

    return response
