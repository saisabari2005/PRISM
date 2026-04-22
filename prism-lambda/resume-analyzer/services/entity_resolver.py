"""
Unified Entity Resolver
========================
Single source of truth for entity extraction across the resume analysis pipeline.

ARCHITECTURE:
    Parser      → provides STRUCTURE (sections, boundaries, raw text)
    NER         → provides ENTITY EXTRACTION (skills, names, companies, contact)
    Resolver    → MERGES both, resolves conflicts, produces canonical output

Before this module, entities were extracted independently in:
  - parser.py          (regex for email, phone, name, skills, sections)
  - ensemble_ner.py    (BERT+spaCy+pattern for email, phone, name, skills, companies)
  - local_ner.py       (regex fallback for email, phone, linkedin, github)
  - ats_scorer.py      (its own section parsing and skill extraction)
  - ai_analyzer.py     (LLM extracts skills, sections, contact info)

This module eliminates that duplication by:
  1. Parser extracts sections/boundaries ONCE
  2. NER extracts entities ONCE (using parser boundaries for context)
  3. This resolver merges, deduplicates, and produces canonical ParsedResume

Consumers (ats_scorer, deterministic_scorer, routers) import from HERE.
"""
import logging
from typing import Dict, List, Optional, Any
from dataclasses import asdict

logger = logging.getLogger(__name__)


