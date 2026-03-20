import json
import boto3
import uuid
from datetime import datetime
from botocore.config import Config
from botocore.exceptions import ClientError

# ---- S3 Client (Correctly Configured) ----
s3 = boto3.client(
    "s3",
    region_name="ap-south-1",
    config=Config(
        signature_version="s3v4",
        s3={"addressing_style": "virtual"}
    )
)

dynamodb = boto3.resource("dynamodb")
users_table = dynamodb.Table("Users")
resumes_table = dynamodb.Table("Resumes")

BUCKET_NAME = "prism-resumes-versions"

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

    path = event.get("rawPath")

    # ---- AUTH CHECK (Common for both endpoints) ----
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

    # =====================================================
    # 1️⃣ GENERATE UPLOAD URL
    # =====================================================
    if path == "/student/resume/upload-url":

        try:
            user = users_table.get_item(Key={"user_id": user_id})

            if "Item" not in user:
                return response(404, {"message": "User profile not found"})

        except Exception as e:
            return response(500, {"message": "User lookup failed", "error": str(e)})

        try:
            timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
            unique_id = str(uuid.uuid4())

            object_key = f"{user_id}/resume_{timestamp}_{unique_id}.pdf"

            presigned_url = s3.generate_presigned_url(
                ClientMethod="put_object",
                Params={
                    "Bucket": BUCKET_NAME,
                    "Key": object_key,
                    "ContentType": "application/pdf"
                },
                ExpiresIn=300
            )

            return response(200, {
                "upload_url": presigned_url,
                "object_key": object_key,
                "expires_in": 300
            })

        except Exception as e:
            return response(500, {"message": "Upload URL generation failed", "error": str(e)})

    # =====================================================
    # 2️⃣ CONFIRM UPLOAD
    # =====================================================
    elif path == "/student/resume/confirm-upload":

        try:
            body = json.loads(event["body"])
            object_key = body["object_key"]
        except Exception:
            return response(400, {"message": "Invalid request body"})

        try:
            user = users_table.get_item(Key={"user_id": user_id})

            if "Item" not in user:
                return response(404, {"message": "User profile not found"})

            current_version = int(user["Item"].get("resume_version", 0))
            new_version = current_version + 1

        except Exception as e:
            return response(500, {"message": "User fetch failed", "error": str(e)})

        try:
            now = datetime.utcnow().isoformat()

            # Insert into Resumes table
            resumes_table.put_item(
                Item={
                    "user_id": user_id,
                    "version_number": new_version,
                    "object_key": object_key,
                    "uploaded_at": now
                }
            )

            # Update Users table
            users_table.update_item(
                Key={"user_id": user_id},
                UpdateExpression="SET resume_version = :v, updated_at = :t",
                ExpressionAttributeValues={
                    ":v": new_version,
                    ":t": now
                }
            )

            # Resume is now a standalone tool — no PRISM recalculation.
            # PRISM score is calculated through the Assessment pipeline.

            return response(200, {
                "message": "Resume confirmed and stored",
                "version": new_version,
                "object_key": object_key
            })

        except ClientError as e:
            return response(500, {"message": "Database update failed", "error": str(e)})

    # =====================================================
    # UNKNOWN PATH
    # =====================================================
    else:
        return response(404, {"message": "Invalid endpoint"})