"""
Deterministic Scorer — Pure Python Score Computation
=====================================================

ARCHITECTURE PRINCIPLE:
    LLM → Extracts structured FACTS (skills, evidence, gaps)
    THIS MODULE → Computes ALL scores deterministically from those facts
    
    The LLM NEVER computes scores. Scores are math, not language.

This module takes the structured output from ai_analyzer.py (fact extraction)
and computes:
    - overall_score (0-1000): Composite resume quality
    - job_match_percentage (0-100): JD requirement coverage
    
ATS compatibility is computed separately by ats_scorer.py.

All formulas are transparent, auditable, and reproducible.
Same input → Same output. Always.
"""

from dataclasses import dataclass, field
from typing import Dict, Any, List, Optional


@dataclass
class ScoreResult:
    """All deterministically computed scores with full breakdown"""
    overall_score: int = 0  # 0-1000 scale
    job_match_percentage: int = 0  # 0-100 scale
    
    # Component breakdowns for transparency (each 0-250 points)
    content_quality_score: float = 0.0     # 0-250 points
    skills_richness_score: float = 0.0     # 0-250 points
    experience_quality_score: float = 0.0  # 0-250 points
    jd_alignment_score: float = 0.0        # 0-250 points
    
    # Audit trail
    scoring_method: str = "deterministic_v2_1000scale"
    component_details: Dict[str, Any] = field(default_factory=dict)


def compute_scores(
    extracted_facts: Dict[str, Any],
    resume_text: str = "",
    job_description: Optional[str] = None
) -> ScoreResult:
    """
    Compute scores with V2 Calibration:
    - Normalizes for resume length
    - Calibrated scaling for skills (logarithmic)
    - Removes artificial base boosts
    - Handles JD-neutral cases (scaling to 100% based on available info)
    """
    result = ScoreResult()
    
    # Track which components are active for final scaling
    active_components = ["content", "skills", "experience"]
    
    # 1. Content Quality (0-250)
    content_quality = _score_content_quality(extracted_facts, resume_text)
    result.content_quality_score = content_quality["score"]
    result.component_details["content_quality"] = content_quality
    
    # 2. Skills Richness (0-250)  
    skills_richness = _score_skills_richness(extracted_facts, resume_text)
    result.skills_richness_score = skills_richness["score"]
    result.component_details["skills_richness"] = skills_richness
    
    # 3. Experience Quality (0-250)
    experience_quality = _score_experience_quality(extracted_facts, resume_text)
    result.experience_quality_score = experience_quality["score"]
    result.component_details["experience_quality"] = experience_quality
    
    # 4. JD Alignment (0-250)
    if job_description:
        active_components.append("jd")
        jd_alignment = _score_jd_alignment(extracted_facts, job_description)
        result.jd_alignment_score = jd_alignment["score"]
        result.job_match_percentage = jd_alignment["match_percentage"]
        result.component_details["jd_alignment"] = jd_alignment
    else:
        # JD-Neutral: Score is computed out of 750, then scaled to 1000
        result.jd_alignment_score = 0.0
        result.job_match_percentage = 0 # Explicitly 0 if no JD
        result.component_details["jd_alignment"] = {
            "score": 0.0,
            "match_percentage": 0,
            "note": "Not applicable — no JD provided"
        }

    # ======================================================================
    # FINAL CALIBRATION & SCALING
    # ======================================================================
    
    raw_sum = (
        result.content_quality_score +
        result.skills_richness_score +
        result.experience_quality_score +
        result.jd_alignment_score
    )
    
    if "jd" not in active_components:
        # Scale 750 points to 1000
        final_score = (raw_sum / 750.0) * 1000.0
    else:
        final_score = raw_sum
        
    result.overall_score = max(0, min(1000, round(final_score)))
    
    return result


