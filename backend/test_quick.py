import requests
import json

url = "http://localhost:8000/api/analyze"
payload = {
    "resume_text": "John Doe - Python Developer. Skills: Python, SQL, Django, Flask. Experience: 2 years at Tech Corp as Software Engineer. Managed a team of 3. Built REST APIs serving 10k requests/day.",
    "job_description": "Looking for a Senior Python Developer with 5+ years of experience, SQL, Django, Flask, AWS, Docker, and leadership skills."
}

r = requests.post(url, json=payload, timeout=600)
d = r.json()

print(f"STATUS: {r.status_code}")
print(f"SCORE: {d['scores']['overall_score']}/1000")
print(f"MATCH: {d['scores']['job_match_percentage']}%")
print(f"ATS: {d['scores']['ats_score']}/100")

print(f"\nSKILLS ({len(d.get('extracted_skills', []))}):")
for s in d.get("extracted_skills", []):
    m = "MATCH" if s.get("matched") else "NO"
    print(f"  [{m}] {s['name']} ({s.get('category','?')})")

print(f"\nIMPROVEMENTS ({len(d.get('improvements', []))}):")
for i in d.get("improvements", []):
    print(f"  [{i['priority'].upper()}] {i['issue']}")
    print(f"    -> {i['suggestion']}")

print(f"\nSUMMARY:")
s = d.get("summary", {})
if isinstance(s, dict) and s:
    for k in ["verdict", "strengths", "critical_gaps", "next_steps", "bottom_line"]:
        v = s.get(k)
        if v: print(f"  {k.upper()}: {v}")
else:
    print(f"  {s}")

print(f"\nSKILL GAPS ({len(d.get('skill_gaps', []))}):")
for g in d.get("skill_gaps", []):
    print(f"  [{g.get('priority','?').upper()}] {g.get('category','?')}")
    print(f"    Matched: {g.get('matched_skills', [])}")
    print(f"    Missing: {g.get('missing_skills', [])}")
