"""
Robust LLM Response Parser with Pydantic Validation
====================================================

Responsibility:
1. Deterministic JSON schema enforcement
2. Defensive structural repair (Healing missing list fields)
3. Robust JSON extraction from noisy LLM responses
4. Semantic data consistency (Root Validators)
"""

from typing import List, Dict, Any, Optional, Literal
from pydantic import BaseModel, Field, field_validator, model_validator, ValidationError
import json
import re
import logging

# Module-level logger
logger = logging.getLogger(__name__)


# ═══════════════════════════════════════════════════════════════
# PYDANTIC MODELS - STRICT SCHEMA VALIDATION
# ═══════════════════════════════════════════════════════════════

class ExtractedSkill(BaseModel):
    """Individual skill extracted from resume"""
    name: str = Field(..., min_length=1, description="Skill name")
    category: str = Field(default="other", description="Skill category")
    evidence: Optional[str] = Field(None, description="Evidence/context for skill")
    matched: bool = Field(default=False, description="Whether skill matches JD")
    
    @field_validator('name')
    @classmethod
    def normalize_name(cls, v):
        """Ensure skill name is clean""" 
        return v.strip()


class Requirement(BaseModel):
    """JD requirement that was met or missing"""
    requirement: str = Field(..., min_length=1, description="Requirement description")
    evidence: Optional[str] = Field(None, description="Evidence from resume")
    
    @field_validator('requirement')
    @classmethod
    def normalize_requirement(cls, v):
        return v.strip()


class ExperienceEvidence(BaseModel):
    """Evidence of work experience quality"""
    titles: List[str] = Field(default_factory=list, description="Job titles")
    companies: List[str] = Field(default_factory=list, description="Company names")
    years_mentioned: List[str] = Field(default_factory=list, description="Date ranges")
    has_metrics: bool = Field(default=False, description="Contains quantified achievements")
    metric_examples: List[str] = Field(default_factory=list, max_items=5)
    has_action_verbs: bool = Field(default=False, description="Uses strong action verbs")
    action_verb_examples: List[str] = Field(default_factory=list, max_items=5)

    @field_validator('years_mentioned', mode='before')
    @classmethod
    def coerce_years_to_strings(cls, v):
        """LLMs often return numbers instead of strings for years"""
        if isinstance(v, list):
            return [str(item) for item in v]
        return v

    @model_validator(mode='before')
    @classmethod
    def sync_boolean_flags(cls, values):
        """Ensure boolean flags match extracted list contents"""
        # Sync Metrics
        metrics = values.get("metric_examples", [])
        if metrics:
            values["has_metrics"] = True
        elif values.get("has_metrics") and not metrics:
            # If LLM says True but provides zero evidence, we force it to False
            values["has_metrics"] = False
            
        # Sync Action Verbs
        verbs = values.get("action_verb_examples", [])
        if verbs:
            values["has_action_verbs"] = True
        elif values.get("has_action_verbs") and not verbs:
            values["has_action_verbs"] = False
            
        return values


