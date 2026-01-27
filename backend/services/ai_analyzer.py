"""
AI Analyzer Service
Uses OpenAI API for resume analysis
"""
import openai
import json
import hashlib
import os
from pathlib import Path
from typing import List, Dict, Any, Optional

from models.schemas import (
    Skill, SkillGap, ExperienceGap, Improvement, 
    ScoreSummary, Priority, SkillCategory
)

# OpenRouter API Key
OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY") or os.environ.get("GEMINI_API_KEY")


class AIAnalyzer:
    """Service for AI-powered resume analysis using OpenRouter API"""
    
    def __init__(self):
        import httpx
        # Create client with OpenRouter base URL
        http_client = httpx.Client()
        self.client = openai.OpenAI(
            api_key=OPENROUTER_API_KEY, 
            base_url="https://openrouter.ai/api/v1",
            http_client=http_client
        )
        self.model = "openai/gpt-4o-mini"  # Much better instruction following than 3.5-turbo
        self.cache_dir = Path(__file__).parent.parent / "data" / "cache"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
    
    def _get_cache_key(self, resume_text: str, job_description: Optional[str]) -> str:
        """Generate a unique hash for the input"""
        input_str = f"{resume_text}|{job_description or ''}"
        return hashlib.sha256(input_str.encode()).hexdigest()

    def _get_cached_result(self, cache_key: str) -> Optional[Dict[str, Any]]:
        """Retrieve result from cache if it exists"""
        cache_file = self.cache_dir / f"{cache_key}.json"
        if cache_file.exists():
            try:
                with open(cache_file, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except Exception:
                return None
        return None

    def _save_to_cache(self, cache_key: str, result: Dict[str, Any]):
        """Save result to cache"""
        cache_file = self.cache_dir / f"{cache_key}.json"
        try:
            with open(cache_file, 'w', encoding='utf-8') as f:
                json.dump(result, f, indent=4)
        except Exception as e:
            print(f"Failed to save cache: {e}")
    
    async def analyze_resume(
        self, 
        resume_text: str, 
        job_description: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Perform comprehensive resume analysis
        """
        # 1. Check cache first
        cache_key = self._get_cache_key(resume_text, job_description)
        cached_result = self._get_cached_result(cache_key)
        if cached_result:
            print(f"DEBUG: Returning cached analysis for key {cache_key[:8]}...")
            return cached_result

        # 2. If not cached, perform analysis
        prompt = self._build_analysis_prompt(resume_text, job_description)
        
        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are an expert resume analyst. Always respond with valid JSON only."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0,  # Set to 0 for consistent, deterministic results
                max_tokens=2000
            )
            
            result_text = response.choices[0].message.content
            result = self._parse_response(result_text)
            
            # 3. Save to cache if successful
            if result.get("overall_score") != 500 or "Error" not in result.get("summary", ""):
                self._save_to_cache(cache_key, result)
                
            return result
        except Exception as e:
            return self._get_default_analysis(str(e))
    
    def _build_analysis_prompt(
        self, 
        resume_text: str, 
        job_description: Optional[str]
    ) -> str:
        """Build a JD-centric analysis prompt with grounding instructions"""
        
        jd_context = ""
        if job_description:
            jd_context = f"""
TARGET JOB DESCRIPTION:
{job_description}

Your PRIMARY task is to evaluate this candidate specifically for the role described above.
"""
        else:
            jd_context = "No specific Job Description provided. Analyze based on general market competitiveness for the candidate's apparent career path."

        base_prompt = f"""You are a Senior Technical Recruiter and ATS Optimization Expert.
Your goal is to provide a BRUTALLY HONEST, GROUNDED, and DATA-DRIVEN analysis of the provided resume.

{jd_context}

RESUME CONTENT:
{resume_text}

══════════════════════════════════════════════════════════════════
STRICT GROUNDING RULES (IMPORTANT):
══════════════════════════════════════════════════════════════════
1. ONLY extract skills explicitly mentioned in the resume. Never assume knowledge.
2. If a JD is provided, the 'Job Match Score' must reflect the percentage of JD requirements actually found in the resume. 
3. Do NOT use generic advice. Every improvement suggestion must reference a specific line or section of the actual resume.
4. If a skill is mentioned in the JD but NOT in the resume, it MUST be listed in 'missing_skills' and NOT in 'extracted_skills'.
5. Avoid "hallucinating" experience. If the resume is blank or minimal, the scores MUST be very low (below 200).
6. FOR EVERY SKILL: Verify it exists in the provided RESUME CONTENT before marking it as 'matched'.

══════════════════════════════════════════════════════════════════
SCORING ARCHITECTURE:
══════════════════════════════════════════════════════════════════
1. OVERALL SCORE (0-1000): 
   - 0-300: Critical issues, missing basic info, or 0 match.
   - 301-500: Weak - Barely has contact info/skills.
   - 501-700: Average - Standard resume, lacks impact/metrics.
   - 701-900: Strong - Good metrics, clear tech stack, clear JD alignment.
   - 901-1000: Elite - Top 1% potential, perfect JD alignment.

2. JOB MATCH (0-100): 
   - 100% = Has EVERY single required and preferred skill/experience mentioned in JD.
   - 50% = Has exactly half of the core requirements.
   - 0% = No relevance to the JD.
   - Calculation: (Count of Matched JD Requirements / Total JD Requirements) * 100.

3. ATS COMPATIBILITY (0-100):
   - Deduct for: complex tables, images, missing headers, non-standard fonts, missing contact info.

══════════════════════════════════════════════════════════════════
JSON FORMAT REQUIREMENT (RESPOND ONLY WITH THIS):
══════════════════════════════════════════════════════════════════
{{
    "overall_score": <int>,
    "job_match_percentage": <int>,
    "ats_score": <int>,
    "extracted_skills": [
        {{"name": "Skill", "category": "technical|soft|tools|languages", "matched": true}}
    ],
    "skill_gaps": [
        {{
            "category": "e.g. Frontend Development",
            "matched_skills": ["CSS"],
            "missing_skills": ["React"],
            "priority": "high"
        }}
    ],
    "experience_gap": {{
        "required": "What the JD/Market specifically asks for",
        "current": "What the candidate currently shows",
        "gap_description": "Specific missing years/roles/technologies",
        "recommendation": "One concrete step to fix this"
    }},
    "improvements": [
        {{
            "priority": "high",
            "issue": "Specific issue found in this resume",
            "suggestion": "Specific actionable fix (e.g. 'Rewrite bullet point X to include Y')"
        }}
    ],
    "summary": "A 4-sentence structured summary. 1: Honest verdict for this specific JD. 2: Top 2 specific strengths. 3: The single most critical gap relative to the JD. 4: Estimated time/effort to become a competitive match."
}}
"""
        
        return base_prompt
    
    def _parse_response(self, response_text: str) -> Dict[str, Any]:
        """Parse the response into structured data"""
        try:
            json_str = response_text
            
            if "```json" in response_text:
                start = response_text.find("```json") + 7
                end = response_text.find("```", start)
                json_str = response_text[start:end].strip()
            elif "```" in response_text:
                start = response_text.find("```") + 3
                end = response_text.find("```", start)
                json_str = response_text[start:end].strip()
            
            data = json.loads(json_str)
            
            return {
                "overall_score": data.get("overall_score", 500),
                "job_match_percentage": data.get("job_match_percentage", 50),
                "ats_score": data.get("ats_score", 50),
                "extracted_skills": data.get("extracted_skills", []),
                "skill_gaps": data.get("skill_gaps", []),
                "experience_gap": data.get("experience_gap"),
                "improvements": data.get("improvements", []),
                "summary": data.get("summary", "Analysis completed.")
            }
            
        except json.JSONDecodeError:
            return self._get_default_analysis("Failed to parse AI response")
    
    def _get_default_analysis(self, error_msg: str) -> Dict[str, Any]:
        """Return default analysis when AI fails"""
        return {
            "overall_score": 500,
            "job_match_percentage": 50,
            "ats_score": 50,
            "extracted_skills": [],
            "skill_gaps": [],
            "experience_gap": None,
            "improvements": [
                {
                    "priority": "high",
                    "issue": "Analysis Error",
                    "suggestion": f"Please try again. Error: {error_msg}"
                }
            ],
            "summary": "Unable to complete full analysis. Please try again."
        }
    
    async def extract_skills_only(self, resume_text: str) -> List[Dict[str, str]]:
        """Extract just the skills from a resume"""
        prompt = f"""Extract all skills from this resume and categorize them.

RESUME:
{resume_text}

Return ONLY a JSON array:
[
    {{"name": "Python", "category": "technical"}},
    {{"name": "Communication", "category": "soft"}},
    {{"name": "Git", "category": "tools"}}
]

Categories: technical, soft, tools, languages
"""
        
        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "Extract skills and return JSON only."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0,
                max_tokens=500
            )
            
            json_str = response.choices[0].message.content
            
            if "```" in json_str:
                start = json_str.find("[")
                end = json_str.rfind("]") + 1
                json_str = json_str[start:end]
            
            return json.loads(json_str)
        except:
            return []


# Singleton instance
ai_analyzer = None

def get_ai_analyzer() -> AIAnalyzer:
    """Get or create AI analyzer instance"""
    global ai_analyzer
    if ai_analyzer is None:
        ai_analyzer = AIAnalyzer()
    return ai_analyzer
