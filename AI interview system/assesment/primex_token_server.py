"""
primEX Token Server
====================
Part of the PRISM placement readiness platform.

Serves the primEX HTML UI and issues LiveKit tokens for the assessment session.
Dispatches the 'primex-assessor' agent to the room with student metadata.

Run:
    python primex_token_server.py
Then open:
    http://localhost:7881/
"""

import asyncio
import json
import logging
import os
from datetime import timedelta
from pathlib import Path

from dotenv import load_dotenv

_HERE = Path(__file__).parent
load_dotenv(_HERE / ".env")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("primex-token-server")

# ── Credentials ────────────────────────────────────────────────────────────────
LIVEKIT_URL        = os.getenv("LIVEKIT_URL",        "")
LIVEKIT_API_KEY    = os.getenv("LIVEKIT_API_KEY",    "")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "")

AGENT_NAME       = "primex-assessor"   # must match @server.rtc_session(agent_name=...)
PORT             = 7881                # separate port from interview agent (7880)
TOKEN_TTL        = timedelta(hours=1)
DISPATCH_DELAY_S = 3.0

# ── Imports ────────────────────────────────────────────────────────────────────
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, Response
import uvicorn

from livekit.api import (
    AccessToken, VideoGrants,
    LiveKitAPI, CreateAgentDispatchRequest,
)

# ── Domain → sub-role map (returned to UI for dynamic dropdowns) ───────────────
DOMAIN_MAP: dict[str, list[str]] = {
    "Artificial Intelligence & Data Science": [
        "Data Scientist", "Machine Learning Engineer", "AI Engineer",
        "Generative AI Engineer", "NLP Engineer", "Computer Vision Engineer",
        "Data Analyst", "Business Intelligence Analyst", "MLOps Engineer", "LLM Engineer",
    ],
    "Software Engineering & Development": [
        "Software Engineer", "Full Stack Developer", "Backend Developer",
        "Frontend Developer", "Mobile App Developer", "Application Developer",
        "API Developer", "Systems Developer", "QA / Automation Engineer",
    ],
    "Cloud & DevOps Engineering": [
        "Cloud Engineer", "Cloud Architect", "DevOps Engineer",
        "Site Reliability Engineer (SRE)", "Platform Engineer",
        "AWS Engineer", "Azure Engineer", "GCP Engineer",
        "Infrastructure Engineer", "CI/CD Engineer",
    ],
    "Cybersecurity & Network Systems": [
        "Cybersecurity Analyst", "Ethical Hacker", "Penetration Tester",
        "SOC Analyst", "Security Engineer", "Network Security Engineer",
        "Information Security Analyst", "Cloud Security Engineer",
    ],
    "Core Engineering (Non-IT)": [
        "Design Engineer", "Production Engineer", "Maintenance Engineer",
        "Quality Engineer", "Electrical Design Engineer", "Power Systems Engineer",
        "Control Systems Engineer", "Site Engineer", "Structural Engineer",
        "Planning Engineer", "Embedded Systems Engineer", "VLSI Engineer",
        "PCB Design Engineer", "Communication Systems Engineer",
    ],
    "Business & Product Roles": [
        "Business Analyst", "Product Analyst", "Product Manager (Entry Level)",
        "Operations Analyst", "Strategy Analyst", "Marketing Analyst", "Growth Analyst",
    ],
    "Finance & Consulting": [
        "Financial Analyst", "Investment Analyst", "Risk Analyst",
        "Credit Analyst", "Management Consultant", "Business Consultant",
        "Equity Research Analyst",
    ],
    "Emerging Technologies": [
        "Blockchain Developer", "AR/VR Developer", "IoT Engineer",
        "Robotics Engineer", "Automation Engineer",
    ],
}


# ── Token helper ───────────────────────────────────────────────────────────────
def _make_token(room: str, identity: str, name: str, metadata: str = "") -> str:
    builder = (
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
    )
    if metadata:
        builder = builder.with_metadata(metadata)
    return builder.to_jwt()


# ── Agent dispatch helper ──────────────────────────────────────────────────────
async def _dispatch_agent(room: str, meta: str) -> None:
    await asyncio.sleep(DISPATCH_DELAY_S)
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
                    metadata   = meta,
                )
            )
        logger.info(f"[DISPATCH] ✅ Agent dispatched | room={room} | id={dispatch.id}")
    except Exception as exc:
        logger.warning(f"[DISPATCH] ⚠ create_dispatch: {exc}")


