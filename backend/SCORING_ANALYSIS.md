# Scoring System Analysis

## Current Architecture ✅

### Separation of Concerns
```
LLM → Extract Facts → Python → Compute Scores
```

The system correctly separates:
1. **`ai_analyzer.py`**: LLM extracts structured facts (NO scores)
2. **`deterministic_scorer.py`**: Pure Python computes scores from facts
3. **`ats_scorer.py`**: Deterministic ATS compatibility estimation

---

## Score Computation Review

### Overall Score (0-100)
**File**: `deterministic_scorer.py` lines 99-105

```python
raw_overall = (
    result.content_quality_score +      # 0-25 points
    result.skills_richness_score +      # 0-25 points
    result.experience_quality_score +   # 0-25 points
    result.jd_alignment_score           # 0-25 points
)
result.overall_score = max(0, min(100, round(raw_overall)))
```

**Verdict**: ✅ **CORRECT**
- Sum of 4 components (each 0-25) = 0-100
- No arbitrary division by 10
- Deterministic: same input → same output

---

### Job Match Percentage (0-100)
**File**: `deterministic_scorer.py` lines 355-432

```python
def _score_jd_alignment(facts, job_description):
    reqs_met = facts.get("jd_requirements_met", [])
    reqs_missing = facts.get("jd_requirements_missing", [])
    
    total_reqs = len(reqs_met) + len(reqs_missing)
    
    if total_reqs > 0:
        # DETERMINISTIC: matched / total * 100
        match_pct = round((len(reqs_met) / total_reqs) * 100)
    else:
        # Fallback: skill-based calculation
        ...
    
    return {
        "score": total_score,  # 0-25 for overall
        "match_percentage": match_pct  # 0-100 for job match
    }
```

**Verdict**: ✅ **CORRECT**
- Pure ratio calculation
- No arbitrary scaling
- Deterministic with clear fallback logic

---

### ATS Score (0-100)
**File**: `ats_scorer.py` lines 70-100

```python
def total_score(self):
    # Sum raw component scores
    raw_score = (
        self.core_skill_match +          # 0-40 points
        self.skill_context_quality +     # 0-20 points
        self.experience_alignment +      # 0-15 points
        self.ats_readability +           # 0-15 points
        self.keyword_density             # 0-10 points
    )
    
    # Apply parser confidence MULTIPLIER
    parsed_score = raw_score * self.parser_confidence
    
    # Apply seniority ceiling
    capped_score = min(parsed_score, self.seniority_ceiling)
    
    # Hard reject = max 35 points
    if self.hard_reject:
        capped_score = min(capped_score, 35)
    
    return min(100, max(0, capped_score))
```

**Verdict**: ✅ **CORRECT**
- Components sum to 100 points
- Penalties applied via multipliers (parser_confidence)
- Ceilings applied for seniority mismatches
- Deterministic with clear business logic

---

## Issues Found

### ❌ NO BROKEN NORMALIZATION FOUND

The code does **NOT** contain the broken logic you described:
```python
# THIS BROKEN CODE IS NOT IN THE CODEBASE:
if raw_overall > 100:
    overall_score = round(raw_overall / 10)
```

---

## Potential Improvements

### 1. Component Score Transparency
**Current**: Component scores are stored but not always returned to frontend

**Recommendation**: Expose full breakdown in API response
```python
{
    "overall_score": 78,
    "breakdown": {
        "content_quality": 20,
        "skills_richness": 18,
        "experience_quality": 22,
        "jd_alignment": 18
    }
}
```

### 2. Score Validation
**Add runtime assertions**:
```python
# In deterministic_scorer.py
assert 0 <= result.content_quality_score <= 25
assert 0 <= result.skills_richness_score <= 25
assert 0 <= result.experience_quality_score <= 25
assert 0 <= result.jd_alignment_score <= 25
assert 0 <= result.overall_score <= 100
```

### 3. LLM Fact Validation
**Current**: If LLM returns garbage, fallback returns zeros

**Recommendation**: Validate extracted facts structure
```python
def _validate_extracted_facts(facts):
    required_keys = [
        "extracted_skills",
        "jd_requirements_met",
        "jd_requirements_missing",
        "experience_evidence",
        "content_quality"
    ]
    
    for key in required_keys:
        if key not in facts:
            raise ValueError(f"LLM failed to extract: {key}")
```

---

## Testing Recommendations

### Unit Tests for Determinism
```python
def test_score_determinism():
    """Same input should always produce same output"""
    facts1 = extract_facts(resume, jd)
    facts2 = extract_facts(resume, jd)  # Same inputs
    
    score1 = compute_scores(facts1)
    score2 = compute_scores(facts2)
    
    assert score1.overall_score == score2.overall_score
    assert score1.job_match_percentage == score2.job_match_percentage
```

### Boundary Tests
```python
def test_score_boundaries():
    """Scores should never exceed bounds"""
    # Perfect resume
    perfect_facts = create_perfect_facts()
    result = compute_scores(perfect_facts)
    
    assert 0 <= result.overall_score <= 100
    assert 0 <= result.job_match_percentage <= 100
    
    # Terrible resume
    bad_facts = create_terrible_facts()
    result = compute_scores(bad_facts)
    
    assert 0 <= result.overall_score <= 100
    assert 0 <= result.job_match_percentage <= 100
```

---

## Conclusion

✅ **The scoring system is already correctly implemented**

The architecture properly separates:
- **LLM**: Fact extraction only
- **Python**: Deterministic score computation
- **No arbitrary normalization** found

If you're seeing scores like "901 → 90", this might be:
1. **Frontend display issue** (check `app.js`)
2. **Cached results** from old code
3. **Different codebase** or branch

**Next Steps**:
1. Clear cache: Delete `backend/data/cache/*.json`
2. Restart backend server
3. Test with fresh resume
4. Check frontend rendering logic
