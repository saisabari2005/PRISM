"""
JSON Parsing Robustness Tests
==============================

Validates that the LLM response parser handles:
1. Markdown code blocks
2. Commentary before/after JSON
3. Trailing commas
4. Missing required fields
5. Wrong data types
6. DeepSeek <think> tags
7. Malformed JSON
"""

import sys
from pathlib import Path
import json

sys.path.append(str(Path(__file__).parent))

from services.llm_response_validator import (
    extract_json_from_response,
    validate_llm_response,
    ResumeAnalysisResponse,
    JSONExtractionError
)
from pydantic import ValidationError


def test_markdown_code_blocks():
    """Test extraction from markdown code blocks"""
    
    print("\n" + "="*70)
    print("TEST: Markdown Code Blocks")
    print("="*70)
    
    # Test 1: With ```json
    response1 = """
Here's the analysis:
```json
{
  "extracted_skills": [{"name": "Python", "category": "technical"}],
  "jd_requirements_met": [{"requirement": "Python"}],
  "jd_requirements_missing": []
}
```
Hope this helps!
"""
    
    print("\n📝 Test 1: ```json blocks with commentary")
    try:
        validated = validate_llm_response(response1, strict=True)
        assert len(validated.extracted_skills) == 1
        assert validated.extracted_skills[0].name == "Python"
        print("✅ PASS: Extracted JSON from markdown with commentary")
    except Exception as e:
        print(f"❌ FAIL: {e}")
        raise
    
    # Test 2: Plain ``` blocks
    response2 = """
```
{
  "extracted_skills": [{"name": "AWS", "category": "cloud"}],
  "jd_requirements_met": [],
  "jd_requirements_missing": [{"requirement": "Docker"}]
}
```
"""
    
    print("\n📝 Test 2: Plain ``` blocks")
    try:
        validated = validate_llm_response(response2, strict=True)
        assert len(validated.jd_requirements_missing) == 1
        print("✅ PASS: Extracted JSON from plain code blocks")
    except Exception as e:
        print(f"❌ FAIL: {e}")
        raise


def test_trailing_commas():
    """Test automatic trailing comma removal"""
    
    print("\n" + "="*70)
    print("TEST: Trailing Commas Auto-Fix")
    print("="*70)
    
    response = """
{
  "extracted_skills": [
    {"name": "Python", "category": "technical"},
    {"name": "AWS", "category": "cloud"},
  ],
  "jd_requirements_met": [],
  "jd_requirements_missing": [],
}
"""
    
    print("\n📝 Testing JSON with trailing commas")
    try:
        json_str = extract_json_from_response(response)
        # Should have removed trailing commas
        assert json_str.count(",]") == 0, "Trailing comma in array not removed"
        assert json_str.count(",}") == 0, "Trailing comma in object not removed"
        
        validated = validate_llm_response(response, strict=True)
        assert len(validated.extracted_skills) == 2
        print("✅ PASS: Trailing commas auto-fixed")
    except Exception as e:
        print(f"❌ FAIL: {e}")
        raise


def test_missing_required_fields():
    """Test validation catches missing required fields"""
    
    print("\n" + "="*70)
    print("TEST: Missing Required Fields Detection")
    print("="*70)
    
    response = """
{
  "extracted_skills": [{"name": "Python", "category": "technical"}],
  "jd_requirements_met": []
}
"""
    
    print("\n📝 Testing JSON missing 'jd_requirements_missing' field")
    try:
        validated = validate_llm_response(response, strict=True)
        print(f"❌ FAIL: Should have raised ValidationError for missing field")
        assert False, "Should have raised ValidationError"
    except ValidationError as e:
        error_msg = str(e.errors()[0])
        assert "jd_requirements_missing" in error_msg
        print(f"✅ PASS: Caught missing field - {e.errors()[0]['msg']}")
    except Exception as e:
        print(f"❌ FAIL: Wrong exception type: {e}")
        raise


