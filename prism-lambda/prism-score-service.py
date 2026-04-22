"""
prism-score-service – PRISM v2
Now writes to UserDomainScores table (per-domain flat PRISM scores).
Called by assessment-service.

Input (from assessment-service invocation):
{
    "body": {
        "user_id":          "cognito-sub",
        "domain_id":        "aiml",
        "prism_score":      75.0,
        "assessment_id":    "uuid"
    }
}
"""

import json
import boto3
from decimal import Decimal
from datetime import datetime

dynamodb = boto3.resource("dynamodb", region_name="ap-south-1")
users_table = dynamodb.Table("Users")
domain_scores_table = dynamodb.Table("UserDomainScores")

CORS_HEADERS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def build_response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body)
    }


def lambda_handler(event, context):

    # Handle CORS preflight
    if event.get("requestContext", {}).get("http", {}).get("method") == "OPTIONS":
        return {"statusCode": 204, "headers": CORS_HEADERS, "body": ""}

    try:
        body = json.loads(event["body"])
        user_id       = body["user_id"]
        domain_id     = body["domain_id"]
        prism_score   = float(body["prism_score"])
        assessment_id = body.get("assessment_id", "")
    except Exception:
        return build_response(400, {"message": "Invalid request body"})

    try:
        # Fetch user for denormalized fields
        user_resp = users_table.get_item(Key={"user_id": user_id})
        if "Item" not in user_resp:
            return build_response(404, {"message": "User not found"})

        item = user_resp["Item"]
        role          = item.get("role", "STUDENT")
        department_id = item.get("department_id", "")
        full_name     = item.get("full_name", "")
        reg_no        = item.get("reg_no", "")

        # Pad score for ranking sort key
        padded_score = f"{int(prism_score):03d}"
        score_key = f"STUDENT#{padded_score}"
        dept_domain_key = f"{department_id}#{domain_id}"

        now = datetime.utcnow().isoformat()

        # Write / overwrite per-domain score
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
                "pk_trend":        "SCORE", # Added for trend analytics
            }
        )

        return build_response(200, {
            "message":       "PRISM score stored",
            "user_id":       user_id,
            "domain_id":     domain_id,
            "prism_score":   prism_score,
            "score_key":     score_key,
        })

    except Exception as e:
        return build_response(500, {"message": "Score update failed", "error": str(e)})
