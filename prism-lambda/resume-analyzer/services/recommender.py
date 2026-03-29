"""
Course Recommender Service (AI-Powered)
Generates personalized course recommendations using Groq LLM
"""
import os
import json
import hashlib
import openai
from pathlib import Path
from typing import List, Dict, Optional
from models.schemas import Course, LearningPath, Priority


class CourseRecommender:
    """AI-powered course recommender using Groq API"""
    
    def __init__(self):
        provider = os.environ.get("LLM_PROVIDER", "groq").lower()
        
        if provider == "groq":
            api_key = os.environ.get("GROQ_API_KEY") or "MISSING_KEY"
            self.model = os.environ.get("GROQ_MODEL", "llama-3.1-8b-instant")
            self.client = openai.OpenAI(
                api_key=api_key,
                base_url="https://api.groq.com/openai/v1",
                timeout=30.0
            )
        elif provider == "ollama":
            ollama_host = os.environ.get("OLLAMA_HOST", "http://localhost:11434")
            self.model = os.environ.get("OLLAMA_MODEL", "qwen2.5-coder:latest")
            self.client = openai.OpenAI(
                base_url=f"{ollama_host}/v1",
                api_key="ollama",
                timeout=120.0
            )
        else:
            raise ValueError(f"Unknown LLM_PROVIDER: '{provider}'")
        
        # Cache for LLM responses (Must use /tmp in AWS Lambda)
        self.cache_dir = Path("/tmp/course_cache")
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        print(f"[RECOMMENDER] AI course recommender initialized ({provider}: {self.model})")
    
    def _get_cache_key(self, skills: List[str]) -> str:
        """Generate cache key for skill list"""
        normalized = sorted(s.lower().strip() for s in skills)
        raw = "|".join(normalized)
        return hashlib.sha256(raw.encode()).hexdigest()[:12]
    
    def _get_cached(self, cache_key: str) -> Optional[List[Dict]]:
        """Get cached recommendations"""
        cache_file = self.cache_dir / f"{cache_key}.json"
        if cache_file.exists():
            try:
                with open(cache_file, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except:
                pass
        return None
    
    def _save_cache(self, cache_key: str, data: List[Dict]):
        """Save recommendations to cache"""
        cache_file = self.cache_dir / f"{cache_key}.json"
        try:
            with open(cache_file, 'w', encoding='utf-8') as f:
                json.dump(data, f, indent=2)
        except:
            pass
    
    def _ask_llm_for_courses(self, skills: List[str]) -> List[Dict]:
        """Ask Groq LLM to recommend real courses for the given skills"""
        
        skills_text = ", ".join(skills)
        
        prompt = f"""You are a career development expert. Recommend the BEST online courses for someone who needs to learn these skills: {skills_text}

For EACH skill, recommend 1-2 real, popular courses from platforms like Udemy, Coursera, LinkedIn Learning, Pluralsight, or edX.

Return ONLY valid JSON array. Each course object must have:
- "skill": the skill name this course covers
- "title": exact course title (must be a real, well-known course)
- "platform": Udemy, Coursera, LinkedIn Learning, etc.
- "url": a realistic URL for the course on that platform
- "duration": estimated time (e.g. "30 hours", "3 months")
- "level": Beginner, Intermediate, Advanced, or All Levels
- "rating": number between 4.0 and 5.0

Example output format:
[
  {{
    "skill": "Python",
    "title": "100 Days of Code: The Complete Python Pro Bootcamp",
    "platform": "Udemy",
    "url": "https://www.udemy.com/course/100-days-of-code/",
    "duration": "60 hours",
    "level": "Beginner to Advanced",
    "rating": 4.7
  }}
]

IMPORTANT: Output ONLY the JSON array, no explanation, no markdown. Recommend courses for ALL of these skills: {skills_text}"""

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are a career advisor. Return ONLY valid JSON arrays. No commentary."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.3,
                max_tokens=2000
            )
            
            content = response.choices[0].message.content.strip()
            
            # Clean up response
            if "<think>" in content:
                content = content.split("</think>")[-1].strip()
            
            # Remove markdown wrappers
            if content.startswith("```"):
                lines = content.split("\n")
                content = "\n".join(lines[1:-1])
            
            # Parse JSON
            courses = json.loads(content)
            
            if isinstance(courses, list):
                print(f"[RECOMMENDER] LLM recommended {len(courses)} courses for {len(skills)} skills")
                return courses
            else:
                print("[RECOMMENDER] LLM returned non-list response, using fallback")
                return []
                
        except json.JSONDecodeError as e:
            print(f"[RECOMMENDER] JSON parse error from LLM: {e}")
            return []
        except Exception as e:
            print(f"[RECOMMENDER] LLM call failed: {e}")
            return []
    
    def get_recommendations(
        self, 
        missing_skills: List[str], 
        priorities: Optional[Dict[str, Priority]] = None
    ) -> List[Course]:
        """
        Get AI-generated course recommendations for missing skills
        
        Args:
            missing_skills: List of skill names that need improvement
            priorities: Optional dict mapping skill to priority level
            
        Returns:
            List of Course objects sorted by priority
        """
        if not missing_skills:
            return []
        
        priorities = priorities or {}
        
        # Check cache first
        cache_key = self._get_cache_key(missing_skills)
        cached = self._get_cached(cache_key)
        
        if cached:
            print(f"[CACHE] Using cached course recommendations (key: {cache_key})")
            course_data_list = cached
        else:
            # Ask LLM for recommendations
            course_data_list = self._ask_llm_for_courses(missing_skills)
            
            # Cache the results
            if course_data_list:
                self._save_cache(cache_key, course_data_list)
        
        # Convert to Course objects
        recommendations = []
        for course_data in course_data_list:
            try:
                rating = course_data.get("rating")
                if isinstance(rating, str):
                    try:
                        rating = float(rating)
                    except:
                        rating = None
                
                course = Course(
                    title=course_data.get("title", "Unknown Course"),
                    platform=course_data.get("platform", "Online"),
                    url=course_data.get("url", "#"),
                    duration=course_data.get("duration", "Self-paced"),
                    level=course_data.get("level", "All Levels"),
                    rating=rating,
                    skill=course_data.get("skill", missing_skills[0] if missing_skills else "General")
                )
                recommendations.append(course)
            except Exception as e:
                print(f"[RECOMMENDER] Error creating course object: {e}")
                continue
        
        # Sort by priority (high first)
        priority_order = {Priority.HIGH: 0, Priority.MEDIUM: 1, Priority.LOW: 2}
        recommendations.sort(
            key=lambda c: priority_order.get(priorities.get(c.skill, Priority.MEDIUM), 1)
        )
        
        return recommendations
    
    def generate_learning_path(
        self, 
        recommendations: List[Course],
        max_weeks: int = 12
    ) -> List[LearningPath]:
        """
        Generate a week-by-week learning path using LLM for personalized guidance
        """
        if not recommendations:
            return []
        
        # Build skill list for LLM
        skills_for_path = []
        seen_skills = set()
        for course in recommendations:
            skill_lower = course.skill.lower()
            if skill_lower not in seen_skills:
                seen_skills.add(skill_lower)
                skills_for_path.append({
                    "skill": course.skill,
                    "course": course.title,
                    "duration": course.duration,
                    "platform": course.platform
                })
        
        # Limit to 6 skills
        skills_for_path = skills_for_path[:6]
        
        # Ask LLM for learning path
        skills_json = json.dumps(skills_for_path, indent=2)
        
        prompt = f"""Create a week-by-week learning path for someone who needs to learn these skills. They have {max_weeks} weeks max.

Skills and recommended courses:
{skills_json}

For EACH skill, create a learning path entry with:
- "week": week range like "Week 1-2" or "Week 3"
- "skill": the skill name
- "duration": realistic study time like "15 hours (~2 weeks at 8 hrs/week)"
- "course": the course title
- "practice": a specific hands-on project or exercise to do (be detailed and actionable)
- "outcome": what to add to their resume after completing this (be specific)

Return ONLY a valid JSON array. No explanation, no markdown.

Example:
[
  {{
    "week": "Week 1-2",
    "skill": "Python",
    "duration": "15 hours (~2 weeks at 8 hrs/week)",
    "course": "100 Days of Code",
    "practice": "Build a CLI data analysis tool using pandas. Create a GitHub repo with proper README.",
    "outcome": "Add 'Python - Data Analysis & Scripting' to skills. Link GitHub project in resume."
  }}
]"""

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are a career coach. Return ONLY valid JSON arrays. No commentary."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.3,
                max_tokens=2000
            )
            
            content = response.choices[0].message.content.strip()
            
            # Clean up
            if "<think>" in content:
                content = content.split("</think>")[-1].strip()
            if content.startswith("```"):
                lines = content.split("\n")
                content = "\n".join(lines[1:-1])
            
            path_data = json.loads(content)
            
            learning_path = []
            for entry in path_data:
                try:
                    path_entry = LearningPath(
                        week=entry.get("week", "Week 1"),
                        skill=entry.get("skill", ""),
                        duration=entry.get("duration", "Self-paced"),
                        course=entry.get("course", ""),
                        practice=entry.get("practice", "Complete hands-on exercises and build a portfolio project."),
                        outcome=entry.get("outcome", "Add this skill to your resume with specific examples.")
                    )
                    learning_path.append(path_entry)
                except Exception as e:
                    print(f"[RECOMMENDER] Error creating path entry: {e}")
                    continue
            
            print(f"[RECOMMENDER] Generated {len(learning_path)}-step learning path")
            return learning_path
            
        except Exception as e:
            print(f"[RECOMMENDER] Learning path generation failed: {e}")
            # Fallback: generate basic path from course data
            return self._fallback_learning_path(recommendations, max_weeks)
    
    def _fallback_learning_path(self, recommendations: List[Course], max_weeks: int) -> List[LearningPath]:
        """Fallback learning path when LLM is unavailable"""
        learning_path = []
        week = 1
        seen_skills = set()
        
        for course in recommendations:
            skill_lower = course.skill.lower()
            if skill_lower in seen_skills:
                continue
            seen_skills.add(skill_lower)
            
            # Estimate weeks
            duration_str = course.duration.lower()
            if "month" in duration_str:
                weeks_needed = 4
            elif "hour" in duration_str:
                try:
                    hours = int(''.join(filter(str.isdigit, duration_str.split()[0])))
                    weeks_needed = max(1, min(4, hours // 8))
                except:
                    weeks_needed = 2
            else:
                weeks_needed = 2
            
            week_label = f"Week {week}-{week + weeks_needed - 1}" if weeks_needed > 1 else f"Week {week}"
            
            path_entry = LearningPath(
                week=week_label,
                skill=course.skill,
                duration=f"{course.duration} (~{weeks_needed * 8} hrs study)",
                course=course.title,
                practice=f"Complete the {course.title} course and build a hands-on project demonstrating {course.skill}.",
                outcome=f"Add '{course.skill}' to your resume with specific project examples."
            )
            
            learning_path.append(path_entry)
            week += weeks_needed
            
            if week > max_weeks or len(learning_path) >= 6:
                break
        
        return learning_path


# Singleton instance
course_recommender = CourseRecommender()

def get_course_recommender() -> CourseRecommender:
    """Get course recommender instance"""
    return course_recommender
