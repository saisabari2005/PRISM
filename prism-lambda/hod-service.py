"""
hod-service – PRISM v2
Queries UserDomainScores table for per-domain rankings.
Also supports the HOD viewing student profiles (via user-service).

Routes:
  GET /hod/department/ranking   – Department ranking (per-domain from UserDomainScores)
"""

import json
import boto3
import base64
from decimal import Decimal
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="ap-south-1")
users_table = dynamodb.Table("Users")
domain_scores_table = dynamodb.Table("UserDomainScores")

CORS_HEADERS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def decimal_to_num(obj):
    if isinstance(obj, list):
        return [decimal_to_num(i) for i in obj]
    if isinstance(obj, dict):
        return {k: decimal_to_num(v) for k, v in obj.items()}
    if isinstance(obj, Decimal):
        return float(obj) if obj % 1 else int(obj)
    return obj


def encode_key(key):
    safe_key = decimal_to_num(key)
    return base64.b64encode(json.dumps(safe_key).encode()).decode()


def decode_key(encoded_key):
    return json.loads(base64.b64decode(encoded_key).decode())


def resp(status_code, body):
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
        claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
        raw_groups = claims.get("cognito:groups", "")
        if isinstance(raw_groups, list):
            groups = raw_groups
        elif isinstance(raw_groups, str) and raw_groups:
            cleaned = raw_groups.strip("[] \"'")
            groups = [g.strip().strip("\"'") for g in cleaned.replace(",", " ").split() if g.strip()]
        else:
            groups = []
        user_id = claims["sub"]
    except Exception:
        return resp(401, {"message": "Unauthorized"})

    if "HOD" not in groups:
        return resp(403, {"message": "Access denied"})

    # Get HOD department
    hod_response = users_table.get_item(Key={"user_id": user_id})
    if "Item" not in hod_response:
        return resp(404, {"message": "HOD record not found"})

    department_id = hod_response["Item"]["department_id"]

    # Read query parameters
    query_params = event.get("queryStringParameters") or {}
    limit = int(query_params.get("limit", 10))
    domain_filter = query_params.get("domain", "").strip()

    exclusive_start_key = None
    if "last_key" in query_params:
        exclusive_start_key = decode_key(query_params["last_key"])

    # ── Build query against UserDomainScores ──────────────────────────────────
    if domain_filter:
        # Rank students in this department for a specific domain
        dept_domain_key = f"{department_id}#{domain_filter}"
        query_args = {
            "IndexName": "dept-domain-score-index",
            "KeyConditionExpression":
                Key("dept_domain_key").eq(dept_domain_key) &
                Key("score_key").begins_with("STUDENT#"),
            "ScanIndexForward": False,
            "Limit": limit,
        }
    else:
        # Rank all students in this department across all domains
        query_args = {
            "IndexName": "dept-score-index",
            "KeyConditionExpression":
                Key("department_id").eq(department_id) &
                Key("score_key").begins_with("STUDENT#"),
            "ScanIndexForward": False,
            "Limit": limit,
        }

    if exclusive_start_key:
        query_args["ExclusiveStartKey"] = exclusive_start_key

    query_result = domain_scores_table.query(**query_args)

    items = query_result.get("Items", [])
    items = decimal_to_num(items)

    ranked_list = []
    rank = 1
    for student in items:
        ranked_list.append({
            "rank":              rank,
            "user_id":           student.get("user_id", ""),
            "full_name":         student.get("full_name", ""),
            "reg_no":            student.get("reg_no", ""),
            "domain_id":         student.get("domain_id", ""),
            "prism_score":       student.get("prism_score", 0),
        })
        rank += 1

    next_key = None
    if "LastEvaluatedKey" in query_result:
        next_key = encode_key(query_result["LastEvaluatedKey"])

    return resp(200, {
        "department_id":  department_id,
        "domain_filter":  domain_filter or "all",
        "limit":          limit,
        "returned_count": len(ranked_list),
        "students":       ranked_list,
        "last_key":       next_key,
    })