def _score_content_quality(facts: Dict[str, Any], resume_text: str) -> Dict:
    """
    Score resume content quality (0-250 points).
    REMOVED baseline boosts; switched to reward-based scoring.
    """
    score = 0.0
    details = {}
    
    content = facts.get("content_quality", {})
    
    # --- Contact Info (0-50 points) ---
    contact_score = 0.0
    has_email = content.get("has_email", False)
    has_phone = content.get("has_phone", False)
    has_linkedin = content.get("has_linkedin", False)
    
    if has_email: contact_score += 20.0
    if has_phone: contact_score += 15.0
    if has_linkedin: contact_score += 15.0
    
    details["contact_info"] = contact_score
    score += contact_score
    
    # --- Section Structure (0-80 points) ---
    section_score = 0.0
    sections = [s.lower() for s in content.get("sections_found", [])]
    
    core = {"experience", "education", "skills"}
    found_core = sum(1 for s in sections if any(c in s for c in core))
    section_score += found_core * 20.0
    
    bonus = {"projects", "certifications", "awards", "summary"}
    found_bonus = sum(1 for s in sections if any(b in s for b in bonus))
    section_score += min(20.0, found_bonus * 10.0)
    
    details["section_structure"] = section_score
    score += section_score
    
    # --- Formatting Quality (0-70 points) ---
    # REFACTORED: Reward from 0 instead of starting at 50
    format_reward = 0.0
    if content.get("uses_bullet_points", False): format_reward += 30.0
    if len(sections) >= 4: format_reward += 20.0
    if not facts.get("formatting_issues"): format_reward += 20.0
    
    # Deductions for specific issues
    for issue in facts.get("formatting_issues", [])[:3]:
        format_reward -= 10.0
        
    format_score = max(0.0, min(70.0, format_reward))
    details["formatting_quality"] = format_score
    score += format_score
    
    # --- Achievement Specificity (0-50 points) ---
    # REFACTORED: Remove base 20 points mid-tier boost
    achievement_reward = 0.0
    specific = content.get("specific_achievements", [])
    vague = content.get("vague_claims", [])
    
    achievement_reward += min(50.0, len(specific) * 10.0)
    achievement_reward -= min(20.0, len(vague) * 5.0)
    
    achievement_score = max(0.0, min(50.0, achievement_reward))
    details["achievement_specificity"] = achievement_score
    score += achievement_score
    
    return {"score": min(250.0, score), "details": details}


def _score_skills_richness(facts: Dict[str, Any], resume_text: str) -> Dict:
    """
    Score skill extraction richness (0-250 points).
    REFACTORED: Logarithmic scaling for count; Mandatory depth for diversity.
    """
    import math
    score = 0.0
    details = {}
    
    skills = facts.get("extracted_skills", [])
    num_skills = len(skills)
    
    # --- Skill Count (0-100 points) ---
    # REFACTORED: Logarithmic growth. Max at ~25 skills, not 13.
    # Formula: 100 * log2(1 + count/5) / log2(6) -> approx 100 at count=25
    if num_skills > 0:
        count_score = min(100.0, 100 * (math.log2(1 + num_skills/4) / math.log2(7)))
    else:
        count_score = 0.0
        
    details["skill_count"] = {"count": num_skills, "score": round(count_score, 1)}
    score += count_score
    
    # --- Category Diversity (0-80 points) ---
    # REFACTORED: Diversity * Depth. Each category must have at least 2 skills for full weight.
    category_map = {}
    for s in skills:
        cat = s.get("category", "other") if isinstance(s, dict) else "other"
        category_map[cat] = category_map.get(cat, 0) + 1
        
    diversity_weight = 0.0
    for cat, count in category_map.items():
        if count >= 3: diversity_weight += 20.0
        elif count >= 1: diversity_weight += 10.0
        
    diversity_score = min(80.0, diversity_weight)
    details["category_diversity"] = {"counts": category_map, "score": diversity_score}
    score += diversity_score
    
    # --- Evidence Backing (0-70 points) ---
    # REFACTORED: Penalize verbosity without evidence ratio normalization
    evidence_count = 0
    for s in skills:
        if isinstance(s, dict) and s.get("evidence"):
            evidence_count += 1
            
    word_count = len(resume_text.split())
    # Normalizing: High skill count in a very short resume is suspicious
    if num_skills > 0:
        raw_ratio = evidence_count / num_skills
        # Length penalty: if more than 1 skill per 10 words, penalize
        length_penalty = 1.0
        if word_count > 0 and (num_skills / word_count) > 0.15:
            length_penalty = 0.7 
        
        evidence_score = (raw_ratio * 70.0) * length_penalty
    else:
        evidence_score = 0.0
        
    details["evidence_backing"] = {"ratio": round(evidence_count/max(1,num_skills), 2), "score": round(evidence_score, 1)}
    score += evidence_score
    
    return {"score": min(250.0, score), "details": details}


