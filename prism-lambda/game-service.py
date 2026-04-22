"""
game-service – PRISM v2
Handles:
  POST  /student/game/submit-score
  GET   /student/game/leaderboard
  GET   /student/game/activity
  GET   /student/streak
"""

import json
import boto3  # type: ignore
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from boto3.dynamodb.conditions import Key, Attr  # type: ignore

IST = timezone(timedelta(hours=5, minutes=30))

def ist_today() -> str:
    return datetime.now(IST).strftime("%Y-%m-%d")

def ist_now_iso() -> str:
    return datetime.now(IST).isoformat()

dynamodb = boto3.resource('dynamodb', region_name='ap-south-1')
GAME_SCORES_TABLE = dynamodb.Table('GameDailyScores')
USERS_TABLE       = dynamodb.Table('Users')

CORS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
}
VALID_GAME_IDS = {"zip", "bug"}

def resp(status, body):
    return {"statusCode": status, "headers": CORS, "body": json.dumps(body, default=_serial)}

def _serial(obj):
    if isinstance(obj, Decimal):
        return float(obj)
    raise TypeError

def get_groups(event):
    try:
        claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
        raw = claims.get("cognito:groups", "")
        if isinstance(raw, list): return raw
        if isinstance(raw, str) and raw:
            cleaned = raw.strip("[] \"'")
            parts = [g.strip().strip("\"'") for g in cleaned.replace(",", " ").split()]
            return [g for g in parts if g]
        return []
    except (KeyError, TypeError): return []

def get_sub(event):
    try:
        return event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]
    except (KeyError, TypeError): return None

def today_game_key(game_id: str) -> str:
    return f"{ist_today()}#{game_id}"

def _get_user_play_dates(user_id: str) -> set:
    unique_dates = set()
    last_evaluated_key = None
    while True:
        kwargs = {"FilterExpression": Attr("user_id").eq(user_id), "ProjectionExpression": "game_date"}
        if last_evaluated_key: kwargs["ExclusiveStartKey"] = last_evaluated_key
        result = GAME_SCORES_TABLE.scan(**kwargs)
        for item in result.get("Items", []):
            gdate = item.get("game_date", "")
            if "#" in gdate: unique_dates.add(gdate.split("#")[0])
        last_evaluated_key = result.get("LastEvaluatedKey")
        if not last_evaluated_key: break
    return unique_dates

def _calculate_dynamic_streak(user_id: str) -> dict:
    from datetime import date as _date
    unique_dates = _get_user_play_dates(user_id)
    today_str = ist_today()
    today_d = _date.fromisoformat(today_str)
    yesterday_d = today_d - timedelta(days=1)
    streak = 0
    check = today_d
    has_today = today_str in unique_dates
    has_yesterday = yesterday_d.isoformat() in unique_dates
    if not has_today and not has_yesterday:
        streak, last_date, start_date = 0, "", ""
    else:
        if not has_today: check = yesterday_d
        while check.isoformat() in unique_dates:
            streak += 1
            check = check - timedelta(days=1)
        last_date = today_str if has_today else yesterday_d.isoformat()
        start_date = (check + timedelta(days=1)).isoformat()
    try:
        USERS_TABLE.update_item(
            Key={"user_id": user_id},
            UpdateExpression="SET streak_count = :sc, last_activity_date = :lad, streak_start_date = :ssd",
            ExpressionAttributeValues={":sc": streak, ":lad": last_date or today_str, ":ssd": start_date or today_str}
        )
    except: pass
    return {
        "streak_count": streak, "last_activity_date": last_date, "streak_start_date": start_date,
        "debug_sub": user_id, "debug_today": today_str, "debug_count": len(unique_dates), "debug_dates": sorted(list(unique_dates))
    }

