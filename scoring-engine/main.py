"""
Resume Analyzer API - Main Application
FastAPI backend for resume analysis with AI-powered insights
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import os
from dotenv import load_dotenv

from dotenv import load_dotenv
# Load environment variables FIRST before other imports
load_dotenv()

from routers import upload, analyze


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler"""
    # Startup
    print("Resume Analyzer API starting...")
    print("API docs available at: http://localhost:8000/docs")
    yield
    # Shutdown
    print("Resume Analyzer API shutting down...")


# Create FastAPI app
app = FastAPI(
    title="Resume Analyzer API",
    description="""
    AI-powered resume analysis API that provides:
    - Resume text extraction (PDF, DOCX, TXT)
    - Skill extraction and categorization
    - Job description matching
    - ATS compatibility scoring
    - Course recommendations for skill gaps
    - Personalized learning paths
    """,
    version="1.0.0",
    lifespan=lifespan
)

# Configure CORS
cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:5500")
origins = [origin.strip() for origin in cors_origins.split(",")]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins + ["*"],  # Allow all for development
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(upload.router)
app.include_router(analyze.router)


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
        timeout_keep_alive=600  # 10 minute connection timeout
    )