def _score_experience_quality(facts: Dict[str, Any], resume_text: str) -> Dict:
    """
    Score experience quality (0-250 points).
    REFACTORED: Normalized for experience level (Junior vs Senior).
    """
    score = 0.0
    details = {}
    
    exp = facts.get("experience_evidence", {})
    years_val = exp.get("years_mentioned", [])
    seniority = len(years_val) # Proxy for career length
    
    # --- Metrics (0-80 points) ---
    metrics = exp.get("metric_examples", [])
    # Reward relative to verbosity
    word_count = len(resume_text.split())
    density = len(metrics) / (word_count / 100) if word_count > 0 else 0
    
    metrics_score = min(80.0, len(metrics) * 15.0 + (density * 5))
    details["metrics"] = {"count": len(metrics), "score": metrics_score}
    score += metrics_score
    
    # --- Action Verbs (0-70 points) ---
    verbs = exp.get("action_verb_examples", [])
    verb_score = min(70.0, len(verbs) * 6.0)
    details["action_verbs"] = {"count": len(verbs), "score": verb_score}
    score += verb_score
    
    # --- Work History Depth (0-100 points) ---
    # REFACTORED: Normalizing for Seniority. 
    # A junior with 2 years and 1 title should not be penalized 
    # compared to a senior with 10 years and 5 titles.
    titles = len(exp.get("titles", []))
    companies = len(exp.get("companies", []))
    
    if seniority <= 2: # Junior
        depth_score = (titles * 40.0) + (companies * 40.0)
    elif seniority <= 6: # Mid
        depth_score = (titles * 25.0) + (companies * 25.0)
    else: # Senior
        depth_score = (titles * 15.0) + (companies * 15.0)
        
    depth_score = min(100.0, depth_score)
    details["work_history"] = {"titles": titles, "companies": companies, "score": depth_score}
    score += depth_score
    
    return {"score": min(250.0, score), "details": details}


def _score_jd_alignment(facts: Dict[str, Any], job_description: Optional[str]) -> Dict:
    """
    Score JD alignment (0-250 points).
    REFACTORED: Separated match ratio (breadth) from gap severity (depth).
    """
    if not job_description:
        return {"score": 0.0, "match_percentage": 0, "details": {}}
    
    details = {}
    reqs_met = facts.get("jd_requirements_met", [])
    reqs_missing = facts.get("jd_requirements_missing", [])
    total_reqs = len(reqs_met) + len(reqs_missing)
    # --- NEW: Skill Match Ratio (from extracted_skills) ---
    extracted_skills = facts.get("extracted_skills", [])
    total_extracted = len(extracted_skills)
    matched_extracted = sum(1 for s in extracted_skills if isinstance(s, dict) and s.get("matched", False))
    
    skill_match_ratio = (matched_extracted / total_extracted) if total_extracted > 0 else 0.0
    
    # --- Match Breadth (0-150 points) ---
    # BLENDED APPROACH: 
    # 1. Use JD Requirements (High level)
    # 2. Use Extracted Skill Matches (Low level)
    
    if total_reqs > 0:
        req_match_pct = (len(reqs_met) / total_reqs * 100)
        # Blend: 60% requirements, 40% granular skills
        match_pct = (req_match_pct * 0.6) + (skill_match_ratio * 40.0)
    elif total_extracted > 0:
        # Fallback to granular skills only if high-level reqs are missing
        match_pct = skill_match_ratio * 100.0
    else:
        # Absolute fallback if LLM returned nothing
        match_pct = 20.0
    
    req_score = (match_pct / 100) * 150.0
    
    # --- Critical Gap Penalty (0-100 points) ---
    # REFACTORED: This is the 'Penalty' component, starting from 100.
    skill_gaps = facts.get("skill_gaps", [])
    high_gaps = sum(1 for g in skill_gaps if isinstance(g, dict) and g.get("priority") == "high")
    med_gaps = sum(1 for g in skill_gaps if isinstance(g, dict) and g.get("priority") == "medium")
    
    # Gaps represent 'Missing non-negotiables'
    gap_penalty = (high_gaps * 25.0) + (med_gaps * 10.0)
    gap_score = max(0.0, 100.0 - gap_penalty)
    
    details["match_percentage"] = round(match_pct)
    details["skill_match_ratio"] = round(skill_match_ratio, 2)
    details["req_match_count"] = f"{len(reqs_met)}/{total_reqs}"
    details["breadth_score"] = round(req_score, 1)
    details["gap_score"] = round(gap_score, 1)
    
    return {
        "score": min(250.0, req_score + gap_score),
        "match_percentage": round(match_pct),
        "details": details
    }


# ==========================================================================
# Singleton accessor
# ==========================================================================

_scorer = None

def get_deterministic_scorer():
    """Get singleton scorer instance (stateless, so just returns module functions)"""
    return compute_scores
