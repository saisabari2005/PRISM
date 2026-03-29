"""
Resume Analyzer API - Main Application
FastAPI backend for resume analysis with AI-powered insights
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response
from contextlib import asynccontextmanager
from mangum import Mangum
import os
import json
import traceback
from dotenv import load_dotenv

# Load environment variables FIRST before other imports
load_dotenv()

from routers import upload, analyze


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler"""
    print("Resume Analyzer API starting...")
    yield
    print("Resume Analyzer API shutting down...")


# Create FastAPI app
app = FastAPI(
    title="Resume Analyzer API",
    description="AI-powered resume analysis API",
    version="1.0.0",
    lifespan=lifespan
)


# === BULLETPROOF CORS MIDDLEWARE ===
# This raw ASGI middleware runs BEFORE FastAPI's CORSMiddleware.
# It ensures CORS headers are added to EVERY response, even 500 crashes.
class CORSAlwaysMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # Handle preflight OPTIONS requests immediately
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
            # Catch ANY crash and return a JSON error with CORS headers
            error_msg = str(exc)
            tb = traceback.format_exc()
            print(f"FATAL ERROR in middleware: {error_msg}")
            print(tb)
            response = JSONResponse(
                status_code=500,
                content={
                    "detail": error_msg,
                    "type": type(exc).__name__,
                    "message": "Internal Server Error",
                }
            )
        
        # Always inject CORS headers
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "*"
        return response


# Add our bulletproof CORS middleware (runs outermost)
app.add_middleware(CORSAlwaysMiddleware)

# Also keep FastAPI's CORS middleware as a fallback for standard requests
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(upload.router)
app.include_router(analyze.router)


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    """Catch-all for unhandled exceptions inside route handlers"""
    error_msg = str(exc)
    tb = traceback.format_exc()
    print(f"ERROR: Unhandled exception: {error_msg}")
    print(tb)
    return JSONResponse(
        status_code=500,
        content={
            "detail": error_msg,
            "type": type(exc).__name__,
            "message": "Internal Server Error during resume analysis",
        }
    )


# === LAMBDA HANDLER WITH CORS SAFETY NET ===
# Wraps the Mangum handler so even Mangum-level crashes get CORS headers
_mangum_handler = Mangum(app, lifespan="off")

def handler(event, context):
    """Lambda entry point with CORS safety net"""
    try:
        response = _mangum_handler(event, context)
    except Exception as exc:
        # If Mangum itself crashes, return a valid Lambda response with CORS
        tb = traceback.format_exc()
        print(f"CRITICAL: Mangum handler crashed: {exc}")
        print(tb)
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
    
    # Ensure CORS headers exist on every response from Mangum
    if isinstance(response, dict) and "headers" in response:
        response["headers"]["Access-Control-Allow-Origin"] = "*"
        response["headers"]["Access-Control-Allow-Methods"] = "*"
        response["headers"]["Access-Control-Allow-Headers"] = "*"
    
    return response


@app.get("/")
async def root():
    """Root endpoint - API health check"""
    return {
        "status": "healthy",
        "message": "Resume Analyzer API is running",
        "version": "1.0.0",
        "docs": "/docs"
    }


@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", 8000))
    
    uvicorn.run(
        "main:app",
        host=host,
        port=port,
        reload=True,
        timeout_keep_alive=600
    )
