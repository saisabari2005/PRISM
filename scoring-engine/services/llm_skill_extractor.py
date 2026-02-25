"""
LLM-Powered Skill Extraction for ATS Scoring
=============================================

Uses LLM (Groq cloud or local Ollama) to dynamically extract skills from:
- Job Descriptions (with mandatory/optional classification)
- Resumes (with section context)

This replaces the hardcoded skill list approach.
"""

import json
import hashlib
import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from dataclasses import dataclass
import openai


@dataclass
class ExtractedSkill:
    """Skill extracted by LLM with metadata"""
    name: str
    normalized_name: str  # Canonical form (e.g., "React" for "ReactJS", "React.js")
    priority: str  # "mandatory" or "optional"
    category: str  # "technical", "soft", "tool", "certification"
    context: str  # Where on resume it appears
    

class LLMSkillExtractor:
    """
    Extract skills from JD and Resume using LLM
    
    Uses Groq (cloud) or Ollama (local) for:
    - Understanding any job description
    - Extracting skills with context
    - Normalizing synonyms
    """
    
    def __init__(self):
        provider = os.environ.get("LLM_PROVIDER", "").lower()
        
        # Backward compatibility
        if not provider:
            use_local = os.environ.get("USE_LOCAL_LLM", "false").lower() == "true"
            provider = "ollama" if use_local else "openrouter"
        
        if provider == "groq":
            api_key = os.environ.get("GROQ_API_KEY")
            self.model = os.environ.get("GROQ_MODEL", "llama-3.1-8b-instant")
            self.client = openai.OpenAI(
                api_key=api_key,
                base_url="https://api.groq.com/openai/v1",
                timeout=60.0
            )
            print(f"\u26a1 LLM Skill Extractor using: {self.model} (Groq)")
        elif provider == "ollama":
            ollama_host = os.environ.get("OLLAMA_HOST", "http://localhost:11434")
            self.model = os.environ.get("OLLAMA_MODEL", "qwen2.5-coder:latest")
            self.client = openai.OpenAI(
                base_url=f"{ollama_host}/v1",
                api_key="ollama",
                timeout=600.0
            )
            print(f"\u2705 LLM Skill Extractor using: {self.model} (Ollama)")
        else:
            api_key = os.environ.get("OPENROUTER_API_KEY") or os.environ.get("GEMINI_API_KEY")
            self.client = openai.OpenAI(
                api_key=api_key,
                base_url="https://openrouter.ai/api/v1"
            )
            self.model = "openai/gpt-4o-mini"
            print(f"\u2601\ufe0f LLM Skill Extractor using: {self.model} (OpenRouter)")
        
        # Cache for LLM responses
        self.cache_dir = Path(__file__).parent.parent / "data" / "skill_cache"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
    
    def _get_cache_key(self, text: str, extraction_type: str) -> str:
        """Generate cache key for text"""
        return hashlib.sha256(f"{extraction_type}:{text}".encode()).hexdigest()[:16]
    
    def _get_cached(self, cache_key: str) -> Optional[List[Dict]]:
        """Get cached extraction result"""
        cache_file = self.cache_dir / f"{cache_key}.json"
        if cache_file.exists():
            try:
                with open(cache_file, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except:
                return None
        return None
    
    def _save_cache(self, cache_key: str, data: List[Dict]):
        """Save extraction to cache"""
        cache_file = self.cache_dir / f"{cache_key}.json"
        try:
            with open(cache_file, 'w', encoding='utf-8') as f:
                json.dump(data, f, indent=2)
        except Exception as e:
            print(f"Cache save failed: {e}")
    
    def extract_jd_skills(self, job_description: str) -> List[Dict]:
        """
        Extract skills from Job Description
        
        Returns list of:
        {
            "name": "Python",
            "normalized": "python",
            "priority": "mandatory",
            "category": "programming_language"
        }
        """
        # Check cache first
        cache_key = self._get_cache_key(job_description, "jd")
        cached = self._get_cached(cache_key)
        if cached:
            print(f"📦 Using cached JD skills (key: {cache_key})")
            return cached
        
        prompt = f"""Analyze this Job Description and extract ALL required skills.

JOB DESCRIPTION:
{job_description}

For each skill, determine:
1. name: The skill name as written
2. normalized: Canonical lowercase name (e.g., "react" for "React.js", "ReactJS", "React")
3. priority: "mandatory" if required/must-have/essential, "optional" if preferred/nice-to-have
4. category: One of: programming_language, framework, database, cloud, devops, tool, soft_skill, certification

RULES:
- Extract ALL technical skills mentioned
- Include tools, platforms, methodologies
- Include certifications if mentioned
- Normalize common variations (React.js = ReactJS = React)

Respond with ONLY a JSON array, no explanation:
[
  {{"name": "Python", "normalized": "python", "priority": "mandatory", "category": "programming_language"}},
  ...
]"""

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are a technical recruiter expert. Extract skills from job descriptions. Respond with valid JSON only."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0,
                max_tokens=1500
            )
            
            result_text = response.choices[0].message.content
            
            # Clean up response - handle potential <think> tags
            if "<think>" in result_text:
                result_text = result_text.split("</think>")[-1].strip()
            
            # Extract JSON from response
            if "```json" in result_text:
                result_text = result_text.split("```json")[1].split("```")[0]
            elif "```" in result_text:
                result_text = result_text.split("```")[1].split("```")[0]
            
            skills = json.loads(result_text.strip())
            
            # Save to cache
            self._save_cache(cache_key, skills)
            print(f"✅ Extracted {len(skills)} skills from JD")
            
            return skills
            
        except Exception as e:
            print(f"❌ JD skill extraction failed: {e}")
            return self._fallback_jd_extraction(job_description)
    
    def extract_resume_skills(self, resume_text: str) -> List[Dict]:
        """
        Extract skills from Resume with section context
        
        Returns list of:
        {
            "name": "Python",
            "normalized": "python",
            "section": "skills",
            "category": "programming_language"
        }
        """
        # Check cache first
        cache_key = self._get_cache_key(resume_text, "resume")
        cached = self._get_cached(cache_key)
        if cached:
            print(f"📦 Using cached resume skills (key: {cache_key})")
            return cached
        
        prompt = f"""Analyze this resume and extract ALL skills mentioned.

RESUME:
{resume_text[:8000]}  # Truncate for token limits

For each skill, determine:
1. name: The skill name as written
2. normalized: Canonical lowercase name
3. section: Where it appears (skills, experience, projects, education, summary, other)
4. category: One of: programming_language, framework, database, cloud, devops, tool, soft_skill, certification

Respond with ONLY a JSON array:
[
  {{"name": "Python", "normalized": "python", "section": "skills", "category": "programming_language"}},
  ...
]"""

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are an expert resume parser. Extract all skills with their context. Respond with valid JSON only."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0,
                max_tokens=1500
            )
            
            result_text = response.choices[0].message.content
            
            # Clean up potential <think> tags
            if "<think>" in result_text:
                result_text = result_text.split("</think>")[-1].strip()
            
            # Extract JSON
            if "```json" in result_text:
                result_text = result_text.split("```json")[1].split("```")[0]
            elif "```" in result_text:
                result_text = result_text.split("```")[1].split("```")[0]
            
            skills = json.loads(result_text.strip())
            
            # Save to cache
            self._save_cache(cache_key, skills)
            print(f"✅ Extracted {len(skills)} skills from resume")
            
            return skills
            
        except Exception as e:
            print(f"❌ Resume skill extraction failed: {e}")
            return self._fallback_resume_extraction(resume_text)
    
    def _fallback_jd_extraction(self, jd_text: str) -> List[Dict]:
        """Fallback to keyword matching if LLM fails"""
        jd_lower = jd_text.lower()
        skills = []
        
        # Common skills dictionary
        skill_db = {
            "python": ("python", "programming_language"),
            "java": ("java", "programming_language"),
            "javascript": ("javascript", "programming_language"),
            "typescript": ("typescript", "programming_language"),
            "react": ("react", "framework"),
            "angular": ("angular", "framework"),
            "vue": ("vue", "framework"),
            "node.js": ("nodejs", "framework"),
            "nodejs": ("nodejs", "framework"),
            "django": ("django", "framework"),
            "flask": ("flask", "framework"),
            "aws": ("aws", "cloud"),
            "azure": ("azure", "cloud"),
            "gcp": ("gcp", "cloud"),
            "docker": ("docker", "devops"),
            "kubernetes": ("kubernetes", "devops"),
            "sql": ("sql", "database"),
            "mongodb": ("mongodb", "database"),
            "postgresql": ("postgresql", "database"),
            "git": ("git", "tool"),
            "machine learning": ("machine_learning", "framework"),
            "deep learning": ("deep_learning", "framework"),
        }
        
        for skill_name, (normalized, category) in skill_db.items():
            if skill_name in jd_lower:
                # Simple priority detection
                skill_pos = jd_lower.find(skill_name)
                context = jd_lower[max(0, skill_pos-50):skill_pos]
                priority = "mandatory" if any(w in context for w in ["required", "must", "essential"]) else "optional"
                
                skills.append({
                    "name": skill_name,
                    "normalized": normalized,
                    "priority": priority,
                    "category": category
                })
        
        return skills
    
    def _fallback_resume_extraction(self, resume_text: str) -> List[Dict]:
        """Fallback to keyword matching if LLM fails"""
        return self._fallback_jd_extraction(resume_text)  # Same logic


# Singleton
_extractor = None

def get_skill_extractor() -> LLMSkillExtractor:
    """Get or create skill extractor"""
    global _extractor
    if _extractor is None:
        _extractor = LLMSkillExtractor()
    return _extractor