class ContentQuality(BaseModel):
    """Content quality indicators"""
    has_email: bool = Field(default=False)
    has_phone: bool = Field(default=False)
    has_contact_info: bool = Field(default=False)
    has_linkedin: bool = Field(default=False)
    sections_found: List[str] = Field(default_factory=list)
    sections_missing: List[str] = Field(default_factory=list)
    uses_bullet_points: bool = Field(default=False)
    vague_claims: List[str] = Field(default_factory=list, max_items=10)
    specific_achievements: List[str] = Field(default_factory=list, max_items=10)

    @model_validator(mode='before')
    @classmethod
    def sync_and_validate_quality(cls, values):
        """Aggregate contact info flags and validate section consistency"""
        # 1. Contact Sync
        email = values.get("has_email", False)
        phone = values.get("has_phone", False)
        linkedin = values.get("has_linkedin", False)
        if email or phone or linkedin:
            values["has_contact_info"] = True
            
        # 2. Section Mutual Exclusivity
        found = set(s.lower().strip() for s in values.get("sections_found", []))
        missing = set(s.lower().strip() for s in values.get("sections_missing", []))
        
        # If a section is in both, remove it from 'missing' (LLM bias towards 'found')
        overlap = found.intersection(missing)
        if overlap:
            logger.warning(f"Consistency Fix: Sections {overlap} were marked both found AND missing. Correcting to 'found'.")
            missing = missing - overlap
            
        values["sections_found"] = list(found)
        values["sections_missing"] = list(missing)
        
        # 3. Achievement Sanity & Disjointness
        # Normalize achievement lists
        specific = set(s.strip() for s in values.get("specific_achievements", []) if s.strip())
        vague = set(s.strip() for s in values.get("vague_claims", []) if s.strip())
        
        # Ensure disjointness: If a claim is specific, it shouldn't be vague
        overlap_achievements = specific.intersection(vague)
        if overlap_achievements:
            logger.warning(f"Consistency Fix: Claims {overlap_achievements} marked as both specific and vague. Favoring 'specific'.")
            vague = vague - overlap_achievements
            
        values["specific_achievements"] = list(specific)
        values["vague_claims"] = list(vague)
        
        return values


class SkillGap(BaseModel):
    """Identified skill gap"""
    priority: Literal["high", "medium", "low"] = Field(..., description="Priority: high/medium/low")
    category: str = Field(default="general", description="Gap category")
    matched_skills: List[str] = Field(default_factory=list)
    missing_skills: List[str] = Field(default_factory=list)

    @field_validator('priority', mode='before')
    @classmethod
    def normalize_priority(cls, v):
        if isinstance(v, str):
            return v.lower().strip()
        return v

    @model_validator(mode='before')
    @classmethod
    def validate_gap_consistency(cls, values):
        """Ensure a skill gap actually contains missing skills"""
        missing = values.get("missing_skills", [])
        if not missing:
            # We don't raise logic error to avoid analysis rejection, 
            # but we should at least warn or normalize.
            category = values.get("category", "unknown")
            logger.debug(f"Semantic Warning: Gap in '{category}' generated with 0 missing skills.")
        return values


class Improvement(BaseModel):
    """Suggested improvement"""
    priority: Literal["high", "medium", "low"] = Field(..., description="Priority: high/medium/low")
    issue: str = Field(..., min_length=1, description="Issue description")
    suggestion: str = Field(..., min_length=1, description="Improvement suggestion")

    @field_validator('priority', mode='before')
    @classmethod
    def normalize_priority(cls, v):
        if isinstance(v, str):
            return v.lower().strip()
        return v


class ExperienceGap(BaseModel):
    """Detailed experience gap analysis"""
    required: Optional[str] = None
    current: Optional[str] = None
    gap_description: Optional[str] = None
    recommendation: Optional[str] = None


class Summary(BaseModel):
    """Analysis summary"""
    verdict: Optional[str] = None
    strengths: Optional[str] = None
    critical_gaps: Optional[str] = None
    next_steps: Optional[str] = None
    bottom_line: Optional[str] = None
    
    @model_validator(mode='before')
    @classmethod
    def coerce_lists_to_strings(cls, values):
        """LLMs sometimes return lists instead of strings for summary fields"""
        for field in ['verdict', 'strengths', 'critical_gaps', 'next_steps', 'bottom_line']:
            val = values.get(field)
            if isinstance(val, list):
                values[field] = '; '.join(str(item) for item in val)
        return values
    
    # Allow string fallback for backward compatibility
    class Config:
        extra = "allow"


class CourseRecommendation(BaseModel):
    """Recommended course for a skill"""
    title: str = Field(..., description="Course title")
    platform: str = Field(..., description="Platform like Udemy, Coursera")
    url: str = Field(default="#", description="Course URL")
    duration: str = Field(default="Self-paced", description="Course duration")
    level: str = Field(default="All Levels", description="Course difficulty level")
    rating: Optional[float] = Field(None, description="Course rating")
    skill: str = Field(..., description="Skill this course covers")


