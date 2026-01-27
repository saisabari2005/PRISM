"""
Analyze Router
Handles resume analysis and course recommendations
"""
from fastapi import APIRouter, HTTPException
from typing import List, Optional

from models.schemas import (
    AnalyzeRequest, AnalysisResult, Course, LearningPath,
    ScoreSummary, Skill, SkillGap, ExperienceGap, Improvement,
    Priority, SkillCategory
)
from services.ai_analyzer import get_ai_analyzer
from services.recommender import get_course_recommender

router = APIRouter(prefix="/api", tags=["analyze"])


@router.post("/analyze", response_model=AnalysisResult)
async def analyze_resume(request: AnalyzeRequest):
    """
    Perform comprehensive resume analysis
    
    - Extracts skills and experience
    - Calculates scores (Overall, Job Match, ATS)
    - Identifies skill gaps
    - Provides improvement suggestions
    - Recommends courses for skill gaps
    """
    try:
        # Get AI analyzer
        ai_analyzer = get_ai_analyzer()
        
        # Perform AI analysis
        analysis = await ai_analyzer.analyze_resume(
            resume_text=request.resume_text,
            job_description=request.job_description
        )
        
        # Build score summary
        scores = ScoreSummary(
            overall_score=analysis["overall_score"],
            job_match_percentage=analysis["job_match_percentage"],
            ats_score=analysis["ats_score"]
        )
        
        # Convert extracted skills
        extracted_skills = []
        for skill_data in analysis.get("extracted_skills", []):
            try:
                skill = Skill(
                    name=skill_data["name"],
                    category=SkillCategory(skill_data.get("category", "technical")),
                    matched=skill_data.get("matched", False),
                    priority=Priority.MEDIUM
                )
                extracted_skills.append(skill)
            except:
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
            priorities=skill_priorities
        )
        
        # Final fallback: If still no courses, recommend popular skills
        if not course_recommendations:
            default_skills = ["Python", "JavaScript", "React", "AWS", "Docker", "SQL"]
            course_recommendations = recommender.get_recommendations(
                missing_skills=default_skills[:4],
                priorities={}
            )
        
        # Generate learning path
        learning_path = recommender.generate_learning_path(course_recommendations)
        
        return AnalysisResult(
            scores=scores,
            extracted_skills=extracted_skills,
            skill_gaps=skill_gaps,
            experience_gap=experience_gap,
            improvements=improvements,
            course_recommendations=course_recommendations,
            learning_path=learning_path,
            summary=analysis.get("summary", "Analysis complete.")
        )
    
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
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
