"""
Seniority & Hard-Reject Logic
==============================

Enforces realistic ATS behavior:
1. Seniority level detection (Junior/Mid/Senior/Lead/Principal)
2. Experience year requirements
3. Hard-reject criteria (instant disqualification)
4. Score ceilings based on seniority mismatch

A junior resume CANNOT score 65+ for a senior JD. Period.
"""

import re
from typing import Dict, List, Tuple, Optional
from dataclasses import dataclass
from enum import IntEnum


class SeniorityLevel(IntEnum):
    """Seniority levels with numeric values for comparison"""
    INTERN = 0
    JUNIOR = 1       # 0-2 years
    MID = 2          # 2-5 years
    SENIOR = 3       # 5-8 years
    LEAD = 4         # 7-10 years
    STAFF = 5        # 8-12 years
    PRINCIPAL = 6    # 10+ years
    DIRECTOR = 7     # 12+ years
    VP = 8           # 15+ years


@dataclass
class SeniorityRequirement:
    """Seniority requirements extracted from JD"""
    level: SeniorityLevel
    min_years: int
    max_years: Optional[int]
    hard_requirements: List[str]  # Must-have or instant reject
    title_keywords: List[str]
    confidence: float


@dataclass
class CandidateSeniority:
    """Candidate's seniority from resume"""
    level: SeniorityLevel
    estimated_years: float
    titles: List[str]
    has_leadership: bool
    has_mentoring: bool
    team_size_managed: int
    confidence: float


@dataclass
class SeniorityMatch:
    """Result of seniority comparison"""
    is_qualified: bool
    score_ceiling: int          # Max score candidate can achieve
    gap_years: float            # Years short of requirement
    gap_levels: int             # Seniority levels short
    hard_reject: bool           # Instant disqualification
    hard_reject_reasons: List[str]
    adjustments: List[str]      # Score adjustments applied


