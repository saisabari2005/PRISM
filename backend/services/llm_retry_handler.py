"""
LLM Retry Logic with Corrective Prompts
========================================

Handles LLM failures gracefully:
1. Validates response with Pydantic
2. On failure, retries with corrective prompt
3. Provides detailed error feedback to LLM
4. Maximum retry limit to prevent infinite loops
"""

from typing import Dict, Any, Optional, Callable
from pydantic import ValidationError
import asyncio
import json
import time
import random
from pydantic import ValidationError
from .llm_response_validator import (
    validate_llm_response,
    ResumeAnalysisResponse,
    JSONExtractionError
)


class LLMRetryConfig:
    """Configuration for LLM retry logic"""
    max_retries: int = 3
    initial_temperature: float = 0.0
    retry_temperature: float = 0.1  # Slightly higher for creativity in fixing errors
    
    @classmethod
    def get_corrective_prompt(cls, error_type: str, error_details: str, attempt: int) -> str:
        """
        Generate corrective prompt based on error type
        
        This instructs the LLM on exactly what went wrong and how to fix it.
        """
        
        if "JSON" in error_type or "parse" in error_type.lower():
            return f"""
[ERROR] YOUR PREVIOUS RESPONSE HAD A JSON ERROR (Attempt {attempt})

ERROR: {error_details}

CORRECTIVE INSTRUCTIONS:
1. Output ONLY valid JSON (no commentary)
2. Start with {{ and end with }}
3. NO trailing commas after last items
4. Use double quotes for strings (not single quotes)
5. Escape special characters properly
6. ALL required fields MUST be present:
   - extracted_skills (array)
   - jd_requirements_met (array)
   - jd_requirements_missing (array)

EXAMPLE VALID RESPONSE:
{{
  "extracted_skills": [{{"name": "Python", "category": "technical", "evidence": "5 years"}}],
  "jd_requirements_met": [{{"requirement": "Python", "evidence": "mentioned in experience"}}],
  "jd_requirements_missing": [{{"requirement": "Docker"}}],
  "experience_evidence": {{"has_metrics": true}},
  "content_quality": {{"has_email": true}},
  "skill_gaps": [],
  "improvements": [],
  "formatting_issues": [],
  "summary": {{"verdict": "Good fit"}}
}}

Try again. Output ONLY the JSON object, nothing else.
"""
        
        elif "validation" in error_type.lower() or "field" in error_type.lower():
            return f"""
[ERROR] YOUR PREVIOUS RESPONSE HAD SCHEMA VALIDATION ERRORS (Attempt {attempt})

ERROR: {error_details}

CORRECTIVE INSTRUCTIONS:
1. Check that ALL required fields are present
2. Check that field types match schema:
   - extracted_skills: array of objects with "name" (string), "category" (string)
   - jd_requirements_met: array of objects with "requirement" (string)
   - jd_requirements_missing: array of objects with "requirement" (string)
   - experience_evidence: object (not array!)
   - content_quality: object (not array!)
   - skill_gaps: array of objects
   - improvements: array of objects with "priority", "issue", "suggestion"
   
3. priority field must be "high", "medium", or "low" (lowercase)
4. Do NOT include extra fields not in schema
5. Do NOT leave required fields as null/empty

Try again with valid schema structure.
"""
        
        elif "empty" in error_type.lower():
            return f"""
[ERROR] YOUR PREVIOUS RESPONSE WAS EMPTY OR UNPARSEABLE (Attempt {attempt})

ERROR: {error_details}

CORRECTIVE INSTRUCTIONS:
1. Do NOT output explanations or commentary
2. Do NOT wrap JSON in markdown (no ```json```)
3. Output ONLY the JSON object
4. Ensure the JSON is complete and valid

Try again.
"""
        
        else:
            return f"""
[ERROR] YOUR PREVIOUS RESPONSE HAD AN ERROR (Attempt {attempt})

ERROR: {error_details}

CORRECTIVE INSTRUCTIONS:
1. Output valid JSON matching the required schema
2. Include ALL required fields
3. Use correct data types
4. No trailing commas
5. No commentary

Try again.
"""


    @classmethod
    def get_backoff_delay(cls, attempt: int) -> float:
        """Calculate exponential backoff with jitter"""
        # 1s, 2s, 4s... with +/- 20% jitter
        base = 2 ** (attempt - 1)
        jitter = base * 0.2
        return base + random.uniform(-jitter, jitter)