class EntityResolver:
    """
    Merges parser structural output with NER entity output into a unified result.
    
    Design:
        - Parser is ALWAYS run (it provides sections and text extraction)
        - NER is run OPTIONALLY (it enriches with ML-backed entity detection)
        - When both provide the same entity (e.g., email), NER wins if confident
        - Parser wins for structural info (sections, boundaries)
    """
    
    # Confidence threshold: NER entity must be this confident to override parser
    NER_OVERRIDE_THRESHOLD = 0.80
    
    @classmethod
    def resolve(
        cls,
        parsed_resume,  # ParsedResume from parser.py
        ner_entities: Optional[Dict[str, List[Any]]] = None,
    ):
        """
        Merge parser + NER results into a canonical ParsedResume.
        
        Args:
            parsed_resume: Structural parse result from ResumeParser.parse_resume()
            ner_entities: Grouped entities from EnsembleNER.extract_grouped()
                          Format: {"SKILLS": [...], "EMAIL_ADDRESS": [...], ...}
        
        Returns:
            The same ParsedResume, enriched with NER data.
            Modifications are IN-PLACE for efficiency.
        """
        if not ner_entities:
            return parsed_resume
        
        # -----------------------------------------------------------------
        # 1. CONTACT INFO — NER validates or fills gaps in parser output
        # -----------------------------------------------------------------
        cls._resolve_contact(parsed_resume, ner_entities)
        
        # -----------------------------------------------------------------
        # 2. NAME — NER validates parser's heuristic name guess
        # -----------------------------------------------------------------
        cls._resolve_name(parsed_resume, ner_entities)
        
        # -----------------------------------------------------------------
        # 3. SKILLS — Union of parser's section-based skills + NER's ML-detected skills
        # -----------------------------------------------------------------
        cls._resolve_skills(parsed_resume, ner_entities)
        
        # -----------------------------------------------------------------
        # 4. COMPANIES — NER enriches parser's work experience entries
        # -----------------------------------------------------------------
        cls._resolve_companies(parsed_resume, ner_entities)
        
        return parsed_resume
    
    @classmethod
    def _resolve_contact(cls, parsed, ner_entities: Dict[str, List]):
        """
        Contact info resolution strategy:
        - If parser found it AND NER found the same → keep parser (already correct)
        - If parser found it AND NER found something different → keep parser
          (parser uses anchored regex, more precise for contact)
        - If parser DIDN'T find it AND NER did → use NER (gap fill)
        """
        # Email
        ner_emails = ner_entities.get("EMAIL_ADDRESS", [])
        if not parsed.email and ner_emails:
            parsed.email = ner_emails[0] if isinstance(ner_emails[0], str) else ner_emails[0].get("text", "")
            logger.debug(f"EntityResolver: NER filled missing email: {parsed.email}")
        
        # Phone
        ner_phones = ner_entities.get("PHONE", [])
        if not parsed.phone and ner_phones:
            phone = ner_phones[0] if isinstance(ner_phones[0], str) else ner_phones[0].get("text", "")
            parsed.phone = phone
            logger.debug(f"EntityResolver: NER filled missing phone: {parsed.phone}")
        
        # LinkedIn
        ner_urls = ner_entities.get("URL", [])
        if not parsed.linkedin:
            for url in ner_urls:
                url_text = url if isinstance(url, str) else url.get("text", "")
                if "linkedin.com" in url_text.lower():
                    parsed.linkedin = url_text
                    logger.debug(f"EntityResolver: NER filled missing LinkedIn: {parsed.linkedin}")
                    break
        
        # GitHub
        if not parsed.github:
            for url in ner_urls:
                url_text = url if isinstance(url, str) else url.get("text", "")
                if "github.com" in url_text.lower():
                    parsed.github = url_text
                    logger.debug(f"EntityResolver: NER filled missing GitHub: {parsed.github}")
                    break
    
    @classmethod
    def _resolve_name(cls, parsed, ner_entities: Dict[str, List]):
        """
        Name resolution:
        - Parser uses heuristic (first capitalized line) — fragile
        - NER uses trained models (BERT, spaCy) — more accurate for edge cases
        - If NER found a name with high confidence, prefer it
        - If NER didn't find one, keep parser's guess
        """
        ner_names = ner_entities.get("NAME", [])
        if not ner_names:
            return
        
        # NER names can be strings or dicts with text/score
        best_name = None
        best_score = 0.0
        
        for name in ner_names:
            if isinstance(name, str):
                best_name = name
                best_score = 0.9  # Default high confidence for NER
                break
            elif isinstance(name, dict):
                score = name.get("score", 0.0)
                text = name.get("text", "")
                if score > best_score and text:
                    best_name = text
                    best_score = score
        
        if best_name and best_score >= cls.NER_OVERRIDE_THRESHOLD:
            if parsed.name and parsed.name.lower() != best_name.lower():
                logger.debug(
                    f"EntityResolver: NER name '{best_name}' (score={best_score:.2f}) "
                    f"overrides parser name '{parsed.name}'"
                )
            parsed.name = best_name
        elif not parsed.name and best_name:
            parsed.name = best_name
            logger.debug(f"EntityResolver: NER filled missing name: {parsed.name}")
    
    @classmethod
    def _resolve_skills(cls, parsed, ner_entities: Dict[str, List]):
        """
        Skills resolution:
        - Parser: splits skills section by delimiters (bullet points, commas)
        - NER: uses BERT+spaCy+phrase matching across ENTIRE text
        - Strategy: UNION of both, deduplicated by normalized text
        
        Parser skills are trusted (explicit section), NER adds skills
        mentioned in experience/project descriptions that parser missed.
        """
        ner_skills = ner_entities.get("SKILLS", [])
        if not ner_skills:
            return
        
        # Normalize existing parser skills for dedup
        existing_normalized = {s.lower().strip() for s in parsed.skills}
        
        added = 0
        for skill in ner_skills:
            skill_text = skill if isinstance(skill, str) else skill.get("text", "")
            if not skill_text:
                continue
            
            normalized = skill_text.lower().strip()
            if normalized not in existing_normalized and len(normalized) >= 2:
                parsed.skills.append(skill_text)
                existing_normalized.add(normalized)
                added += 1
        
        if added > 0:
            logger.debug(f"EntityResolver: NER added {added} skills not found in skills section")
    
    @classmethod
    def _resolve_companies(cls, parsed, ner_entities: Dict[str, List]):
        """
        Company resolution:
        - Parser: extracts company from work experience entries (heuristic)
        - NER: identifies COMPANIES_WORKED_AT via trained models
        - Strategy: If parser has an experience entry with an empty company field,
                    and NER found a company name, try to match them
        """
        ner_companies = ner_entities.get("COMPANIES_WORKED_AT", [])
        if not ner_companies or not parsed.experience:
            return
        
        # Collect NER company names
        company_names = []
        for c in ner_companies:
            if isinstance(c, str):
                company_names.append(c)
            elif isinstance(c, dict):
                company_names.append(c.get("text", ""))
        
        company_names = [c for c in company_names if c]
        
        # Fill empty company fields in experience entries
        unfilled_exps = [exp for exp in parsed.experience if not exp.company]
        
        for i, exp in enumerate(unfilled_exps):
            if i < len(company_names):
                exp.company = company_names[i]
                logger.debug(f"EntityResolver: NER filled company for experience entry: {exp.company}")
    
    @classmethod
    def get_section_text(cls, parsed_resume, section_name: str) -> str:
        """
        Provide section text to external consumers (e.g., ATS scorer).
        
        This is the KEY integration point: instead of ATS scorer re-parsing
        sections, it calls this method to get the parser's section output.
        """
        # Map common section aliases to canonical names
        aliases = {
            'skills': 'skills',
            'technical skills': 'skills',
            'core skills': 'skills',
            'experience': 'experience',
            'work experience': 'experience',
            'professional experience': 'experience',
            'summary': 'summary',
            'professional summary': 'summary',
            'education': 'education',
            'projects': 'projects',
            'certifications': 'certifications',
        }
        
        canonical = aliases.get(section_name.lower(), section_name.lower())
        
        if canonical == 'skills' and parsed_resume.skills:
            return ', '.join(parsed_resume.skills)
        elif canonical == 'summary' and parsed_resume.summary:
            return parsed_resume.summary
        elif canonical == 'experience' and parsed_resume.experience:
            parts = []
            for exp in parsed_resume.experience:
                parts.append(f"{exp.company} {exp.role} {exp.start_date}-{exp.end_date}")
                if exp.description:
                    parts.append(exp.description)
            return '\n'.join(parts)
        elif canonical == 'education' and parsed_resume.education:
            parts = []
            for edu in parsed_resume.education:
                parts.append(f"{edu.degree} {edu.institution} {edu.year}")
            return '\n'.join(parts)
        elif canonical == 'certifications' and parsed_resume.certifications:
            return '\n'.join(parsed_resume.certifications)
        elif canonical == 'projects' and parsed_resume.projects:
            return '\n'.join(parsed_resume.projects)
        
        return ""
    
    @classmethod
    def get_sections_dict(cls, parsed_resume) -> Dict[str, str]:
        """
        Return all sections as a dict, compatible with ATS scorer's expected format.
        
        This replaces ATSScorer._parse_resume_sections() — no more re-parsing.
        """
        sections = {}
        
        if parsed_resume.summary:
            sections['summary'] = parsed_resume.summary
        
        if parsed_resume.skills:
            sections['skills'] = ', '.join(parsed_resume.skills)
        
        if parsed_resume.experience:
            parts = []
            for exp in parsed_resume.experience:
                entry = f"{exp.company} | {exp.role} | {exp.start_date}-{exp.end_date}"
                if exp.description:
                    entry += "\n" + exp.description
                parts.append(entry)
            sections['experience'] = '\n\n'.join(parts)
        
        if parsed_resume.education:
            parts = []
            for edu in parsed_resume.education:
                entry = f"{edu.degree}"
                if edu.institution:
                    entry += f" | {edu.institution}"
                if edu.year:
                    entry += f" | {edu.year}"
                parts.append(entry)
            sections['education'] = '\n'.join(parts)
        
        if parsed_resume.certifications:
            sections['certifications'] = '\n'.join(parsed_resume.certifications)
        
        if parsed_resume.projects:
            sections['projects'] = '\n'.join(parsed_resume.projects)
        
        return sections
    
    @classmethod
    def to_flat_dict(cls, parsed_resume) -> Dict[str, Any]:
        """
        Convert ParsedResume to a flat dictionary for JSON serialization.
        Includes all resolved entities.
        """
        return asdict(parsed_resume)


# Singleton resolver
entity_resolver = EntityResolver()