class SeniorityAnalyzer:
    """
    Analyzes seniority requirements and enforces realistic scoring
    """
    
    # Seniority indicators in JD
    SENIORITY_PATTERNS = {
        SeniorityLevel.INTERN: [
            r'\bintern\b', r'\binternship\b', r'\btrainee\b', r'\bapprentice\b'
        ],
        SeniorityLevel.JUNIOR: [
            r'\bjunior\b', r'\bentry[\s-]?level\b', r'\bassociate\b',
            r'\b0[\s-]?[12]\s*years?\b', r'\b1[\s-]?2\s*years?\b',
            r'\bgraduate\b', r'\bfresher\b'
        ],
        SeniorityLevel.MID: [
            r'\bmid[\s-]?level\b', r'\b(?:2|3|4)[\s-]?(?:5|4)\s*years?\b',
            r'\b[23]\+?\s*years?\b'
        ],
        SeniorityLevel.SENIOR: [
            r'\bsenior\b', r'\bsr\.?\b', r'\b(?:5|6|7|8)[\s-]?\+?\s*years?\b',
            r'\b5\+\s*years?\b', r'\bexperienced\b'
        ],
        SeniorityLevel.LEAD: [
            r'\blead\b', r'\bteam\s*lead\b', r'\btech\s*lead\b',
            r'\b(?:7|8|9|10)\+?\s*years?\b'
        ],
        SeniorityLevel.STAFF: [
            r'\bstaff\b', r'\bstaff\s*engineer\b', r'\b(?:8|9|10|11|12)\+?\s*years?\b'
        ],
        SeniorityLevel.PRINCIPAL: [
            r'\bprincipal\b', r'\barchitect\b', r'\b10\+\s*years?\b',
            r'\b(?:10|12|15)\+?\s*years?\b'
        ],
        SeniorityLevel.DIRECTOR: [
            r'\bdirector\b', r'\bhead\s*of\b', r'\b12\+\s*years?\b', r'\b15\+\s*years?\b'
        ],
        SeniorityLevel.VP: [
            r'\bvp\b', r'\bvice\s*president\b', r'\bc(?:-| )?(?:level|suite)\b', r'\bchief\b'
        ]
    }
    
    # Experience year ranges for each level
    LEVEL_YEAR_RANGES = {
        SeniorityLevel.INTERN: (0, 0),
        SeniorityLevel.JUNIOR: (0, 2),
        SeniorityLevel.MID: (2, 5),
        SeniorityLevel.SENIOR: (5, 8),
        SeniorityLevel.LEAD: (7, 10),
        SeniorityLevel.STAFF: (8, 12),
        SeniorityLevel.PRINCIPAL: (10, 15),
        SeniorityLevel.DIRECTOR: (12, 20),
        SeniorityLevel.VP: (15, 30)
    }
    
    # Hard-reject keywords
    HARD_REQUIREMENTS = {
        "degree": [r'\brequired\s*:?\s*(?:bachelor|master|phd|degree)\b',
                   r'\bmust\s*have\s*(?:a\s+)?(?:bachelor|master|degree)\b'],
        "clearance": [r'\bsecurity\s*clearance\s*required\b', r'\bmust\s*have\s*clearance\b'],
        "certification": [r'\bcertification\s*required\b', r'\bmust\s*be\s*certified\b'],
        "visa": [r'\bmust\s*be\s*authorized\b', r'\bno\s*visa\s*sponsorship\b'],
        "location": [r'\bmust\s*be\s*located\b', r'\bon[\s-]?site\s*required\b'],
    }
    
    # Leadership indicators
    LEADERSHIP_PATTERNS = [
        r'\bled\s*(?:a\s+)?team\b', r'\bmanaged\s*\d+\b', r'\bmentored\b',
        r'\bsupervised\b', r'\breported\s*to\s*(?:me|direct)\b',
        r'\bdirect\s*reports?\b', r'\bteam\s*of\s*\d+\b'
    ]
    
    def extract_jd_requirements(self, job_description: str) -> SeniorityRequirement:
        """Extract seniority requirements from job description"""
        jd_lower = job_description.lower()
        
        # Detect seniority level
        detected_level = SeniorityLevel.MID  # Default
        level_confidence = 0.5
        
        for level, patterns in self.SENIORITY_PATTERNS.items():
            for pattern in patterns:
                if re.search(pattern, jd_lower):
                    if level > detected_level or level_confidence < 0.8:
                        detected_level = level
                        level_confidence = 0.9
                    break
        
        # Extract minimum years
        min_years = self._extract_min_years(jd_lower)
        if min_years is None:
            min_years = self.LEVEL_YEAR_RANGES.get(detected_level, (0, 5))[0]
        
        # Adjust level based on years if inconsistent
        if min_years >= 10 and detected_level < SeniorityLevel.PRINCIPAL:
            detected_level = SeniorityLevel.PRINCIPAL
        elif min_years >= 7 and detected_level < SeniorityLevel.LEAD:
            detected_level = SeniorityLevel.LEAD
        elif min_years >= 5 and detected_level < SeniorityLevel.SENIOR:
            detected_level = SeniorityLevel.SENIOR
        
        # Extract hard requirements
        hard_reqs = self._extract_hard_requirements(jd_lower)
        
        # Extract title keywords
        titles = self._extract_title_keywords(job_description)
        
        return SeniorityRequirement(
            level=detected_level,
            min_years=min_years,
            max_years=None,
            hard_requirements=hard_reqs,
            title_keywords=titles,
            confidence=level_confidence
        )
    
    def extract_candidate_seniority(self, resume_text: str) -> CandidateSeniority:
        """Extract candidate's seniority from resume"""
        resume_lower = resume_text.lower()
        
        # Estimate years of experience
        years = self._estimate_experience_years(resume_text)
        
        # Detect level from titles
        detected_level = self._detect_level_from_titles(resume_lower)
        
        # Adjust based on years
        if detected_level == SeniorityLevel.MID:  # Default, adjust based on years
            if years >= 10:
                detected_level = SeniorityLevel.PRINCIPAL
            elif years >= 7:
                detected_level = SeniorityLevel.LEAD
            elif years >= 5:
                detected_level = SeniorityLevel.SENIOR
            elif years >= 2:
                detected_level = SeniorityLevel.MID
            elif years >= 0.5:
                detected_level = SeniorityLevel.JUNIOR
            else:
                detected_level = SeniorityLevel.INTERN
        
        # Check for leadership experience
        has_leadership = any(re.search(p, resume_lower) for p in self.LEADERSHIP_PATTERNS)
        
        # Extract team size
        team_size = self._extract_team_size(resume_lower)
        
        # Extract titles
        titles = self._extract_resume_titles(resume_text)
        
        return CandidateSeniority(
            level=detected_level,
            estimated_years=years,
            titles=titles,
            has_leadership=has_leadership,
            has_mentoring='mentor' in resume_lower,
            team_size_managed=team_size,
            confidence=0.8 if years > 0 else 0.5
        )
    
    def compare_seniority(
        self, 
        jd_req: SeniorityRequirement, 
        candidate: CandidateSeniority
    ) -> SeniorityMatch:
        """
        Compare candidate seniority vs JD requirements
        
        Returns match result with score ceiling and potential hard-rejects
        """
        hard_reject = False
        hard_reject_reasons = []
        adjustments = []
        
        # Calculate gaps
        gap_years = max(0, jd_req.min_years - candidate.estimated_years)
        gap_levels = max(0, int(jd_req.level) - int(candidate.level))
        
        # Determine score ceiling based on seniority gap
        if gap_levels == 0:
            score_ceiling = 100  # Qualified at same level
        elif gap_levels == 1:
            score_ceiling = 75   # One level below, might stretch
            adjustments.append(f"One level below required ({candidate.level.name} vs {jd_req.level.name}): ceiling 75")
        elif gap_levels == 2:
            score_ceiling = 55   # Two levels below, borderline
            adjustments.append(f"Two levels below required: ceiling 55")
        else:
            score_ceiling = 35   # Severely underqualified
            hard_reject = True
            hard_reject_reasons.append(
                f"Seniority gap too large: Candidate is {candidate.level.name}, JD requires {jd_req.level.name}"
            )
        
        # Year-based ceiling adjustments
        if gap_years >= 5:
            hard_reject = True
            hard_reject_reasons.append(
                f"Experience gap: {gap_years:.0f} years short of {jd_req.min_years} year requirement"
            )
            score_ceiling = min(score_ceiling, 30)
        elif gap_years >= 3:
            score_ceiling = min(score_ceiling, 50)
            adjustments.append(f"Experience gap of {gap_years:.0f} years: ceiling 50")
        elif gap_years >= 1:
            score_ceiling = min(score_ceiling, 70)
            adjustments.append(f"Experience gap of {gap_years:.0f} year(s): ceiling 70")
        
        # Leadership requirement check
        if jd_req.level >= SeniorityLevel.LEAD and not candidate.has_leadership:
            score_ceiling = min(score_ceiling, 60)
            adjustments.append("No leadership experience for lead+ role: ceiling 60")
        
        # Check overqualification (optional - some companies care)
        if int(candidate.level) > int(jd_req.level) + 2:
            adjustments.append(f"Potentially overqualified: {candidate.level.name} for {jd_req.level.name} role")
        
        is_qualified = not hard_reject and score_ceiling >= 50
        
        return SeniorityMatch(
            is_qualified=is_qualified,
            score_ceiling=score_ceiling,
            gap_years=gap_years,
            gap_levels=gap_levels,
            hard_reject=hard_reject,
            hard_reject_reasons=hard_reject_reasons,
            adjustments=adjustments
        )
    
    def _extract_min_years(self, text: str) -> Optional[int]:
        """Extract minimum years requirement from text"""
        # Patterns like "5+ years", "minimum 5 years", "at least 5 years"
        patterns = [
            r'(\d+)\+?\s*years?\s*(?:of\s+)?experience',
            r'minimum\s*(?:of\s+)?(\d+)\s*years?',
            r'at\s*least\s*(\d+)\s*years?',
            r'(\d+)\s*-\s*\d+\s*years?',  # Takes the lower bound
        ]
        
        for pattern in patterns:
            match = re.search(pattern, text)
            if match:
                return int(match.group(1))
        
        return None
    
    def _estimate_experience_years(self, resume_text: str) -> float:
        """Estimate total years of experience from resume"""
        from datetime import datetime
        current_year = datetime.now().year
        
        # 1. Find Year Ranges: 2018-2023, '18-'22, 2020 - Present
        year_pattern = r'\b(20\d{2}|19\d{2}|\'\d{2})\b\s*[-–]\s*\b(20\d{2}|19\d{2}|\'\d{2}|present|current|now)\b'
        matches = re.findall(year_pattern, resume_text.lower())
        
        # 2. Extract Duration Phrases: "5 years", "3 years 6 months"
        duration_pattern = r'(\d+)\s*years?\s*(?:and\s*)?(\d+)?\s*(?:months?)?'
        durations = re.findall(duration_pattern, resume_text.lower()[:3000]) # Focus on summary/top

        unique_years = set()
        total_span = 0
        
        for start_str, end_str in matches:
            try:
                # Normalize '18 to 2018
                def norm_yr(s):
                    if s.startswith("'"): return int("20" + s[1:])
                    return int(s)

                if end_str in ['present', 'current', 'now']:
                    end_year = current_year
                else:
                    end_year = norm_yr(end_str)
                
                start_year = norm_yr(start_str)
                span = end_year - start_year
                if 0 < span < 50: # Sanity check
                    total_span += span
            except: continue
            
        # 3. Explicit Mentions
        explicit_years = 0
        explicit_pattern = r'(\d+)\+?\s*years?\s*(?:of\s+)?(?:experience|exp|industry)'
        match = re.search(explicit_pattern, resume_text.lower())
        if match:
            explicit_years = int(match.group(1))
        
        final_years = max(total_span, explicit_years)
        return float(final_years)
    
    def _detect_level_from_titles(self, text: str) -> SeniorityLevel:
        """Detect seniority level from job titles in resume"""
        # Check from highest to lowest
        for level in reversed(list(SeniorityLevel)):
            patterns = self.SENIORITY_PATTERNS.get(level, [])
            for pattern in patterns:
                if re.search(pattern, text):
                    return level
        
        return SeniorityLevel.MID  # Default
    
    def _extract_hard_requirements(self, text: str) -> List[str]:
        """Extract hard requirements from JD"""
        hard_reqs = []
        
        for req_type, patterns in self.HARD_REQUIREMENTS.items():
            for pattern in patterns:
                if re.search(pattern, text):
                    hard_reqs.append(req_type)
                    break
        
        return hard_reqs
    
    def _extract_title_keywords(self, text: str) -> List[str]:
        """Extract title keywords from JD"""
        title_patterns = [
            r'(software\s+engineer)', r'(data\s+scientist)', r'(ml\s+engineer)',
            r'(product\s+manager)', r'(frontend\s+developer)', r'(backend\s+developer)',
            r'(devops\s+engineer)', r'(data\s+engineer)', r'(full[\s-]?stack)'
        ]
        
        titles = []
        text_lower = text.lower()
        for pattern in title_patterns:
            if re.search(pattern, text_lower):
                match = re.search(pattern, text_lower)
                titles.append(match.group(1))
        
        return titles
    
    def _extract_resume_titles(self, text: str) -> List[str]:
        """Extract job titles from resume"""
        # Common title patterns
        title_patterns = [
            r'(senior\s+\w+\s+engineer)',
            r'(lead\s+\w+)',
            r'(staff\s+\w+)',
            r'(principal\s+\w+)',
            r'(software\s+engineer)',
            r'(data\s+scientist)',
            r'(machine\s+learning\s+engineer)',
        ]
        
        titles = []
        text_lower = text.lower()
        for pattern in title_patterns:
            matches = re.findall(pattern, text_lower)
            titles.extend(matches)
        
        return list(set(titles))[:5]  # Limit to 5
    
    def _extract_team_size(self, text: str) -> int:
        """Extract team size managed from resume"""
        patterns = [
            r'team\s*of\s*(\d+)',
            r'managed\s*(\d+)',
            r'(\d+)\s*direct\s*reports?',
            r'led\s*(?:a\s*)?team\s*of\s*(\d+)'
        ]
        
        max_size = 0
        for pattern in patterns:
            match = re.search(pattern, text)
            if match:
                size = int(match.group(1))
                max_size = max(max_size, size)
        
        return max_size


# Singleton
_analyzer = None

def get_seniority_analyzer() -> SeniorityAnalyzer:
    """Get or create seniority analyzer"""
    global _analyzer
    if _analyzer is None:
        _analyzer = SeniorityAnalyzer()
    return _analyzer