def _format_pydantic_errors(e: ValidationError) -> str:
    """Flatten Pydantic errors for clear LLM feedback"""
    error_msgs = []
    for err in e.errors():
        loc = " -> ".join(str(x) for x in err["loc"])
        error_msgs.append(f"Field '{loc}': {err['msg']} (type={err['type']})")
    return "\n".join(error_msgs)


def _handle_retry_error(e: Exception, attempt: int) -> Dict[str, str]:
    """Uniformly categorize and format errors for the retry loop"""
    if isinstance(e, JSONExtractionError):
        return {"type": "JSON Extraction", "details": str(e)}
    elif isinstance(e, json.JSONDecodeError):
        return {"type": "JSON Parse", "details": f"{e.msg} at position {e.pos}"}
    elif isinstance(e, ValidationError):
        return {"type": "Schema Validation", "details": _format_pydantic_errors(e)}
    else:
        return {"type": "System Error", "details": str(e)[:200]}


async def call_llm_with_retry(
    llm_call_func: Callable,
    original_prompt: str,
    max_retries: int = 3,
    config: Optional[LLMRetryConfig] = None
) -> ResumeAnalysisResponse:
    """Async handler with exponential backoff and unified error logic"""
    config = config or LLMRetryConfig()
    prompt = original_prompt
    last_error = None
    
    for attempt in range(1, max_retries + 1):
        try:
            if attempt > 1:
                delay = config.get_backoff_delay(attempt - 1)
                await asyncio.sleep(delay)
            
            print(f"[RETRY] Async LLM attempt {attempt}/{max_retries}...")
            response_text = await llm_call_func(prompt, attempt)
            return validate_llm_response(response_text, strict=True)
            
        except Exception as e:
            last_error = e
            err = _handle_retry_error(e, attempt)
            print(f"[FAIL] Attempt {attempt} failed: {err['type']} - {err['details'][:100]}...")
            
            # Log the fallback/retry
            from .process_logger import get_process_logger
            logger = get_process_logger()
            logger.log_llm_fallback(
                reason=f"{err['type']}: {err['details'][:200]}",
                fallback_method=f"retry_{attempt}/{max_retries}"
            )
            
            if attempt < max_retries:
                corrective = config.get_corrective_prompt(err["type"], err["details"], attempt + 1)
                prompt = original_prompt + "\n\n" + corrective
    
    print(f"[EXHAUSTED] Async Retries Exhausted. Last Error: {last_error}")
    # Log the final failure
    from .process_logger import get_process_logger
    logger = get_process_logger()
    logger.log_error("LLM_RETRIES_EXHAUSTED", f"Final error: {str(last_error)}", {"attempts": max_retries})
    
    return ResumeAnalysisResponse(extracted_skills=[], jd_requirements_met=[], jd_requirements_missing=[])


def call_llm_with_retry_sync(
    llm_call_func: Callable,
    original_prompt: str,
    max_retries: int = 3,
    config: Optional[LLMRetryConfig] = None
) -> ResumeAnalysisResponse:
    """Sync handler with exponential backoff and unified error logic"""
    config = config or LLMRetryConfig()
    prompt = original_prompt
    last_error = None
    
    for attempt in range(1, max_retries + 1):
        try:
            if attempt > 1:
                delay = config.get_backoff_delay(attempt - 1)
                time.sleep(delay)
                
            print(f"[RETRY] Sync LLM attempt {attempt}/{max_retries}...")
            response_text = llm_call_func(prompt, attempt)
            return validate_llm_response(response_text, strict=True)
            
        except Exception as e:
            last_error = e
            err = _handle_retry_error(e, attempt)
            print(f"[FAIL] Attempt {attempt} failed: {err['type']} - {err['details'][:100]}...")
            
            if attempt < max_retries:
                corrective = config.get_corrective_prompt(err["type"], err["details"], attempt + 1)
                prompt = original_prompt + "\n\n" + corrective
                
    print(f"[EXHAUSTED] Sync Retries Exhausted. Last Error: {last_error}")
    return ResumeAnalysisResponse(extracted_skills=[], jd_requirements_met=[], jd_requirements_missing=[])