def test_wrong_data_types():
    """Test validation catches wrong data types"""
    
    print("\n" + "="*70)
    print("TEST: Wrong Data Type Detection")
    print("="*70)
    
    # Test 1: String instead of array
    response1 = """
{
  "extracted_skills": "Python, AWS, Docker",
  "jd_requirements_met": [],
  "jd_requirements_missing": []
}
"""
    
    print("\n📝 Test 1: String instead of array for extracted_skills")
    try:
        validated = validate_llm_response(response1, strict=True)
        print(f"❌ FAIL: Should have raised ValidationError for wrong type")
        assert False
    except ValidationError as e:
        assert "extracted_skills" in str(e.errors()[0]['loc'])
        print(f"✅ PASS: Caught wrong type - {e.errors()[0]['msg']}")
    
    # Test 2: Object instead of array
    response2 = """
{
  "extracted_skills": [{"name": "Python", "category": "technical"}],
  "jd_requirements_met": {"requirement": "Python"},
  "jd_requirements_missing": []
}
"""
    
    print("\n📝 Test 2: Object instead of array for jd_requirements_met")
    try:
        validated = validate_llm_response(response2, strict=True)
        print(f"❌ FAIL: Should have raised ValidationError")
        assert False
    except ValidationError as e:
        print(f"✅ PASS: Caught wrong type - {e.errors()[0]['msg']}")


def test_deepseek_think_tags():
    """Test handling of DeepSeek <think> tags"""
    
    print("\n" + "="*70)
    print("TEST: DeepSeek <think> Tags")
    print("="*70)
    
    response = """
<think>
Let me analyze this resume carefully...
- First, I'll extract the skills
- Then match them to JD requirements
</think>
{
  "extracted_skills": [{"name": "Python", "category": "technical"}],
  "jd_requirements_met": [{"requirement": "Python"}],
  "jd_requirements_missing": []
}
"""
    
    print("\n📝 Testing JSON with <think> tags")
    try:
        validated = validate_llm_response(response, strict=True)
        assert len(validated.extracted_skills) == 1
        print("✅ PASS: Successfully extracted JSON after <think> tags")
    except Exception as e:
        print(f"❌ FAIL: {e}")
        raise


def test_invalid_json():
    """Test error handling for truly invalid JSON"""
    
    print("\n" + "="*70)
    print("TEST: Invalid JSON Error Handling")
    print("="*70)
    
    # Test 1: No JSON at all
    response1 = "This is just plain text with no JSON"
    
    print("\n📝 Test 1: No JSON in response")
    try:
        validated = validate_llm_response(response1, strict=True)
        print(f"❌ FAIL: Should have raised JSONExtractionError")
        assert False
    except JSONExtractionError as e:
        assert "No JSON object found" in str(e)
        print(f"✅ PASS: Raised correct error - {e}")
    
    # Test 2: Malformed JSON
    response2 = """
{
  "extracted_skills": [{"name": "Python"  ← Missing closing brace
  "jd_requirements_met": [],
}
"""
    
    print("\n📝 Test 2: Malformed JSON")
    try:
        validated = validate_llm_response(response2, strict=True)
        print(f"❌ FAIL: Should have raised JSONExtractionError")
        assert False
    except (JSONExtractionError, json.JSONDecodeError) as e:
        print(f"✅ PASS: Caught malformed JSON - {type(e).__name__}")


def test_extra_fields_rejection():
    """Test that extra fields (not in schema) are rejected"""
    
    print("\n" + "="*70)
    print("TEST: Extra Fields Rejection")
    print("="*70)
    
    response = """
{
  "extracted_skills": [{"name": "Python", "category": "technical"}],
  "jd_requirements_met": [],
  "jd_requirements_missing": [],
  "hallucinated_field": "This shouldn't be here",
  "random_score": 95
}
"""
    
    print("\n📝 Testing JSON with extra fields")
    try:
        validated = validate_llm_response(response, strict=True)
        print(f"❌ FAIL: Should have raised ValidationError for extra fields")
        assert False
    except ValidationError as e:
        error_msg = str(e)
        assert "extra" in error_msg.lower() or "forbidden" in error_msg.lower()
        print(f"✅ PASS: Rejected extra fields - {e.errors()[0]['msg']}")


