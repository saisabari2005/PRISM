"""
Analyze Router
Handles resume analysis and course recommendations
"""
from fastapi import APIRouter, HTTPException
from typing import List, Optional

from models.schemas import (
    AnalyzeRequest, AnalysisResult, Course, LearningPath,
    ScoreSummary, Skill, SkillGap, ExperienceGap, Improvement,
    Priority, SkillCategory, DetailedSummary
)
from services.ai_analyzer import get_ai_analyzer
from services.recommender import get_course_recommender
from services.process_logger import get_process_logger

router = APIRouter(prefix="/api", tags=["analyze"])


@router.post("/analyze", response_model=AnalysisResult)
async def analyze_resume(request: AnalyzeRequest):
    """
    Perform comprehensive resume analysis
    """
    print(f"DEBUG: /analyze endpoint hit. Resume length: {len(request.resume_text)}")
    
    # Initialize process logger
    logger = get_process_logger()
    try:
        logger.start_session()
        print("DEBUG: session started")
    except Exception as e:
        print(f"DEBUG: Failed to start session: {e}")
    logger.set_metadata("has_job_description", bool(request.job_description))
    logger.set_metadata("resume_length", len(request.resume_text))
    
    try:
        # Log analysis start
        logger.log_ai_analysis_start(
            has_jd=bool(request.job_description),
            resume_length=len(request.resume_text)
        )
        
        # ============================================================
        # STEP 0: STRUCTURAL PARSE (single source of truth)
        # ============================================================
        # Parser runs ONCE → sections, contact info, experience, skills
        # NER enriches parser output → EntityResolver merges them
        # Downstream consumers (ATS scorer) consume this, no re-parsing
        from services.parser import ResumeParser
        from services.entity_resolver import EntityResolver
        
        parsed_resume = ResumeParser.parse_with_ner(
            raw_text=request.resume_text
        )
        
        # Pre-parsed sections for ATS scorer (eliminates duplicate parsing)
        pre_parsed_sections = EntityResolver.get_sections_dict(parsed_resume)
        
        logger.set_metadata("parser_sections_found", parsed_resume.sections_found)
        logger.set_metadata("parser_skills_count", len(parsed_resume.skills))
        
        # ============================================================
        # STEP 1: LLM extracts FACTS (no scores)
        # ============================================================
        ai_analyzer = get_ai_analyzer()
        
        # LLM returns structured facts: skills, evidence, gaps, issues
        # These are used for RECOMMENDATIONS and CONTEXT ONLY
        # NOT for scoring (scoring is 100% rule-based)
        extracted_facts = await ai_analyzer.analyze_resume(
            resume_text=request.resume_text,
            job_description=request.job_description
        )
        
        # ============================================================
        # STEP 2: DETERMINISTIC Python scoring from extracted facts
        # ============================================================
        from services.deterministic_scorer import compute_scores
        
        score_result = compute_scores(
            extracted_facts=extracted_facts,
            resume_text=request.resume_text,
            job_description=request.job_description
        )
        
        # These scores are PURE MATH — same input = same output, always
        # NOTE: compute_scores returns overall on 0-1000 scale
        overall = max(0, min(1000, round(score_result.overall_score)))
        job_match = max(0, min(100, score_result.job_match_percentage))
        
        # ============================================================
        # STEP 3: ATS compatibility estimate (100% RULE-BASED)
        # ============================================================
        from services.ats_scorer import calculate_ats_score
        
        # ✅ CRITICAL: Do NOT pass LLM-extracted skills!
        # ATS scorer MUST use its own rule-based extraction
        # This ensures determinism and prevents LLM contamination
        
        # Log skill extraction (for debugging only, not used in scoring)
        logger.log_resume_skill_extraction(
            skills=extracted_facts.get("extracted_skills", []),
            by_section={}
        )
        
        if request.job_description:
            # ✅ ATS scorer does its OWN rule-based skill extraction
            # ✅ But uses pre-parsed SECTIONS from parser (no re-parsing)
            ats_result = calculate_ats_score(
                resume_text=request.resume_text,
                job_description=request.job_description,
                pre_parsed_sections=pre_parsed_sections
            )
            ats = ats_result["total_score"]
            ats_interpretation = ats_result["interpretation"]
            ats_breakdown = ats_result["breakdown"]
            ats_penalties = ats_result["penalties"]
            ats_bonuses = ats_result["bonuses"]
            missing_mandatory = ats_result["missing_mandatory"]
            pass_probability = ats_result.get("pass_probability", {})
            
            # Log ATS scoring
            logger.log_skill_matching(
                matched_mandatory=ats_result.get("matched_mandatory", []),
                missing_mandatory=missing_mandatory,
                matched_optional=ats_result.get("matched_optional", [])
            )
            logger.log_ats_final_score(
                total_score=ats,
                interpretation=ats_interpretation,
                breakdown=ats_breakdown
            )
            if ats_penalties:
                logger.log_ats_penalties(ats_penalties, len(ats_penalties))
            if ats_bonuses:
                logger.log_ats_bonuses(ats_bonuses, len(ats_bonuses))
        else:
            # No JD — ATS estimate from resume structure only
            ats = score_result.component_details.get("content_quality", {}).get("details", {}).get("formatting_quality", 5.0)
            ats = max(0, min(100, round(ats * 14.3)))  # Scale 0-7 → 0-100
            ats_interpretation = "ATS estimate without Job Description — provide a JD for accurate assessment."
            ats_breakdown = None
            ats_penalties = []
            ats_bonuses = []
            missing_mandatory = []
            pass_probability = {}
        
        # ============================================================
        # STEP 4: Build interpretation (from deterministic results)
        # ============================================================
        interpretation_parts = []
        
        # Score source transparency
        interpretation_parts.append(
            f"📊 All scores computed deterministically from extracted facts. "
            f"Overall: {overall}/1000 | Match: {job_match}% | ATS: {ats}/100"
        )
        
        if ats_interpretation:
            interpretation_parts.append(f"\n🤖 ATS Estimate: {ats_interpretation}")
        
        if pass_probability:
            prob_est = pass_probability.get("estimate_percent", "?")
            prob_low = pass_probability.get("range_low", "?")
            prob_high = pass_probability.get("range_high", "?")
            risk = pass_probability.get("risk_level", "unknown")
            interpretation_parts.append(
                f"\n🎯 Pass Probability: ~{prob_est}% (range: {prob_low}–{prob_high}%) | Risk: {risk}"
            )
        
        if ats_breakdown:
            interpretation_parts.append(
                f"\n📋 Component Analysis:\n"
                f"  • Core Skill Match: {ats_breakdown['core_skill_match']}/40\n"
                f"  • Skill Context: {ats_breakdown['skill_context_quality']}/20\n"
                f"  • Experience Alignment: {ats_breakdown['experience_alignment']}/15\n"
                f"  • ATS Readability: {ats_breakdown['ats_readability']}/15\n"
                f"  • Keyword Density: {ats_breakdown['keyword_density']}/10"
            )
        
        if ats_penalties:
            interpretation_parts.append(f"\n⚠️ Risk Factors: {'; '.join(ats_penalties[:3])}")
        
        if missing_mandatory:
            interpretation_parts.append(
                f"\n❌ Missing Required Skills: {', '.join(missing_mandatory[:5])}"
            )
        
        if ats_bonuses:
            interpretation_parts.append(f"\n✅ Strengths: {'; '.join(ats_bonuses[:3])}")
        
        interpretation_parts.append(
            "\n\n⚠️ Note: ATS behavior varies by vendor. "
            "This is an estimate, not a guarantee."
        )
        
        interpretation = '\n'.join(interpretation_parts)
        
        scores = ScoreSummary(
            overall_score=overall,
            job_match_percentage=job_match,
            ats_score=ats,
            score_interpretation=interpretation,
            pass_probability=pass_probability
        )
        
        # Use extracted_facts instead of 'analysis' for the rest
        analysis = extracted_facts
        
        # Convert extracted skills with lenient mapping
        extracted_skills = []
        category_map = {
            "tech": SkillCategory.TECHNICAL,
            "technical": SkillCategory.TECHNICAL,
            "soft": SkillCategory.SOFT,
            "tools": SkillCategory.TOOLS,
            "languages": SkillCategory.LANGUAGES,
            "other": SkillCategory.TECHNICAL # Fallback
        }
        
        for skill_data in analysis.get("extracted_skills", []):
            try:
                name = skill_data.get("name")
                if not name: continue
                
                raw_cat = str(skill_data.get("category", "technical")).lower()
                cat = category_map.get(raw_cat, SkillCategory.TECHNICAL)
                
                skill = Skill(
                    name=name,
                    category=cat,
                    matched=skill_data.get("matched", False),
                    priority=Priority.MEDIUM
                )
                extracted_skills.append(skill)
            except Exception as e:
                print(f"DEBUG: Failed to convert skill: {e}")
                continue
        
        # Convert skill gaps
        skill_gaps = []
        for gap_data in analysis.get("skill_gaps", []):
            try:
                gap = SkillGap(
                    category=gap_data["category"],
                    matched_skills=gap_data.get("matched_skills", []),
                    missing_skills=gap_data.get("missing_skills", []),
                    priority=Priority(gap_data.get("priority", "medium"))
                )
                skill_gaps.append(gap)
            except:
                continue
        
        # Convert experience gap
        experience_gap = None
        if analysis.get("experience_gap"):
            exp_data = analysis["experience_gap"]
            try:
                experience_gap = ExperienceGap(
                    required=exp_data.get("required", "Not specified"),
                    current=exp_data.get("current", "Not specified"),
                    gap_description=exp_data.get("gap_description", ""),
                    recommendation=exp_data.get("recommendation", "")
                )
            except:
                pass
        
        # Convert improvements
        improvements = []
        for imp_data in analysis.get("improvements", []):
            try:
                improvement = Improvement(
                    priority=Priority(imp_data.get("priority", "medium")),
                    issue=imp_data["issue"],
                    suggestion=imp_data["suggestion"]
                )
                improvements.append(improvement)
            except:
                continue
        
        # Get course recommendations for missing skills
        all_missing_skills = []
        skill_priorities = {}
        
        # Get missing skills from skill gaps
        for gap in skill_gaps:
            for skill in gap.missing_skills:
                all_missing_skills.append(skill)
                skill_priorities[skill] = gap.priority
        
        # Fallback: If no skill gaps, try to extract skills from improvements
        if not all_missing_skills:
            # Look for skill mentions in improvement suggestions
            common_skills = [
                "Python", "JavaScript", "React", "Node.js", "TypeScript", "Java", "C++",
                "SQL", "MongoDB", "Docker", "Kubernetes", "AWS", "Azure", "GCP",
                "Git", "CI/CD", "Machine Learning", "Data Science", "TensorFlow",
                "Communication", "Leadership", "Teamwork", "Problem Solving"
            ]
            
            # Check if any skills are mentioned in improvement issues
            for imp in improvements:
                issue_lower = imp.issue.lower() + " " + imp.suggestion.lower()
                for skill in common_skills:
                    if skill.lower() in issue_lower and skill not in all_missing_skills:
                        all_missing_skills.append(skill)
                        skill_priorities[skill] = imp.priority
            
            # Also add some recommended skills based on low ATS score
            if scores.ats_score < 60 and not all_missing_skills:
                all_missing_skills = ["Python", "React", "AWS", "Docker"]
        
        recommender = get_course_recommender()
        course_recommendations = recommender.get_recommendations(
            missing_skills=all_missing_skills,
            priorities=skill_priorities,
            job_description=request.job_description
        )
        
        # Final fallback: If still no courses, recommend popular skills
        if not course_recommendations:
            default_skills = ["Python", "JavaScript", "React", "AWS", "Docker", "SQL"]
            course_recommendations = recommender.get_recommendations(
                missing_skills=default_skills[:4],
                priorities={},
                job_description=request.job_description
            )
        
        # Generate learning path tailored to the target role
        learning_path = recommender.generate_learning_path(
            course_recommendations,
            job_description=request.job_description
        )
        
        # Handle summary - can be dict (detailed) or string (simple)
        raw_summary = analysis.get("summary", "Analysis complete.")
        detailed_summary = None
        summary_text = None
        
        if isinstance(raw_summary, dict):
            try:
                detailed_summary = DetailedSummary(**raw_summary)
            except:
                # If parsing fails, convert to text
                summary_text = " | ".join([f"{k}: {v}" for k, v in raw_summary.items()])
        else:
            summary_text = str(raw_summary)
        
        # Log successful completion
        logger.log_ai_analysis_complete(
            overall_score=overall,
            job_match=job_match,
            ats_score=ats
        )
        logger.end_session(success=True, summary={
            "overall_score": overall,
            "job_match": job_match,
            "ats_score": ats,
            "skills_extracted": len(extracted_skills),
            "improvements_count": len(improvements)
        })
        
        return AnalysisResult(
            scores=scores,
            extracted_skills=extracted_skills,
            skill_gaps=skill_gaps,
            experience_gap=experience_gap,
            improvements=improvements,
            course_recommendations=course_recommendations,
            learning_path=learning_path,
            summary=detailed_summary,
            summary_text=summary_text
        )
    
    except ValueError as e:
        logger.log_error("VALIDATION_ERROR", str(e))
        logger.end_session(success=False)
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.log_error("ANALYSIS_ERROR", str(e))
        logger.end_session(success=False)
        raise HTTPException(status_code=500, detail=f"Analysis failed: {str(e)}")


