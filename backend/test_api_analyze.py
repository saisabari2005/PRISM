import requests
import json
import time

def test_analyze():
    url = "http://127.0.0.1:8000/api/analyze"
    payload = {
        "resume_text": "John Doe - Python Developer. Skills: Python, SQL, Django, Flask. Experience: 2 years at Tech Corp as Software Engineer. Managed a team of 3. Built REST APIs serving 10k requests/day.",
        "job_description": "Looking for a Senior Python Developer with 5+ years of experience, SQL, Django, Flask, AWS, Docker, and leadership skills."
    }
    
    print(f"Sending request to {url}...")
    start_time = time.time()
    response = requests.post(url, json=payload, timeout=600)
    elapsed = time.time() - start_time
    
    print(f"Status: {response.status_code} | Time: {elapsed:.1f}s")
    
    if response.status_code == 200:
        result = response.json()
        
        print(f"\n{'='*60}")
        print(f"OVERALL SCORE: {result.get('scores', {}).get('overall_score')}/1000")
        print(f"JOB MATCH:     {result.get('scores', {}).get('job_match_percentage')}%")
        print(f"ATS SCORE:     {result.get('scores', {}).get('ats_score')}/100")
        print(f"{'='*60}")
        
        print(f"\n--- SKILLS ({len(result.get('extracted_skills', []))}) ---")
        for s in result.get("extracted_skills", []):
            icon = "✅" if s.get("matched") else "❌"
            print(f"  {icon} {s.get('name')} ({s.get('category')})")
        if not result.get("extracted_skills"):
            print("  ⚠️  NO SKILLS FOUND")
            
        print(f"\n--- IMPROVEMENTS ({len(result.get('improvements', []))}) ---")
        for imp in result.get("improvements", []):
            print(f"  [{imp.get('priority','?').upper()}] {imp.get('issue')}")
            print(f"       → {imp.get('suggestion')}")
        if not result.get("improvements"):
            print("  ⚠️  NO IMPROVEMENTS FOUND")
            
        print(f"\n--- SUMMARY ---")
        summary = result.get("summary")
        if isinstance(summary, dict) and summary:
            for key in ["verdict", "strengths", "critical_gaps", "next_steps", "bottom_line"]:
                val = summary.get(key)
                if val:
                    print(f"  {key.upper()}: {val}")
        elif summary:
            print(f"  {summary}")
        else:
            print("  ⚠️  NO SUMMARY FOUND")
            
        print(f"\n--- SKILL GAPS ({len(result.get('skill_gaps', []))}) ---")
        for gap in result.get("skill_gaps", []):
            print(f"  [{gap.get('priority','?').upper()}] {gap.get('category')}")
            print(f"    Matched: {gap.get('matched_skills', [])}")
            print(f"    Missing: {gap.get('missing_skills', [])}")
    else:
        print(f"Error: {response.text[:500]}")

if __name__ == "__main__":
    test_analyze()
