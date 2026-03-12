"""
Upload Router
Handles resume file upload and text extraction
"""
from fastapi import APIRouter, UploadFile, File, HTTPException
from pathlib import Path
import tempfile
import os

from models.schemas import UploadResponse
from services.parser import resume_parser, ParseError

router = APIRouter(prefix="/api", tags=["upload"])


@router.post("/upload", response_model=UploadResponse)
async def upload_resume(file: UploadFile = File(...)):
    """
    Upload a resume file and extract its text content
    
    Supported formats: PDF, DOCX, TXT
    """
    # Validate file type
    filename = file.filename or "unknown"
    extension = Path(filename).suffix.lower()
    
    if extension not in resume_parser.SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type: {extension}. Supported: PDF, DOCX, TXT"
        )
    
    # Validate file size (max 10MB)
    MAX_SIZE = 10 * 1024 * 1024  # 10MB
    content = await file.read()
    
    if len(content) > MAX_SIZE:
        raise HTTPException(
            status_code=400,
            detail="File too large. Maximum size is 10MB."
        )
    
    # Save to temp file for processing
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=extension) as tmp:
            tmp.write(content)
            tmp_path = tmp.name
        
        # Extract text
        text_content, file_type = resume_parser.extract_text(tmp_path)
        word_count = resume_parser.get_word_count(text_content)
        
        return UploadResponse(
            filename=filename,
            content_type=file.content_type or "application/octet-stream",
            text_content=text_content,
            word_count=word_count
        )
    
    except ParseError as e:
        raise HTTPException(
            status_code=422,
            detail={
                "error": e.message,
                "error_type": e.error_type,
                "details": e.details
            }
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Error processing file: {str(e)}"
        )
    
    finally:
        # Clean up temp file
        if 'tmp_path' in locals() and os.path.exists(tmp_path):
            os.unlink(tmp_path)


@router.post("/upload/extract-contact")
async def extract_contact_info(file: UploadFile = File(...)):
    """
    Upload a resume and extract contact information
    """
    # First upload and extract text
    upload_result = await upload_resume(file)
    
    # Extract contact info
    contact = resume_parser.extract_contact_info(upload_result.text_content)
    
    return {
        "filename": upload_result.filename,
        "contact": contact,
        "word_count": upload_result.word_count
    }
