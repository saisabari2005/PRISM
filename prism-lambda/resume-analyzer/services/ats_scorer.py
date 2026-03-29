"""
ATS Scoring System - JD-Aware & Realistic
==========================================

Evaluates resumes against automated screening logic:
- JD-weighted skill matching (Word-boundary precise)
- Structural ATS readability checks
- Mandatory gap detection (Non-diluting penalty)
- Heuristic-based pass odds mapping

Scoring Components:
1. Core Skill Match (70 pts) - Breadth of coverage
2. Skill Context (5 pts) - Depth (Experience vs Summary)
3. Experience Alignment (10 pts) - Domain/Years match
4. Parser Confidence (10 pts) - Structural readability
5. Keyword Optimization (5 pts) - Density control

"""

import re
import os
from typing import Dict, List, Optional, Tuple
from dataclasses import dataclass, field
from enum import Enum


class SkillPriority(Enum):
    MANDATORY = "mandatory"
    OPTIONAL = "optional"


@dataclass
class SkillMatch:
    """Represents a matched skill with context"""
    name: str
    priority: SkillPriority
    found: bool
    sections_found: List[str] = field(default_factory=list)
    mention_count: int = 0
    context_score: float = 0.0


@dataclass
class ATSScoreBreakdown:
    """Detailed ATS score breakdown"""
    core_skill_match: float = 0.0
    skill_context_quality: float = 0.0
    experience_alignment: float = 0.0
    ats_readability: float = 0.0
    keyword_density: float = 0.0
    
    # Details
    matched_mandatory: List[str] = field(default_factory=list)
    missing_mandatory: List[str] = field(default_factory=list)
    matched_optional: List[str] = field(default_factory=list)
    penalties: List[str] = field(default_factory=list)
    bonuses: List[str] = field(default_factory=list)
    
    # Seniority analysis
    seniority_ceiling: int = 100  # Max score based on seniority match
    hard_reject: bool = False
    hard_reject_reasons: List[str] = field(default_factory=list)
    interpretation: str = ""
    pass_probability: Dict = field(default_factory=dict)
    candidate_level: str = ""
    required_level: str = ""
    experience_gap_years: float = 0.0
    
    # Parser confidence - MULTIPLICATIVE penalty for formatting issues
    parser_confidence: float = 1.0  # 0.0-1.0, applied as multiplier
    parser_issues: List[str] = field(default_factory=list)
    
    def finalize_scores(self):
        """
        Final calculation of total score and interpretation.
        Called after all scoring components have finished.
        """
        raw_score = (
            self.core_skill_match + 
            self.skill_context_quality + 
            self.experience_alignment + 
            self.ats_readability + 
            self.keyword_density
        )
        
        # Multiply by parser confidence (formatting issues)
        final = raw_score * self.parser_confidence
        
        # Apply strict seniority ceiling
        final = min(final, self.seniority_ceiling)
        
        # Hard Reject = Fundamental non-negotiable mismatch
        if self.hard_reject:
            final = min(final, 35)
            
        self.computed_total_score = round(max(0, min(100, final)), 1)
        
        # Determine Probability Band
        score = self.computed_total_score
        prob = {"risk": "moderate", "estimate": 50, "range_low": 40, "range_high": 60, "confidence": "medium"}
        
        if self.hard_reject:
            prob = {"estimate": 5, "range_low": 0, "range_high": 15, "risk": "critical", "confidence": "high"}
        elif self.parser_confidence < 0.5:
            prob = {"estimate": 10, "range_low": 0, "range_high": 20, "risk": "critical", "confidence": "high"}
        elif score >= 85: prob = {"estimate": 85, "range_low": 80, "range_high": 95, "risk": "low", "confidence": "high"}
        elif score >= 70: prob = {"estimate": 70, "range_low": 60, "range_high": 85, "risk": "moderate", "confidence": "medium"}
        elif score >= 55: prob = {"estimate": 45, "range_low": 30, "range_high": 60, "risk": "elevated", "confidence": "medium"}
        elif score >= 40: prob = {"estimate": 25, "range_low": 10, "range_high": 40, "risk": "high", "confidence": "low"}
        else: prob = {"estimate": 5, "range_low": 0, "range_high": 10, "risk": "critical", "confidence": "high"}
        
        self.pass_probability = prob
        
        # Generate Interpretation if not already set by Hard Reject logic
        if not self.interpretation:
            est = prob["estimate"]
            low, high = prob["range_low"], prob["range_high"]
            
            if self.parser_confidence < 0.5:
                self.interpretation = f"[!] PARSE RISK - Low parse confidence ({int(self.parser_confidence*100)}%). Estimated pass probability: {est}% ({low}-{high}%)."
            elif score >= 85:
                self.interpretation = f"[PASS] STRONG CANDIDATE - Estimated {est}% chance of passing ATS filters ({low}-{high}% range)."
            elif score >= 70:
                self.interpretation = f"[PASS] LIKELY PASS - Estimated {est}% probability of clearing ATS ({low}-{high}% range)."
            elif score >= 55:
                self.interpretation = f"[UNCERTAIN] Estimated {est}% pass probability ({low}-{high}% range)."
            elif score >= 40:
                self.interpretation = f"[UNLIKELY] Estimated {est}% pass probability ({low}-{high}% range)."
            else:
                self.interpretation = f"[LOW] LOW PROBABILITY - Estimated {est}% chance of passing ({low}-{high}% range)."