class LearningPathEntry(BaseModel):
    """Individual entry in a learning path"""
    week: str = Field(..., description="Week or time period")
    skill: str = Field(..., description="Skill name")
    duration: str = Field(..., description="Duration/effort")
    course: str = Field(..., description="Reference course title")
    practice: str = Field(..., description="Actionable practice project/exercise")
    outcome: str = Field(..., description="Resume impact/outcome")



class ResumeAnalysisResponse(BaseModel):
    """
    STRICT schema for LLM response
    
    This model ENFORCES:
    - Type safety and schema alignment
    - Mandatory presence of core data keys
    - Automatic healing of missing list objects
    
    RESILIENCE STRATEGY: 
    If core lists (skills, requirements) are missing, we inject empty defaults 
    rather than discarding the entire analysis.
    """
    # REQUIRED FIELDS
    extracted_skills: List[ExtractedSkill] = Field(
        ...,  # Required!
        min_items=0,
        description="Skills extracted from resume"
    )
    
    jd_requirements_met: List[Requirement] = Field(
        ...,  # Required!
        min_items=0,
        description="JD requirements that resume satisfies"
    )
    
    jd_requirements_missing: List[Requirement] = Field(
        ...,  # Required!
        min_items=0,
        description="JD requirements that resume lacks"
    )
    
    # OPTIONAL STRUCTURED FIELDS
    experience_evidence: ExperienceEvidence = Field(
        default_factory=ExperienceEvidence,
        description="Extracted experience evidence"
    )
    
    content_quality: ContentQuality = Field(
        default_factory=ContentQuality,
        description="Content quality indicators"
    )
    
    skill_gaps: List[SkillGap] = Field(
        default_factory=list,
        description="Identified skill gaps"
    )
    
    improvements: List[Improvement] = Field(
        default_factory=list,
        description="Suggested improvements"
    )
    
    formatting_issues: List[str] = Field(
        default_factory=list,
        max_items=20,
        description="Formatting problems detected"
    )
    
    experience_gap: Optional[ExperienceGap] = Field(
        None,
        description="Experience gap analysis"
    )
    
    course_recommendations: List[CourseRecommendation] = Field(
        default_factory=list,
        description="Personalized course recommendations"
    )
    
    learning_path: List[LearningPathEntry] = Field(
        default_factory=list,
        description="Personalized learning path"
    )
    
    summary: Optional[Summary] = Field(
        None,
        description="Analysis summary"
    )

    # OPERATIONAL METADATA
    metadata: Dict[str, Any] = Field(
        default_factory=lambda: {
            "is_healed": False,
            "healed_fields": [],
            "validation_warnings": []
        },
        description="Operation metadata tracking structural repairs"
    )
    
    @field_validator('extracted_skills')
    @classmethod
    def validate_skills_not_empty_objects(cls, v):
        """Ensure skills actually have names"""
        for skill in v:
            if not skill.name or skill.name.strip() == "":
                raise ValueError("Skill must have a non-empty name")
        return v
    
    class Config:
        # Allow extra fields (LLM may add unexpected fields)
        extra = "ignore"


# ═══════════════════════════════════════════════════════════════
# ROBUST JSON EXTRACTION
# ═══════════════════════════════════════════════════════════════

class JSONExtractionError(Exception):
    """Raised when JSON cannot be extracted or parsed"""
    pass


