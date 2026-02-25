"""
Enhanced Resume Parser Service
==============================
Extracts structured data from PDF, DOCX, and TXT files:
- Layout-aware PDF extraction (handles multi-column resumes)
- Flexible section detection (compound headers, decorators)
- Robust name extraction (particles, all-caps, hyphens)
- Anchored phone regex (minimizes false positives)
- Multi-line work experience parsing (company/role on separate lines)
- Overlap-aware total experience calculation
- Full education extraction (institution, GPA, field of study)
- Controlled error handling with ParseError
"""
import fitz  # PyMuPDF
from docx import Document
from pathlib import Path
from typing import Tuple, Dict, List, Optional
import re
from dataclasses import dataclass, field
from datetime import datetime
import logging

logger = logging.getLogger(__name__)


class ParseError(Exception):
    """Controlled error for resume parsing failures."""
    def __init__(self, message: str, error_type: str = "PARSE_ERROR", details: str = ""):
        self.message = message
        self.error_type = error_type
        self.details = details
        super().__init__(self.message)


@dataclass
class WorkExperience:
    """Structured work experience entry"""
    company: str = ""
    role: str = ""
    start_date: str = ""
    end_date: str = ""
    duration_months: int = 0
    description: str = ""
    technologies: List[str] = field(default_factory=list)


@dataclass
class Education:
    """Structured education entry"""
    institution: str = ""
    degree: str = ""
    field_of_study: str = ""
    year: str = ""
    gpa: Optional[str] = None


@dataclass
class ParsedResume:
    """Complete parsed resume structure"""
    raw_text: str = ""
    file_type: str = ""
    
    # Contact Info
    name: str = ""
    email: str = ""
    phone: str = ""
    linkedin: str = ""
    github: str = ""
    location: str = ""
    
    # Sections
    summary: str = ""
    skills: List[str] = field(default_factory=list)
    experience: List[WorkExperience] = field(default_factory=list)
    education: List[Education] = field(default_factory=list)
    certifications: List[str] = field(default_factory=list)
    projects: List[str] = field(default_factory=list)
    
    # Metadata
    total_experience_years: float = 0.0
    word_count: int = 0
    sections_found: List[str] = field(default_factory=list)
    parse_warnings: List[str] = field(default_factory=list)
    
    # Raw section text — preserved for downstream consumers (ATS scorer, etc.)
    # This eliminates the need for re-parsing in ats_scorer._parse_resume_sections()
    _sections_raw: Dict[str, str] = field(default_factory=dict)


