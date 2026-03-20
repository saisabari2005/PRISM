import json
import boto3
import uuid
from datetime import datetime
from decimal import Decimal

dynamodb = boto3.resource("dynamodb")
users_table = dynamodb.Table("Users")
interviews_table = dynamodb.Table("InterviewSessions")

lambda_client = boto3.client("lambda")

CORS_HEADERS = {
    "Access-Control-Allow-Origin":  "http://localhost:5173",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body)
    }


def lambda_handler(event, context):

    # Handle CORS preflight
    if event.get("requestContext", {}).get("http", {}).get("method") == "OPTIONS":
        return {"statusCode": 204, "headers": CORS_HEADERS, "body": ""}

    # ---- AUTH CHECK ----
    try:
        claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
        raw_groups = claims.get("cognito:groups", "")
        if isinstance(raw_groups, list):
            groups = raw_groups
        elif isinstance(raw_groups, str) and raw_groups:
            cleaned = raw_groups.strip("[] \"'")
            groups = [g.strip().strip("\"'") for g in cleaned.replace(",", " ").split() if g.strip()]
        else:
            groups = []
        user_id = claims.get("sub")

        if "STUDENT" not in groups:
            return response(403, {"message": "Only STUDENT allowed"})
    except Exception:
        return response(401, {"message": "Unauthorized"})

    # ---- FETCH USER ----
    try:
        user = users_table.get_item(Key={"user_id": user_id})
        if "Item" not in user:
            return response(404, {"message": "User profile not found"})
    except Exception as e:
        return response(500, {"message": "User lookup failed", "error": str(e)})

    # ---- STUB INTERVIEW SCORE (Temporary Logic) ----
    # Simulate score increasing slightly over time
    interview_score = min(100, int(datetime.utcnow().second) + 40)

    now = datetime.utcnow().isoformat()

    try:
        # ---- INSERT INTERVIEW SESSION ----
        session_id = str(uuid.uuid4())
        interviews_table.put_item(
            Item={
                "user_id": user_id,
                "created_at": now,
                "session_id": session_id,
                "interview_score": Decimal(str(interview_score))
            }
        )

        # Interview is now a standalone practice tool.
        # PRISM score is calculated through the Assessment pipeline.
        # No longer invokes prism-score-service.

        return response(200, {
            "message": "Interview session recorded",
            "session_id": session_id,
            "interview_score": interview_score
        })

    except Exception as e:
        return response(500, {
            "message": "Interview processing failed",
            "error": str(e)
        })