# ── FastAPI app ────────────────────────────────────────────────────────────────
app = FastAPI(title="primEX — PRISM Assessment Token Server", docs_url=None, redoc_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins  = ["*"],
    allow_methods  = ["GET", "POST", "OPTIONS"],
    allow_headers  = ["*"],
)


@app.get("/")
async def root():
    """Serve the primEX browser UI."""
    html = _HERE / "primex.html"
    if html.exists():
        # HTMLResponse computes Content-Length AFTER utf-8 encoding,
        # so it's always correct on Windows (no CRLF vs LF mismatch).
        return HTMLResponse(content=html.read_text(encoding="utf-8"))
    return JSONResponse({"error": "primex.html not found"}, status_code=404)


@app.get("/health")
async def health():
    return {
        "status":      "ok",
        "service":     "primEX Token Server",
        "livekit_url": LIVEKIT_URL,
        "agent":       AGENT_NAME,
        "port":        PORT,
    }


@app.get("/domains")
async def domains():
    """Return the domain → sub-role map for the UI dropdowns."""
    return {"domains": DOMAIN_MAP}


@app.get("/token")
async def get_token(
    room:        str = Query(default="primex-room"),
    identity:    str = Query(default="student"),
    roll_number: str = Query(default="STUDENT"),
    domain:      str = Query(default="Software Engineering & Development"),
    sub_role:    str = Query(default="Software Engineer"),
    resume_text: str = Query(default=""),
):
    """
    1. Validate parameters.
    2. Mint a LiveKit JWT.
    3. Dispatch 'primex-assessor' agent to the room.
    4. Return token + LiveKit URL.
    """
    if not LIVEKIT_API_KEY or not LIVEKIT_API_SECRET:
        raise HTTPException(500, "LIVEKIT_API_KEY / LIVEKIT_API_SECRET not set in .env")
    if not LIVEKIT_URL:
        raise HTTPException(500, "LIVEKIT_URL not set in .env")
    if not roll_number.strip():
        raise HTTPException(400, "roll_number is required")
    if domain not in DOMAIN_MAP:
        raise HTTPException(400, f"Invalid domain: '{domain}'")

    roll_number = roll_number.strip().upper()

    # Metadata the agent reads from ctx.job.metadata
    meta = json.dumps({
        "roll_number": roll_number,
        "domain":      domain,
        "sub_role":    sub_role,
        "resume_text": resume_text[:5000],  # cap at 5 KB
    })

    # Mint JWT
    token = _make_token(
        room     = room,
        identity = identity,
        name     = roll_number,
        metadata = meta,
    )
    logger.info(
        f"[TOKEN] Issued | room={room} | roll={roll_number} | "
        f"domain={domain} | sub_role={sub_role}"
    )

    # Schedule agent dispatch (fire-and-forget)
    asyncio.create_task(_dispatch_agent(room=room, meta=meta))
    logger.info(f"[DISPATCH] Scheduled for room={room} in {DISPATCH_DELAY_S}s")

    return {
        "token":       token,
        "livekit_url": LIVEKIT_URL,
        "room":        room,
        "roll_number": roll_number,
        "domain":      domain,
        "sub_role":    sub_role,
    }


@app.get("/favicon.ico")
async def favicon():
    return Response(status_code=204)  # 204 must have no body


# ── Entry ──────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    print(f"""
╔══════════════════════════════════════════════════════════╗
║          primEX — PRISM Assessment Token Server          ║
╠══════════════════════════════════════════════════════════╣
║  UI  URL   :  http://localhost:{PORT}/                  ║
║  Token URL :  http://localhost:{PORT}/token             ║
║  Domains   :  http://localhost:{PORT}/domains           ║
║  Health    :  http://localhost:{PORT}/health            ║
║  Agent     :  {AGENT_NAME:<38} ║
║  LiveKit   :  {LIVEKIT_URL:<38} ║
╚══════════════════════════════════════════════════════════╝

⚠  Make sure the assessment agent is also running:
   python primex_agent.py dev
""")
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="info")