class ResumeParser:
    """Enhanced service for parsing resume files and extracting structured data"""
    
    SUPPORTED_EXTENSIONS = {'.pdf', '.docx', '.doc', '.txt'}
    
    # =========================================================================
    # SECTION PATTERNS — Flexible matching for real-world resume headers
    # =========================================================================
    # Each pattern is compiled to match:
    # 1. The header as a standalone line (with optional colon/dashes)
    # 2. Compound headers like "Work Experience & Projects"
    # 3. Headers with decorators like "Experience\n---------"
    SECTION_PATTERNS = {
        'summary': re.compile(
            r'(?:professional\s+)?(?:summary|profile|objective|about\s+me|career\s+overview)',
            re.IGNORECASE
        ),
        'experience': re.compile(
            r'(?:work\s+|professional\s+|relevant\s+)?'
            r'(?:experience|employment|work\s+history)'
            r'(?:\s+(?:summary|highlights|\&\s*projects|and\s+projects))?',
            re.IGNORECASE
        ),
        'education': re.compile(
            r'education(?:al)?(?:\s+(?:background|history|qualifications))?'
            r'|academic\s+(?:background|history|qualifications)'
            r'|qualifications',
            re.IGNORECASE
        ),
        'skills': re.compile(
            r'(?:technical\s+|core\s+|key\s+|professional\s+)?'
            r'(?:skills?|competenc(?:ies|y)|expertise|technologies|tech\s+stack)',
            re.IGNORECASE
        ),
        'projects': re.compile(
            r'(?:personal\s+|key\s+|notable\s+)?(?:projects?|portfolio|work\s+samples)',
            re.IGNORECASE
        ),
        'certifications': re.compile(
            r'(?:professional\s+)?(?:certifications?|licenses?|credentials|accreditations?)',
            re.IGNORECASE
        ),
        'awards': re.compile(
            r'(?:awards?|honors?|achievements?|recognition)',
            re.IGNORECASE
        ),
    }
    
    # Decorator lines that follow section headers (dashes, equals, etc.)
    DECORATOR_RE = re.compile(r'^[\s]*[-=_~*]{3,}[\s]*$')
    
    # =========================================================================
    # PHONE REGEX — Anchored and constrained to minimize false positives
    # =========================================================================
    # Requires:
    # - At least 10 digits total (7 for number + 3 for area code)
    # - Optional country code (+1, +91, etc.)
    # - Common delimiters: spaces, dashes, dots, parens
    # Will NOT match: zip codes (5 digits), dates, invoice numbers
    PHONE_RE = re.compile(
        r'(?:(?:\+?\d{1,3})[-.\s]?)?'       # Optional country code: +1, +91, etc.
        r'(?:\(?\d{3}\)?[-.\s]?)'            # Area code: (555) or 555
        r'\d{3}[-.\s]?'                       # Exchange: 123
        r'\d{4}'                              # Subscriber: 4567
        r'(?!\d)',                             # Negative lookahead: no more digits after
    )

    # =========================================================================
    # DEGREE PATTERNS (unchanged, well-designed)
    # =========================================================================
    DEGREE_PATTERNS = [
        r"(Bachelor'?s?|B\.?S\.?|B\.?A\.?|B\.?E\.?|B\.?Tech)",
        r"(Master'?s?|M\.?S\.?|M\.?A\.?|M\.?B\.?A\.?|M\.?Tech)",
        r"(Ph\.?D\.?|Doctorate|Doctor)",
        r"(Associate'?s?|A\.?S\.?|A\.?A\.?)",
        r"(Diploma|Certificate)",
    ]
    
    # GPA patterns
    GPA_RE = re.compile(
        r'(?:GPA|CGPA|Grade|Score)[:\s]*(\d+\.?\d*)\s*(?:/\s*(\d+\.?\d*))?',
        re.IGNORECASE
    )
    
    # Field of study patterns
    FIELD_OF_STUDY_RE = re.compile(
        r'(?:in|of)\s+([\w\s&,]+?)(?:\s*[-–,]|\s*$)',
        re.IGNORECASE
    )
    
    # Common institution keywords
    INSTITUTION_KEYWORDS = [
        'university', 'institute', 'college', 'school', 'academy',
        'polytechnic', 'iit', 'nit', 'mit', 'stanford', 'harvard',
        'yale', 'princeton', 'berkeley', 'caltech', 'georgia tech',
    ]
    
    # Date patterns for work experience
    DATE_RANGE_RE = re.compile(
        r'(\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|'
        r'Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|'
        r'Dec(?:ember)?)\s+\d{4}\b|\b\d{4}\b)'
        r'\s*[-–—to]+\s*'
        r'(\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|'
        r'Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|'
        r'Dec(?:ember)?)\s+\d{4}\b|\b\d{4}\b|[Pp]resent|[Cc]urrent|[Nn]ow)',
        re.IGNORECASE
    )
    
    # =========================================================================
    # FILE EXTRACTION — Layout-aware with error handling
    # =========================================================================
    
    @staticmethod
    def extract_from_pdf(file_path: str) -> str:
        """
        Extract text from PDF using layout-aware block extraction.
        
        Uses PyMuPDF's block-based extraction which preserves spatial layout:
        - Each block has (x0, y0, x1, y1, text, block_no, block_type)
        - Blocks are sorted by Y position first, then X position
        - This correctly handles multi-column resumes by reading
          top-to-bottom within each vertical band
        """
        try:
            text_parts = []
            with fitz.open(file_path) as doc:
                if doc.is_encrypted:
                    raise ParseError(
                        "PDF is password-protected and cannot be read.",
                        error_type="ENCRYPTED_PDF",
                        details="Please provide an unencrypted PDF."
                    )
                
                for page_num, page in enumerate(doc):
                    try:
                        # Use "blocks" for layout-aware extraction
                        blocks = page.get_text("blocks")
                        
                        if not blocks:
                            # Fallback: try dict-based extraction for scanned PDFs
                            text_dict = page.get_text("dict")
                            page_text = ""
                            for block in text_dict.get("blocks", []):
                                if block.get("type") == 0:  # Text block
                                    for line in block.get("lines", []):
                                        for span in line.get("spans", []):
                                            page_text += span.get("text", "")
                                        page_text += "\n"
                            if page_text.strip():
                                text_parts.append(page_text)
                            continue
                        
                        # Filter to text blocks only (type 0)
                        text_blocks = [b for b in blocks if b[6] == 0]
                        
                        if not text_blocks:
                            continue
                        
                        # Detect if multi-column by checking X-position distribution
                        page_width = page.rect.width
                        mid_x = page_width / 2
                        
                        # Group blocks by vertical bands (columns)
                        left_blocks = []
                        right_blocks = []
                        full_width_blocks = []
                        
                        for block in text_blocks:
                            x0, y0, x1, y1 = block[0], block[1], block[2], block[3]
                            block_width = x1 - x0
                            block_center = (x0 + x1) / 2
                            
                            # Full-width block: spans > 60% of page width
                            if block_width > page_width * 0.6:
                                full_width_blocks.append(block)
                            elif block_center < mid_x:
                                left_blocks.append(block)
                            else:
                                right_blocks.append(block)
                        
                        # Sort each column by Y position (top to bottom)
                        full_width_blocks.sort(key=lambda b: b[1])
                        left_blocks.sort(key=lambda b: b[1])
                        right_blocks.sort(key=lambda b: b[1])
                        
                        # Merge: full-width blocks first, then left column, then right column
                        # This preserves reading order for multi-column layouts
                        page_text_parts = []
                        
                        # Interleave by Y position for proper ordering
                        all_ordered = []
                        for b in full_width_blocks:
                            all_ordered.append((b[1], b[4], 'full'))
                        for b in left_blocks:
                            all_ordered.append((b[1], b[4], 'left'))
                        for b in right_blocks:
                            all_ordered.append((b[1], b[4], 'right'))
                        
                        # If clearly multi-column, process columns sequentially
                        if left_blocks and right_blocks:
                            # Full-width blocks at top (usually name/contact)
                            top_full = [b for b in full_width_blocks 
                                       if b[1] < min(
                                           (lb[1] for lb in left_blocks), default=float('inf')
                                       )]
                            for b in top_full:
                                page_text_parts.append(b[4])
                            
                            # Left column (often Skills/Contact)
                            for b in left_blocks:
                                page_text_parts.append(b[4])
                            
                            # Right column (often Experience/Education)
                            for b in right_blocks:
                                page_text_parts.append(b[4])
                            
                            # Bottom full-width blocks
                            bottom_full = [b for b in full_width_blocks 
                                          if b not in top_full]
                            for b in bottom_full:
                                page_text_parts.append(b[4])
                        else:
                            # Single column: sort all by Y position
                            all_blocks_sorted = sorted(text_blocks, key=lambda b: (b[1], b[0]))
                            for b in all_blocks_sorted:
                                page_text_parts.append(b[4])
                        
                        text_parts.append("\n".join(page_text_parts))
                        
                    except Exception as e:
                        logger.warning(f"Failed to extract page {page_num}: {e}")
                        # Fallback to simple extraction for this page
                        try:
                            text_parts.append(page.get_text())
                        except Exception:
                            pass
            
            result = "\n".join(text_parts)
            if not result.strip():
                raise ParseError(
                    "PDF appears to be image-only or empty. No text could be extracted.",
                    error_type="EMPTY_PDF",
                    details="Consider using an OCR tool to convert the PDF first."
                )
            return result
            
        except ParseError:
            raise
        except fitz.FileDataError:
            raise ParseError(
                "PDF file is corrupted or invalid.",
                error_type="CORRUPTED_PDF",
                details="The file could not be opened by the PDF parser."
            )
        except Exception as e:
            raise ParseError(
                f"Failed to extract text from PDF: {str(e)}",
                error_type="PDF_EXTRACTION_ERROR",
                details=str(e)
            )
    
    @staticmethod
    def extract_from_docx(file_path: str) -> str:
        """Extract text from DOCX file with table support."""
        try:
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
            
            result = "\n".join(text_parts)
            if not result.strip():
                raise ParseError(
                    "DOCX file appears to be empty.",
                    error_type="EMPTY_DOCX"
                )
            return result
            
        except ParseError:
            raise
        except Exception as e:
            raise ParseError(
                f"Failed to extract text from DOCX: {str(e)}",
                error_type="DOCX_EXTRACTION_ERROR",
                details="The file may be corrupted or in an unsupported format."
            )
    
    @staticmethod
    def extract_from_txt(file_path: str) -> str:
        """Extract text from plain text file with encoding fallback."""
        encodings = ['utf-8', 'utf-8-sig', 'latin-1', 'cp1252']
        for encoding in encodings:
            try:
                with open(file_path, 'r', encoding=encoding) as f:
                    content = f.read()
                if content.strip():
                    return content
            except (UnicodeDecodeError, UnicodeError):
                continue
            except FileNotFoundError:
                raise ParseError(
                    f"File not found: {file_path}",
                    error_type="FILE_NOT_FOUND"
                )
            except PermissionError:
                raise ParseError(
                    f"Permission denied reading file: {file_path}",
                    error_type="PERMISSION_ERROR"
                )
        
        raise ParseError(
            "Could not decode text file with any supported encoding.",
            error_type="ENCODING_ERROR",
            details=f"Tried: {', '.join(encodings)}"
        )
    
    @classmethod
    def extract_text(cls, file_path: str) -> Tuple[str, str]:
        """Extract raw text from a resume file with error handling."""
        path = Path(file_path)
        
        if not path.exists():
            raise ParseError(
                f"File does not exist: {file_path}",
                error_type="FILE_NOT_FOUND"
            )
        
        extension = path.suffix.lower()
        
        if extension not in cls.SUPPORTED_EXTENSIONS:
            raise ParseError(
                f"Unsupported file type: {extension}. Supported: {', '.join(cls.SUPPORTED_EXTENSIONS)}",
                error_type="UNSUPPORTED_FORMAT"
            )
        
        if extension == '.pdf':
            text = cls.extract_from_pdf(file_path)
        elif extension in {'.docx', '.doc'}:
            text = cls.extract_from_docx(file_path)
        else:
            text = cls.extract_from_txt(file_path)
        
        text = cls.clean_text(text)
        return text, extension
    
    @staticmethod
    def clean_text(text: str) -> str:
        """Clean and normalize extracted text"""
        text = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]', '', text)
        text = text.replace('\r\n', '\n').replace('\r', '\n')
        text = re.sub(r'\n{3,}', '\n\n', text)
        return text.strip()
    
    # =========================================================================
    # MAIN PARSE ENTRY POINTS
    # =========================================================================
    
    @classmethod
    def parse_resume(cls, file_path: str) -> ParsedResume:
        """
        Parse a resume FILE into structured data (parser-only, no NER).
        
        For the full integrated pipeline (parser + NER + resolution),
        use parse_with_ner() instead.
        """
        raw_text, file_type = cls.extract_text(file_path)
        return cls.parse_resume_text(raw_text, file_type)
    
    @classmethod
    def parse_resume_text(cls, raw_text: str, file_type: str = ".txt") -> ParsedResume:
        """
        Parse already-extracted text into structured data (parser-only).
        
        This is the TEXT-BASED entry point. Use this when you already have
        the resume text (e.g., from the upload or analyze route) and don't
        need to re-extract from file.
        
        Args:
            raw_text: The resume text to parse
            file_type: The original file extension (for metadata)
            
        Returns:
            ParsedResume with structural extraction complete
        """
        raw_text = cls.clean_text(raw_text)
        
        parsed = ParsedResume(
            raw_text=raw_text,
            file_type=file_type,
            word_count=len(raw_text.split())
        )
        
        # Extract contact info
        cls._extract_contact_info(parsed, raw_text)
        
        # Extract name (usually first line or before contact info)
        cls._extract_name(parsed, raw_text)
        
        # Detect and extract sections
        sections = cls._detect_sections(raw_text)
        parsed.sections_found = list(sections.keys())
        parsed._sections_raw = sections  # Preserve for downstream consumers
        
        # Extract section content
        if 'summary' in sections:
            parsed.summary = sections['summary'][:500]
        
        if 'skills' in sections:
            parsed.skills = cls._extract_skills_list(sections['skills'])
        
        if 'experience' in sections:
            parsed.experience = cls._extract_work_experience(sections['experience'])
            parsed.total_experience_years = cls._calculate_total_experience(parsed.experience)
        
        if 'education' in sections:
            parsed.education = cls._extract_education(sections['education'])
        
        if 'certifications' in sections:
            parsed.certifications = cls._extract_list_items(sections['certifications'])
        
        if 'projects' in sections:
            parsed.projects = cls._extract_list_items(sections['projects'])
        
        return parsed
    
    @classmethod
    def parse_with_ner(cls, raw_text: str, file_type: str = ".txt") -> ParsedResume:
        """
        INTEGRATED PIPELINE: Parser (structure) + NER (entities) + Resolution.
        
        This is the RECOMMENDED entry point for full resume analysis.
        
        Architecture:
            1. Parser runs first → sections, boundaries, heuristic contact/name
            2. NER runs on the FULL text → ML-backed entities (skills, names, companies)
            3. EntityResolver merges both → canonical ParsedResume
        
        This eliminates the duplication where parser, NER, and ATS scorer
        all independently extracted the same entities.
        
        Args:
            raw_text: The resume text to parse
            file_type: The original file extension
            
        Returns:
            ParsedResume enriched with NER entities
        """
        # Step 1: Parser extracts structure
        parsed = cls.parse_resume_text(raw_text, file_type)
        
        # Step 2: NER extracts entities (optional — graceful degradation)
        ner_entities = None
        try:
            from services.ensemble_ner import get_ensemble_ner
            ensemble = get_ensemble_ner()
            ner_entities = ensemble.extract_grouped(raw_text, min_weighted_votes=1.0)
            logger.info(
                f"NER extracted: {sum(len(v) for v in ner_entities.values())} entities "
                f"across {len(ner_entities)} types"
            )
        except ImportError:
            parsed.parse_warnings.append("NER not available — using parser-only extraction")
            logger.warning("Ensemble NER not available, using parser-only extraction")
        except Exception as e:
            parsed.parse_warnings.append(f"NER failed: {str(e)} — using parser-only extraction")
            logger.warning(f"NER extraction failed: {e}", exc_info=True)
        
        # Step 3: Resolve (merge parser + NER)
        if ner_entities:
            try:
                from services.entity_resolver import EntityResolver
                EntityResolver.resolve(parsed, ner_entities)
            except Exception as e:
                parsed.parse_warnings.append(f"Entity resolution failed: {str(e)}")
                logger.warning(f"Entity resolution failed: {e}", exc_info=True)
        
        return parsed
    
    # =========================================================================
    # CONTACT EXTRACTION
    # =========================================================================
    
    @classmethod
    def _extract_contact_info(cls, parsed: ParsedResume, text: str):
        """Extract contact information with anchored patterns."""
        # Email (unchanged — this regex is solid)
        email_match = re.search(r'[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}', text)
        if email_match:
            parsed.email = email_match.group()
        
        # Phone — using the anchored class-level regex
        phone_match = cls.PHONE_RE.search(text)
        if phone_match:
            phone = phone_match.group().strip()
            # Additional validation: must have at least 10 digits
            digits = re.sub(r'\D', '', phone)
            if len(digits) >= 10:
                parsed.phone = phone
        
        # LinkedIn
        linkedin_match = re.search(r'linkedin\.com/in/([\w-]+)', text, re.IGNORECASE)
        if linkedin_match:
            parsed.linkedin = f"linkedin.com/in/{linkedin_match.group(1)}"
        
        # GitHub
        github_match = re.search(r'github\.com/([\w-]+)', text, re.IGNORECASE)
        if github_match:
            parsed.github = f"github.com/{github_match.group(1)}"
        
        # Location (common patterns)
        location_match = re.search(
            r'([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),?\s*([A-Z]{2})\s*(?:\d{5})?', text
        )
        if location_match:
            parsed.location = f"{location_match.group(1)}, {location_match.group(2)}"
    
    # =========================================================================
    # NAME EXTRACTION — Robust handling for diverse name formats
    # =========================================================================
    
    @classmethod
    def _extract_name(cls, parsed: ParsedResume, text: str):
        """
        Extract candidate name with support for:
        - Standard names: "John Smith"
        - ALL CAPS: "JOHN SMITH"
        - Particles: "Guido van Rossum", "Leonardo da Vinci"
        - Hyphenated: "Mary-Jane Watson"
        - Middle initials: "John A. Smith"
        - Prefixes: "Dr. Jane Doe"
        - Single-word names with clear context
        """
        lines = text.split('\n')
        
        # Common name particles (lowercase words that are part of names)
        name_particles = {
            'van', 'von', 'de', 'del', 'della', 'di', 'da', 'dos', 'das',
            'la', 'le', 'el', 'al', 'bin', 'ibn', 'ben', 'mc', 'mac',
            'o', 'st', 'san', 'santa',
        }
        
        # Prefixes to strip but still accept the name
        honorific_prefixes = {'dr', 'mr', 'mrs', 'ms', 'prof', 'sir'}
        
        for line in lines[:7]:  # Check first 7 lines (not just 5)
            line = line.strip()
            
            # Skip empty lines
            if not line:
                continue
            # Skip lines that look like contact info
            if '@' in line or re.search(r'\d{5,}', line) or 'linkedin' in line.lower():
                continue
            # Skip lines that are too short or too long
            if len(line) < 2 or len(line) > 60:
                continue
            # Skip lines that look like section headers
            if cls._is_section_header(line):
                continue
            # Skip URLs
            if 'http' in line.lower() or 'www.' in line.lower():
                continue
            # Skip lines with too many special characters
            if re.search(r'[|•●►▪]', line):
                continue
            
            # Normalize: handle ALL CAPS by title-casing for analysis
            analysis_line = line
            if line.isupper() and len(line.split()) <= 5:
                analysis_line = line.title()  # "JOHN SMITH" -> "John Smith"
            
            words = analysis_line.split()
            if len(words) < 1 or len(words) > 5:
                continue
            
            # Strip honorific prefix for validation
            clean_words = words[:]
            if clean_words and clean_words[0].rstrip('.').lower() in honorific_prefixes:
                clean_words = clean_words[1:]
            
            if not clean_words:
                continue
            
            # Validate: each word should be either:
            # - Capitalized (standard name word)
            # - A name particle (van, de, etc.)
            # - An initial (single letter with optional period)
            # - A hyphenated name part (each part capitalized)
            is_name = True
            has_capitalized = False
            
            for w in clean_words:
                w_clean = w.rstrip('.,')
                
                # Handle hyphenated names: "Mary-Jane" -> check each part
                if '-' in w_clean:
                    parts = w_clean.split('-')
                    if all(p[0].isupper() for p in parts if p):
                        has_capitalized = True
                        continue
                
                # Name particle: "van", "de", etc.
                if w_clean.lower() in name_particles:
                    continue
                
                # Initial: single letter, optionally with period
                if len(w_clean) <= 2 and w_clean[0].isalpha() and w_clean[0].isupper():
                    has_capitalized = True
                    continue
                
                # Standard capitalized word (handles McDonald, O'Brien)
                if w_clean and w_clean[0].isupper() and w_clean.replace("'", "").isalpha():
                    has_capitalized = True
                    continue
                
                # Doesn't look like a name word
                is_name = False
                break
            
            if is_name and has_capitalized and len(clean_words) >= 2:
                # Use the original line (preserving original casing)
                # But strip any trailing punctuation
                parsed.name = line.rstrip('.,;:')
                break
    
    @classmethod
    def _is_section_header(cls, line: str) -> bool:
        """Check if a line matches any known section header pattern."""
        line_clean = line.strip().rstrip(':')
        for pattern in cls.SECTION_PATTERNS.values():
            if pattern.fullmatch(line_clean):
                return True
        return False
    
    # =========================================================================
    # SECTION DETECTION — Flexible matching for real-world resumes
    # =========================================================================
    
    @classmethod
    def _detect_sections(cls, text: str) -> Dict[str, str]:
        """
        Detect and extract resume sections with flexible matching.
        
        Handles:
        - Standard headers: "Experience"
        - Compound headers: "Professional Experience & Projects"
        - Headers with colons: "Skills:"
        - Headers with decorators: "Experience\\n---------"
        - Partial matches within a line
        """
        sections = {}
        lines = text.split('\n')
        
        # Find section headers and their positions
        section_positions = []
        for line_num, line in enumerate(lines):
            line_stripped = line.strip()
            
            # Skip empty lines and very long lines (not headers)
            if not line_stripped or len(line_stripped) > 80:
                continue
            
            # Skip lines that look like bullet points or descriptions
            if line_stripped.startswith(('-', '•', '●', '*', '►')) and len(line_stripped) > 30:
                continue
            
            # Remove decorators for matching: colons, dashes, equals, pipes
            line_clean = re.sub(r'[\s:|\-=_~]+$', '', line_stripped)
            # Also remove leading decorators/numbers
            line_clean = re.sub(r'^[\d.\-)\s]+', '', line_clean)
            
            if not line_clean:
                continue
            
            for section_name, pattern in cls.SECTION_PATTERNS.items():
                # Match if the cleaned line IS the section header
                # (fullmatch for precision, then fallback to search for compound headers)
                if pattern.fullmatch(line_clean) or (
                    len(line_clean) < 50 and pattern.search(line_clean)
                    and cls._line_looks_like_header(line_stripped, lines, line_num)
                ):
                    section_positions.append((line_num, section_name))
                    break
        
        # Extract content between sections
        for i, (start_line, section_name) in enumerate(section_positions):
            # Skip the header line and any decorator line immediately after
            content_start = start_line + 1
            if content_start < len(lines) and cls.DECORATOR_RE.match(lines[content_start]):
                content_start += 1
            
            if i + 1 < len(section_positions):
                end_line = section_positions[i + 1][0]
            else:
                end_line = len(lines)
            
            content = '\n'.join(lines[content_start:end_line]).strip()
            if content:
                sections[section_name] = content
        
        return sections
    
    @classmethod
    def _line_looks_like_header(cls, line: str, all_lines: List[str], line_num: int) -> bool:
        """
        Additional heuristics to confirm a line is a section header:
        - Short line (< 50 chars)
        - Followed by a decorator line (dashes, equals)
        - ALL CAPS or Title Case
        - Standalone (surrounded by blank lines)
        """
        # Short line
        if len(line.strip()) > 50:
            return False
        
        # ALL CAPS or Title Case (strong signal)
        stripped = line.strip()
        if stripped.isupper() or stripped.istitle():
            return True
        
        # Followed by decorator
        if line_num + 1 < len(all_lines) and cls.DECORATOR_RE.match(all_lines[line_num + 1]):
            return True
        
        # Preceded by blank line (section break)
        if line_num > 0 and not all_lines[line_num - 1].strip():
            return True
        
        return False
    
    # =========================================================================
    # SKILLS EXTRACTION (unchanged — logic is solid)
    # =========================================================================
    
    @classmethod
    def _extract_skills_list(cls, skills_text: str) -> List[str]:
        """Extract individual skills from skills section"""
        skills = []
        
        # Common delimiters
        if '•' in skills_text or '●' in skills_text:
            items = re.split(r'[•●]', skills_text)
        elif '\n' in skills_text:
            items = skills_text.split('\n')
        else:
            items = re.split(r'[,|]', skills_text)
        
        for item in items:
            item = item.strip()
            if item and len(item) < 50:
                item = re.sub(r'^[-*]\s*', '', item)
                if item:
                    skills.append(item)
        
        return skills[:50]
    
    # =========================================================================
    # WORK EXPERIENCE — Multi-line parsing with look-back
    # =========================================================================
    
    @classmethod
    def _extract_work_experience(cls, exp_text: str) -> List[WorkExperience]:
        """
        Extract structured work experience with multi-line awareness.
        
        Handles common formats:
        Format 1: "Company - Role  2020-2022"  (all on one line)
        Format 2: "Company\\nRole\\nJan 2020 - Present"  (multi-line)
        Format 3: "Role at Company  2020-Present"  (inline with 'at')
        Format 4: "Company, City, ST\\nRole\\n2020-2022"  (with location)
        """
        experiences = []
        lines = exp_text.split('\n')
        current_exp = None
        # Buffer for lines before a date is found (look-back)
        pre_date_buffer = []
        
        for i, line in enumerate(lines):
            line = line.strip()
            if not line:
                # Blank line might signal new entry — save buffer
                if pre_date_buffer and current_exp:
                    # Flush description
                    pass
                continue
            
            # Check for date range
            date_match = cls.DATE_RANGE_RE.search(line)
            
            if date_match:
                # Save previous experience
                if current_exp:
                    experiences.append(current_exp)
                
                current_exp = WorkExperience()
                current_exp.start_date = date_match.group(1)
                current_exp.end_date = date_match.group(2)
                
                # Calculate duration
                current_exp.duration_months = cls._calc_duration_months(
                    current_exp.start_date, current_exp.end_date
                )
                
                # Try to get company/role from the SAME line (text before date)
                before_date = line[:date_match.start()].strip().rstrip('|,–-')
                after_date = line[date_match.end():].strip().lstrip('|,–-')
                
                # Check if company/role is on the same line
                if before_date:
                    cls._parse_company_role(current_exp, before_date)
                elif after_date:
                    cls._parse_company_role(current_exp, after_date)
                
                # If no company/role found on same line, look back at buffered lines
                if not current_exp.company and not current_exp.role:
                    cls._apply_lookback(current_exp, pre_date_buffer)
                
                pre_date_buffer = []
                
            elif current_exp:
                # Check if this line is a company/role we missed
                if not current_exp.company or not current_exp.role:
                    # First non-date, non-bullet line after entry start
                    if not line.startswith(('-', '•', '●', '*', '►', '▪')):
                        if not current_exp.company:
                            current_exp.company = line
                        elif not current_exp.role:
                            current_exp.role = line
                        continue
                
                # It's a description line
                if line.startswith(('-', '•', '●', '*', '►', '▪')):
                    line = re.sub(r'^[-•●*►▪]\s*', '', line)
                current_exp.description += line + "\n"
            else:
                # No current experience yet — buffer this line for look-back
                if not line.startswith(('-', '•', '●', '*', '►', '▪')):
                    pre_date_buffer.append(line)
                    # Keep buffer small (only last 3 non-empty lines)
                    if len(pre_date_buffer) > 3:
                        pre_date_buffer.pop(0)
        
        if current_exp:
            experiences.append(current_exp)
        
        # Clean up descriptions
        for exp in experiences:
            exp.description = exp.description.strip()
        
        return experiences[:10]
    
    @classmethod
    def _parse_company_role(cls, exp: WorkExperience, text: str):
        """Parse company and role from a text fragment."""
        text = text.strip()
        if not text:
            return
        
        # Format: "Role at Company"
        at_match = re.search(r'(.+?)\s+at\s+(.+)', text, re.IGNORECASE)
        if at_match:
            exp.role = at_match.group(1).strip()
            exp.company = at_match.group(2).strip()
            return
        
        # Format: "Company - Role" or "Company | Role"
        sep_match = re.search(r'(.+?)\s*[-–—|]\s*(.+)', text)
        if sep_match:
            exp.company = sep_match.group(1).strip()
            exp.role = sep_match.group(2).strip()
            return
        
        # Format: "Company, City, ST" (location pattern)
        loc_match = re.search(r'^(.+?),\s*[A-Z][a-z]+(?:,\s*[A-Z]{2})?$', text)
        if loc_match:
            exp.company = loc_match.group(1).strip()
            return
        
        # Single item — guess based on content
        # If it looks like a job title (contains common role words), it's a role
        role_keywords = [
            'engineer', 'developer', 'manager', 'architect', 'analyst',
            'designer', 'lead', 'director', 'specialist', 'consultant',
            'intern', 'associate', 'coordinator', 'administrator', 'officer',
            'scientist', 'researcher', 'technician', 'vp', 'president',
            'head of', 'senior', 'junior', 'sr.', 'jr.',
        ]
        if any(kw in text.lower() for kw in role_keywords):
            exp.role = text
        else:
            exp.company = text
    
    @classmethod
    def _apply_lookback(cls, exp: WorkExperience, buffer: List[str]):
        """Apply look-back buffer to fill in missing company/role."""
        if not buffer:
            return
        
        # Last line in buffer is likely the closest to the date
        # Common pattern: Company \n Role \n Date
        if len(buffer) >= 2:
            # Try: second-to-last = company, last = role
            cls._parse_company_role(exp, buffer[-2])
            if not exp.role:
                exp.role = buffer[-1]
            elif not exp.company:
                exp.company = buffer[-1]
        elif len(buffer) == 1:
            cls._parse_company_role(exp, buffer[0])
    
    @classmethod
    def _calc_duration_months(cls, start_str: str, end_str: str) -> int:
        """Calculate duration in months between two date strings."""
        try:
            start_date = cls._parse_date_string(start_str)
            end_date = cls._parse_date_string(end_str)
            
            if start_date and end_date:
                months = (end_date.year - start_date.year) * 12 + (end_date.month - start_date.month)
                return max(0, months)
        except Exception:
            pass
        return 0
    
    @classmethod
    def _parse_date_string(cls, date_str: str) -> Optional[datetime]:
        """Parse a date string into a datetime object."""
        date_str = date_str.strip()
        
        if date_str.lower() in ['present', 'current', 'now', '']:
            return datetime.now()
        
        # Try "Month Year" format
        try:
            return datetime.strptime(date_str, "%B %Y")
        except ValueError:
            pass
        
        # Try abbreviated month
        try:
            return datetime.strptime(date_str, "%b %Y")
        except ValueError:
            pass
        
        # Try year only
        if date_str.isdigit() and len(date_str) == 4:
            return datetime(int(date_str), 1, 1)
        
        return None
    
    # =========================================================================
    # TOTAL EXPERIENCE — Overlap-aware interval merging
    # =========================================================================
    
    @classmethod
    def _calculate_total_experience(cls, experiences: List[WorkExperience]) -> float:
        """
        Calculate total years of experience with overlap detection.
        
        Uses interval merging to avoid double-counting concurrent roles.
        Example:
            Job A: 2019-2021
            Job B: 2020-2022
            Naive: 4 years. Correct: 3 years (2019-2022, merged).
        """
        if not experiences:
            return 0.0
        
        current_year = datetime.now().year
        current_month = datetime.now().month
        
        # Convert all experiences to (start_month_index, end_month_index) intervals
        intervals = []
        for exp in experiences:
            start = cls._parse_date_string(exp.start_date)
            end = cls._parse_date_string(exp.end_date)
            
            if not start:
                continue
            if not end:
                end = datetime.now()
            
            start_idx = start.year * 12 + start.month
            end_idx = end.year * 12 + end.month
            
            if end_idx > start_idx:
                intervals.append((start_idx, end_idx))
        
        if not intervals:
            return 0.0
        
        # Sort by start, then merge overlapping intervals
        intervals.sort()
        merged = [intervals[0]]
        
        for start, end in intervals[1:]:
            prev_start, prev_end = merged[-1]
            if start <= prev_end:
                # Overlapping or adjacent — extend
                merged[-1] = (prev_start, max(prev_end, end))
            else:
                merged.append((start, end))
        
        # Sum the merged intervals
        total_months = sum(end - start for start, end in merged)
        
        return round(total_months / 12, 1)
    
    # =========================================================================
    # EDUCATION — Full extraction (institution, GPA, field of study)
    # =========================================================================
    
    @classmethod
    def _extract_education(cls, edu_text: str) -> List[Education]:
        """
        Extract structured education with institution, GPA, and field of study.
        
        Handles formats like:
        - "M.S. in Computer Science, Stanford University, 2020, GPA: 3.9/4.0"
        - "Stanford University\\nB.S. Computer Science\\n2018"
        - "Bachelor of Technology (B.Tech) in ECE\\nIIT Delhi\\n2016"
        """
        education_list = []
        lines = edu_text.split('\n')
        
        current_edu = None
        for line in lines:
            line = line.strip()
            if not line:
                continue
            
            # Check for degree patterns
            is_degree_line = False
            for degree_pattern in cls.DEGREE_PATTERNS:
                if re.search(degree_pattern, line, re.IGNORECASE):
                    if current_edu:
                        education_list.append(current_edu)
                    current_edu = Education()
                    current_edu.degree = line
                    is_degree_line = True
                    
                    # Try to extract field of study from same line
                    field_match = cls.FIELD_OF_STUDY_RE.search(line)
                    if field_match:
                        field = field_match.group(1).strip()
                        # Validate it's not a common institution word
                        if not any(kw in field.lower() for kw in cls.INSTITUTION_KEYWORDS):
                            current_edu.field_of_study = field
                    
                    # Check for GPA on same line
                    gpa_match = cls.GPA_RE.search(line)
                    if gpa_match:
                        gpa = gpa_match.group(1)
                        if gpa_match.group(2):
                            gpa = f"{gpa}/{gpa_match.group(2)}"
                        current_edu.gpa = gpa
                    
                    break
            
            if current_edu and not is_degree_line:
                # Check for year
                year_match = re.search(r'\b(19|20)\d{2}\b', line)
                if year_match and not current_edu.year:
                    current_edu.year = year_match.group()
                
                # Check for institution
                if not current_edu.institution:
                    line_lower = line.lower()
                    if any(kw in line_lower for kw in cls.INSTITUTION_KEYWORDS):
                        # Clean up: remove year and GPA from institution line
                        inst = re.sub(r'\b(19|20)\d{2}\b', '', line).strip()
                        inst = re.sub(r'GPA.*$', '', inst, flags=re.IGNORECASE).strip()
                        inst = inst.rstrip(',-–| ')
                        if inst:
                            current_edu.institution = inst
                
                # Check for GPA on separate line
                if not current_edu.gpa:
                    gpa_match = cls.GPA_RE.search(line)
                    if gpa_match:
                        gpa = gpa_match.group(1)
                        if gpa_match.group(2):
                            gpa = f"{gpa}/{gpa_match.group(2)}"
                        current_edu.gpa = gpa
                
                # Check for field of study on separate line
                if not current_edu.field_of_study:
                    field_match = cls.FIELD_OF_STUDY_RE.search(line)
                    if field_match:
                        field = field_match.group(1).strip()
                        if not any(kw in field.lower() for kw in cls.INSTITUTION_KEYWORDS):
                            current_edu.field_of_study = field
        
        if current_edu:
            education_list.append(current_edu)
        
        return education_list[:5]
    
    # =========================================================================
    # UTILITY
    # =========================================================================
    
    @classmethod
    def _extract_list_items(cls, text: str) -> List[str]:
        """Extract items from a list section"""
        items = []
        lines = text.split('\n')
        
        for line in lines:
            line = line.strip()
            line = re.sub(r'^[-*•●►▪]\s*', '', line)
            if line and len(line) < 200:
                items.append(line)
        
        return items[:20]
    
    @staticmethod
    def get_word_count(text: str) -> int:
        """Get word count from text"""
        return len(text.split())


# Singleton instance
resume_parser = ResumeParser()
