import sys
with open('prism-lambda/user-service.py', 'r', encoding='utf-8') as f:
    content = f.read()
target = '# ── Fallback ─────────────────────────────────────────────────────────────'
replacement = '''        # ── GET /student/domain-scores ───────────────────────────────────────────
        if method == \"GET\" and path.endswith(\"/domain-scores\"):
            groups = get_groups(event)
            if \"STUDENT\" not in groups and \"ADMIN\" not in groups and \"HOD\" not in groups:
                return resp(403, {\"message\": \"Forbidden\"})
            
            sub = get_sub(event)
            if not sub:
                return resp(401, {\"message\": \"Unauthorized\"})
            
            params = event.get(\"queryStringParameters\") or {}
            target_id = params.get(\"user_id\", sub).strip()

            result = SCORES_TABLE.query(
                KeyConditionExpression=Key(\"user_id\").eq(target_id)
            )

            scores = result.get(\"Items\", [])

            return resp(200, {
                \"user_id\": target_id,
                \"total_domains\": len(scores),
                \"domain_scores\": scores,
            })

        # ── GET /student/peer-comparison ─────────────────────────────────────────
        if method == \"GET\" and (path.endswith(\"/peer-comparison\") or \"/peer-comparison\" in path):
            groups = get_groups(event)
            if \"STUDENT\" not in groups:
                return resp(403, {\"message\": \"Forbidden\"})
            
            user_id = get_sub(event)
            if not user_id:
                return resp(401, {\"message\": \"Unauthorized\"})

            try:
                user_res = USERS_TABLE.get_item(Key={\"user_id\": user_id})
                if \"Item\" not in user_res:
                    return resp(404, {\"message\": \"User profile not found\"})
                dept_id = user_res[\"Item\"].get(\"department_id\", \"Unknown\")

                scores_res = SCORES_TABLE.scan()
                student_scores = scores_res.get(\"Items\", [])
                
                if not student_scores:
                    return resp(200, {
                        \"dept_id\": dept_id,
                        \"overall\": {
                            \"my_score\": 0,
                            \"dept_avg\": 0,
                            \"system_avg\": 0
                        },
                        \"domains\": []
                    })

                global_sum = 0
                dept_sum = 0
                dept_count = 0
                
                for s in student_scores:
                    score = float(s.get(\"prism_score\", 0))
                    global_sum += score
                    if s.get(\"department_id\") == dept_id:
                        dept_sum += score
                        dept_count += 1
                
                system_avg = global_sum / len(student_scores)
                dept_avg = dept_sum / dept_count if dept_count > 0 else 0

                my_scores = [s for s in student_scores if s.get(\"user_id\") == user_id]
                my_best = max([float(s.get(\"prism_score\", 0)) for s in my_scores]) if my_scores else 0

                domain_data = []
                my_domain_map = {s.get(\"domain_id\"): float(s.get(\"prism_score\", 0)) for s in my_scores}
                
                for d_id, my_score in my_domain_map.items():
                    d_global_scores = [float(s.get(\"prism_score\", 0)) for s in student_scores if s.get(\"domain_id\") == d_id]
                    d_dept_scores = [float(s.get(\"prism_score\", 0)) for s in student_scores if s.get(\"domain_id\") == d_id and s.get(\"department_id\") == dept_id]
                    
                    domain_data.append({
                        \"domain_id\": d_id,
                        \"my_score\": my_score,
                        \"dept_avg\": sum(d_dept_scores) / len(d_dept_scores) if d_dept_scores else 0,
                        \"system_avg\": sum(d_global_scores) / len(d_global_scores) if d_global_scores else 0
                    })

                return resp(200, {
                    \"dept_id\": dept_id,
                    \"overall\": {
                        \"my_score\": my_best,
                        \"dept_avg\": dept_avg,
                        \"system_avg\": system_avg
                    },
                    \"domains\": domain_data
                })
            except Exception as e:
                import traceback
                return resp(500, {\"message\": f\"Error calculating peer comparison: {str(e)}\", \"trace\": traceback.format_exc()})

''' + '        ' + target
with open('prism-lambda/user-service.py', 'w', encoding='utf-8') as f:
    f.write(content.replace(target, replacement))
print('SUCCESS')