def extract_json_from_response(response_text: str) -> str:
    """
    Extract JSON from LLM response with robust error handling
    
    Handles:
    - Markdown code blocks (```json ... ```)
    - Plain JSON objects
    - LLM <think> tags
    - Trailing commas (attempts to fix)
    - Commentary before/after JSON
    
    Raises:
        JSONExtractionError: If no valid JSON found
    """
    if not response_text or len(response_text.strip()) == 0:
        raise JSONExtractionError("Empty response from LLM")
    
    json_str = response_text.strip()
    
    # Step 1: Remove markdown code blocks
    if "```json" in json_str:
        pattern = r"```json\s*(.*?)\s*```"
        matches = re.findall(pattern, json_str, re.DOTALL)
        if matches:
            json_str = matches[0].strip()
    elif "```" in json_str:
        pattern = r"```\s*(.*?)\s*```"
        matches = re.findall(pattern, json_str, re.DOTALL)
        if matches:
            json_str = matches[0].strip()
    
    # Step 2: Remove <think> tags (some models include these)
    if "<think>" in json_str:
        think_end = json_str.rfind("</think>")  # Use rfind to get the LAST end tag
        if think_end != -1:
            json_str = json_str[think_end + 8:].strip()
        else:
            # UNCLOSED THINK TAG: Skip everything until the LAST '{'
            # because the model likely got truncated during the JSON output
            last_brace = json_str.rfind("{")
            if last_brace != -1:
                json_str = json_str[last_brace:].strip()
    
    # Step 3: Extract Balanced JSON object
    # Find the STARTING brace. If we just removed think tags, we want the FIRST { after them.
    start_index = json_str.find("{")
    if start_index == -1:
        raise JSONExtractionError("No JSON object '{' found in response")
        
    extracted_json = ""
    brace_count = 0
    in_string = False
    escape = False
    
    for i in range(start_index, len(json_str)):
        char = json_str[i]
        
        # String literal boundary tracking
        if char == '"' and not escape:
            in_string = not in_string
            
        if not in_string:
            if char == '{':
                brace_count += 1
            elif char == '}':
                brace_count -= 1
                if brace_count == 0:
                    extracted_json = json_str[start_index : i + 1]
                    break
                    
        # Escape sequence handling
        if char == '\\' and not escape:
            escape = True
        else:
            escape = False
            
    if not extracted_json:
        raise JSONExtractionError("Incomplete JSON object (unbalanced braces) in response")
        
    json_str = extracted_json
    
    # Step 4: Attempt to fix trailing commas (common LLM mistake)
    json_str = re.sub(r',\s*}', '}', json_str)  # {... "key": "value",}
    json_str = re.sub(r',\s*]', ']', json_str)  # [... "item",]
    
    # Step 5: Fix unescaped quotes inside string values (common LLM issue)
    json_str = _repair_unescaped_quotes(json_str)
    
    return json_str


def _repair_unescaped_quotes(json_str: str) -> str:
    """
    Fix unescaped double quotes inside JSON string values.
    LLMs often produce: "evidence": "Skills: Python, "SQL"." 
    which should be: "evidence": "Skills: Python, SQL."
    
    Strategy: Try parsing as-is first. If it fails, attempt repair.
    """
    try:
        json.loads(json_str)
        return json_str  # Already valid
    except json.JSONDecodeError:
        pass
    
    # Repair: Remove problematic inner quotes in string values
    # Pattern: find strings between key-value separators and fix inner quotes
    repaired = []
    i = 0
    in_string = False
    string_start = -1
    
    while i < len(json_str):
        char = json_str[i]
        
        if char == '\\' and in_string:
            repaired.append(char)
            i += 1
            if i < len(json_str):
                repaired.append(json_str[i])
            i += 1
            continue
        
        if char == '"':
            if not in_string:
                in_string = True
                string_start = i
                repaired.append(char)
            else:
                # Check if this quote ends the string or is an inner quote
                # Look ahead: after the quote, next non-whitespace should be : , } ]
                rest = json_str[i+1:].lstrip()
                if rest and rest[0] in ':,}]':
                    in_string = False
                    repaired.append(char)
                elif not rest:  # End of string
                    in_string = False
                    repaired.append(char)
                else:
                    # This is an inner quote — skip it
                    pass
        else:
            repaired.append(char)
        i += 1
    
    result = ''.join(repaired)
    
    # Verify repair worked
    try:
        json.loads(result)
        logger.info("JSON repair: Fixed unescaped quotes in LLM response")
        return result
    except json.JSONDecodeError:
        return json_str  # Return original if repair made things worse


