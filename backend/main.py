"""
Prism Engine — Main FastAPI Application
Orchestration layer for the PRISM assessment platform.
Port: 9000
"""
import os
import time
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from dotenv import load_dotenv

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("prism.main")

# Service URLs from env
RESUME_ANALYZER_URL = os.getenv("RESUME_ANALYZER_URL", "http://localhost:8000")
INTERVIEW_TOKEN_URL  = os.getenv("INTERVIEW_TOKEN_URL",  "http://localhost:7880")

# CORS — load from env, comma-separated. Defaults to local dev origins.
_raw_origins = os.getenv(
    "CORS_ALLOWED_ORIGINS",
    "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174"
)
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]

from store import init_db
from routers import session, resume, aptitude, technical, interview, score, proctoring

print("\n" + "#"*60)
print(f"DEBUG: Session router loaded from: {session.__file__}")
print("#"*60 + "\n")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    logger.info("=" * 60)
    logger.info("  PRISM ENGINE — Assessment Orchestration Layer")
    logger.info("=" * 60)
    logger.info(f"  Port        : 9000")
    logger.info(f"  Resume API  : {RESUME_ANALYZER_URL}")
    logger.info(f"  Interview   : {INTERVIEW_TOKEN_URL}")
    logger.info(f"  CORS origins: {ALLOWED_ORIGINS}")
    logger.info("  Docs        : http://localhost:9000/docs")
    logger.info("=" * 60)
    yield
    logger.info("Prism Engine shutting down.")


app = FastAPI(
    title="Prism Engine API",
    description="""
    PRISM Engine — AI-powered unified assessment platform.

    Orchestrates four assessment stages:
    1. **Resume Analysis** — Domain-specific resume scoring
    2. **Aptitude Test** — MCQ-based aptitude assessment
    3. **Technical MCQ** — Domain-specific technical assessment
    4. **AI Interview** — Real-time voice interview via LiveKit

    Produces a standardized **Prism Score** (0-1000) and a comprehensive report.
    """,
    version="1.1.0",
    lifespan=lifespan,
)

# CORS — locked to specific origins loaded from env
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Request / Response logging middleware
@app.middleware("http")
async def log_requests(request: Request, call_next):
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as exc:
        logger.error(f"Unhandled error on {request.method} {request.url.path}: {exc}")
        raise
    elapsed_ms = round((time.perf_counter() - start) * 1000)
    logger.info(
        f"{request.method} {request.url.path} → {response.status_code} [{elapsed_ms}ms]"
    )
    return response

# Register all routers
app.include_router(session.router)
app.include_router(resume.router)
app.include_router(aptitude.router)
app.include_router(technical.router)
app.include_router(interview.router)
app.include_router(score.router)
app.include_router(proctoring.router)


@app.get("/")
async def root():
    return {
        "service": "Prism Engine",
        "version": "1.1.0",
        "status": "healthy",
        "docs": "http://localhost:9000/docs",
        "stages": [
            "Resume Analysis",
            "Aptitude Test",
            "Technical MCQ",
            "AI Interview"
        ],
    }


@app.get("/health")
async def health():
    """Lightweight health check used by Docker / uptime monitors."""
    import httpx
    checks: dict = {"resume_analyzer": "unknown", "interview_token": "unknown"}
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get(f"{RESUME_ANALYZER_URL}/health")
            checks["resume_analyzer"] = "ok" if r.status_code == 200 else f"HTTP {r.status_code}"
    except Exception:
        checks["resume_analyzer"] = "unreachable"
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get(f"{INTERVIEW_TOKEN_URL}/status") # Fixed URL check for LiveKit service
            checks["interview_token"] = "ok" if r.status_code == 200 else f"HTTP {r.status_code}"
    except Exception:
        checks["interview_token"] = "unreachable"

    overall = "ok" if all(v == "ok" for v in checks.values()) else "degraded"
    return {"status": overall, "service": "prism-engine", "version": "1.1.0", "dependencies": checks}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=9000,
        reload=True,
    )