@router.get("/courses/{skill}", response_model=List[Course])
async def get_courses_for_skill(skill: str):
    """
    Get course recommendations for a specific skill
    """
    recommender = get_course_recommender()
    courses = recommender.get_recommendations([skill])
    
    if not courses:
        raise HTTPException(
            status_code=404,
            detail=f"No courses found for skill: {skill}"
        )
    
    return courses


@router.post("/courses/learning-path", response_model=List[LearningPath])
async def generate_learning_path(skills: List[str], max_weeks: int = 8):
    """
    Generate a learning path for multiple skills
    """
    recommender = get_course_recommender()
    courses = recommender.get_recommendations(skills)
    learning_path = recommender.generate_learning_path(courses, max_weeks)
    
    return learning_path


@router.post("/optimize")
async def optimize_resume(request: AnalyzeRequest):
    """
    Rewrite resume for maximum ATS optimization.
    
    Follows strict enterprise-grade ATS rules:
    - 100% ATS-parsable output (single-column, plain text)
    - No fabrication of experience/skills/certifications
    - Keyword-dense with exact JD spelling
    - Prioritizes recent and relevant experience
    - Aligns job titles with JD where valid
    
    POST-VALIDATION:
    - Detects hallucinated companies, certifications, metrics
    - Detects seniority inflation
    - Returns warnings for user review
    
    Returns: Optimized resume text + validation warnings
    """
    if not request.job_description:
        raise HTTPException(
            status_code=400,
            detail="Job description is required for resume optimization"
        )
    
    try:
        ai_analyzer = get_ai_analyzer()
        
        result = await ai_analyzer.optimize_resume(
            resume_text=request.resume_text,
            job_description=request.job_description
        )
        
        response = {
            "success": True,
            "optimized_resume": result["optimized_resume"],
            "validation_passed": result.get("validation_passed", False),
            "message": "Resume optimized for ATS. Review before submitting."
        }
        
        # Include warnings if any fabrication detected
        warnings = result.get("warnings", [])
        if warnings:
            response["warnings"] = warnings
            response["message"] = (
                "⚠️ Resume optimized but POST-VALIDATION detected possible fabrications. "
                "Review warnings carefully before submitting."
            )
        
        return response
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Optimization failed: {str(e)}")


