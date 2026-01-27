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
    ats_score: int = Field(..., ge=0, le=100)


class AnalysisResult(BaseModel):
    scores: ScoreSummary
    extracted_skills: List[Skill]
    skill_gaps: List[SkillGap]
    experience_gap: Optional[ExperienceGap] = None
    improvements: List[Improvement]
    course_recommendations: List[Course]
    learning_path: List[LearningPath]
    summary: str


class UploadResponse(BaseModel):
    filename: str
    content_type: str
    text_content: str
    word_count: int


class ErrorResponse(BaseModel):
    detail: str
    error_code: Optional[str] = None
