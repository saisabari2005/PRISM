"""
admin-analytics-service – PRISM v2
Queries UserDomainScores for per-domain analytics.

Routes:
  GET /admin/analytics/overview
    Query params: domain, department, min_score, search, limit
"""

import json
import boto3  # type: ignore
from decimal import Decimal
from boto3.dynamodb.conditions import Key, Attr  # type: ignore

dynamodb = boto3.resource("dynamodb", region_name="ap-south-1")
domain_scores_table = dynamodb.Table("UserDomainScores")
departments_table = dynamodb.Table("Departments")
domains_table = dynamodb.Table("Domains")

CORS_HEADERS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def decimal_to_float(obj):
    if isinstance(obj, list):
        return [decimal_to_float(i) for i in obj]
    if isinstance(obj, dict):
        return {k: decimal_to_float(v) for k, v in obj.items()}
    if isinstance(obj, Decimal):
        return float(obj)
    return obj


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
        claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
        raw_groups = claims.get("cognito:groups", "")
        if isinstance(raw_groups, list):
            groups = raw_groups
        elif isinstance(raw_groups, str) and raw_groups:
            cleaned = raw_groups.strip("[] \"'")
            groups = [g.strip().strip("\"'") for g in cleaned.replace(",", " ").split() if g.strip()]
        else:
            groups = []
    except Exception:
        return build_response(401, {"message": "Unauthorized"})

    is_admin = "ADMIN" in groups
    is_hod = "HOD" in groups
    is_student = "STUDENT" in groups

    if not is_admin and not is_hod and not is_student:
        return build_response(403, {"message": "Access denied"})

    path = event.get("rawPath", event.get("path", ""))

    try:
        # ── Read query params ────────────────────────────────────────────
        query_params = event.get("queryStringParameters") or {}
        domain_filter = query_params.get("domain", "").strip()
        dept_filter   = query_params.get("department", "").strip()
        min_score_str = query_params.get("min_score", "").strip()
        search_query  = query_params.get("search", "").strip().lower()
        limit_str     = query_params.get("limit", "").strip()

        # Route isolation:
        is_hod_route = "/hod/" in path
        is_global_ranking_route = "/analytics/global-rankings" in path
        realm_dept_filter = None

        if is_global_ranking_route:
            # Accessible by all roles, but fixed to top 10
            result_limit = 10
            # No realm filter for global ranking
        elif is_hod_route:
            if not is_hod:
                return build_response(403, {"message": "HOD access only"})
            
            # Force realm isolation to the HOD's own department
            hod_dept = claims.get("custom:department_id", "")
            if not hod_dept:
                # Fallback to fetching it manually if missing from claims
                hod_user_id = claims.get("sub", "")
                if hod_user_id:
                    users_table = dynamodb.Table("Users")
                    user_res = users_table.get_item(Key={"user_id": hod_user_id})
                    if "Item" in user_res:
                        hod_dept = user_res["Item"].get("department_id", "")
            
            if not hod_dept:
                return build_response(400, {"message": "HOD profile missing department_id"})
            
            realm_dept_filter = hod_dept
        else:
            if not is_admin:
                return build_response(403, {"message": "ADMIN access only"})

        min_score = float(min_score_str) if min_score_str else None
        if not is_global_ranking_route:
            # Default to 5000 for admins to show all users, 200 for others
            default_limit = 5000 if is_admin else 200
            result_limit = int(limit_str) if limit_str else default_limit

        # ── New Route: Student PRISM Assessment History ───────────────────
        is_prism_sessions_route = "/student-prism-sessions" in path or "/hod/student-prism-sessions" in path
        if is_prism_sessions_route:
            target_roll_no = query_params.get("roll_no", "").strip()
            if not target_roll_no:
                return build_response(400, {"message": "Missing roll_no parameter"})

            # If HOD, verify department match
            if is_hod_route:
                # We already have realm_dept_filter from the HOD block above
                # Fetch student profile to check their department
                users_table = dynamodb.Table("Users")
                # Need to find user by roll_no. Assuming roll_no is reg_no in Users table or we use a GSI.
                # Actually, in this system reg_no is often used. 
                # Let's query Users table by reg_no (assuming there's a GSI) or search.
                # Standard practice in this codebase seems to be user_id, but let's check.
                
                # Check if target belongs to HOD's department
                student_res = users_table.scan(
                    FilterExpression=Attr("reg_no").eq(target_roll_no)
                )
                student_items = student_res.get("Items", [])
                if not student_items:
                    return build_response(404, {"message": "Student not found"})
                
                if student_items[0].get("department_id") != realm_dept_filter:
                    return build_response(403, {"message": "You can only view students from your own department"})

            # Query PrismSessions table using the new GSI: roll_no-completed_at-index
            try:
                sessions_table = dynamodb.Table("PrismSessions")
                session_res = sessions_table.query(
                    IndexName="roll_no-completed_at-index",
                    KeyConditionExpression=Key("roll_no").eq(target_roll_no),
                    ScanIndexForward=False  # Newest first
                )
            except Exception as e:
                return build_response(500, {"message": f"DynamoDB Query Error: {str(e)}. Please check if 'PrismSessions' table and 'roll_no-completed_at-index' GSI exist."})
            
            completed_sessions = [
                s for s in session_res.get("Items", []) 
                if s.get("stage") == "complete"
            ]

            # Generate Presigned URLs for resumes and format scores
            s3_client = boto3.client("s3", region_name="ap-south-1")
            resume_bucket = "prism-engine-resumes" # Hardcoded as per plan or use env
            
            final_sessions = []
            for sess in completed_sessions:
                s3_key = sess.get("resume_s3_key")
                presigned_url = None
                if s3_key:
                    try:
                        presigned_url = s3_client.generate_presigned_url(
                            'get_object',
                            Params={'Bucket': resume_bucket, 'Key': s3_key},
                            ExpiresIn=900 # 15 minutes
                        )
                    except Exception as e:
                        print(f"Error generating presigned URL: {e}")

                final_sessions.append({
                    "session_id": sess.get("session_id"),
                    "domain": sess.get("domain"),
                    "completed_at": sess.get("completed_at"),
                    "prism_score": sess.get("prism_score"),
                    "grade": sess.get("grade"),
                    "resume_score": sess.get("resume_score"),
                    "aptitude_score": sess.get("aptitude_score"),
                    "technical_score": sess.get("technical_score"),
                    "interview_score": sess.get("interview_score"),
                    "report": sess.get("report"),
                    "resume_url": presigned_url
                })

            return build_response(200, decimal_to_float(final_sessions))

        # ── Get all known domains ────────────────────────────────────────
        try:
            domain_scan = domains_table.scan(ProjectionExpression="domain_id")
            all_domains = [d["domain_id"] for d in domain_scan.get("Items", [])]
        except Exception:
            all_domains = []

        # ── Get all known departments ────────────────────────────────────
        try:
            dept_scan = departments_table.scan(ProjectionExpression="department_id")
            all_depts = [d["department_id"] for d in dept_scan.get("Items", [])]
        except Exception:
            all_depts = []

        # ── Fetch all scores (One scan to rule them all) ──────────────────
        all_raw_scores = []
        scan_params = {}
        while True:
            result = domain_scores_table.scan(**scan_params)
            all_raw_scores.extend(result.get("Items", []))
            if "LastEvaluatedKey" not in result:
                break
            scan_params["ExclusiveStartKey"] = result["LastEvaluatedKey"]

        # Consider all entries in UserDomainScores as student assessment records
        # (Legay records may lack the score_key attribute)
        all_raw_scores = all_raw_scores

        # ── Filter for the Student List ──────────────────────────────────
        all_students = []
        for s in all_raw_scores:
            # Realm isolation (HODs only see their dept)
            if realm_dept_filter and s.get("department_id") != realm_dept_filter:
                continue
                
            # UI Filters (Rankings List only)
            if domain_filter and s.get("domain_id") != domain_filter:
                continue
            if dept_filter and s.get("department_id") != dept_filter:
                continue
            if search_query:
                q: str = str(search_query).lower()
                fname: str = str(s.get("full_name", "")).lower()
                reg: str = str(s.get("reg_no", "")).lower()
                if q not in fname and q not in reg:
                    continue
            if min_score is not None:
                if s.get("prism_score") is not None and float(str(s.get("prism_score", 0))) < float(min_score):  # type: ignore
                    continue
            all_students.append(s)

        # Sort all by prism_score descending
        all_students.sort(key=lambda x: float(x.get("prism_score", 0)), reverse=True)

        # Apply limit
        if result_limit is not None:
            all_students = all_students[:int(result_limit)]  # type: ignore

        # Build ranked list
        students_list = decimal_to_float(all_students)
        ranked = []
        for rank, s in enumerate(students_list, 1):
            ranked.append({
                "rank":          rank,
                "user_id":       s.get("user_id", ""),
                "full_name":     s.get("full_name", ""),
                "reg_no":        s.get("reg_no", ""),
                "department_id": s.get("department_id", ""),
                "domain_id":     s.get("domain_id", ""),
                "prism_score":   s.get("prism_score", 0),
                "assessed_at":   s.get("assessed_at", ""),
            })

        # ── Enrich ranked list with streak & badge data ──────────────────
        # Batch-fetch streak_count + show_game_badge from the Users table
        # for all ranked students (max 100 items per batch_get_item call).
        try:
            users_table = dynamodb.Table("Users")
            user_ids = list({r["user_id"] for r in ranked if r.get("user_id")})
            badge_map = {}  # user_id -> {streak_count, show_game_badge}

            # DynamoDB batch_get_item supports max 100 keys per call
            for i in range(0, len(user_ids), 100):
                batch_keys = [{"user_id": uid} for uid in user_ids[i:i+100]]  # type: ignore
                
                # Simpler batch fetch without ProjectionExpression to ensure reliability
                temp_keys = batch_keys
                while True:
                    batch_res = dynamodb.batch_get_item(RequestItems={"Users": {"Keys": temp_keys}})
                    
                    for item in batch_res.get("Responses", {}).get("Users", []):
                        uid = item.get("user_id")
                        if uid:
                            badge_map[uid] = {
                                "streak_count":    int(item.get("streak_count") or 0),
                                "show_game_badge": item.get("show_game_badge") is not False,
                                "avatar_url":      item.get("avatar_url")
                            }
                    
                    unprocessed = batch_res.get("UnprocessedKeys")
                    if not (unprocessed and "Users" in unprocessed):
                        break
                    temp_keys = unprocessed["Users"]["Keys"]

            # Inject into ranked list
            for r in ranked:
                bd = badge_map.get(r["user_id"], {})
                r["streak_count"]    = bd.get("streak_count", 0)
                r["show_game_badge"] = bd.get("show_game_badge", True)
                r["avatar_url"]      = bd.get("avatar_url")
        except Exception:
            pass  # Non-critical; badges just won't appear

        # ── Department-wise averages ─────────────────────────────────────
        # ALWAYS calculated globally for ADMIN (UI filters ignored). For HODs, scope is isolated.
        department_stats = {}
        for s in all_raw_scores:
            d_id = s.get("department_id")
            if not d_id:
                continue
            if realm_dept_filter and d_id != realm_dept_filter:
                continue
                
            if d_id not in department_stats:
                department_stats[d_id] = {"total_entries": 0, "total_score": 0.0}
            department_stats[d_id]["total_entries"] += 1
            department_stats[d_id]["total_score"] += float(s.get("prism_score", 0))

        department_wise = []
        total_entries = 0
        total_score_sum = 0.0
        
        for dept in all_depts:
            if realm_dept_filter and dept != realm_dept_filter:
                continue
            data: dict = department_stats.get(dept, {})  # type: ignore
            if data:
                avg = float(data.get("total_score", 0)) / float(data.get("total_entries", 1) or 1)
                total_entries += int(data.get("total_entries", 0))
                total_score_sum += float(data.get("total_score", 0))
                department_wise.append({
                    "department_id": dept,
                    "total_entries": data.get("total_entries", 0),
                    "average_prism": round(avg, 2),  # type: ignore
                })
            else:
                department_wise.append({
                    "department_id": dept,
                    "total_entries": 0,
                    "average_prism": 0.0,
                })

        # ── Domain-wise averages ─────────────────────────────────────────
        # ALWAYS calculated globally for ADMIN (UI filters ignored). For HODs, scope is isolated.
        domain_stats = {}
        for s in all_raw_scores:
            if realm_dept_filter and s.get("department_id") != realm_dept_filter:
                continue
                
            dom = s.get("domain_id")
            if not dom:
                continue
                
            if dom not in domain_stats:
                domain_stats[dom] = {"total_entries": 0, "total_score": 0.0, "students": []}
            
            ds: dict = domain_stats[dom]  # type: ignore
            ds["total_entries"] = int(ds.get("total_entries", 0)) + 1
            ds["total_score"] = float(ds.get("total_score", 0)) + float(s.get("prism_score", 0))
            
            # Store student for top lists
            stud_list: list = ds.get("students", [])  # type: ignore
            stud_list.append({
                "user_id":       s.get("user_id", ""),
                "full_name":     s.get("full_name", ""),
                "reg_no":        s.get("reg_no", ""),
                "department_id": s.get("department_id", ""),
                "prism_score":   s.get("prism_score", 0),
            })
            ds["students"] = stud_list  # type: ignore

        domain_wise = []
        for dom in all_domains:
            data: dict = domain_stats.get(dom, {})  # type: ignore
            if data:
                avg = float(data.get("total_score", 0)) / float(data.get("total_entries", 1) or 1)  # type: ignore
                
                # Sort students for this domain and take top 100
                st_list: list = sorted(data.get("students", []), key=lambda k: float(k.get("prism_score", 0)), reverse=True)[:100]  # type: ignore
                
                domain_wise.append({
                    "domain_id": dom,
                    "total_entries": data.get("total_entries", 0),
                    "average_prism": round(avg, 2),  # type: ignore
                    "top_students": decimal_to_float(st_list)
                })
            else:
                domain_wise.append({
                    "domain_id": dom,
                    "total_entries": 0,
                    "average_prism": 0.0,
                    "top_students": []
                })

        overall_average = round(total_score_sum / total_entries, 2) if total_entries > 0 else 0  # type: ignore

        # ── Cross-Tabulated Averages ─────────────────────────────────────
        cross_tab = {}  # cross_tab[dept_id][domain_id] = {total_score, total_entries}
        
        target_depts = [realm_dept_filter] if realm_dept_filter else all_depts
        for d_id in target_depts:
            cross_tab[d_id] = {}
            for dom in all_domains:
                cross_tab[d_id][dom] = {"total_entries": 0, "total_score": 0.0}
        
        for s in all_raw_scores:
            d_id = s.get("department_id")
            dom = s.get("domain_id")
            if not d_id or not dom:
                continue
            if realm_dept_filter and d_id != realm_dept_filter:
                continue
            
            if d_id in cross_tab and dom in cross_tab[d_id]:
                cross_tab[d_id][dom]["total_entries"] += 1
                cross_tab[d_id][dom]["total_score"] += float(s.get("prism_score", 0))

        dept_domain_cross = {}
        domain_dept_cross = {}

        for dept_id, dom_data in cross_tab.items():
            dept_domain_cross[dept_id] = []
            for dom_id, stats in dom_data.items():  # type: ignore
                avg = float(stats["total_score"]) / float(stats["total_entries"]) if int(stats["total_entries"]) > 0 else 0.0  # type: ignore
                
                dept_domain_cross[dept_id].append({  # type: ignore
                    "domain_id": dom_id,
                    "average_prism": round(avg, 2),  # type: ignore
                    "total_entries": stats["total_entries"]
                })
                
                if dom_id not in domain_dept_cross:
                    domain_dept_cross[dom_id] = []
                domain_dept_cross[dom_id].append({   # type: ignore
                    "department_id": dept_id,
                    "average_prism": round(avg, 2),  # type: ignore
                    "total_entries": stats["total_entries"]
                })

        return build_response(200, decimal_to_float({
            "domain_filter":                domain_filter or "all",
            "department_filter":            dept_filter or "all",
            "total_assessment_entries":     total_entries,
            "overall_average_prism":        overall_average,
            "available_domains":            all_domains,
            "available_departments":        all_depts,
            "students":                     ranked,
            "department_wise_average_prism": department_wise,
            "domain_wise_average_prism":    domain_wise,
            "dept_domain_averages":         dept_domain_cross,
            "domain_dept_averages":         domain_dept_cross,
        }))

    except Exception as e:
        import traceback
        return build_response(500, {"message": f"Unexpected error: {str(e)}", "trace": traceback.format_exc()})