@router.post("/ats-score")
async def calculate_detailed_ats_score(request: AnalyzeRequest):
    """
    Calculate ATS compatibility estimate with probability bands.
    
    This is NOT a deterministic score. ATS behavior varies by vendor
    (Workday, Greenhouse, Taleo, Lever). This system produces an
    ESTIMATED probability of passing with confidence bands.
    
    Score Components (100 points total):
    - Core Skill Match: 40 points
    - Skill Context Quality: 20 points
    - Experience Alignment: 15 points
    - ATS Readability & Structure: 15 points
    - Keyword Density Control: 10 points
    
    Returns: ATS compatibility estimate with probability bands and breakdown
    """
    if not request.job_description:
        raise HTTPException(
            status_code=400,
            detail="Job description is required for JD-aware ATS estimation"
        )
    
    try:
        from services.ats_scorer import calculate_ats_score
        from services.parser import ResumeParser
        from services.entity_resolver import EntityResolver
        
        # Parse once, use pre-parsed sections for ATS scorer
        parsed_resume = ResumeParser.parse_with_ner(
            raw_text=request.resume_text
        )
        pre_parsed_sections = EntityResolver.get_sections_dict(parsed_resume)
        
        result = calculate_ats_score(
            resume_text=request.resume_text,
            job_description=request.job_description,
            pre_parsed_sections=pre_parsed_sections
        )
        
        return {
            "success": True,
            "ats_compatibility_estimate": result.get("ats_compatibility_estimate", result["total_score"]),
            "pass_probability": result.get("pass_probability", {}),
            "interpretation": result["interpretation"],
            "component_analysis": {
                "core_skill_match": {
                    "score": result["breakdown"]["core_skill_match"],
                    "max": 40,
                    "description": "Required skill coverage from JD"
                },
                "skill_context_quality": {
                    "score": result["breakdown"]["skill_context_quality"],
                    "max": 20,
                    "description": "How and where skills are used in resume"
                },
                "experience_alignment": {
                    "score": result["breakdown"]["experience_alignment"],
                    "max": 15,
                    "description": "Relevance & years vs JD requirements"
                },
                "ats_readability": {
                    "score": result["breakdown"]["ats_readability"],
                    "max": 15,
                    "description": "Parser-friendly formatting"
                },
                "keyword_density": {
                    "score": result["breakdown"]["keyword_density"],
                    "max": 10,
                    "description": "Anti-spam & natural keyword usage"
                }
            },
            "parser_analysis": result.get("parser_analysis", {}),
            "seniority_analysis": result.get("seniority_analysis", {}),
            "skills_analysis": {
                "matched_mandatory": result["matched_mandatory"],
                "missing_mandatory": result["missing_mandatory"],
                "matched_optional": result["matched_optional"]
            },
            "penalties": result["penalties"],
            "bonuses": result["bonuses"],
            "probability_guide": {
                "85-100": "~90% pass chance (80-98% range) — Strong candidate",
                "70-84": "~70% pass chance (55-85% range) — Likely pass",
                "55-69": "~45% pass chance (30-60% range) — Uncertain, optimize",
                "40-54": "~25% pass chance (15-40% range) — Unlikely, needs work",
                "<40": "~10% pass chance (2-20% range) — Major gaps detected"
            },
            "disclaimer": "ATS behavior varies significantly by vendor and employer configuration. These are estimates, not guarantees."
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"ATS estimation failed: {str(e)}")


