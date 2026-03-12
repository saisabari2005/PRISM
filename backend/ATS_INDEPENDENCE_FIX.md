# ATS Scorer Independence Fix - Implementation Plan

## Current Problem

The ATS scorer HAS rule-based extraction methods, BUT the router overrides them with LLM results:

```python
# router/analyze.py line 77-91
extracted_skill_names = [
    s.get("name", "") for s in extracted_facts.get("extracted_skills", [])  # LLM!
]

ats_result = calculate_ats_score(
    resume_text=request.resume_text,
    job_description=request.job_description,
    extracted_skills=extracted_skill_names  # ← FORCING LLM SKILLS ON ATS!
)
```

Then in `ats_scorer.py` line 318:
```python
resume_skills = extracted_resume_skills or self._extract_resume_skills(resume_text)
#              ^^^^^^^^^^^^^^^^^^^^^^^^
#              If provided, use it (LLM skills)
#              Only fallback to rule-based if None
```

**THE FIX:** Stop passing LLM skills to ATS scorer!

---

## Implementation

### Step 1: Router Should NOT Pass LLM Skills
```python
# routers/analyze.py
# ❌ OLD (WRONG):
extracted_skill_names = [
    s.get("name", "") for s in extracted_facts.get("extracted_skills", [])
]
ats_result = calculate_ats_score(
    resume_text=request.resume_text,
    job_description=request.job_description,
    extracted_skills=extracted_skill_names  # ← CONTAMINATION!
)

# ✅ NEW (CORRECT):
ats_result = calculate_ats_score(
    resume_text=request.resume_text,
    job_description=request.job_description
    # NO extracted_skills parameter! Let ATS do its own extraction!
)
```

### Step 2: ATS Scorer Should Ignore Optional Parameter
```python
# services/ats_scorer.py
def calculate_score(
    self,
    resume_text: str,
    job_description: str,
    extracted_resume_skills: List[str] = None,  # ← DEPRECATED
    use_llm_extraction: bool = None  # ← DEPRECATED
):
    # ❌ OLD: Trust optional parameter if provided
    # resume_skills = extracted_resume_skills or self._extract_resume_skills(resume_text)
    
    # ✅ NEW: ALWAYS use rule-based extraction
    # Ignore extracted_resume_skills completely
    jd_skills = self._extract_jd_skills(job_description)
    resume_skills = self._extract_resume_skills(resume_text)
```

### Step 3: Remove LLM Extraction Option
```python
# Remove lines 295-314 in ats_scorer.py
# The "use_llm" branch should not exist
# ATS scorer must be 100% rule-based

# ❌ DELETE THIS:
if use_llm:
    try:
        from services.llm_skill_extractor import get_skill_extractor
        extractor = get_skill_extractor()
        jd_skills_raw = extractor.extract_jd_skills(job_description)
        ...
    except Exception as e:
        # fallback to rules
        ...
else:
    # Use rule-based extraction
    ...

# ✅ REPLACE WITH:
# ALWAYS use rule-based extraction (no branching!)
jd_skills = self._extract_jd_skills(job_description)
resume_skills = self._extract_resume_skills(resume_text)
```

---

## Testing After Fix

### Test 1: Verify Rule-Based Extraction
```python
# Should extract "python" regardless of LLM
resume = "I have 5 years of Python experience"
jd = "Required: Python, AWS"

ats_result = calculate_ats_score(resume, jd)
assert "python" in ats_result["matched_mandatory"]
```

### Test 2: Verify LLM Independence
```python
# Should work even if LLM is down/returns garbage
resume = "Skills: Docker, Kubernetes, AWS"
jd = "Required: Docker, Kubernetes"

# Don't call LLM at all
ats_result = calculate_ats_score(resume, jd)
assert ats_result["total_score"] > 0  # Valid score without LLM
```

### Test 3: Verify Determinism
```python
# Same resume+JD should ALWAYS give same score
for i in range(10):
    score = calculate_ats_score(resume, jd)["total_score"]
    assert score == 85  # Always identical
```

---

## Files to Modify

1. ✅ `routers/analyze.py` - Remove LLM skill passing
2. ✅ `services/ats_scorer.py` - Remove LLM extraction option
3. ✅ `services/deterministic_scorer.py` - Next phase

---

## Priority: CRITICAL
This fix is required to restore architectural integrity.