class ATSScorer:
    """
    Realistic ATS Scoring Engine
    
    Unlike naive keyword counters, this system:
    - Uses JD-weighted skill matching
    - Applies contextual and structural scoring
    - Penalizes missing mandatory skills and keyword stuffing
    """
    
    # Section weights for context scoring
    SECTION_WEIGHTS = {
        "skills": 1.0,
        "technical skills": 1.0,
        "core skills": 1.0,
        "projects": 0.8,
        "project": 0.8,
        "experience": 0.7,
        "work experience": 0.7,
        "professional experience": 0.7,
        "summary": 0.5,
        "professional summary": 0.5,
        "objective": 0.5,
        "education": 0.4,
        "certifications": 0.6,
        "other": 0.2
    }
    
    # Mandatory skill indicators in JD
    MANDATORY_INDICATORS = [
        "required", "must have", "essential", "mandatory",
        "minimum", "at least", "proficient in", "strong",
        "expert", "solid experience", "proven"
    ]
    
    # Optional skill indicators in JD
    OPTIONAL_INDICATORS = [
        "preferred", "nice to have", "bonus", "plus",
        "desired", "familiarity with", "exposure to",
        "knowledge of", "understanding of"
    ]
    
    def __init__(self):
        self.breakdown = ATSScoreBreakdown()
        self.use_llm = os.environ.get("LLM_PROVIDER", "").lower() in ("groq", "ollama") or os.environ.get("USE_LOCAL_LLM", "false").lower() == "true"
    
    def calculate_score(
        self,
        resume_text: str,
        job_description: str,
        pre_parsed_sections: Dict[str, str] = None
    ) -> ATSScoreBreakdown:
        """
        Calculate comprehensive ATS score using 100% RULE-BASED extraction
        
        CRITICAL ARCHITECTURAL REQUIREMENT:
        - ATS scoring MUST be deterministic (same input → same output)
        - ATS scoring MUST NOT depend on LLM judgments
        - ATS scoring MUST be explainable with clear rules
        
        This method does its OWN skill extraction using regex and rule-based
        patterns. It does NOT accept pre-extracted skills from LLM.
        
        Args:
            resume_text: Full resume text
            job_description: Target job description
            pre_parsed_sections: OPTIONAL — pre-parsed sections from
                ResumeParser._detect_sections() via EntityResolver.get_sections_dict().
                If provided, skips redundant section re-parsing.
                If None, falls back to self._parse_resume_sections() for backward compat.
        
        Returns:
            ATSScoreBreakdown with detailed scoring
        """
        self.breakdown = ATSScoreBreakdown()
        
        # ✅ ALWAYS use rule-based extraction (NO LLM involvement)
        # This ensures determinism: same resume → same extracted skills → same score
        # 1. Extraction (Rule-based)
        jd_skills = self._extract_jd_skills(job_description)
        # ✅ FIX: Match resume skills against dynamically extracted JD skills
        resume_skills = self._extract_resume_skills(resume_text, jd_skills)
        
        # ✅ ARCHITECTURAL FIX: Use pre-parsed sections when available
        # This eliminates duplicate section parsing between parser and ATS scorer
        if pre_parsed_sections is not None:
            resume_sections = pre_parsed_sections
        else:
            resume_sections = self._parse_resume_sections(resume_text)
        
        # Component scoring (all rule-based)
        # 1. Core Skill Match (40 points)
        self._calculate_core_skill_match(jd_skills, resume_skills, resume_text)
        
        # 2. Skill Context Quality (20 points)
        self._calculate_skill_context(jd_skills, resume_sections)
        
        # 3. Experience Alignment (15 points)
        self._calculate_experience_alignment(resume_text, job_description)
        
        # 4. ATS Readability & Structure (15 points)
        self._calculate_ats_readability(resume_text, resume_sections)
        
        # 5. Keyword Density Control (10 points)
        self._calculate_keyword_density(jd_skills, resume_text)
        
        # 6. SENIORITY CHECK - Enforce score ceiling and hard-rejects
        self._apply_seniority_constraints(resume_text, job_description)
        
        return self.breakdown
    
    def _parse_resume_sections(self, resume_text: str) -> Dict[str, str]:
        """Parse resume into sections based on common headers"""
        sections = {}
        current_section = "other"
        current_content = []
        
        # Common section headers
        section_patterns = [
            r"^(?:professional\s+)?summary",
            r"^(?:work\s+)?experience",
            r"^(?:professional\s+)?experience",
            r"^(?:technical\s+)?skills?",
            r"^(?:core\s+)?skills?",
            r"^projects?",
            r"^education",
            r"^certifications?",
            r"^achievements?",
            r"^awards?",
            r"^objective"
        ]
        
        lines = resume_text.split('\n')
        
        for line in lines:
            line_lower = line.strip().lower()
            
            # Check if this line is a section header
            is_header = False
            for pattern in section_patterns:
                if re.match(pattern, line_lower):
                    # Save previous section
                    if current_content:
                        sections[current_section] = '\n'.join(current_content)
                    
                    # Start new section
                    current_section = line_lower.split()[0] if line_lower else "other"
                    current_content = []
                    is_header = True
                    break
            
            if not is_header:
                current_content.append(line)
        
        # Save last section
        if current_content:
            sections[current_section] = '\n'.join(current_content)
        
        return sections
    
    def _extract_jd_skills(self, job_description: str) -> List[SkillMatch]:
        """
        Dynamically extract skills from JD using Tech-Token detection.
        No longer relies on a hardcoded list.
        """
        # Step 1: Identify the "Requirements" section for higher weight
        requirements_sections = self._find_requirements_section(job_description)
        
        # Step 2: Use regex to find potential tech tokens
        # Patterns: 
        # - Capitalized Noun Phrases (e.g., "Airflow DAGs")
        # - Common Tech Acronyms (e.g., "CI/CD", "SaaS")
        # - Versioned software (e.g., "Java 17", "Vue.js")
        # - Typical tech suffixes (e.g., ".js", ".py", ".net")
        
        # Combine sections for broad search but flag those in requirements
        all_potential_skills = []
        
        # We still use a small 'hint' list for common lower-case skills 
        # that regex might miss, but we complement it with dynamic detection
        hint_list = ["python", "java", "sql", "api", "rest", "git", "linux", "agile"]
        
        # Pattern for technology-like tokens:
        # - Starts with Uppercase or has special chars (+, #, ., /)
        # - Or is in our hint list
        tech_pattern = r'\b(?:[A-Z][A-Za-z0-9+#.]*(?:\s[A-Z][A-Za-z0-9+#.]*)*|[a-z0-9]+\.(?:js|py|net|io|com))\b'
        
        matches = re.finditer(tech_pattern, job_description)
        seen_names = set()
        
        for match in matches:
            skill_name = match.group().strip()
            # Clean up trailing punctuation
            skill_name = re.sub(r'[.,;:]$', '', skill_name)
            
            if len(skill_name) < 2 or skill_name.lower() in ["the", "this", "that", "and", "for", "with"]:
                continue
                
            skill_key = skill_name.lower()
            if skill_key not in seen_names:
                seen_names.add(skill_key)
                
                # Check if it appears in requirements
                in_requirements = any(skill_key in section.lower() for section in requirements_sections)
                
                # Classify priority
                priority = self._classify_skill_priority(skill_name, job_description, in_requirements)
                
                all_potential_skills.append(SkillMatch(
                    name=skill_name,
                    priority=priority,
                    found=False
                ))
        
        # Add hints if not already caught
        for hint in hint_list:
            if hint not in seen_names and re.search(r'\b' + re.escape(hint) + r'\b', job_description, re.I):
                seen_names.add(hint)
                in_req = any(hint in section.lower() for section in requirements_sections)
                priority = self._classify_skill_priority(hint, job_description, in_req)
                all_potential_skills.append(SkillMatch(name=hint, priority=priority, found=False))

        return all_potential_skills

    def _find_requirements_section(self, text: str) -> List[str]:
        """Identify sections of the JD that likely contain core requirements"""
        req_headers = [
            r'requirements', r'qualifications', r'what you(?:\'ll| will) need',
            r'who you are', r'experience', r'skills', r'stack'
        ]
        
        sections = []
        lines = text.split('\n')
        recording = False
        current_section = []
        
        for line in lines:
            line_clean = line.strip().lower()
            # If line is short and matches a header pattern
            if len(line_clean) < 40 and any(re.search(r'\b' + h + r'\b', line_clean) for h in req_headers):
                if current_section:
                    sections.append('\n'.join(current_section))
                current_section = [line]
                recording = True
            elif recording:
                if line_clean == "" and current_section: # End of section on double newline?
                    # Keep recording but maybe this is just a break
                    current_section.append(line)
                else:
                    current_section.append(line)
                    
        if current_section:
            sections.append('\n'.join(current_section))
            
        return sections if sections else [text]

    def _classify_skill_priority(self, skill: str, jd_text: str, in_requirements: bool) -> SkillPriority:
        """Classify skill as mandatory or optional with better context awareness"""
        skill_lower = skill.lower()
        
        # High-weight signal: Proximity to mandatory keywords
        # We look for the skill in the text and check 60 chars before/after
        matches = list(re.finditer(r'\b' + re.escape(skill) + r'\b', jd_text, re.I))
        if not matches:
            return SkillPriority.OPTIONAL
            
        is_mandatory = False
        for match in matches:
            start = max(0, match.start() - 60)
            end = min(len(jd_text), match.end() + 20)
            context = jd_text[start:end].lower()
            
            if any(indicator in context for indicator in self.MANDATORY_INDICATORS):
                is_mandatory = True
                break
        
        if is_mandatory:
            return SkillPriority.MANDATORY
            
        # If it's in a requirements section, it's more likely to be mandatory
        if in_requirements and len(matches) > 0:
            # Check if it's near 'preferred' or 'nice to have'
            first_match = matches[0]
            start = max(0, first_match.start() - 40)
            context = jd_text[start:first_match.start()].lower()
            if any(opt in context for opt in self.OPTIONAL_INDICATORS):
                return SkillPriority.OPTIONAL
            return SkillPriority.MANDATORY

        return SkillPriority.OPTIONAL
    
    def _extract_resume_skills(self, resume_text: str, jd_skills: List[SkillMatch] = None) -> List[str]:
        """
        Extract skills from resume text.
        If jd_skills is provided, we prioritize those and their synonyms.
        """
        resume_lower = resume_text.lower()
        found_skills = set()
        
        # We focus on finding matches for the skills requested in the JD
        # and their synonyms from the taxonomy
        if jd_skills:
            from services.skill_taxonomy import get_skill_taxonomy
            taxonomy = get_skill_taxonomy()
            
            for skill_match in jd_skills:
                skill_name = skill_match.name.lower()
                all_variants = taxonomy.get_all_synonyms(skill_name)
                
                for variant in all_variants:
                    # ✅ FIX: Use word boundaries to avoid 'Go' in 'Google'
                    if re.search(r'\b' + re.escape(variant) + r'\b', resume_lower):
                        found_skills.add(skill_name)
                        break
        
        return list(found_skills)
    
    def _calculate_core_skill_match(
        self,
        jd_skills: List[SkillMatch],
        resume_skills: List[str],
        resume_text: str
    ):
        """
        Calculate Core Skill Match score (70 points max)
        
        - Mandatory skill present: +4 points
        - Optional skill present: +2 points
        - Mandatory skill missing: -5 points penalty
        
        NEW: Uses SkillTaxonomy for:
        - Synonym matching (React.js = ReactJS = React)
        - Hierarchy matching (PyTorch implies Deep Learning)
        - Tool-concept matching (TensorFlow is a DL tool)
        """
        from services.skill_taxonomy import get_skill_taxonomy
        taxonomy = get_skill_taxonomy()
        
        score = 0
        resume_lower = resume_text.lower()
        resume_skills_lower = [s.lower() for s in resume_skills]
        
        mandatory_count = 0
        optional_count = 0
        
        for skill in jd_skills:
            skill_name = skill.name
            skill_name_lower = skill_name.lower()
            
            # Use taxonomy for intelligent matching
            best_match = None
            best_confidence = 0.0
            best_match_type = "none"
            
            # Check each resume skill for a match
            for rs in resume_skills_lower:
                matches, confidence, match_type = taxonomy.skills_match(rs, skill_name)
                if matches and confidence > best_confidence:
                    best_match = rs
                    best_confidence = confidence
                    best_match_type = match_type
            
            # Also check raw resume text for skill mentions
            if best_confidence < 1.0:
                # Check if skill (or synonyms) appear directly in resume
                all_synonyms = taxonomy.get_all_synonyms(skill_name)
                for syn in all_synonyms:
                    # ✅ FIX: Word boundary regex instead of 'in'
                    if re.search(r'\b' + re.escape(syn.lower()) + r'\b', resume_lower):
                        best_match = syn
                        best_confidence = 0.95
                        best_match_type = "direct_mention"
                        break
            
            # Score based on match quality
            if best_confidence >= 0.50:  # Consider it a match
                skill.found = True
                
                # Adjust points based on match confidence
                confidence_multiplier = best_confidence
                
                if skill.priority == SkillPriority.MANDATORY:
                    points = 4 * confidence_multiplier
                    score += points
                    mandatory_count += 1
                    
                    match_info = f"{skill.name}"
                    if best_match_type not in ["exact", "direct_mention"]:
                        match_info += f" (via {best_match}, {best_match_type})"
                    self.breakdown.matched_mandatory.append(match_info)
                else:
                    points = 2 * confidence_multiplier
                    score += points
                    optional_count += 1
                    self.breakdown.matched_optional.append(skill.name)
                
                # Log hierarchy/implied matches
                if best_match_type in ["hierarchy", "tool_for_concept"]:
                    self.breakdown.bonuses.append(
                        f"[+] '{best_match}' demonstrates '{skill.name}' ({best_match_type})"
                    )
            else:
                skill.found = False
                
                if skill.priority == SkillPriority.MANDATORY:
                    score -= 5
                    self.breakdown.missing_mandatory.append(skill.name)
                    self.breakdown.penalties.append(
                        f"Missing mandatory skill: {skill.name} (-5 points)"
                    )
        
        # Normalize to 70 points
        # FIX: Non-diluting penalty logic.
        # Mandatory missing skills now directly reduce the potential max.
        if jd_skills:
            mandatory_jd = [s for s in jd_skills if s.priority == SkillPriority.MANDATORY]
            optional_jd = [s for s in jd_skills if s.priority == SkillPriority.OPTIONAL]
            
            # Weighted normalization: Mandatory is 80% of Core Match weight
            m_weight = 56.0 # 80% of 70
            o_weight = 14.0  # 20% of 70
            
            m_found_ratio = len(self.breakdown.matched_mandatory) / len(mandatory_jd) if mandatory_jd else 1.0
            o_found_ratio = len(self.breakdown.matched_optional) / len(optional_jd) if optional_jd else 1.0
            
            # Critical Gap: If missing > 50% mandatory, flat 50% penalty on m_weight
            penalty_coeff = 1.0
            if m_found_ratio < 0.5: penalty_coeff = 0.5
            
            score = (m_found_ratio * m_weight * penalty_coeff) + (o_found_ratio * o_weight)
            
        self.breakdown.core_skill_match = max(0, min(70, score))
        
        if self.breakdown.matched_mandatory:
            self.breakdown.bonuses.append(
                f"Matched {len(self.breakdown.matched_mandatory)} mandatory skills"
            )
    
    def _calculate_skill_context(
        self,
        jd_skills: List[SkillMatch],
        resume_sections: Dict[str, str]
    ):
        """
        Calculate Skill Context Quality score (5 points max)
        
        Skills are weighted by section:
        - Skills section: 1.0
        - Projects: 0.8
        - Experience: 0.7
        - Summary: 0.5
        - Random text: 0.2
        """
        if not jd_skills:
            self.breakdown.skill_context_quality = 0
            return
        
        total_context_score = 0
        matched_skills = [s for s in jd_skills if s.found]
        
        for skill in matched_skills:
            skill_name = skill.name
            best_weight = 0.2
            
            # FIX: Word-boundary precise context search (prevent 'Go' matching 'Google')
            pattern = r'\b' + re.escape(skill_name.lower()) + r'\b'
            
            for section_name, section_content in resume_sections.items():
                if re.search(pattern, section_content.lower()):
                    weight = self.SECTION_WEIGHTS.get(section_name, 0.2)
                    if weight > best_weight:
                        best_weight = weight
                        if section_name not in skill.sections_found:
                            skill.sections_found.append(section_name)
            
            skill.context_score = best_weight
            total_context_score += best_weight
        
        # Normalize to 5 points
        if matched_skills:
            avg_context = total_context_score / len(matched_skills)
            self.breakdown.skill_context_quality = avg_context * 5
        else:
            self.breakdown.skill_context_quality = 0
        
        # Bonus for skills in proper sections
        skills_in_skills_section = sum(
            1 for s in matched_skills 
            if any(sec in ['skills', 'technical skills', 'core skills'] 
                   for sec in s.sections_found)
        )
        if skills_in_skills_section > 0:
            self.breakdown.bonuses.append(
                f"{skills_in_skills_section} skills properly listed in Skills section"
            )
    
    def _calculate_experience_alignment(
        self,
        resume_text: str,
        job_description: str
    ):
        """
        Calculate Experience Alignment score (10 points max)
        
        Evaluates:
        - Years of experience vs JD requirement
        - Domain relevance
        - Tool overlap
        """
        score = 10  # Start with full points
        resume_lower = resume_text.lower()
        jd_lower = job_description.lower()
        
        # Extract years of experience from JD
        jd_years = self._extract_years_requirement(jd_lower)
        
        # Extract years from resume
        resume_years = self._extract_resume_years(resume_lower)
        
        if jd_years:
            if resume_years >= jd_years:
                # Full points for meeting/exceeding requirement
                self.breakdown.bonuses.append(
                    f"Experience meets JD requirement ({resume_years} years vs {jd_years} required)"
                )
            elif resume_years >= jd_years * 0.7:
                # Partial points for close match
                score = 7
            elif resume_years >= jd_years * 0.5:
                score = 5
            else:
                # Heavy penalty for significant gap
                score = 2
                self.breakdown.penalties.append(
                    f"Experience gap: {resume_years} years vs {jd_years} required"
                )
        
        # Check for dynamic domain overlap (using tech tokens from JD)
        jd_tokens = [s.name.lower() for s in self._extract_jd_skills(job_description)]
        overlap = sum(1 for tok in jd_tokens if re.search(r'\b' + re.escape(tok) + r'\b', resume_lower))
        
        if len(jd_tokens) > 0:
            overlap_ratio = overlap / len(jd_tokens)
            score = score + (overlap_ratio * 3) # Up to 3 bonus points for broad tech overlap
            
        self.breakdown.experience_alignment = min(10, score)
    
    def _extract_years_requirement(self, jd_text: str) -> Optional[int]:
        """Extract years of experience requirement from JD"""
        patterns = [
            r"(\d+)\+?\s*(?:years?|yrs?)\s*(?:of\s+)?(?:experience|exp)",
            r"(?:at\s+least|minimum)\s*(\d+)\s*(?:years?|yrs?)",
            r"(\d+)-(\d+)\s*(?:years?|yrs?)"
        ]
        
        for pattern in patterns:
            match = re.search(pattern, jd_text)
            if match:
                return int(match.group(1))
        
        return None
    
    def _extract_resume_years(self, resume_text: str) -> int:
        """
        Estimate years of experience from resume.
        
        FIX: Handles overlaps and gaps by merging date intervals.
        """
        # 1. Explicit mentions (highest priority)
        patterns = [
            r"(\d+)\+?\s*(?:years?|yrs?)\s*(?:of\s+)?(?:experience|exp)",
            r"(?:over|more\s+than)\s+(\d+)\s*(?:years?|yrs?)"
        ]
        
        for pattern in patterns:
            match = re.search(pattern, resume_text, re.I)
            if match:
                return int(match.group(1))
        
        # 2. Date range extraction and merging
        # Patterns for: Jan 2020 - Dec 2022, 2018 - Present, etc.
        months = r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
        date_pattern = rf"(?:({months})\.?\s*)?(\d{{4}})\s*[-–—]\s*(?:(?:({months})\.?\s*)?(\d{{4}})|(present|current|now))"
        
        from datetime import datetime
        current_year = datetime.now().year
        current_month = datetime.now().month
        
        intervals = []
        matches = re.finditer(date_pattern, resume_text, re.I)
        
        month_map = {
            'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
            'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12
        }

        for m in matches:
            start_month_str = m.group(1).lower()[:3] if m.group(1) else "jan"
            start_year = int(m.group(2))
            start_month = month_map.get(start_month_str, 1)
            
            if m.group(5): # "Present"
                end_year = current_year
                end_month = current_month
            else:
                end_month_str = m.group(3).lower()[:3] if m.group(3) else "dec"
                end_year = int(m.group(4)) if m.group(4) else start_year
                end_month = month_map.get(end_month_str, 12)
            
            # Convert to month-index for easier merging
            start_idx = start_year * 12 + (start_month - 1)
            end_idx = end_year * 12 + (end_month - 1)
            
            if start_idx <= end_idx:
                intervals.append([start_idx, end_idx])

        if not intervals:
            return 0
            
        # Merge overlapping intervals
        intervals.sort(key=lambda x: x[0])
        merged = []
        if intervals:
            curr_start, curr_end = intervals[0]
            for i in range(1, len(intervals)):
                next_start, next_end = intervals[i]
                if next_start <= curr_end: # Overlap
                    curr_end = max(curr_end, next_end)
                else:
                    merged.append((curr_start, curr_end))
                    curr_start, curr_end = next_start, next_end
            merged.append((curr_start, curr_end))
            
        total_months = sum((end - start + 1) for start, end in merged)
        return max(0, total_months // 12)
    
    def _calculate_ats_readability(
        self,
        resume_text: str,
        resume_sections: Dict[str, str]
    ):
        """
        Calculate ATS Readability & Structure (10 points max)
        
        ALSO calculates parser_confidence as a MULTIPLIER (0.0-1.0)
        
        Parser confidence issues MULTIPLY DOWN the entire score:
        - 1.0 = Perfect parsing
        - 0.8 = Minor issues
        - 0.5 = Major issues (score halved)
        - 0.3 = Critical issues (70% reduction)
        
        This mimics real ATS: if it can't parse, it can't score.
        """
        score = 10
        
        # Parser confidence starts at 1.0 (perfect)
        confidence = 1.0
        issues = []
        
        # ==================== CRITICAL FAILURES (0.3-0.5 multiplier) ====================
        
        # Check for garbled/unreadable text (PDF extraction failure)
        unreadable_chars = len(re.findall(r'[\ufffd\u0000-\u0008]', resume_text))
        if unreadable_chars > 20:
            confidence *= 0.3
            issues.append(f"CRITICAL: {unreadable_chars} unreadable characters - PDF may be encrypted/image-based")
        elif unreadable_chars > 5:
            confidence *= 0.6
            issues.append(f"Parsing issues: {unreadable_chars} unreadable characters detected")
        
        # Check for extremely short text (likely image-based PDF)
        word_count = len(resume_text.split())
        if word_count < 50:
            confidence *= 0.2
            issues.append(f"CRITICAL: Only {word_count} words extracted - likely image-based PDF")
        elif word_count < 150:
            confidence *= 0.5
            issues.append(f"Very short resume ({word_count} words) - may be parsing issue")
        
        # Check for table remnants (common parsing failure)
        table_patterns = len(re.findall(r'[\t]{2,}|(?:\s{4,}\S+\s{4,}){2,}', resume_text))
        if table_patterns > 10:
            confidence *= 0.6
            issues.append("Table formatting detected - may cause parsing issues")
        
        # ==================== MAJOR ISSUES (0.6-0.8 multiplier) ====================
        
        # Missing standard sections
        standard_sections = ["experience", "skills", "education"]
        found_sections = list(resume_sections.keys())
        missing_standard = 0
        
        for section in standard_sections:
            if not any(section in s for s in found_sections):
                missing_standard += 1
                score -= 3
                self.breakdown.penalties.append(f"Missing standard section: {section}")
        
        if missing_standard == 3:
            confidence *= 0.5
            issues.append("No standard sections detected - ATS may fail to parse")
        elif missing_standard == 2:
            confidence *= 0.7
            issues.append(f"Missing {missing_standard} standard sections")
        elif missing_standard == 1:
            confidence *= 0.9
        
        # Check for contact info
        has_email = re.search(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", resume_text)
        has_phone = re.search(r"[\d\-\(\)\+\s]{10,}", resume_text)
        
        if not has_email:
            score -= 2
            confidence *= 0.9
            issues.append("Missing email address")
            self.breakdown.penalties.append("Missing email address")
        if not has_phone:
            score -= 1
            self.breakdown.penalties.append("Missing phone number")
        
        # ==================== MODERATE ISSUES (0.8-0.95 multiplier) ====================
        
        # Check for bullet points (good parsing indicator)
        has_bullets = "•" in resume_text or "●" in resume_text or re.search(r"^\s*[-*]\s", resume_text, re.MULTILINE)
        if has_bullets:
            self.breakdown.bonuses.append("Uses bullet points for readability")
        else:
            score -= 2
            confidence *= 0.95
        
        # Excessive special characters (complex formatting)
        special_chars = len(re.findall(r"[│║─═┼▪▸►◆★☐☑✓✗✘]", resume_text))
        if special_chars > 20:
            confidence *= 0.7
            issues.append(f"Complex formatting ({special_chars} special chars) may confuse parsers")
            score -= 3
        elif special_chars > 5:
            confidence *= 0.9
            issues.append("Some special formatting characters detected")
            score -= 1
        
        # Multiple columns detection (common parsing issue)
        very_short_lines = len([l for l in resume_text.split('\n') if 5 < len(l.strip()) < 25])
        if very_short_lines > 30:
            confidence *= 0.7
            issues.append("Possible multi-column layout - may cause parsing order issues")
        
        # Excessive blank lines (formatting issue)
        blank_lines = len(re.findall(r'\n\s*\n\s*\n', resume_text))
        if blank_lines > 10:
            confidence *= 0.9
            issues.append("Excessive blank lines may indicate formatting issues")
        
        # ==================== BONUSES ====================
        
        # Well-structured resume bonus
        if len(found_sections) >= 4 and confidence >= 0.9:
            self.breakdown.bonuses.append(f"Well-structured resume with {len(found_sections)} clear sections")
            confidence = min(1.0, confidence * 1.05)  # Small bonus, capped at 1.0
        
        # ==================== APPLY RESULTS ====================
        
        self.breakdown.ats_readability = max(0, score)
        self.breakdown.parser_confidence = max(0.1, min(1.0, confidence))  # Floor at 0.1
        self.breakdown.parser_issues = issues
        
        # Log significant confidence issues
        if confidence < 0.8:
            self.breakdown.penalties.append(
                f"[!] Parser confidence: {int(confidence*100)}% - formatting issues will MULTIPLY DOWN total score"
            )
    
    def _calculate_keyword_density(
        self,
        jd_skills: List[SkillMatch],
        resume_text: str
    ):
        """
        Calculate Keyword Density Control score (5 points max).
        
        FIX: Uses word boundaries and normalized frequency to avoid
        penalizing legitimate focus.
        """
        score = 5
        resume_lower = resume_text.lower()
        
        # We also count total 'meaningful tech words' to normalize
        # but for a resume, we mostly care about individual skill stuffing
        
        for skill in jd_skills:
            if not skill.found:
                continue
            
            # ✅ FIX: Use word boundaries for accurate counting
            count = len(re.findall(r'\b' + re.escape(skill.name.lower()) + r'\b', resume_lower))
            skill.mention_count = count
            
            # Legit focus: 1-4 times is usually normal for a key skill
            # Stuffing: >8 starts looking like an attempt to 'win' the parser
            if count > 10:
                score -= 2
                self.breakdown.penalties.append(
                    f"Extreme keyword stuffing: '{skill.name}' mentioned {count} times"
                )
            elif count > 6:
                score -= 1
                self.breakdown.penalties.append(
                    f"Possible keyword stuffing: '{skill.name}' mentioned {count} times"
                )
            
        # Check for 'Hidden Text' (Keywords in white font or tiny font)
        # This is hard to detect in plain text, but we can look for large
        # blocks of comma-separated keywords at the end of the doc.
        if re.search(r'(?:[A-Za-z+#.]+,[ \t]*){15,}', resume_text[-2000:]):
            score -= 3
            self.breakdown.penalties.append("Suspected keyword block at end of resume (-5 points)")
        words = resume_lower.split()
        if len(words) > 0:
            skill_word_count = sum(
                resume_lower.count(s.name.lower()) 
                for s in jd_skills if s.found
            )
            density = skill_word_count / len(words)
            
            if density > 0.15:  # More than 15% keywords
                score -= 2
                self.breakdown.penalties.append(
                    "Overall keyword density too high - appears unnatural"
                )
        
        self.breakdown.keyword_density = max(0, score)

    def _apply_seniority_constraints(self, resume_text: str, jd_text: str):
        """
        Enforce score ceiling and hard-reject logic based on seniority 
        alignment and critical skill gaps.
        """
        from services.seniority_analyzer import get_seniority_analyzer
        analyzer = get_seniority_analyzer()
        
        # Correct API: three-step seniority analysis
        jd_req = analyzer.extract_jd_requirements(jd_text)
        candidate = analyzer.extract_candidate_seniority(resume_text)
        match = analyzer.compare_seniority(jd_req, candidate)
        
        # Store seniority info in breakdown
        self.breakdown.candidate_level = candidate.level.name
        self.breakdown.required_level = jd_req.level.name
        self.breakdown.experience_gap_years = match.gap_years
        self.breakdown.seniority_ceiling = match.score_ceiling
        
        # 1. Apply score ceiling from seniority analysis
        if match.score_ceiling < 100:
            self.breakdown.penalties.extend(match.adjustments)
        
        # 2. Seniority hard-reject
        if match.hard_reject:
            self.breakdown.hard_reject = True
            self.breakdown.hard_reject_reasons.extend(match.hard_reject_reasons)
        
        # 3. Critical Skill Gap check
        mandatory_missing = len(self.breakdown.missing_mandatory)
        total_mandatory = mandatory_missing + len(self.breakdown.matched_mandatory)
        
        # Critical Gap: Missing >70% of mandatory requirements
        critical_skill_gap = total_mandatory > 0 and (mandatory_missing / total_mandatory) > 0.7
        
        # Compute preliminary score for threshold check
        # (finalize_scores() will do the full calculation including ceiling/multiplier)
        preliminary_score = (
            self.breakdown.core_skill_match +
            self.breakdown.skill_context_quality +
            self.breakdown.experience_alignment +
            self.breakdown.ats_readability +
            self.breakdown.keyword_density
        ) * self.breakdown.parser_confidence
        preliminary_score = min(preliminary_score, match.score_ceiling)
        
        if preliminary_score < 35 or critical_skill_gap or self.breakdown.parser_confidence < 0.4:
            self.breakdown.hard_reject = True
            
            reasons = []
            if preliminary_score < 35: reasons.append("Score below survival threshold (35/100)")
            if critical_skill_gap: reasons.append(f"Missing {mandatory_missing}/{total_mandatory} mandatory skills")
            if self.breakdown.parser_confidence < 0.4: reasons.append("Critical parsing failure / unreadable format")
            
            self.breakdown.hard_reject_reasons.extend(reasons)
            self.breakdown.interpretation = (
                "[REJECT] HARD REJECT: This resume does not meet fundamental criteria. " +
                " | ".join(self.breakdown.hard_reject_reasons)
            )
        
        # Finalize the score state (computes computed_total_score, pass_probability, interpretation)
        self.breakdown.finalize_scores()


# Singleton instance
_ats_scorer = None


def get_ats_scorer() -> ATSScorer:
    """Get or create ATS scorer instance"""
    global _ats_scorer
    if _ats_scorer is None:
        _ats_scorer = ATSScorer()
    return ATSScorer()  # Return new instance for thread safety


def calculate_ats_score(
    resume_text: str,
    job_description: str,
    pre_parsed_sections: Dict[str, str] = None
) -> Dict:
    """
    Calculate ATS compatibility estimate with probability bands.
    
    ✅ 100% RULE-BASED extraction (NO LLM involvement)
    ✅ Deterministic (same input → same output)
    ✅ Transparent (every penalty has a clear rule)
    
    NOTE: This is an ESTIMATE, not a definitive score. Real ATS systems
    (Workday, Greenhouse, Taleo, Lever, etc.) all evaluate differently.
    
    Args:
        resume_text: Full resume text
        job_description: Target job description
        pre_parsed_sections: OPTIONAL — pre-parsed sections from
            EntityResolver.get_sections_dict(). Eliminates redundant re-parsing.
    
    Returns dict with:
    - total_score (0-100) — backward compatibility
    - ats_compatibility_estimate (0-100) — renamed, probabilistic
    - pass_probability — probability band with range
    - interpretation — probabilistic language
    - breakdown (component scores)
    - seniority_analysis
    - parser_analysis
    """
    scorer = get_ats_scorer()
    # ✅ NO external skills! ATS scorer does its own extraction
    # ✅ But sections can be pre-parsed from ResumeParser to avoid duplication
    breakdown = scorer.calculate_score(
        resume_text, job_description,
        pre_parsed_sections=pre_parsed_sections
    )
    
    prob = breakdown.pass_probability
    
    return {
        # Primary output: probabilistic estimate
        "ats_compatibility_estimate": round(breakdown.computed_total_score),
        "pass_probability": {
            "estimate_percent": prob["estimate"],
            "range_low": prob["range_low"],
            "range_high": prob["range_high"],
            "confidence_level": prob["confidence"],
            "risk_level": prob["risk"],
            "disclaimer": "Estimated across common ATS systems (Workday, Greenhouse, Taleo). Actual results vary by vendor, job volume, and employer configuration."
        },
        "interpretation": breakdown.interpretation,
        
        # Backward compatibility — keep 'total_score' for existing consumers
        "total_score": round(breakdown.computed_total_score),
        
        "breakdown": {
            "core_skill_match": round(breakdown.core_skill_match, 1),
            "skill_context_quality": round(breakdown.skill_context_quality, 1),
            "experience_alignment": round(breakdown.experience_alignment, 1),
            "ats_readability": round(breakdown.ats_readability, 1),
            "keyword_density": round(breakdown.keyword_density, 1)
        },
        "max_points": {
            "core_skill_match": 40,
            "skill_context_quality": 20,
            "experience_alignment": 15,
            "ats_readability": 15,
            "keyword_density": 10
        },
        "parser_analysis": {
            "confidence": round(breakdown.parser_confidence, 2),
            "confidence_percent": f"{int(breakdown.parser_confidence * 100)}%",
            "multiplier_effect": f"Score multiplied by {breakdown.parser_confidence:.2f}",
            "issues": breakdown.parser_issues,
            "is_critical": breakdown.parser_confidence < 0.5
        },
        "seniority_analysis": {
            "candidate_level": breakdown.candidate_level,
            "required_level": breakdown.required_level,
            "experience_gap_years": breakdown.experience_gap_years,
            "score_ceiling": breakdown.seniority_ceiling,
            "hard_reject": breakdown.hard_reject,
            "hard_reject_reasons": breakdown.hard_reject_reasons
        },
        "matched_mandatory": breakdown.matched_mandatory,
        "missing_mandatory": breakdown.missing_mandatory,
        "matched_optional": breakdown.matched_optional,
        "penalties": breakdown.penalties,
        "bonuses": breakdown.bonuses
    }
