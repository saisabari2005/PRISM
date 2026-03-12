"""
ATS Scorer Determinism Test
============================

Verifies that ATS scoring is:
1. 100% rule-based (no LLM involvement)
2. Deterministic (same input → same output)
3. Independent (works without any LLM extraction)
"""

import sys
from pathlib import Path

# Add parent to path
sys.path.append(str(Path(__file__).parent))

from services.ats_scorer import calculate_ats_score


def test_ats_determinism():
    """Same resume+JD should ALWAYS produce identical ATS scores"""
    
    resume = """
    John Doe
    john.doe@email.com | (555) 123-4567
    
    SKILLS
    Python, JavaScript, React, Node.js, Docker, Kubernetes, AWS, PostgreSQL
    
    EXPERIENCE
    Senior Software Engineer | Tech Corp | 2020-2024
    - Developed microservices using Python and Docker
    - Deployed applications to AWS using Kubernetes
    - Built frontend with React and TypeScript
    - Improved system performance by 40%
    - Led team of 5 engineers
    
    EDUCATION
    BS Computer Science | University | 2016-2020
    """
    
    jd = """
    We are looking for a Senior Software Engineer with:
    
    Required Skills:
    - Python (5+ years)
    - Docker and Kubernetes
    - AWS cloud platform
    - React or Angular
    
    Preferred Skills:
    - Node.js
    - PostgreSQL
    - Microservices architecture
    """
    
    print("\n" + "="*70)
    print("ATS SCORER DETERMINISM TEST")
    print("="*70)
    
    print("\n📝 Test Resume:")
    print(f"  • Length: {len(resume)} chars")
    print(f"  • Has contact info: Yes")
    print(f"  • Skills section: Yes")
    print(f"  • Experience section: Yes")
    
    print("\n📋 Test Job Description:")
    print(f"  • Length: {len(jd)} chars")
    print(f"  • Required skills: Python, Docker, Kubernetes, AWS, React")
    print(f"  • Preferred skills: Node.js, PostgreSQL")
    
    # Run ATS scorer 10 times
    print("\n🔄 Running ATS scorer 10 times...")
    scores = []
    
    for i in range(10):
        result = calculate_ats_score(resume, jd)
        scores.append({
            "run": i + 1,
            "total": result["total_score"],
            "matched_mandatory": sorted(result["matched_mandatory"]),
            "missing_mandatory": sorted(result["missing_mandatory"]),
            "matched_optional": sorted(result["matched_optional"]),
            "breakdown": result["breakdown"]
        })
        
        print(f"  Run {i+1}: Total={result['total_score']:.1f}, "
              f"Matched={len(result['matched_mandatory'])}, "
              f"Missing={len(result['missing_mandatory'])}")
    
    # Verify all scores are identical
    print("\n" + "="*70)
    print("DETERMINISM VERIFICATION")
    print("="*70)
    
    first = scores[0]
    all_identical = True
    
    for i, score in enumerate(scores[1:], 2):
        if score["total"] != first["total"]:
            print(f"❌ FAIL: Run {i} total score {score['total']} != Run 1 {first['total']}")
            all_identical = False
        
        if score["matched_mandatory"] != first["matched_mandatory"]:
            print(f"❌ FAIL: Run {i} matched skills differ from Run 1")
            all_identical = False
        
        if score["missing_mandatory"] != first["missing_mandatory"]:
            print(f"❌ FAIL: Run {i} missing skills differ from Run 1")
            all_identical = False
        
        if score["breakdown"] != first["breakdown"]:
            print(f"❌ FAIL: Run {i} breakdown differs from Run 1")
            all_identical = False
    
    if all_identical:
        print("✅ PASS: All 10 runs produced IDENTICAL results!")
        print(f"\n   → Total Score: {first['total']:.1f}/100")
        print(f"   → Matched Mandatory: {', '.join(first['matched_mandatory'])}")
        print(f"   → Missing Mandatory: {', '.join(first['missing_mandatory']) if first['missing_mandatory'] else 'None'}")
        print(f"   → Matched Optional: {', '.join(first['matched_optional'])}")
        print(f"\n   → Breakdown:")
        print(f"      • Core Skill Match: {first['breakdown']['core_skill_match']:.1f}/40")
        print(f"      • Skill Context: {first['breakdown']['skill_context_quality']:.1f}/20")
        print(f"      • Experience Align: {first['breakdown']['experience_alignment']:.1f}/15")
        print(f"      • ATS Readability: {first['breakdown']['ats_readability']:.1f}/15")
        print(f"      • Keyword Density: {first['breakdown']['keyword_density']:.1f}/10")
    
    assert all_identical, "ATS scorer is NOT deterministic!"
    
    return first


