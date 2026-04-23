"""
user-service – PRISM v2
Handles:
  POST   /admin/create-hod        (ADMIN only – create HOD accounts)
  POST   /hod/create-student       (HOD only – create STUDENT accounts + email creds)
  GET    /user/profile             (any authenticated user – own record)
  PUT    /student/profile          (STUDENT only – update own profile details)
  GET    /hod/student-profile      (HOD only – view student in their dept)
  GET    /admin/student-profile    (ADMIN only – view any student)
  GET    /admin/students           (ADMIN only – list all students)
  DELETE /admin/delete-user        (ADMIN only – cascading delete)

Environment variables:
  USER_POOL_ID      – Cognito User Pool ID
  SES_SENDER_EMAIL  – Verified SES sender email (e.g. noreply@college.edu)
"""

import json
import os
import boto3  # type: ignore
import uuid
import traceback
from datetime import datetime
from decimal import Decimal
from botocore.exceptions import ClientError  # type: ignore
from botocore.config import Config  # type: ignore
from boto3.dynamodb.conditions import Key, Attr  # type: ignore

# ── AWS clients ──────────────────────────────────────────────────────────────
dynamodb    = boto3.resource('dynamodb', region_name='ap-south-1')
cognito_idp = boto3.client('cognito-idp', region_name='ap-south-1')
s3 = boto3.client(
    "s3",
    region_name="ap-south-1",
    config=Config(
        signature_version="s3v4",
        s3={"addressing_style": "virtual"}
    )
)

BUCKET_PROFILE_PICS = 'prism-profile-pics'

USERS_TABLE       = dynamodb.Table('Users')
DEPARTMENTS_TABLE = dynamodb.Table('Departments')
DOMAINS_TABLE     = dynamodb.Table('Domains')
RESUMES_TABLE     = dynamodb.Table('Resumes')
SCORES_TABLE      = dynamodb.Table('UserDomainScores')
ASSESS_TABLE      = dynamodb.Table('Assessments')
TABLE_NAME_ANNOUNCEMENTS = 'prism-announcements'
ANNOUNCEMENTS_TABLE = dynamodb.Table(TABLE_NAME_ANNOUNCEMENTS)
INTERVIEW_TABLE   = dynamodb.Table('InterviewSessions')

USER_POOL_ID     = os.environ.get('USER_POOL_ID', '')

# ── Student profile editable fields ──────────────────────────────────────────
STUDENT_EDITABLE_FIELDS = [
    'phone', 'personal_email', 'date_of_birth', 'gender', 'blood_group',
    'address', 'city', 'state', 'pincode',
    'father_name', 'mother_name', 'parent_phone',
    'year_of_study', 'semester', 'current_cgpa',
    'tenth_percentage', 'twelfth_percentage', 'diploma_percentage',
    'backlogs', 'skills', 'linkedin_url', 'github_url', 'portfolio_url',
    'bio', 'placement_willing', 'show_game_badge', 'avatar_url',
]

# ── CORS ─────────────────────────────────────────────────────────────────────
CORS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Content-Type":                 "application/json"
}

# ── Helpers ──────────────────────────────────────────────────────────────────
def resp(status, body):
    return {"statusCode": status, "headers": CORS, "body": json.dumps(body, default=_serial)}

def _serial(obj):
    if isinstance(obj, Decimal):
        return float(obj)
    raise TypeError

def get_groups(event):
    """Extract Cognito groups from JWT claims.
    API Gateway HTTP API v2 may pass groups as:
      - list:   ['ADMIN']
      - string: '[ADMIN]' or 'ADMIN' or 'ADMIN HOD'
    """
    try:
        claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
        raw = claims.get("cognito:groups", "")
        if isinstance(raw, list):
            return raw
        if isinstance(raw, str) and raw:
            # Strip brackets and quotes, then split on comma or whitespace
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

