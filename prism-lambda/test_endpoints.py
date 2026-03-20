"""
PRISM v2 – Endpoint Test Script
Run: python test_endpoints.py

Prerequisites:
  1. Get an ADMIN access_token by logging in as admin via the Cognito Hosted UI
  2. Paste it below in ADMIN_TOKEN
  3. Run the script — it will test endpoints in order

After testing admin routes, you'll need HOD and STUDENT tokens too.
"""

import requests
import json
import sys

# ═══════════════════════════════════════════════════════════════════════════════
# CONFIGURATION — FILL THESE IN
# ═══════════════════════════════════════════════════════════════════════════════
API_BASE = "https://i2vn1wunf5.execute-api.ap-south-1.amazonaws.com"

# Paste your access tokens here (from Cognito login → callback URL → token)
ADMIN_TOKEN   = ""   # ← paste admin access_token
HOD_TOKEN     = ""   # ← paste HOD access_token (after creating HOD)
STUDENT_TOKEN = ""   # ← paste student access_token (after creating student)

# ═══════════════════════════════════════════════════════════════════════════════

def header(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

def test(label, method, path, token, body=None, params=None):
    url = f"{API_BASE}{path}"
    print(f"\n{'='*60}")
    print(f"TEST: {label}")
    print(f"{method} {path}")
    if body:
        print(f"Body: {json.dumps(body, indent=2)}")
    if params:
        print(f"Params: {params}")
    print("-" * 60)

    try:
        if method == "GET":
            r = requests.get(url, headers=header(token), params=params)
        elif method == "POST":
            r = requests.post(url, headers=header(token), json=body)
        elif method == "PUT":
            r = requests.put(url, headers=header(token), json=body)
        else:
            print(f"Unknown method: {method}")
            return None

        print(f"Status: {r.status_code}")
        try:
            data = r.json()
            print(f"Response: {json.dumps(data, indent=2)}")
        except Exception:
            print(f"Response: {r.text[:500]}")

        if r.status_code < 300:
            print("✅ PASSED")
        else:
            print("❌ FAILED")

        return r
    except Exception as e:
        print(f"❌ ERROR: {e}")
        return None

def main():
    print("=" * 60)
    print("  PRISM v2 — ENDPOINT TEST SUITE")
    print("=" * 60)

    # ── Phase 1: ADMIN tests ─────────────────────────────────────────────
    if ADMIN_TOKEN:
        print("\n\n📋 PHASE 1: ADMIN ENDPOINTS")
        print("=" * 60)

        # Test 1: Admin get own profile
        test("Admin — Get Own Profile",
             "GET", "/user/profile", ADMIN_TOKEN)

        # Test 2: Create HOD
        test("Admin — Create HOD",
             "POST", "/admin/create-hod", ADMIN_TOKEN,
             body={
                 "email": "testhod@college.edu",
                 "temp_password": "TestHod@2024",
                 "full_name": "Dr. Test HOD",
                 "department_id": "CSE"
             })

        # Test 3: Get analytics (no domain filter)
        test("Admin — Get Analytics (all domains)",
             "GET", "/admin/analytics/overview", ADMIN_TOKEN)

        # Test 4: Get analytics with domain filter
        test("Admin — Get Analytics (domain: aiml)",
             "GET", "/admin/analytics/overview", ADMIN_TOKEN,
             params={"domain": "aiml"})
    else:
        print("\n⚠️  ADMIN_TOKEN not set — skipping admin tests")
        print("   Login as admin, copy the access_token, and paste it in the script")

    # ── Phase 2: HOD tests ───────────────────────────────────────────────
    if HOD_TOKEN:
        print("\n\n📋 PHASE 2: HOD ENDPOINTS")
        print("=" * 60)

        # Test 5: HOD get own profile
        test("HOD — Get Own Profile",
             "GET", "/user/profile", HOD_TOKEN)

        # Test 6: Create Student
        r = test("HOD — Create Student",
             "POST", "/hod/create-student", HOD_TOKEN,
             body={
                 "email": "teststudent@college.edu",
                 "temp_password": "TestStudent@2024",
                 "full_name": "Arjun Test Student",
                 "reg_no": "21CS099"
             })

        # Extract student user_id for later tests
        student_id = ""
        if r and r.status_code < 300:
            student_id = r.json().get("user_id", "")

        # Test 7: Department ranking (all domains)
        test("HOD — Department Ranking (all)",
             "GET", "/hod/department/ranking", HOD_TOKEN)

        # Test 8: Department ranking (domain filter)
        test("HOD — Department Ranking (domain: aiml)",
             "GET", "/hod/department/ranking", HOD_TOKEN,
             params={"domain": "aiml", "limit": "5"})

        # Test 9: HOD view student profile
        if student_id:
            test("HOD — View Student Profile",
                 "GET", "/hod/student-profile", HOD_TOKEN,
                 params={"user_id": student_id})
    else:
        print("\n⚠️  HOD_TOKEN not set — skipping HOD tests")
        print("   Login as the HOD you created, copy the access_token")

    # ── Phase 3: STUDENT tests ───────────────────────────────────────────
    if STUDENT_TOKEN:
        print("\n\n📋 PHASE 3: STUDENT ENDPOINTS")
        print("=" * 60)

        # Test 10: Student get own profile
        test("Student — Get Own Profile",
             "GET", "/user/profile", STUDENT_TOKEN)

        # Test 11: Update student profile
        test("Student — Update Profile",
             "PUT", "/student/profile", STUDENT_TOKEN,
             body={
                 "phone": "9876543210",
                 "date_of_birth": "2003-05-15",
                 "gender": "Male",
                 "blood_group": "O+",
                 "address": "123 Test Street",
                 "city": "Chennai",
                 "state": "Tamil Nadu",
                 "pincode": "600001",
                 "father_name": "Test Father",
                 "mother_name": "Test Mother",
                 "parent_phone": "9876543200",
                 "year_of_study": 3,
                 "semester": 5,
                 "current_cgpa": 8.5,
                 "tenth_percentage": 92.5,
                 "twelfth_percentage": 88.0,
                 "backlogs": 0,
                 "skills": "Python, React, AWS, Machine Learning",
                 "linkedin_url": "https://linkedin.com/in/testuser",
                 "github_url": "https://github.com/testuser",
                 "bio": "Final year CSE student passionate about AI/ML",
                 "placement_willing": True
             })

        # Test 12: Get profile again to verify update
        test("Student — Verify Updated Profile",
             "GET", "/user/profile", STUDENT_TOKEN)

        # Test 13: Resume upload URL
        test("Student — Get Resume Upload URL",
             "POST", "/student/resume/upload-url", STUDENT_TOKEN)

        # Note: actual S3 upload would happen here with the presigned URL

        # Test 14: Start assessment (will fail if no resume uploaded)
        test("Student — Start Assessment (domain: aiml)",
             "POST", "/student/assessment/start", STUDENT_TOKEN,
             body={"domain_id": "aiml"})

        # Test 15: Get domain scores
        test("Student — Get My Domain Scores",
             "GET", "/student/domain-scores", STUDENT_TOKEN)

    else:
        print("\n⚠️  STUDENT_TOKEN not set — skipping student tests")
        print("   Login as the student you created, copy the access_token")

    # ── RBAC tests ───────────────────────────────────────────────────────
    if STUDENT_TOKEN and ADMIN_TOKEN:
        print("\n\n📋 PHASE 4: RBAC ENFORCEMENT TESTS")
        print("=" * 60)

        # These should all return 403
        test("RBAC — Student tries to create HOD (should 403)",
             "POST", "/admin/create-hod", STUDENT_TOKEN,
             body={"email": "x@x.com", "temp_password": "X", "full_name": "X", "department_id": "CSE"})

        test("RBAC — Student tries HOD ranking (should 403)",
             "GET", "/hod/department/ranking", STUDENT_TOKEN)

        test("RBAC — Admin tries student assessment (should 403)",
             "POST", "/student/assessment/start", ADMIN_TOKEN,
             body={"domain_id": "aiml"})

    print("\n\n" + "=" * 60)
    print("  TEST SUITE COMPLETE")
    print("=" * 60)

if __name__ == "__main__":
    main()