def lambda_handler(event, context):
    try:
        method = (event.get("httpMethod") or event.get("requestContext", {}).get("http", {}).get("method", "")).upper()
        # Clean path: remove query string if present in 'path' but NOT in 'rawPath'
        full_path = event.get("rawPath") or event.get("path") or ""
        path = full_path.split("?")[0]
        
        print(f"REQUEST: {method} {path}")
        if method == "OPTIONS": return {"statusCode": 200, "headers": CORS, "body": ""}

        # Lenient matching logic
        if method == "POST" and ("/submit-score" in path):
            groups = get_groups(event)
            if "STUDENT" not in groups: return resp(403, {"message": "Forbidden"})
            sub = get_sub(event)
            if not sub: return resp(401, {"message": "Unauthorized"})
            try: body = json.loads(event.get("body") or "{}")
            except: return resp(400, {"message": "Invalid JSON"})
            game_id, time_seconds = body.get("game_id", ""), body.get("time_seconds")
            correct, metadata = body.get("correct", True), body.get("metadata")
            if not game_id or time_seconds is None: return resp(400, {"message": "Missing fields"})
            # New bug game scoring: deduction is 0.5x seconds instead of 2.0x
            score = max(100 - int(float(time_seconds) * (1.0 if game_id=="zip" else 0.5)), 1) if correct else 0
            coins_earned, xp_earned = round(score/10, 1), score//10  # type: ignore
            
            # Fetch user profile for name/dept persistence
            user_profile = USERS_TABLE.get_item(Key={"user_id": sub}).get("Item", {})
            
            GAME_SCORES_TABLE.put_item(Item={
                "game_date": today_game_key(game_id), 
                "user_id": sub, 
                "score": score,
                "full_name": user_profile.get("full_name", ""),
                "department_id": user_profile.get("department_id", ""),
                "time_seconds": int(time_seconds), 
                "coins_earned": Decimal(str(coins_earned)),
                "submitted_at": ist_now_iso(), 
                "metadata": metadata
            })
            try:
                coin_resp = USERS_TABLE.update_item(
                    Key={"user_id": sub},
                    UpdateExpression="ADD coins :c, game_xp :xp SET updated_at = :ts",
                    ExpressionAttributeValues={":c": Decimal(str(coins_earned)), ":xp": xp_earned, ":ts": ist_now_iso()},
                    ReturnValues="ALL_NEW"
                )
                attrs = coin_resp.get("Attributes", {})
                res = {"total_coins": float(attrs.get("coins",0)), "total_xp": int(attrs.get("game_xp",0))}
            except: res = {}
            res.update(_calculate_dynamic_streak(sub))
            return resp(201, res)

        # ── GET /student/game/leaderboard ────────────────────────────────────────
        if method == "GET" and ("/leaderboard" in path):
            params = event.get("queryStringParameters") or {}
            game_id = params.get("game_id", "zip")
            sub = get_sub(event)
            result = GAME_SCORES_TABLE.query(KeyConditionExpression=Key("game_date").eq(today_game_key(game_id)))
            items = result.get("Items", [])
            items.sort(key=lambda x: (-int(x.get("score",0)), int(x.get("time_seconds",9999))))
            
            leaderboard = []
            my_entry     = None
            
            # 1) Identify top 10 and my_entry (any rank)
            for idx, item in enumerate(items):
                e = {
                    "rank":          idx + 1,
                    "user_id":       item["user_id"],
                    "full_name":     item.get("full_name", ""),
                    "department_id": item.get("department_id", ""),
                    "score":         int(item.get("score", 0)),
                    "time_seconds":  int(item.get("time_seconds", 0)),
                    "is_me":         item["user_id"] == sub,
                    "metadata":      item.get("metadata")
                }
                if idx < 10:
                    leaderboard.append(e)
                if e["is_me"]:
                    my_entry = e
                # Stop if we have top 10 AND found 'me' (or reached end)
                if idx >= 10 and my_entry:
                    break

            # ── Enrichment Stage 1: Profile Data (Names, Streaks, Badges) ──────
            try:
                # 1) Collection of UIDs to fetch (top 10 + me)
                uids_to_fetch = {e["user_id"] for e in leaderboard}
                if my_entry is not None:
                    uids_to_fetch.add(my_entry["user_id"])  # type: ignore
                uids = list(uids_to_fetch)

                # 2) Batch-fetch profile data (names, depts, streaks)
                profile_map: dict = {}
                uids_list: list = uids  # Explicit type for Pyre
                for uid in uids:
                    try:
                        res = USERS_TABLE.get_item(Key={"user_id": uid})
                        if "Item" in res:
                            item = res["Item"]
                            profile_map[uid] = {
                                "full_name":       str(item.get("full_name") or "Student"),
                                "department_id":   str(item.get("department_id") or ""),
                                "streak_count":    int(item.get("streak_count") or 0),
                                "show_game_badge": item.get("show_game_badge") is not False,
                                "avatar_url":      item.get("avatar_url")
                            }
                    except:
                        pass

                # 3) Apply name/streak enrichment
                def enrich_profile(e):
                    if not e: return
                    uid = e["user_id"]
                    prof = profile_map.get(uid, {})
                    # Prioritize fresh name/dept from Users table
                    e["full_name"]       = prof.get("full_name") or e.get("full_name", "")
                    e["department_id"]   = prof.get("department_id") or e.get("department_id", "")
                    e["streak_count"]    = prof.get("streak_count", 0)
                    e["show_game_badge"] = prof.get("show_game_badge", True)
                    e["avatar_url"]      = prof.get("avatar_url")

                for e in leaderboard: enrich_profile(e)
                if my_entry: enrich_profile(my_entry)
            except Exception as pe:
                print(f"Profile enrichment error: {str(pe)}")

            # ── Enrichment Stage 2: Global PRISM Rank ──────────────────────────
            try:
                # 1) Get global top-10 ranking (cached/scanned)
                domain_scores_table = dynamodb.Table("UserDomainScores")
                all_scores = []
                scan_kwargs = {}
                while True:
                    scan_res = domain_scores_table.scan(ProjectionExpression="user_id, prism_score", **scan_kwargs)
                    all_scores.extend(scan_res.get("Items", []))
                    if "LastEvaluatedKey" not in scan_res: break
                    scan_kwargs["ExclusiveStartKey"] = scan_res["LastEvaluatedKey"]

                best_score: dict = {}
                for s in all_scores:
                    uid, sc = s.get("user_id"), float(s.get("prism_score", 0))
                    if uid and sc > best_score.get(uid, 0): best_score[uid] = sc
                
                ranked_global: list = list(sorted(best_score.items(), key=lambda x: x[1], reverse=True)) # type: ignore
                global_rank_map: dict = {uid: idx+1 for idx, (uid, _) in enumerate(ranked_global)} # type: ignore

                # 2) Apply global rank badges
                def apply_rank(e):
                    if not e: return
                    gr = global_rank_map.get(e["user_id"])
                    if gr: e["global_rank"] = gr

                for e in leaderboard: apply_rank(e)
                if my_entry: apply_rank(my_entry)
            except Exception as ge:
                print(f"Global rank calculation error: {str(ge)}")

            return resp(200, {"leaderboard": leaderboard, "my_entry": my_entry, "total_players": len(items)})

        if method == "GET" and ("/activity" in path):
            sub = get_sub(event)
            if not sub: return resp(401, {"message": "Unauthorized"})
            unique_dates = _get_user_play_dates(sub)
            streak_data  = _calculate_dynamic_streak(sub)
            return resp(200, {
                "user_id": sub,
                "dates": sorted(list(unique_dates)),
                "streak": streak_data
            })

        if method == "GET" and ("/streak" in path):
            sub = get_sub(event)
            if not sub: return resp(401, {"message": "Unauthorized"})
            return resp(200, _calculate_dynamic_streak(sub))

        return resp(404, {"message": f"Route not found: {method} {path}", "debug_path": path, "debug_method": method})
    except Exception as e:
        import traceback
        return resp(500, {"message": str(e), "trace": traceback.format_exc()})