@router.post("/parse")
async def parse_resume_structured(request: AnalyzeRequest):
    """
    Parse resume and extract structured data
    
    Returns:
    - name: Candidate name
    - email, phone, linkedin, github: Contact info
    - skills: List of extracted skills
    - experience: Work history with company, role, dates
    - education: Degrees and institutions
    - total_experience_years: Calculated experience
    - sections_found: Detected resume sections
    """
    try:
        from services.parser import ResumeParser, ParseError
        
        # ✅ ARCHITECTURAL FIX: Use text-based parser (no temp file needed)
        # parse_with_ner() runs parser + NER + EntityResolver in one call
        parsed = ResumeParser.parse_with_ner(
            raw_text=request.resume_text
        )
        
        # Convert to dict for JSON response
        return {
            "success": True,
            "candidate": {
                "name": parsed.name,
                "email": parsed.email,
                "phone": parsed.phone,
                "linkedin": parsed.linkedin,
                "github": parsed.github,
                "location": parsed.location
            },
            "summary": parsed.summary,
            "skills": parsed.skills,
            "experience": [
                {
                    "company": exp.company,
                    "role": exp.role,
                    "start_date": exp.start_date,
                    "end_date": exp.end_date,
                    "duration_months": exp.duration_months,
                    "description": exp.description[:500] if exp.description else ""
                }
                for exp in parsed.experience
            ],
            "education": [
                {
                    "degree": edu.degree,
                    "institution": edu.institution,
                    "year": edu.year,
                    "field_of_study": edu.field_of_study,
                    "gpa": edu.gpa
                }
                for edu in parsed.education
            ],
            "certifications": parsed.certifications,
            "projects": parsed.projects,
            "metadata": {
                "total_experience_years": parsed.total_experience_years,
                "word_count": parsed.word_count,
                "sections_found": parsed.sections_found,
                "file_type": parsed.file_type,
                "parse_warnings": parsed.parse_warnings
            }
        }
    
    except ParseError as e:
        raise HTTPException(
            status_code=422,
            detail={
                "error": e.message,
                "error_type": e.error_type,
                "details": e.details
            }
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Resume parsing failed: {str(e)}")
