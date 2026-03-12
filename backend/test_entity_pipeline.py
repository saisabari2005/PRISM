"""
Integration test for the unified entity extraction pipeline.
Tests: parser, entity_resolver, and ATS scorer integration.
"""
import sys
sys.path.insert(0, '.')

RESUME = """
Jane Doe
jane.doe@example.com
(555) 123-4567
linkedin.com/in/janedoe
github.com/janedoe

PROFESSIONAL SUMMARY
Experienced software engineer with 8 years of experience.

TECHNICAL SKILLS
Python, JavaScript, React, Docker, Kubernetes, PostgreSQL, AWS

WORK EXPERIENCE
Senior Software Engineer | Google | Jan 2020 - Present
- Led team of 5 engineers on cloud platform migration
- Reduced deployment time by 40% using CI/CD pipelines

Software Engineer | Microsoft | Mar 2016 - Dec 2019
- Built microservices architecture serving 1M+ users

EDUCATION
Bachelor of Science in Computer Science
Stanford University | 2016
GPA: 3.8/4.0
"""

JD = "Looking for Senior Software Engineer with Python, Docker, AWS experience. Must have microservices experience."


def test_parser_standalone():
    from services.parser import ResumeParser
    parsed = ResumeParser.parse_resume_text(RESUME)
    
    assert parsed.name == "Jane Doe", f"Expected 'Jane Doe', got '{parsed.name}'"
    assert parsed.email == "jane.doe@example.com", f"Expected email, got '{parsed.email}'"
    assert parsed.phone, f"Expected phone, got '{parsed.phone}'"
    assert len(parsed.skills) >= 5, f"Expected 5+ skills, got {parsed.skills}"
    assert 'skills' in parsed.sections_found, f"Expected 'skills' section, got {parsed.sections_found}"
    assert 'experience' in parsed.sections_found, f"Expected 'experience' section"
    print(f"  Name: {parsed.name}")
    print(f"  Email: {parsed.email}")
    print(f"  Skills ({len(parsed.skills)}): {parsed.skills}")
    print(f"  Sections: {parsed.sections_found}")
    print(f"  Experience entries: {len(parsed.experience)}")
    return parsed


def test_entity_resolver(parsed):
    from services.entity_resolver import EntityResolver
    
    # Test sections dict
    sections = EntityResolver.get_sections_dict(parsed)
    assert 'skills' in sections, f"Expected 'skills' in sections dict, got {list(sections.keys())}"
    print(f"  Sections dict keys: {list(sections.keys())}")
    
    # Test NER merge
    original_skill_count = len(parsed.skills)
    ner_entities = {
        'SKILLS': ['TypeScript', 'GraphQL', 'Python'],  # Python already exists
        'COMPANIES_WORKED_AT': ['Google', 'Microsoft'],
        'NAME': ['Jane Doe'],
    }
    EntityResolver.resolve(parsed, ner_entities)
    
    # Python should NOT be duplicated
    python_count = sum(1 for s in parsed.skills if s.lower() == 'python')
    assert python_count == 1, f"Python duplicated! Count={python_count}, skills={parsed.skills}"
    
    # TypeScript and GraphQL should be added
    assert any('typescript' in s.lower() for s in parsed.skills), "TypeScript not added"
    assert any('graphql' in s.lower() for s in parsed.skills), "GraphQL not added"
    
    print(f"  Skills after NER merge ({len(parsed.skills)}): {parsed.skills}")
    print(f"  Added {len(parsed.skills) - original_skill_count} new skills from NER")
    
    return sections


def test_ats_with_preparsed(sections):
    from services.ats_scorer import calculate_ats_score
    
    result = calculate_ats_score(RESUME, JD, pre_parsed_sections=sections)
    score = result['total_score']
    assert 0 <= score <= 100, f"Score out of range: {score}"
    print(f"  ATS Score: {score}/100")
    interp = result['interpretation'][:100].encode('ascii', errors='replace').decode('ascii')
    print(f"  Interpretation: {interp}...")
    
    # Also test backward compat (no pre_parsed_sections)
    result2 = calculate_ats_score(RESUME, JD)
    score2 = result2['total_score']
    assert 0 <= score2 <= 100, f"Score2 out of range: {score2}"
    print(f"  ATS Score (backward compat): {score2}/100")


def test_parse_with_ner():
    from services.parser import ResumeParser
    
    parsed = ResumeParser.parse_with_ner(RESUME)
    assert parsed.name, "Name should be extracted"
    assert parsed.email, "Email should be extracted"
    assert parsed.skills, "Skills should be extracted"
    print(f"  Name: {parsed.name}")
    print(f"  Skills ({len(parsed.skills)}): {parsed.skills[:10]}")
    print(f"  Parse warnings: {parsed.parse_warnings}")


if __name__ == '__main__':
    print("=" * 60)
    print("TEST 1: Parser standalone")
    print("=" * 60)
    parsed = test_parser_standalone()
    print("PASSED\n")
    
    print("=" * 60)
    print("TEST 2: EntityResolver (merge + dedup)")
    print("=" * 60)
    sections = test_entity_resolver(parsed)
    print("PASSED\n")
    
    print("=" * 60)
    print("TEST 3: ATS scorer with pre-parsed sections")
    print("=" * 60)
    test_ats_with_preparsed(sections)
    print("PASSED\n")
    
    print("=" * 60)
    print("TEST 4: Full pipeline (parse_with_ner)")
    print("=" * 60)
    test_parse_with_ner()
    print("PASSED\n")
    
    print("=" * 60)
    print("ALL TESTS PASSED!")
    print("=" * 60)