def test_valid_complete_response():
    """Test that a valid complete response parses successfully"""
    
    print("\n" + "="*70)
    print("TEST: Valid Complete Response")
    print("="*70)
    
    response = """
{
  "extracted_skills": [
    {"name": "Python", "category": "technical", "evidence": "5 years"},
    {"name": "AWS", "category": "cloud", "evidence": "EC2, S3"}
  ],
  "jd_requirements_met": [
    {"requirement": "Python", "evidence": "mentioned in experience"},
    {"requirement": "AWS", "evidence": "cloud infrastructure"}
  ],
  "jd_requirements_missing": [
    {"requirement": "Docker"}
  ],
  "experience_evidence": {
    "titles": ["Senior Engineer"],
    "companies": ["Tech Corp"],
    "years_mentioned": ["2020-2024"],
    "has_metrics": true,
    "metric_examples": ["Improved performance by 40%"],
    "has_action_verbs": true,
    "action_verb_examples": ["Developed", "Led"]
  },
  "content_quality": {
    "has_email": true,
    "has_phone": true,
    "has_contact_info": true,
    "sections_found": ["experience", "skills"],
    "uses_bullet_points": true
  },
  "skill_gaps": [
    {
      "priority": "high",
      "category": "containerization",
      "matched_skills": ["AWS"],
      "missing_skills": ["Docker", "Kubernetes"]
    }
  ],
  "improvements": [
    {
      "priority": "high",
      "issue": "Missing Docker experience",
      "suggestion": "Add Docker to skills section"
    }
  ],
  "formatting_issues": ["Table detected"],
  "summary": {
    "verdict": "Good fit with some gaps",
    "strengths": "Strong Python and AWS",
    "critical_gaps": "Missing Docker",
    "next_steps": "Learn containerization"
  }
}
"""
    
    print("\n📝 Testing valid complete response")
    try:
        validated = validate_llm_response(response, strict=True)
        
        assert len(validated.extracted_skills) == 2
        assert validated.extracted_skills[0].name == "Python"
        assert validated.experience_evidence.has_metrics == True
        assert validated.content_quality.has_email == True
        assert len(validated.skill_gaps) == 1
        assert validated.skill_gaps[0].priority == "high"
        assert len(validated.improvements) == 1
        
        print("✅ PASS: Valid complete response parsed successfully")
        print(f"   → {len(validated.extracted_skills)} skills")
        print(f"   → {len(validated.jd_requirements_met)} requirements met")
        print(f"   → {len(validated.jd_requirements_missing)} requirements missing")
        print(f"   → {len(validated.skill_gaps)} skill gaps")
        print(f"   → {len(validated.improvements)} improvements")
        
    except Exception as e:
        print(f"❌ FAIL: {e}")
        raise


def test_graceful_fallback():
    """Test that non-strict mode provides graceful fallback"""
    
    print("\n" + "="*70)
    print("TEST: Graceful Fallback (Non-Strict Mode)")
    print("="*70)
    
    # Invalid response
    response = "Complete garbage that's not even JSON!"
    
    print("\n📝 Testing graceful fallback")
    validated = validate_llm_response(response, strict=False)
    
    # Should return minimal valid response
    assert isinstance(validated, ResumeAnalysisResponse)
    assert validated.extracted_skills == []
    assert validated.jd_requirements_met == []
    assert validated.jd_requirements_missing == []
    
    print("✅ PASS: Graceful fallback returned minimal valid response")


if __name__ == "__main__":
    print("\n" + "="*70)
    print("JSON PARSING ROBUSTNESS TEST SUITE")
    print("="*70)
    
    try:
        test_markdown_code_blocks()
        test_trailing_commas()
        test_missing_required_fields()
        test_wrong_data_types()
        test_deepseek_think_tags()
        test_invalid_json()
        test_extra_fields_rejection()
        test_valid_complete_response()
        test_graceful_fallback()
        
        print("\n" + "="*70)
        print("🎉 ALL TESTS PASSED!")
        print("="*70)
        print("\n✅ JSON parsing is now robust:")
        print("   • Handles markdown code blocks")
        print("   • Auto-fixes trailing commas")
        print("   • Catches missing required fields")
        print("   • Catches wrong data types")
        print("   • Handles <think> tags")
        print("   • Rejects extra fields")
        print("   • Provides detailed error messages")
        print("   • Graceful fallback on total failure")
        print("\n" + "="*70 + "\n")
        
    except AssertionError as e:
        print(f"\n❌ TEST FAILED: {e}")
        sys.exit(1)
    except Exception as e:
        print(f"\n❌ ERROR: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
