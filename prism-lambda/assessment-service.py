"""
assessment-service – PRISM v2
Orchestrates the assessment pipeline:
  Student submits resume + domain → resume analysis → interview → PRISM score

Routes:
  POST /student/assessment/start     – Start a new domain assessment
  GET  /student/assessment/status    – Check assessment status
  GET  /student/domain-scores        – List all per-domain PRISM scores

For now, the pipeline uses STUB scoring until the ML models are deployed.
When the models are ready, replace the stub functions with Lambda invocations.
"""

import json
import uuid
import boto3
from datetime import datetime
from decimal import Decimal
from botocore.exceptions import ClientError

dynamodb = boto3.resource("dynamodb", region_name="ap-south-1")
users_table = dynamodb.Table("Users")
assessments_table = dynamodb.Table("Assessments")
domain_scores_table = dynamodb.Table("UserDomainScores")
domains_table = dynamodb.Table("Domains")
resumes_table = dynamodb.Table("Resumes")

lambda_client = boto3.client("lambda", region_name="ap-south-1")

CORS_HEADERS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def resp(status, body):
    return {
        "statusCode": status,
        "headers": CORS_HEADERS,
        "body": json.dumps(body, default=_serial),
    }

def _serial(obj):
    if isinstance(obj, Decimal):
        return float(obj)
    raise TypeError

def get_groups(event):
    """Extract Cognito groups from JWT claims (handles all API GW v2 formats)."""
    try:
        claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
        raw = claims.get("cognito:groups", "")
        if isinstance(raw, list):
            return raw
        if isinstance(raw, str) and raw:
            cleaned = raw.strip("[] \"'")
            parts = [g.strip().strip("\"'") for g in cleaned.replace(",", " ").split()]
            return [g for g in parts if g]
        return []
    except (KeyError, TypeError):
        return []

def get_sub(event):
    try:
        return event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]
    except (KeyError, TypeError):
        return None


# ── Stub scoring function (replace with model invocation later) ──────────────
def score_assessment_stub(user_id, domain_id, resume_s3_key):
    """Stub: returns a flat PRISM score. Replace with ML assessment pipeline."""
    base = hash(f"{user_id}:{domain_id}:{resume_s3_key}") % 40 + 45
    return min(100, max(0, base))