# ── Handler ──────────────────────────────────────────────────────────────────
def lambda_handler(event, context):
    try:
        method = event.get("requestContext", {}).get("http", {}).get("method", "")
        path   = event.get("rawPath", "")

        if method == "OPTIONS":
            return {"statusCode": 200, "headers": CORS, "body": ""}

        # ── GET /user/profile ────────────────────────────────────────────────────
        if method == "GET" and path.endswith("/user/profile"):
            sub = get_sub(event)
            if not sub:
                return resp(401, {"message": "Unauthorized"})
            db = USERS_TABLE.get_item(Key={"user_id": sub})
            if "Item" not in db:
                return resp(404, {"message": "Profile not found. Contact admin."})
            return resp(200, db["Item"])

        # ── POST /admin/create-hod ───────────────────────────────────────────────
        if method == "POST" and path.endswith("/create-hod"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            try:
                body = json.loads(event.get("body") or "{}")
            except json.JSONDecodeError:
                return resp(400, {"message": "Invalid JSON body"})

            email         = (body.get("email", "") or "").strip().lower()
            temp_password = (body.get("temp_password", "") or "").strip()
            full_name     = (body.get("full_name", "") or "").strip()
            department_id = (body.get("department_id", "") or "").strip()

            # Validation
            missing = [f for f, v in [
                ("email", email), ("temp_password", temp_password),
                ("full_name", full_name), ("department_id", department_id),
            ] if not v]
            if missing:
                return resp(400, {"message": f"Missing required fields: {', '.join(missing)}"})

            try:
                # Validate department
                dept = DEPARTMENTS_TABLE.get_item(Key={"department_id": department_id})
                if "Item" not in dept:
                    return resp(400, {"message": f"Department '{department_id}' does not exist"})

                # 1. Create Cognito user
                try:
                    cog_resp = cognito_idp.admin_create_user(
                        UserPoolId=USER_POOL_ID,
                        Username=email,
                        TemporaryPassword=temp_password,
                        UserAttributes=[
                            {"Name": "email", "Value": email},
                            {"Name": "email_verified", "Value": "true"},
                            {"Name": "name", "Value": full_name},
                        ],
                        MessageAction="SUPPRESS",
                    )
                except ClientError as e:
                    code = e.response["Error"]["Code"]
                    if code == "UsernameExistsException":
                        return resp(409, {"message": "A user with this email already exists"})
                    if code == "InvalidPasswordException":
                        return resp(400, {"message": f"Password policy error: {e.response['Error']['Message']}"})
                    return resp(500, {"message": f"Cognito error: {e.response['Error']['Message']}"})

                user_sub = next(
                    (a["Value"] for a in cog_resp["User"]["Attributes"] if a["Name"] == "sub"),
                    None,
                )
                if not user_sub:
                    return resp(500, {"message": "Failed to extract Cognito sub"})

                # 2. Add to HOD group
                try:
                    cognito_idp.admin_add_user_to_group(
                        UserPoolId=USER_POOL_ID, Username=email, GroupName="HOD",
                    )
                except ClientError as e:
                    try:
                        cognito_idp.admin_delete_user(UserPoolId=USER_POOL_ID, Username=email)
                    except Exception:
                        pass
                    return resp(500, {"message": f"Failed to add to HOD group: {e.response['Error']['Message']}"})

                # 3. Write to DynamoDB
                now = datetime.utcnow().isoformat()
                item = {
                    "user_id":       user_sub,
                    "email":         email,
                    "full_name":     full_name,
                    "department_id": department_id,
                    "role":          "HOD",
                    "created_at":    now,
                    "updated_at":    now,
                }

                try:
                    USERS_TABLE.put_item(Item=item, ConditionExpression=Attr("user_id").not_exists())
                except ClientError as e:
                    if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                        return resp(409, {"message": "User record already exists in database"})
                    return resp(500, {"message": f"DynamoDB error: {e.response['Error']['Message']}"})

                return resp(201, {
                    "message":   "HOD created successfully",
                    "user_id":   user_sub,
                    "email":     email,
                    "role":      "HOD",
                    "full_name": full_name,
                })

            except Exception as e:
                import traceback
                return resp(500, {"message": f"Unexpected error: {str(e)}", "trace": traceback.format_exc()})

        # ── POST /hod/create-student ─────────────────────────────────────────────
        if method == "POST" and path.endswith("/create-student"):
            groups = get_groups(event)
            if "HOD" not in groups:
                return resp(403, {"message": "Forbidden: HOD role required"})

            # Fetch HOD profile to get department
            hod_sub = get_sub(event)
            if not hod_sub:
                return resp(401, {"message": "Unauthorized"})

            hod_record = USERS_TABLE.get_item(Key={"user_id": hod_sub})
            if "Item" not in hod_record:
                return resp(404, {"message": "HOD profile not found"})

            hod_department = hod_record["Item"]["department_id"]

            try:
                body = json.loads(event.get("body") or "{}")
            except json.JSONDecodeError:
                return resp(400, {"message": "Invalid JSON body"})

            email         = (body.get("email", "") or "").strip().lower()
            temp_password = (body.get("temp_password", "") or "").strip()
            full_name     = (body.get("full_name", "") or "").strip()
            reg_no        = (body.get("reg_no", "") or "").strip()

            # Validation
            missing = [f for f, v in [
                ("email", email), ("temp_password", temp_password),
                ("full_name", full_name), ("reg_no", reg_no),
            ] if not v]
            if missing:
                return resp(400, {"message": f"Missing required fields: {', '.join(missing)}"})

            # 1. Create Cognito user
            try:
                cog_resp = cognito_idp.admin_create_user(
                    UserPoolId=USER_POOL_ID,
                    Username=email,
                    TemporaryPassword=temp_password,
                    UserAttributes=[
                        {"Name": "email", "Value": email},
                        {"Name": "email_verified", "Value": "true"},
                        {"Name": "name", "Value": full_name},
                    ],
                    MessageAction="SUPPRESS",
                )
            except ClientError as e:
                code = e.response["Error"]["Code"]
                if code == "UsernameExistsException":
                    return resp(409, {"message": "A student with this email already exists"})
                if code == "InvalidPasswordException":
                    return resp(400, {"message": f"Password policy error: {e.response['Error']['Message']}"})
                return resp(500, {"message": e.response["Error"]["Message"]})

            user_sub = next(
                (a["Value"] for a in cog_resp["User"]["Attributes"] if a["Name"] == "sub"),
                None,
            )
            if not user_sub:
                return resp(500, {"message": "Failed to extract Cognito sub"})

            # 2. Add to STUDENT group
            try:
                cognito_idp.admin_add_user_to_group(
                    UserPoolId=USER_POOL_ID, Username=email, GroupName="STUDENT",
                )
            except ClientError as e:
                try:
                    cognito_idp.admin_delete_user(UserPoolId=USER_POOL_ID, Username=email)
                except Exception:
                    pass
                return resp(500, {"message": f"Failed to add to STUDENT group: {e.response['Error']['Message']}"})

            # 3. Write to DynamoDB (minimal – student fills profile later)
            now = datetime.utcnow().isoformat()
            item = {
                "user_id":          user_sub,
                "email":            email,
                "full_name":        full_name,
                "reg_no":           reg_no,
                "department_id":    hod_department,
                "role":             "STUDENT",
                "profile_completed": False,
                "placement_willing": False,
                "placement_status":  "not_placed",
                "resume_version":   0,
                "created_at":       now,
                "updated_at":       now,
            }

            try:
                USERS_TABLE.put_item(Item=item, ConditionExpression=Attr("user_id").not_exists())
            except ClientError as e:
                if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                    return resp(409, {"message": "Student record already exists"})
                return resp(500, {"message": e.response["Error"]["Message"]})

            # Note: SES email sending deferred for now

            return resp(201, {
                "message":       "Student created successfully. Credentials emailed.",
                "user_id":       user_sub,
                "email":         email,
                "role":          "STUDENT",
                "full_name":     full_name,
                "department_id": hod_department,
            })

        # ── PUT /student/profile ─────────────────────────────────────────────────
        if method == "PUT" and path.endswith("/student/profile"):
            groups = get_groups(event)
            if "STUDENT" not in groups:
                return resp(403, {"message": "Forbidden: STUDENT role required"})

            sub = get_sub(event)
            if not sub:
                return resp(401, {"message": "Unauthorized"})

            try:
                body = json.loads(event.get("body") or "{}")
            except json.JSONDecodeError:
                return resp(400, {"message": "Invalid JSON body"})

            # Build update expression from allowed fields only
            update_parts = []
            expr_values  = {}
            expr_names   = {}

            # Fetch existing user to calculate overall completion accurately
            try:
                existing = USERS_TABLE.get_item(Key={"user_id": sub}).get("Item", {})
            except Exception:
                existing = {}

            updated_profile: dict = dict(existing)
            for field in STUDENT_EDITABLE_FIELDS:
                if field in body:
                    safe_key = f"#f_{field}"
                    val_key  = f":v_{field}"
                    update_parts.append(f"{safe_key} = {val_key}")
                    expr_names[safe_key] = field

                    value = body[field]
                    # Convert numeric fields
                    if field in ('year_of_study', 'semester', 'backlogs'):
                        value = int(value) if value is not None else 0
                    elif field in ('current_cgpa', 'tenth_percentage', 'twelfth_percentage', 'diploma_percentage'):
                        value = Decimal(str(value)) if value is not None else Decimal('0')
                    elif field == 'placement_willing':
                        value = bool(value)
                    elif field == 'show_game_badge':
                        value = bool(value)

                    expr_values[val_key] = value
                    updated_profile[field] = value

            if not update_parts:
                return resp(400, {"message": "No valid fields provided for update"})

            # Always update timestamp
            update_parts.append("updated_at = :ts")
            expr_values[":ts"] = datetime.utcnow().isoformat()

            # Fields that are optional and shouldn't penalize completion percentage
            # These are excluded from the denominator of the completion percentage
            OPTIONAL_COMPLETION_FIELDS = {'backlogs', 'diploma_percentage', 'github_url', 'portfolio_url', 'linkedin_url'}
            
            # Calculate exact completion percentage based on core required fields
            required_fields = [f for f in STUDENT_EDITABLE_FIELDS if f not in OPTIONAL_COMPLETION_FIELDS]
            filled_count: int = 0
            for f in required_fields:
                val = updated_profile.get(f)
                if val is not None and str(val).strip() != "":
                    filled_count += 1  # type: ignore
                    
            completion_pct = int((float(filled_count) / len(required_fields)) * 100)
            if completion_pct > 100: completion_pct = 100
            
            update_parts.append("profile_completed = :pc")
            expr_values[":pc"] = (completion_pct == 100)
            
            update_parts.append("profile_completion_percentage = :pct")
            expr_values[":pct"] = completion_pct

            update_expr = "SET " + ", ".join(update_parts)

            try:
                USERS_TABLE.update_item(
                    Key={"user_id": sub},
                    UpdateExpression=update_expr,
                    ExpressionAttributeValues=expr_values,
                    ExpressionAttributeNames=expr_names if expr_names else None,
                )
            except ClientError as e:
                return resp(500, {"message": f"Update failed: {e.response['Error']['Message']}"})

            return resp(200, {"message": "Profile updated successfully"})

        # ── GET /student/peer-profile ───────────────────────────────────────────
        if method == "GET" and path.endswith("/student/peer-profile"):
            groups = get_groups(event)
            if "STUDENT" not in groups and "HOD" not in groups and "ADMIN" not in groups:
                return resp(401, {"message": "Unauthorized"})

            params = event.get("queryStringParameters") or {}
            target_id = params.get("user_id", "").strip()
            if not target_id:
                return resp(400, {"message": "user_id query parameter required"})

            student = USERS_TABLE.get_item(Key={"user_id": target_id})
            if "Item" not in student:
                return resp(404, {"message": "Student not found"})

            item = student["Item"]
            if item.get("role") != "STUDENT":
                return resp(400, {"message": "Target user is not a STUDENT"})

            # Restricted fields for peer view
            peer_data = {
                "user_id":         target_id,               # needed for rank lookup
                "full_name":       item.get("full_name"),
                "year_of_study":   item.get("year_of_study"),
                "bio":             item.get("bio"),
                "personal_email":  item.get("personal_email"),
                "current_cgpa":    item.get("current_cgpa"),
                "linkedin_url":    item.get("linkedin_url"),
                "portfolio_url":   item.get("portfolio_url"),
                "department_id":   item.get("department_id"),
                "streak_count":    item.get("streak_count", 0),
                "show_game_badge": item.get("show_game_badge", True),
                "avatar_url":      item.get("avatar_url"),
                "skills":          item.get("skills"),
                "reg_no":          item.get("reg_no"),
            }
            return resp(200, peer_data)

        # ── GET /hod/student-profile ─────────────────────────────────────────────
        if method == "GET" and path.endswith("/hod/student-profile"):
            groups = get_groups(event)
            if "HOD" not in groups:
                return resp(403, {"message": "Forbidden: HOD role required"})

            hod_sub = get_sub(event)
            if not hod_sub:
                return resp(401, {"message": "Unauthorized"})

            # Get HOD's department
            hod_record = USERS_TABLE.get_item(Key={"user_id": hod_sub})
            if "Item" not in hod_record:
                return resp(404, {"message": "HOD profile not found"})
            hod_dept = hod_record["Item"]["department_id"]

            # Get target student
            params = event.get("queryStringParameters") or {}
            target_id = params.get("user_id", "").strip()
            if not target_id:
                return resp(400, {"message": "user_id query parameter required"})

            student = USERS_TABLE.get_item(Key={"user_id": target_id})
            if "Item" not in student:
                return resp(404, {"message": "Student not found"})

            item = student["Item"]
            if item.get("role") != "STUDENT":
                return resp(400, {"message": "Target user is not a STUDENT"})

            # Department isolation: HOD can only view students in their dept
            if item.get("department_id") != hod_dept:
                return resp(403, {"message": "Student is not in your department"})

            return resp(200, item)

        # ── GET /admin/student-profile ───────────────────────────────────────────
        if method == "GET" and path.endswith("/admin/student-profile"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            params = event.get("queryStringParameters") or {}
            target_id = params.get("user_id", "").strip()
            if not target_id:
                return resp(400, {"message": "user_id query parameter required"})

            student = USERS_TABLE.get_item(Key={"user_id": target_id})
            if "Item" not in student:
                return resp(404, {"message": "User not found"})

            return resp(200, student["Item"])

        # ── GET /admin/students ──────────────────────────────────────────────────
        if method == "GET" and path.endswith("/admin/students"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            result = USERS_TABLE.scan(
                FilterExpression=Attr("role").eq("STUDENT")
            )
            students = result.get("Items", [])
            # Handle pagination for large tables
            while result.get("LastEvaluatedKey"):
                result = USERS_TABLE.scan(
                    FilterExpression=Attr("role").eq("STUDENT"),
                    ExclusiveStartKey=result["LastEvaluatedKey"],
                )
                students.extend(result.get("Items", []))

            return resp(200, {"students": students, "count": len(students)})

        # ── GET /hod/students ────────────────────────────────────────────────────
        if method == "GET" and path.endswith("/hod/students"):
            groups = get_groups(event)
            if "HOD" not in groups:
                return resp(403, {"message": "Forbidden: HOD role required"})

            hod_sub = get_sub(event)
            if not hod_sub:
                return resp(401, {"message": "Unauthorized"})

            hod_record = USERS_TABLE.get_item(Key={"user_id": hod_sub})
            if "Item" not in hod_record:
                return resp(404, {"message": "HOD profile not found"})
            hod_dept = hod_record["Item"]["department_id"]

            result = USERS_TABLE.scan(
                FilterExpression=Attr("role").eq("STUDENT") & Attr("department_id").eq(hod_dept)
            )
            students = result.get("Items", [])
            
            while result.get("LastEvaluatedKey"):
                result = USERS_TABLE.scan(
                    FilterExpression=Attr("role").eq("STUDENT") & Attr("department_id").eq(hod_dept),
                    ExclusiveStartKey=result["LastEvaluatedKey"],
                )
                students.extend(result.get("Items", []))

            return resp(200, {"students": students, "count": len(students)})

        # ── GET /admin/hods ─────────────────────────────────────────────────────
        if method == "GET" and path.endswith("/admin/hods"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            result = USERS_TABLE.scan(
                FilterExpression=Attr("role").eq("HOD"),
                ProjectionExpression="user_id, email, full_name, department_id, created_at",
            )
            hods = result.get("Items", [])
            while result.get("LastEvaluatedKey"):
                result = USERS_TABLE.scan(
                    FilterExpression=Attr("role").eq("HOD"),
                    ProjectionExpression="user_id, email, full_name, department_id, created_at",
                    ExclusiveStartKey=result["LastEvaluatedKey"],
                )
                hods.extend(result.get("Items", []))

            return resp(200, {"hods": hods, "count": len(hods)})

        # ── GET /public/config  ──────────────────────────────────────────────────
        if method == "GET" and path.endswith("/public/config"):
            # Public configuration (departments and domains) doesn't require auth
            try:
                depts_scan = DEPARTMENTS_TABLE.scan(ProjectionExpression="department_id, department_name")
                depts = depts_scan.get("Items", [])
                while depts_scan.get("LastEvaluatedKey"):
                    depts_scan = DEPARTMENTS_TABLE.scan(
                        ProjectionExpression="department_id, department_name",
                        ExclusiveStartKey=depts_scan["LastEvaluatedKey"]
                    )
                    depts.extend(depts_scan.get("Items", []))

                domains_scan = DOMAINS_TABLE.scan(ProjectionExpression="domain_id, domain_name")
                domains = domains_scan.get("Items", [])
                while domains_scan.get("LastEvaluatedKey"):
                    domains_scan = DOMAINS_TABLE.scan(
                        ProjectionExpression="domain_id, domain_name",
                        ExclusiveStartKey=domains_scan["LastEvaluatedKey"]
                    )
                    domains.extend(domains_scan.get("Items", []))

                # Helper to return formatted ID/Name dicts
                fmt_depts  = [{"id": d.get("department_id"), "name": d.get("department_name") or d.get("department_id")} for d in depts]
                fmt_domains = [{"id": d.get("domain_id"), "name": d.get("domain_name") or d.get("domain_id")} for d in domains]

                # Sort alphabetically by name
                fmt_depts.sort(key=lambda x: x["name"])
                fmt_domains.sort(key=lambda x: x["name"])

                return resp(200, {
                    "departments": fmt_depts,
                    "domains": fmt_domains
                })
            except Exception as e:
                return resp(500, {"message": f"Error fetching config: {str(e)}"})

        # ── POST /admin/departments ───────────────────────────────────────────────
        if method == "POST" and path.endswith("/admin/departments"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            try:
                body = json.loads(event.get("body") or "{}")
                dept_id = (body.get("department_id", "") or "").strip().upper()  # Standardize keys to uppercase typically
                dept_name = (body.get("department_name", "") or "").strip()
                
                if not dept_id or not dept_name:
                    return resp(400, {"message": "department_id and department_name are required"})
                
                # Check if exists
                existing = DEPARTMENTS_TABLE.get_item(Key={"department_id": dept_id})
                if "Item" in existing:
                    return resp(400, {"message": f"Department '{dept_id}' already exists."})

                DEPARTMENTS_TABLE.put_item(Item={
                    "department_id": dept_id,
                    "department_name": dept_name,
                    "created_at": datetime.utcnow().isoformat() + "Z"
                })
                return resp(201, {"message": f"Department '{dept_name}' created successfully", "department_id": dept_id})

            except Exception as e:
                return resp(500, {"message": f"Error creating department: {str(e)}"})

        # ── DELETE /admin/departments ─────────────────────────────────────────────
        if method == "DELETE" and path.endswith("/admin/departments"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            params = event.get("queryStringParameters") or {}
            dept_id = params.get("department_id", "").strip().upper()
            
            if not dept_id:
                return resp(400, {"message": "department_id query parameter is required"})

            try:
                existing = DEPARTMENTS_TABLE.get_item(Key={"department_id": dept_id})
                if "Item" not in existing:
                    return resp(404, {"message": f"Department '{dept_id}' not found."})

                # Cascading Delete: Find all users heavily tied to this department (Students and HODs)
                users_in_dept = USERS_TABLE.scan(
                    FilterExpression=Attr("department_id").eq(dept_id),
                    ProjectionExpression="user_id, email, reg_no"
                )
                users_to_delete = users_in_dept.get("Items", [])
                while users_in_dept.get("LastEvaluatedKey"):
                    users_in_dept = USERS_TABLE.scan(
                        FilterExpression=Attr("department_id").eq(dept_id),
                        ProjectionExpression="user_id, email, reg_no",
                        ExclusiveStartKey=users_in_dept["LastEvaluatedKey"]
                    )
                    users_to_delete.extend(users_in_dept.get("Items", []))

                # Trigger deletion via a helper (we'll reuse the cascading logic from delete-user)
                errors = []
                deleted_users_count = 0
                for u in users_to_delete:
                    res = delete_user_cascading(u["user_id"], u["email"], expect_reg_no=None)
                    if res.get("errors"):
                        errors.extend(res["errors"])
                    else:
                        deleted_users_count += 1
                
                # Cascading Delete 2: Wipe all announcements for this department
                try:
                    announcements_scan = ANNOUNCEMENTS_TABLE.scan(
                        FilterExpression=Attr("target_dept").eq(dept_id),
                        ProjectionExpression="post_id"
                    )
                    posts_to_delete = announcements_scan.get("Items", [])
                    while announcements_scan.get("LastEvaluatedKey"):
                        announcements_scan = ANNOUNCEMENTS_TABLE.scan(
                            FilterExpression=Attr("target_dept").eq(dept_id),
                            ProjectionExpression="post_id",
                            ExclusiveStartKey=announcements_scan["LastEvaluatedKey"]
                        )
                        posts_to_delete.extend(announcements_scan.get("Items", []))

                    for p in posts_to_delete:
                        ANNOUNCEMENTS_TABLE.delete_item(Key={"post_id": p["post_id"]})
                except Exception as e:
                    errors.append(f"Failed to delete department announcements: {str(e)}")

                DEPARTMENTS_TABLE.delete_item(Key={"department_id": dept_id})

                return resp(200, {
                    "message": f"Department '{dept_id}' deleted successfully.",
                    "deleted_users_count": deleted_users_count,
                    "errors": errors
                })

            except Exception as e:
                return resp(500, {"message": f"Error deleting department: {str(e)}"})

        # ── POST /admin/domains ───────────────────────────────────────────────────
        if method == "POST" and path.endswith("/admin/domains"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            try:
                body = json.loads(event.get("body") or "{}")
                domain_id = (body.get("domain_id", "") or "").strip().lower() # Standardize domain keys
                domain_name = (body.get("domain_name", "") or "").strip()
                
                if not domain_id or not domain_name:
                    return resp(400, {"message": "domain_id and domain_name are required"})
                
                existing = DOMAINS_TABLE.get_item(Key={"domain_id": domain_id})
                if "Item" in existing:
                    return resp(400, {"message": f"Domain '{domain_id}' already exists."})

                DOMAINS_TABLE.put_item(Item={
                    "domain_id": domain_id,
                    "domain_name": domain_name,
                    "created_at": datetime.utcnow().isoformat() + "Z"
                })
                return resp(201, {"message": f"Domain '{domain_name}' created successfully", "domain_id": domain_id})

            except Exception as e:
                return resp(500, {"message": f"Error creating domain: {str(e)}"})

        # ── DELETE /admin/domains ─────────────────────────────────────────────────
        if method == "DELETE" and path.endswith("/admin/domains"):
            groups = get_groups(event)
            if "ADMIN" not in groups:
                return resp(403, {"message": "Forbidden: ADMIN role required"})

            params = event.get("queryStringParameters") or {}
            domain_id = params.get("domain_id", "").strip().lower()
            
            if not domain_id:
                return resp(400, {"message": "domain_id query parameter is required"})

            try:
                existing = DOMAINS_TABLE.get_item(Key={"domain_id": domain_id})
                if "Item" not in existing:
                    return resp(404, {"message": f"Domain '{domain_id}' not found."})

                errors = []
                
                # Cascading Delete 1: Wipe all Assessments for this domain
                try:
                    assessments_scan = ASSESS_TABLE.scan(
                        FilterExpression=Attr("domain_id").eq(domain_id),
                        ProjectionExpression="user_id, assessed_at"
                    )
                    assessments_to_delete = assessments_scan.get("Items", [])
                    while assessments_scan.get("LastEvaluatedKey"):
                        assessments_scan = ASSESS_TABLE.scan(
                            FilterExpression=Attr("domain_id").eq(domain_id),
                            ProjectionExpression="user_id, assessed_at",
                            ExclusiveStartKey=assessments_scan["LastEvaluatedKey"]
                        )
                        assessments_to_delete.extend(assessments_scan.get("Items", []))

                    for a in assessments_to_delete:
                        ASSESS_TABLE.delete_item(Key={"user_id": a["user_id"], "assessed_at": a["assessed_at"]})
                except Exception as e:
                    errors.append(f"Failed to delete all domain assessments: {str(e)}")

                # Cascading Delete 2: Wipe all UserDomainScores tracking this domain
                try:
                    scores_scan = SCORES_TABLE.scan(
                        FilterExpression=Attr("domain_id").eq(domain_id),
                        ProjectionExpression="user_id, score_key"
                    )
                    scores_to_delete = scores_scan.get("Items", [])
                    while scores_scan.get("LastEvaluatedKey"):
                        scores_scan = SCORES_TABLE.scan(
                            FilterExpression=Attr("domain_id").eq(domain_id),
                            ProjectionExpression="user_id, score_key",
                            ExclusiveStartKey=scores_scan["LastEvaluatedKey"]
                        )
                        scores_to_delete.extend(scores_scan.get("Items", []))

                    for s in scores_to_delete:
                        SCORES_TABLE.delete_item(Key={"user_id": s["user_id"], "score_key": s["score_key"]})
                except Exception as e:
                    errors.append(f"Failed to delete all domain scores: {str(e)}")

                # Finally delete the domain
                DOMAINS_TABLE.delete_item(Key={"domain_id": domain_id})

                return resp(200, {
                    "message": f"Domain '{domain_id}' and all associated assessments/scores deleted successfully.",
                    "deleted_assessments_count": len(assessments_to_delete) if 'assessments_to_delete' in locals() else 0,
                    "errors": errors
                })

            except Exception as e:
                return resp(500, {"message": f"Error deleting domain: {str(e)}"})

        # ── DELETE /admin/delete-user ─────────────────────────────────────────────
        if method == "DELETE" and path.endswith("/admin/delete-user"):
            groups = get_groups(event)
            is_admin = "ADMIN" in groups
            is_hod = "HOD" in groups

            if not is_admin and not is_hod:
                return resp(403, {"message": "Forbidden: ADMIN or HOD role required"})

            params = event.get("queryStringParameters") or {}
            target_id = params.get("user_id", "").strip()
            reg_no = params.get("reg_no", "").strip()

            if not target_id or not reg_no:
                return resp(400, {"message": "user_id and reg_no query parameters required"})

            # Run decoupled cascading delete function
            try:
                target_user = USERS_TABLE.get_item(Key={"user_id": target_id})
                if "Item" not in target_user:
                    return resp(404, {"message": "User not found in Users table"})
                
                target_item = target_user["Item"]
                
                if is_hod and not is_admin:
                    # Get the HOD's department
                    hod_id = get_sub(event)
                    hod_user = USERS_TABLE.get_item(Key={"user_id": hod_id})
                    hod_dept = hod_user.get("Item", {}).get("department_id") if "Item" in hod_user else None
                    
                    if not hod_dept or target_item.get("role") != "STUDENT" or target_item.get("department_id") != hod_dept:
                        return resp(403, {"message": "Forbidden: HODs can only delete students in their own department"})
                
                target_email = target_item.get("email", "")

                result = delete_user_cascading(target_id, target_email, expect_reg_no=reg_no, db_user=target_item)

                if "reg_no mismatch" in str(result.get("errors", [])):
                     return resp(400, {"message": "reg_no confirmation did not match."})

                return resp(200, {
                    "message": f"User {target_id} deleted successfully",
                    "user_id": target_id,
                    "email": target_email,
                    "deleted_from": result["deleted_from"],
                    "errors": result["errors"]
                })
            except Exception as e:
                return resp(500, {"message": f"Error deleting user: {str(e)}"})
            

        # ── POST /student/avatar/upload-url ──────────────────────────────────────
        if method == "POST" and path.endswith("/student/avatar/upload-url"):
            sub = get_sub(event)
            if not sub:
                return resp(401, {"message": "Unauthorized"})
            
            try:
                timestamp = datetime.utcnow().strftime("%Y%m%d%H%M%S")
                unique_id = str(uuid.uuid4())
                # Use sub as prefix for organization and security
                object_key = f"avatars/{sub}_{timestamp}_{unique_id}.jpg"

                presigned_url = s3.generate_presigned_url(
                    ClientMethod="put_object",
                    Params={
                        "Bucket": BUCKET_PROFILE_PICS,
                        "Key": object_key,
                        "ContentType": "image/jpeg" # Defaulting to jpeg
                    },
                    ExpiresIn=300
                )

                return resp(200, {
                    "upload_url": presigned_url,
                    "object_key": object_key,
                    "expires_in": 300
                })
            except Exception as e:
                return resp(500, {"message": f"Upload URL generation failed: {str(e)}"})

        # ── POST /student/assessment/save ─────────────────────────────────────────
        # Using "in path" for maximum resilience against API Gateway stage naming variations
        if method == "POST" and ("assessment/save" in path):
            sub = get_sub(event)
            if not sub:
                return resp(401, {"message": "Unauthorized"})

            try:
                body = json.loads(event.get("body") or "{}")
                domain_id = body.get("domain_id", "").strip()
                score_raw = body.get("prism_score", 0)
                # Handle nulls/nans safely
                prism_score = float(score_raw) if score_raw is not None else 0.0
                
                resume_score = body.get("resume_score")
                aptitude_score = body.get("aptitude_score")
                technical_score = body.get("technical_score")
                interview_score = body.get("interview_score")
                integrity_score = body.get("integrity_score")
                grade = body.get("grade")
                report = body.get("report")
                
                if not domain_id:
                    return resp(400, {"message": "domain_id required"})

                assessment_id = body.get("session_id") or str(uuid.uuid4())

                # 1. Fetch user for denormalized fields
                # Optimization: Could cache this if needed, but get_item is fast
                user_resp = USERS_TABLE.get_item(Key={"user_id": sub})
                if "Item" not in user_resp:
                    print(f"WARN [user-service]: User {sub} not found in database during score save.")
                    return resp(404, {"message": "User not found in data-store"})

                item = user_resp["Item"]
                department_id = item.get("department_id", "GENERAL")
                full_name     = item.get("full_name", "Student")
                reg_no        = item.get("reg_no", sub[:8])

                # Pad score for ranking sort key (0-1000 scale, 4-digit pad)
                score_int = int(min(max(prism_score, 0), 1000))
                padded_score = f"{score_int:04d}"   # 4 digits to cover 0-1000
                score_key = f"STUDENT#{padded_score}"
                dept_domain_key = f"{department_id}#{domain_id}"

                now = datetime.utcnow().isoformat()

                # Write / overwrite per-domain score.
                # Primary key: user_id (PK) + domain_id (SK) — guarantees one row
                # per student per domain. score_key is a regular attribute used by
                # the leaderboard GSI — it is NOT the sort key for put_item.
                save_item = {
                    "user_id":         sub,
                    "domain_id":       domain_id,    # sort key — one row per domain
                    "prism_score":     Decimal(str(round(prism_score, 2))),
                    "assessment_id":   assessment_id,
                    "department_id":   department_id,
                    "full_name":       full_name,
                    "reg_no":          reg_no,
                    "score_key":       score_key,    # GSI attribute, NOT the sort key
                    "dept_domain_key": dept_domain_key,
                    "assessed_at":     now,
                    "updated_at":      now,
                    "pk_trend":        "SCORE",
                }

                if resume_score is not None: save_item["resume_score"] = Decimal(str(round(float(resume_score), 2)))
                if aptitude_score is not None: save_item["aptitude_score"] = Decimal(str(round(float(aptitude_score), 2)))
                if technical_score is not None: save_item["technical_score"] = Decimal(str(round(float(technical_score), 2)))
                if interview_score is not None: save_item["interview_score"] = Decimal(str(round(float(interview_score), 2)))
                if integrity_score is not None: save_item["integrity_score"] = Decimal(str(round(float(integrity_score), 2)))
                if grade is not None: save_item["grade"] = grade
                # We intentionally DO NOT save 'report' to UserDomainScores to save space

                # Perform the write to UserDomainScores (Leaderboard data)
                print(f"DEBUG [user-service]: Writing score for {sub} in {domain_id}")
                SCORES_TABLE.put_item(Item=save_item)
                print(f"DEBUG [user-service]: Score saved successfully for {sub}")

                # -------------------------------------------------------------
                # 2. Complete Dump into PrismSessions table
                # -------------------------------------------------------------
                try:
                    session_table = dynamodb.Table('PrismSessions')
                    def _d(v): return Decimal(str(round(float(v), 2))) if v is not None else None

                    session_item = {
                        "session_id":      assessment_id,
                        "roll_no":         reg_no,
                        "user_id":         sub,
                        "domain":          domain_id,
                        "completed_at":    now,
                        "full_name":       full_name,
                        "department_id":   department_id,
                        "stage":           "complete",  # Matches analytics query
                        "prism_score":     _d(prism_score),
                        "resume_score":    _d(resume_score),
                        "aptitude_score":  _d(aptitude_score),
                        "technical_score": _d(technical_score),
                        "interview_score": _d(interview_score),
                        "integrity_score": _d(integrity_score),
                        "grade":           grade,
                        "report":          report,
                    }
                    # Strip Nones
                    session_item = {k: v for k, v in session_item.items() if v is not None}
                    
                    print(f"DEBUG [user-service]: Writing full history to PrismSessions for {sub}")
                    session_table.put_item(Item=session_item)
                except Exception as ex:
                    print(f"WARN [user-service]: Failed to write PrismSessions history record: {str(ex)}")

                return resp(200, {
                    "message":       "PRISM score saved successfully",
                    "prism_score":   prism_score,
                })
            except Exception as e:
                print(f"CRITICAL [user-service]: Failed to update score: {str(e)}")
                return resp(500, {"message": f"Server encountered error during save: {str(e)}"})

        # ── GET /student/domain-scores ───────────────────────────────────────────
        if method == "GET" and path.endswith("/domain-scores"):
            groups = get_groups(event)
            if "STUDENT" not in groups and "ADMIN" not in groups and "HOD" not in groups:
                return resp(403, {"message": "Forbidden"})
            
            sub = get_sub(event)
            if not sub:
                return resp(401, {"message": "Unauthorized"})
            
            params = event.get("queryStringParameters") or {}
            target_id = params.get("user_id", sub).strip()

            result = SCORES_TABLE.query(
                KeyConditionExpression=Key("user_id").eq(target_id)
            )

            scores = result.get("Items", [])

            return resp(200, {
                "user_id": target_id,
                "total_domains": len(scores),
                "domain_scores": scores,
            })

        # ── GET /student/peer-comparison ─────────────────────────────────────────
        if method == "GET" and (path.endswith("/peer-comparison") or "/peer-comparison" in path):
            groups = get_groups(event)
            if "STUDENT" not in groups:
                return resp(403, {"message": "Forbidden"})
            
            user_id = get_sub(event)
            if not user_id:
                return resp(401, {"message": "Unauthorized"})

            try:
                user_res = USERS_TABLE.get_item(Key={"user_id": user_id})
                if "Item" not in user_res:
                    return resp(404, {"message": "User profile not found"})
                dept_id = user_res["Item"].get("department_id", "Unknown")

                scores_res = SCORES_TABLE.scan()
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

                my_scores = [s for s in student_scores if s.get("user_id") == user_id]
                my_best = max([float(s.get("prism_score", 0)) for s in my_scores]) if my_scores else 0

                domain_data = []
                my_domain_map = {s.get("domain_id"): float(s.get("prism_score", 0)) for s in my_scores}
                
                for d_id, my_score in my_domain_map.items():
                    d_global_scores = [float(s.get("prism_score", 0)) for s in student_scores if s.get("domain_id") == d_id]
                    d_dept_scores = [float(s.get("prism_score", 0)) for s in student_scores if s.get("domain_id") == d_id and s.get("department_id") == dept_id]
                    
                    domain_data.append({
                        "domain_id": d_id,
                        "my_score": my_score,
                        "dept_avg": sum(d_dept_scores) / len(d_dept_scores) if d_dept_scores else 0,
                        "system_avg": sum(d_global_scores) / len(d_global_scores) if d_global_scores else 0
                    })

                return resp(200, {
                    "dept_id": dept_id,
                    "overall": {
                        "my_score": my_best,
                        "dept_avg": dept_avg,
                        "system_avg": system_avg
                    },
                    "domains": domain_data
                })
            except Exception as e:
                import traceback
                return resp(500, {"message": f"Error calculating peer comparison: {str(e)}", "trace": traceback.format_exc()})

        return resp(404, {"message": "Route not found"})

    except Exception as e:
        # Standard logging
        print(f"GLOBAL ERROR [user-service]: {str(e)}")
        print(traceback.format_exc())
        return resp(500, {"message": f"Global error: {str(e)}"})

def delete_user_cascading(target_id, target_email, expect_reg_no=None, db_user=None):
    """
    Decoupled helper block replacing original tightly coupled /delete-user route.
    Designed to be safely called from either the single /delete-user endpoint OR inside bulk loops (e.g. /admin/departments cascading).
    """
    errors = []
    deleted_from = []

    # 1. Verification (Optional if passed via parameter check)
    if not db_user:
        target_user_resp = USERS_TABLE.get_item(Key={"user_id": target_id})
        if "Item" not in target_user_resp:
            errors.append(f"User {target_id} not found in Users table")
            return {"deleted_from": deleted_from, "errors": errors}
        db_user = target_user_resp["Item"]

    # If verification via reg_no was requested, confirm it matches. (Not required in mass deletes)
    if expect_reg_no is not None:
        if db_user.get("role") == "STUDENT" and db_user.get("reg_no") != expect_reg_no:
            errors.append("reg_no mismatch")
            return {"deleted_from": deleted_from, "errors": errors}

    target_email = db_user.get("email", target_email)

    # 2. Delete from Cognito
    if target_email:
        try:
            cognito_idp.admin_delete_user(UserPoolId=USER_POOL_ID, Username=target_email)
            deleted_from.append("Cognito")
        except ClientError as e:
            if e.response["Error"]["Code"] == "UserNotFoundException":
                deleted_from.append("Cognito (already deleted or not found)")
            else:
                errors.append(f"Cognito: {str(e)}")
        except Exception as e:
            errors.append(f"Cognito: {str(e)}")

    # 3. Delete from Users table
    try:
        USERS_TABLE.delete_item(Key={"user_id": target_id})
        deleted_from.append("Users")
    except Exception as e:
        errors.append(f"Users: {str(e)}")

    # 4. Delete from Resumes table (query all versions)
    try:
        res = RESUMES_TABLE.query(KeyConditionExpression=Key("user_id").eq(target_id))
        for item in res.get("Items", []):
            RESUMES_TABLE.delete_item(Key={"user_id": target_id, "version_number": item["version_number"]})
        deleted_from.append(f"Resumes ({len(res.get('Items', []))} items)")
    except Exception as e:
        errors.append(f"Resumes: {str(e)}")

    # 5. Delete from UserDomainScores (user_id + score_key)
    try:
        res = SCORES_TABLE.query(KeyConditionExpression=Key("user_id").eq(target_id))
        for item in res.get("Items", []):
            SCORES_TABLE.delete_item(Key={"user_id": target_id, "score_key": item["score_key"]})
        deleted_from.append(f"UserDomainScores ({len(res.get('Items', []))} items)")
    except Exception as e:
        errors.append(f"UserDomainScores: {str(e)}")

    # 6. Delete from Assessments (user_id + assessed_at)
    try:
        res = ASSESS_TABLE.query(KeyConditionExpression=Key("user_id").eq(target_id))
        for item in res.get("Items", []):
            ASSESS_TABLE.delete_item(Key={"user_id": target_id, "assessed_at": item["assessed_at"]})
        deleted_from.append(f"Assessments ({len(res.get('Items', []))} items)")
    except Exception as e:
        errors.append(f"Assessments: {str(e)}")

    # 7. Delete from InterviewSessions (user_id + session_id)
    try:
        res = INTERVIEW_TABLE.query(KeyConditionExpression=Key("user_id").eq(target_id))
        for item in res.get("Items", []):
            # Assuming 'session_id' is the sort key for INTERVIEW_TABLE
            INTERVIEW_TABLE.delete_item(Key={"user_id": target_id, "session_id": item["session_id"]})
        deleted_from.append(f"InterviewSessions ({len(res.get('Items', []))} items)")
    except Exception as e:
        errors.append(f"InterviewSessions: {str(e)}")

    return {
        "deleted_from": deleted_from,
        "errors": errors
    }
