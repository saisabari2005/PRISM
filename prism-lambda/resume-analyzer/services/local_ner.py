"""
Local NER Service
=================
Provides local NER extraction using the enhanced ensemble system.
This reduces dependency on external APIs and improves skill extraction accuracy.
"""

import json
import re
from pathlib import Path
from typing import List, Dict, Any, Optional
import logging

logger = logging.getLogger(__name__)

# Try to import the ensemble NER
try:
    from services.ensemble_ner import EnsembleNER, PatternMatcher
    ENSEMBLE_AVAILABLE = True
except ImportError:
    try:
        from ensemble_ner import EnsembleNER, PatternMatcher
        ENSEMBLE_AVAILABLE = True
    except ImportError:
        ENSEMBLE_AVAILABLE = False
        logger.warning("Ensemble NER not available, using fallback")


class LocalNERService:
    """
    Local Named Entity Recognition service for resume analysis.
    Uses ensemble of BERT + Pattern matching for high accuracy.
    """
    
    def __init__(self):
        self.skills_db_path = Path(__file__).parent.parent / "data" / "skills_database.json"
        self.skills = self._load_skills()
        
        # Initialize ensemble if available
        if ENSEMBLE_AVAILABLE:
            try:
                self.ensemble = EnsembleNER(use_bert=True)
                self.using_ensemble = True
                logger.info("Local NER Service initialized with Ensemble NER")
            except Exception as e:
                logger.warning(f"Failed to initialize ensemble: {e}")
                self.ensemble = None
                self.using_ensemble = False
        else:
            self.ensemble = None
            self.using_ensemble = False
            logger.info("Local NER Service initialized with pattern matching only")
    
    def _load_skills(self) -> Dict[str, List[str]]:
        """Load skills database."""
        if self.skills_db_path.exists():
            try:
                with open(self.skills_db_path, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except Exception as e:
                logger.error(f"Failed to load skills database: {e}")
        return {}
    
    def extract_skills(self, text: str) -> List[Dict[str, Any]]:
        """
        Extract skills from text.
        
        Returns:
            List of skills with category and matched status
        """
        if self.using_ensemble and self.ensemble:
            # Use ensemble for best accuracy
            grouped = self.ensemble.extract_grouped(text, min_weighted_votes=1.0)
            skills_list = grouped.get("SKILLS", [])
            
            # Add category information
            result = []
            for skill in skills_list:
                category = self._get_skill_category(skill)
                result.append({
                    "name": skill,
                    "category": category,
                    "matched": True
                })
            return result
        else:
            # Fallback to pattern matching
            return self._extract_skills_pattern(text)
    
    def _extract_skills_pattern(self, text: str) -> List[Dict[str, Any]]:
        """Extract skills using pattern matching."""
        found_skills = []
        text_lower = text.lower()
        
        for category, skills in self.skills.items():
            if isinstance(skills, list):
                for skill in skills:
                    # Case-insensitive word boundary matching
                    pattern = r'\b' + re.escape(skill) + r'\b'
                    if re.search(pattern, text, re.IGNORECASE):
                        found_skills.append({
                            "name": skill,
                            "category": self._normalize_category(category),
                            "matched": True
                        })
        
        # Handle synonyms
        synonyms = self.skills.get("skill_synonyms", {})
        if isinstance(synonyms, dict):
            for abbrev, full_name in synonyms.items():
                if re.search(r'\b' + re.escape(abbrev) + r'\b', text, re.IGNORECASE):
                    if not any(s["name"] == full_name for s in found_skills):
                        found_skills.append({
                            "name": full_name,
                            "category": "technical",
                            "matched": True
                        })
        
        return found_skills
    
    def _get_skill_category(self, skill: str) -> str:
        """Get the category of a skill."""
        skill_lower = skill.lower()
        
        for category, skills in self.skills.items():
            if isinstance(skills, list):
                if any(s.lower() == skill_lower for s in skills):
                    return self._normalize_category(category)
        
        return "technical"
    
    def _normalize_category(self, category: str) -> str:
        """Normalize category name to match schema."""
        category_mapping = {
            "programming_languages": "technical",
            "web_frontend": "technical",
            "web_backend": "technical",
            "databases": "technical",
            "cloud_platforms": "tools",
            "aws_services": "tools",
            "azure_services": "tools",
            "devops_tools": "tools",
            "version_control": "tools",
            "data_science_ml": "technical",
            "big_data": "technical",
            "mobile_development": "technical",
            "testing": "tools",
            "security": "technical",
            "soft_skills": "soft",
            "project_management": "soft",
            "design_tools": "tools",
            "blockchain_web3": "technical",
            "certifications": "other"
        }
        return category_mapping.get(category, "technical")
    
    def extract_all_entities(self, text: str) -> Dict[str, List[str]]:
        """
        Extract all entities from text.
        
        Returns:
            Dict with entity types as keys and lists of values
        """
        if self.using_ensemble and self.ensemble:
            return self.ensemble.extract_grouped(text, min_weighted_votes=1.0)
        else:
            # Fallback extraction
            entities = {
                "SKILLS": [s["name"] for s in self.extract_skills(text)],
                "EMAIL_ADDRESS": self._extract_emails(text),
                "PHONE": self._extract_phones(text),
                "LINKEDIN": self._extract_linkedin(text),
                "GITHUB": self._extract_github(text)
            }
            return {k: v for k, v in entities.items() if v}
    
    def _extract_emails(self, text: str) -> List[str]:
        pattern = r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}'
        return list(set(re.findall(pattern, text)))
    
    def _extract_phones(self, text: str) -> List[str]:
        pattern = r'(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)?\d{3}[-.\s]?\d{4}'
        return list(set(re.findall(pattern, text)))
    
    def _extract_linkedin(self, text: str) -> List[str]:
        pattern = r'linkedin\.com/in/[A-Za-z0-9_-]+'
        return list(set(re.findall(pattern, text, re.IGNORECASE)))
    
    def _extract_github(self, text: str) -> List[str]:
        pattern = r'github\.com/[A-Za-z0-9_-]+'
        return list(set(re.findall(pattern, text, re.IGNORECASE)))
    
    def get_info(self) -> Dict[str, Any]:
        """Get service info."""
        return {
            "using_ensemble": self.using_ensemble,
            "skills_loaded": len([s for skills in self.skills.values() if isinstance(skills, list) for s in skills]),
            "categories": [k for k in self.skills.keys() if isinstance(self.skills[k], list)]
        }


# Singleton instance
_local_ner = None

def get_local_ner() -> LocalNERService:
    """Get or create local NER service instance."""
    global _local_ner
    if _local_ner is None:
        _local_ner = LocalNERService()
    return _local_ner


# Test
if __name__ == "__main__":
    ner = LocalNERService()
    print("Service Info:", ner.get_info())
    
    test_text = """
    John Smith - Senior Python Developer
    Email: john@example.com
    
    Skills: Python, JavaScript, React, AWS, Docker, Kubernetes, Machine Learning
    """
    
    print("\nExtracted Skills:")
    for skill in ner.extract_skills(test_text):
        print(f"  {skill['name']} ({skill['category']})")
    
    print("\nAll Entities:")
    for entity_type, values in ner.extract_all_entities(test_text).items():
        print(f"  {entity_type}: {values}")