# ── Handler ──────────────────────────────────────────────────────────────────
def lambda_handler(event, context):
    method = event.get("requestContext", {}).get("http", {}).get("method", "")
    path   = event.get("rawPath", "")

    if method == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    # Auth check – all routes require STUDENT
    groups = get_groups(event)
    if "STUDENT" not in groups:
        return resp(403, {"message": "Only STUDENT role allowed"})

    user_id = get_sub(event)
    if not user_id:
        return resp(401, {"message": "Unauthorized"})

    # ── POST /student/assessment/start ───────────────────────────────────────
    if method == "POST" and path.endswith("/assessment/start"):
        try:
            body = json.loads(event.get("body") or "{}")
        except json.JSONDecodeError:
            return resp(400, {"message": "Invalid JSON body"})

        domain_id = (body.get("domain_id", "") or "").strip()
        if not domain_id:
            return resp(400, {"message": "domain_id is required"})

        # Validate domain exists
        dom = domains_table.get_item(Key={"domain_id": domain_id})
        if "Item" not in dom:
            return resp(400, {"message": f"Domain '{domain_id}' does not exist"})

        # Fetch user for denormalization
        user_resp = users_table.get_item(Key={"user_id": user_id})
        if "Item" not in user_resp:
            return resp(404, {"message": "User profile not found"})

        user = user_resp["Item"]
        department_id = user.get("department_id", "")
        full_name     = user.get("full_name", "")
        reg_no        = user.get("reg_no", "")

        # Get latest resume S3 key (optional – might not have uploaded yet)
        resume_s3_key = ""
        resume_version = int(user.get("resume_version", 0))
        if resume_version > 0:
            res = resumes_table.get_item(Key={"user_id": user_id, "version_number": resume_version})
            if "Item" in res:
                resume_s3_key = res["Item"].get("object_key", "")

        if not resume_s3_key:
            return resp(400, {"message": "No resume uploaded. Please upload a resume first."})

        assessment_id = str(uuid.uuid4())
        now = datetime.utcnow().isoformat()

        # ── Run assessment pipeline (stub for now) ────────────────────────────
        prism_score = score_assessment_stub(user_id, domain_id, resume_s3_key)

        # ── Store assessment record ──────────────────────────────────────────
        assessments_table.put_item(
            Item={
                "user_id":         user_id,
                "assessment_id":   assessment_id,
                "domain_id":       domain_id,
                "resume_s3_key":   resume_s3_key,
                "prism_score":     Decimal(str(round(prism_score, 2))),
                "status":          "completed",
                "created_at":      now,
                "completed_at":    now,
            }
        )

        # ── Store / update per-domain score in UserDomainScores ──────────────
        padded_score = f"{int(prism_score):03d}"
        score_key = f"STUDENT#{padded_score}"
        dept_domain_key = f"{department_id}#{domain_id}"

        domain_scores_table.put_item(
            Item={
                "user_id":         user_id,
                "domain_id":       domain_id,
                "prism_score":     Decimal(str(round(prism_score, 2))),
                "assessment_id":   assessment_id,
                "department_id":   department_id,
                "full_name":       full_name,
                "reg_no":          reg_no,
                "score_key":       score_key,
                "dept_domain_key": dept_domain_key,
                "assessed_at":     now,
                "updated_at":      now,
            }
        )

        return resp(200, {
            "message":       "Assessment completed",
            "assessment_id": assessment_id,
            "domain_id":     domain_id,
            "prism_score":   prism_score,
        })

    # ── GET /student/assessment/status ───────────────────────────────────────
    if method == "GET" and path.endswith("/assessment/status"):
        params = event.get("queryStringParameters") or {}
        assessment_id = params.get("assessment_id", "").strip()

        if not assessment_id:
            return resp(400, {"message": "assessment_id query parameter required"})

        result = assessments_table.get_item(
            Key={"user_id": user_id, "assessment_id": assessment_id}
        )
        if "Item" not in result:
            return resp(404, {"message": "Assessment not found"})

        return resp(200, result["Item"])

    # ── GET /student/domain-scores ───────────────────────────────────────────
    if method == "GET" and path.endswith("/domain-scores"):
        from boto3.dynamodb.conditions import Key

        result = domain_scores_table.query(
            KeyConditionExpression=Key("user_id").eq(user_id)
        )

        scores = result.get("Items", [])

        return resp(200, {
            "user_id": user_id,
            "total_domains": len(scores),
            "domain_scores": scores,
        })

    # ── GET /student/peer-comparison ─────────────────────────────────────────
    if method == "GET" and (path.endswith("/peer-comparison") or "/peer-comparison" in path):
        try:
            # 1. Get student dept
            user_res = users_table.get_item(Key={"user_id": user_id})
            if "Item" not in user_res:
                return resp(404, {"message": "User profile not found"})
            dept_id = user_res["Item"].get("department_id", "Unknown")

            # 2. Get all scores for averages (Scan UserDomainScores)
            scores_res = domain_scores_table.scan()
            student_scores = scores_res.get("Items", [])
            
            if not student_scores:
                return resp(200, {
                    "dept_id": dept_id,
                    "overall": {
                        "my_score": 0,
                        "dept_avg": 0,
                        "system_avg": 0
                    },
                    "domains": []
                })

            # 3. Calculate Global & Dept Averages
            global_sum = 0
            dept_sum = 0
            dept_count = 0
            
            for s in student_scores:
                score = float(s.get("prism_score", 0))
                global_sum += score
                if s.get("department_id") == dept_id:
                    dept_sum += score
                    dept_count += 1
            
            system_avg = global_sum / len(student_scores)
            dept_avg = dept_sum / dept_count if dept_count > 0 else 0

            # 4. Get My Scores
            my_scores = [s for s in student_scores if s.get("user_id") == user_id]
            my_best = max([float(s.get("prism_score", 0)) for s in my_scores]) if my_scores else 0

            # 5. Per-Domain Averages (for domains the student has taken)
            domain_data = []
            my_domain_map = {s.get("domain_id"): float(s.get("prism_score", 0)) for s in my_scores}
            
            for d_id, my_score in my_domain_map.items():
                d_global_scores = [float(s.get("prism_score", 0)) for s in student_scores if s.get("domain_id") == d_id]
                d_dept_scores = [float(s.get("prism_score", 0)) for s in student_scores if s.get("domain_id") == d_id and s.get("department_id") == dept_id]
                
                domain_data.append({
                    "domain_id": d_id,
                    "my_score": my_score,
                    "system_avg": sum(d_global_scores) / len(d_global_scores) if d_global_scores else 0,
                    "dept_avg": sum(d_dept_scores) / len(d_dept_scores) if d_dept_scores else 0
                })

            return resp(200, {
                "dept_id": dept_id,
                "overall": {
                    "my_score": my_best,
                    "dept_avg": round(dept_avg, 2),
                    "system_avg": round(system_avg, 2)
                },
                "domains": domain_data
            })
        except Exception as e:
            import traceback
            return resp(500, {"message": f"Lambda Error: {str(e)}", "trace": traceback.format_exc()})

    return resp(404, {"message": "Route not found", "path": path, "method": method})
