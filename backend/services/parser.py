"""
Resume Parser Service
Extracts text from PDF, DOCX, and TXT files
"""
import fitz  # PyMuPDF
from docx import Document
from pathlib import Path
from typing import Tuple
import re


class ResumeParser:
    """Service for parsing resume files and extracting text content"""
    
    SUPPORTED_EXTENSIONS = {'.pdf', '.docx', '.doc', '.txt'}
    
    @staticmethod
    def extract_from_pdf(file_path: str) -> str:
        """Extract text from PDF file using PyMuPDF"""
        text_parts = []
        
        with fitz.open(file_path) as doc:
            for page in doc:
                text_parts.append(page.get_text())
        
        return "\n".join(text_parts)
    
    @staticmethod
    def extract_from_docx(file_path: str) -> str:
        """Extract text from DOCX file using python-docx"""
        doc = Document(file_path)
        text_parts = []
        
        for paragraph in doc.paragraphs:
            if paragraph.text.strip():
                text_parts.append(paragraph.text)
        
        # Also extract from tables
        for table in doc.tables:
            for row in table.rows:
                row_text = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                if row_text:
                    text_parts.append(" | ".join(row_text))
        
        return "\n".join(text_parts)
    
    @staticmethod
    def extract_from_txt(file_path: str) -> str:
        """Extract text from plain text file"""
        with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
            return f.read()
    
    @classmethod
    def extract_text(cls, file_path: str) -> Tuple[str, str]:
        """
        Extract text from a resume file
        
        Args:
            file_path: Path to the resume file
            
        Returns:
            Tuple of (extracted_text, file_type)
        """
        path = Path(file_path)
        extension = path.suffix.lower()
        
        if extension not in cls.SUPPORTED_EXTENSIONS:
            raise ValueError(f"Unsupported file type: {extension}")
        
        if extension == '.pdf':
            text = cls.extract_from_pdf(file_path)
        elif extension in {'.docx', '.doc'}:
            text = cls.extract_from_docx(file_path)
        else:
            text = cls.extract_from_txt(file_path)
        
        # Clean the extracted text
        text = cls.clean_text(text)
        
        return text, extension
    
    @staticmethod
    def clean_text(text: str) -> str:
        """Clean and normalize extracted text"""
        # Remove excessive whitespace
        text = re.sub(r'\s+', ' ', text)
        # Remove special characters that might cause issues
        text = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]', '', text)
        # Normalize line breaks
        text = text.replace('\r\n', '\n').replace('\r', '\n')
        # Remove multiple consecutive newlines
        text = re.sub(r'\n{3,}', '\n\n', text)
        
        return text.strip()
    
    @staticmethod
    def get_word_count(text: str) -> int:
        """Get word count from text"""
        return len(text.split())
    
    @staticmethod
    def extract_contact_info(text: str) -> dict:
        """Extract basic contact information from resume text"""
        contact = {}
        
        # Email pattern
        email_pattern = r'[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}'
        email_match = re.search(email_pattern, text)
        if email_match:
            contact['email'] = email_match.group()
        
        # Phone pattern (various formats)
        phone_pattern = r'[\+]?[(]?[0-9]{1,3}[)]?[-\s\.]?[(]?[0-9]{1,4}[)]?[-\s\.]?[0-9]{1,4}[-\s\.]?[0-9]{1,9}'
        phone_match = re.search(phone_pattern, text)
        if phone_match:
            contact['phone'] = phone_match.group()
        
        # LinkedIn pattern
        linkedin_pattern = r'linkedin\.com/in/[\w-]+'
        linkedin_match = re.search(linkedin_pattern, text, re.IGNORECASE)
        if linkedin_match:
            contact['linkedin'] = linkedin_match.group()
        
        return contact


# Singleton instance
resume_parser = ResumeParser()