def parse_json_safely(json_str: str) -> Dict[str, Any]:
    """
    Parse JSON with detailed error reporting and repair attempts
    """
    # Attempt 1: Direct parse
    try:
        return json.loads(json_str)
    except json.JSONDecodeError:
        pass
    
    # Attempt 2: Try fixing common issues
    fixed = json_str
    # Fix single quotes used as JSON delimiters
    # Be careful to only do this in non-string contexts
    fixed = re.sub(r"(?<!\\)'([^']*)'(?=\s*[:\],}])", r'"\1"', fixed)
    # Fix True/False/None (Python) -> true/false/null (JSON)
    fixed = re.sub(r'\bTrue\b', 'true', fixed)
    fixed = re.sub(r'\bFalse\b', 'false', fixed)
    fixed = re.sub(r'\bNone\b', 'null', fixed)
    
    try:
        return json.loads(fixed)
    except json.JSONDecodeError as e:
        # Provide context around error
        line_start = max(0, e.pos - 100)
        line_end = min(len(json_str), e.pos + 100)
        context = json_str[line_start:line_end]
        
        error_msg = (
            f"JSON parse error at position {e.pos}: {e.msg}\\n"
            f"Context: ...{context}...\\n"
            f"Full JSON length: {len(json_str)} chars"
        )
        raise JSONExtractionError(error_msg)


# ═══════════════════════════════════════════════════════════════
# MAIN VALIDATION FUNCTION
# ═══════════════════════════════════════════════════════════════

def validate_llm_response(
    response_text: str,
    strict: bool = True
) -> ResumeAnalysisResponse:
    """
    Parse and validate LLM response with strict Pydantic schema
    
    Args:
        response_text: Raw LLM response
        strict: If True, raise exception on validation failure
                If False, return default response
    
    Returns:
        Validated ResumeAnalysisResponse object
    
    Raises:
        JSONExtractionError: If JSON extraction fails (strict=True)
        pydantic.ValidationError: If schema validation fails (strict=True)
    """
    try:
        # Step 1: Extract JSON from response
        json_str = extract_json_from_response(response_text)
        
        # Step 2: Parse JSON
        data = parse_json_safely(json_str)
        
        # Step 2.5: Defensive Schema Healing
        # If the LLM forgot these mandatory keys, we inject empty defaults 
        # instead of failing the entire analysis for a trivial omission.
        mandatory_lists = ["extracted_skills", "jd_requirements_met", "jd_requirements_missing"]
        healed_fields = []
        for field_name in mandatory_lists:
            if field_name not in data or data[field_name] is None:
                logger.warning(f"Defensive Healing: LLM omitted mandatory field '{field_name}'. Injecting [].")
                data[field_name] = []
                healed_fields.append(field_name)

        # Step 3: Validate with Pydantic (STRICT!)
        try:
            validated = ResumeAnalysisResponse(**data)
            
            # Step 3.5: Attach healing telemetry
            if healed_fields:
                validated.metadata["is_healed"] = True
                validated.metadata["healed_fields"] = healed_fields
                validated.metadata["validation_warnings"].append(
                    f"Structural repair: Missing fields {healed_fields} were auto-injected as []."
                )
            
            return validated
        except ValidationError as e:
            # If still invalid after healing, we re-raise or handle
            raise
        
    except (JSONExtractionError, json.JSONDecodeError, ValueError, ValidationError) as e:
        if strict:
            raise
        else:
            # Fallback: return minimal valid response
            logger.error(f"LLM response validation failed: {e}")
            return ResumeAnalysisResponse(
                extracted_skills=[],
                jd_requirements_met=[],
                jd_requirements_missing=[]
            )


# ═══════════════════════════════════════════════════════════════
# CONVERSION UTILITIES
# ═══════════════════════════════════════════════════════════════

def to_dict(validated_response: ResumeAnalysisResponse) -> Dict[str, Any]:
    """
    Convert Pydantic model back to dict for backward compatibility
    """
    # Use model_dump() instead of dict() for Pydantic v2
    try:
        return validated_response.model_dump()
    except AttributeError:
        # Fallback for Pydantic v1
        return validated_response.dict()