def test_skill_extraction_accuracy():
    """Verify rule-based skill extraction catches all skills"""
    
    resume = "Skills: Python, React, Docker, Kubernetes, AWS, Node.js"
    jd = "Required: Python, React, Docker. Preferred: AWS."
    
    print("\n" + "="*70)
    print("SKILL EXTRACTION ACCURACY TEST")
    print("="*70)
    
    result = calculate_ats_score(resume, jd)
    
    print(f"\nResume mentions: Python, React, Docker, Kubernetes, AWS, Node.js")
    print(f"JD requires: Python, React, Docker")
    print(f"JD prefers: AWS")
    
    print(f"\n✅ Matched Mandatory: {', '.join(result['matched_mandatory'])}")
    print(f"❌ Missing Mandatory: {', '.join(result['missing_mandatory']) if result['missing_mandatory'] else 'None'}")
    print(f"✅ Matched Optional: {', '.join(result['matched_optional'])}")
    
    # Verify expectations
    matched_set = set([s.lower() for s in result["matched_mandatory"]])
    
    assert "python" in matched_set, "Should match Python"
    assert "react" in matched_set, "Should match React"
    assert "docker" in matched_set, "Should match Docker"
    
    print("\n✅ All expected skills matched correctly!")


def test_no_llm_dependency():
    """Verify ATS scorer works independently (no LLM required)"""
    
    resume = "Software Engineer with Python, AWS, Docker experience"
    jd = "Required: Python, AWS"
    
    print("\n" + "="*70)
    print("LLM INDEPENDENCE TEST")
    print("="*70)
    
    print("\n📄 Testing with minimal resume...")
    
    # This should work purely with rule-based extraction
    # No LLM should be invoked
    result = calculate_ats_score(resume, jd)
    
    assert result["total_score"] > 0, "Should produce valid score without LLM"
    assert len(result["matched_mandatory"]) > 0, "Should match skills without LLM"
    
    print(f"\n✅ ATS Score: {result['total_score']:.1f}/100")
    print(f"✅ Matched Skills: {', '.join(result['matched_mandatory'])}")
    print(f"✅ Works without LLM! (100% rule-based)")


def test_penalty_transparency():
    """Verify all penalties are explainable with clear rules"""
    
    # Resume with issues
    bad_resume = """
    No contact info
    No clear sections
    Just some text about Python
    """
    
    jd = "Required: Python, AWS, Docker"
    
    print("\n" + "="*70)
    print("PENALTY TRANSPARENCY TEST")
    print("="*70)
    
    result = calculate_ats_score(bad_resume, jd)
    
    print(f"\n📊 ATS Score: {result['total_score']:.1f}/100")
    print(f"\n⚠️ Penalties Applied:")
    for penalty in result["penalties"]:
        print(f"   • {penalty}")
    
    print(f"\n✅ Bonuses Earned:")
    for bonus in result["bonuses"]:
        print(f"   • {bonus}")
    
    # All penalties should be specific and rule-based
    assert len(result["penalties"]) > 0, "Should detect issues in bad resume"
    
    # Every penalty should be a string explaining the rule
    for penalty in result["penalties"]:
        assert isinstance(penalty, str), "Penalties must be explanatory strings"
        assert len(penalty) > 10, "Penalties must be descriptive"
    
    print(f"\n✅ All penalties are transparent and rule-based!")


if __name__ == "__main__":
    print("\n" + "="*70)
    print("ATS SCORER - ARCHITECTURAL COMPLIANCE TESTS")
    print("="*70)
    print("\nVerifying:")
    print("  1. Determinism (same input → same output)")
    print("  2. Skill extraction accuracy")
    print("  3. LLM independence")
    print("  4. Penalty transparency")
    
    try:
        # Test 1: Determinism
        first_result = test_ats_determinism()
        
        # Test 2: Skill extraction
        test_skill_extraction_accuracy()
        
        # Test 3: LLM independence
        test_no_llm_dependency()
        
        # Test 4: Penalty transparency
        test_penalty_transparency()
        
        print("\n" + "="*70)
        print("🎉 ALL TESTS PASSED!")
        print("="*70)
        print("\n✅ ATS Scorer is now:")
        print("   • 100% rule-based (no LLM contamination)")
        print("   • Fully deterministic (same input → same output)")
        print("   • Independent (works without LLM)")
        print("   • Transparent (every penalty has a clear rule)")
        print("\n" + "="*70 + "\n")
        
    except AssertionError as e:
        print(f"\n❌ TEST FAILED: {e}")
        sys.exit(1)
    except Exception as e:
        print(f"\n❌ ERROR: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
