"""
Pydantic models for Resume Analyzer API
"""
from pydantic import BaseModel, Field
from typing import List, Optional
from enum import Enum


class Priority(str, Enum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class SkillCategory(str, Enum):
    TECHNICAL = "technical"
    SOFT = "soft"
    TOOLS = "tools"
    LANGUAGES = "languages"


# Request Models
class AnalyzeRequest(BaseModel):
    resume_text: str = Field(..., description="Extracted text from resume")
    job_description: Optional[str] = Field(None, description="Target job description")


# Response Models
class Skill(BaseModel):
    name: str
    category: SkillCategory
    matched: bool = False
    priority: Priority = Priority.MEDIUM


class SkillGap(BaseModel):
    category: str
    matched_skills: List[str]
    missing_skills: List[str]
    priority: Priority


class ExperienceGap(BaseModel):
    required: str
    current: str
    gap_description: str
    recommendation: str


class Improvement(BaseModel):
    priority: Priority
    issue: str
    suggestion: str


class Course(BaseModel):
    title: str
    platform: str
    url: str
    duration: str
    level: str
    rating: Optional[float] = None
    skill: str


class LearningPath(BaseModel):
    week: str
    skill: str
    duration: str
    course: str
    practice: str
    outcome: str


class ScoreSummary(BaseModel):
    overall_score: int = Field(..., ge=0, le=1000)
    job_match_percentage: int = Field(..., ge=0, le=100)
    ats_score: int = Field(
        ..., ge=0, le=100,
        description="ATS compatibility estimate (0-100). This is a heuristic estimate, not a definitive score."
    )
    score_interpretation: Optional[str] = Field(
        None, 
        description="Probabilistic interpretation with confidence bands and vendor disclaimer"
    )
    pass_probability: Optional[dict] = Field(
        None,
        description="ATS pass probability estimate with range (low-high) and confidence level"
    )


class DetailedSummary(BaseModel):
    """Brutally honest, detailed analysis summary"""
    verdict: str = Field(..., description="Brutal honest verdict on interview chances")
    strengths: str = Field(..., description="Top 2-3 matching skills/experiences")
    critical_gaps: str = Field(..., description="3-5 most important missing requirements")
    next_steps: str = Field(..., description="3 specific immediate action items")
    bottom_line: str = Field(..., description="One brutally honest conclusion sentence")
    
    # Optional fields to be resilient to varying LLM outputs
    ats_compatibility: Optional[str] = Field(None, description="ATS pass/fail assessment")
    competition: Optional[str] = Field(None, description="How candidate compares to typical applicants")
    timeline: Optional[str] = Field(None, description="Time estimate to become competitive")


class AnalysisResult(BaseModel):
    scores: ScoreSummary
    extracted_skills: List[Skill]
    skill_gaps: List[SkillGap]
    experience_gap: Optional[ExperienceGap] = None
    improvements: List[Improvement]
    course_recommendations: List[Course]
    learning_path: List[LearningPath]
    summary: Optional[DetailedSummary] = None
    summary_text: Optional[str] = None  # Fallback for simple string summaries


class UploadResponse(BaseModel):
    filename: str
    content_type: str
    text_content: str
    word_count: int


class ErrorResponse(BaseModel):
    detail: str
    error_code: Optional[str] = None
