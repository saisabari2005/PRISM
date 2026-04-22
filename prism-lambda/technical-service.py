import json
import os
import urllib.request
import urllib.error
import re
import time

CORS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
}

MAX_RETRIES = 3
RETRY_BASE_DELAY = 8  # seconds — gives Groq TPM window time to recover

def call_groq_with_retry(req_builder):
    """Call Groq API with exponential backoff on 429 Too Many Requests.
    req_builder is a callable that returns a fresh Request object each time
    (urllib consumes the request body on first use)."""
    for attempt in range(MAX_RETRIES + 1):  # 0, 1, 2, 3 = 4 total attempts
        try:
            req = req_builder()
            with urllib.request.urlopen(req, timeout=25) as response:
                return response.read().decode('utf-8'), None
        except urllib.error.HTTPError as e:
            if e.code == 429:
                retry_after = e.headers.get('retry-after')
                if retry_after:
                    try:
                        wait = min(float(retry_after), 15)
                    except ValueError:
                        wait = RETRY_BASE_DELAY
                else:
                    wait = RETRY_BASE_DELAY * (1.5 ** attempt)  # 8s, 12s, 18s
                wait = min(wait, 15)  # never wait more than 15s
                print(f"[TECHNICAL] Groq 429. Waiting {wait:.1f}s (attempt {attempt+1}/{MAX_RETRIES+1})")
                if attempt < MAX_RETRIES:
                    time.sleep(wait)
                    continue
                return None, f"Rate limited after {MAX_RETRIES+1} attempts"
            return None, f"HTTP Error {e.code}: {e.reason}"
        except urllib.error.URLError as e:
            return None, f"URL Error: {str(e)}"
        except Exception as e:
            return None, f"Request Error: {str(e)}"
    return None, "Max retries exceeded"

def resp(status, body):
    return {"statusCode": status, "headers": CORS, "body": json.dumps(body)}

def get_groups(event):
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

def lambda_handler(event, context):
    try:
        method = event.get("requestContext", {}).get("http", {}).get("method", "")
        path   = event.get("rawPath", "")

        if method == "OPTIONS":
            return {"statusCode": 200, "headers": CORS, "body": ""}

        if method == "POST" and path.endswith("/student/technical/generate"):
            groups = get_groups(event)
            if "STUDENT" not in groups:
                return resp(403, {"message": "Forbidden: STUDENT role required"})

            try:
                body = json.loads(event.get("body") or "{}")
                domain = body.get("domain", "General Programming")
                resume_text = body.get("resume_text", "")
                limit = min(body.get("limit", 5), 25)  # Allow up to 25 questions
            except json.JSONDecodeError:
                return resp(400, {"message": "Invalid JSON body"})

            resume_context_line = f"Candidate Resume Context: {resume_text[:500]}" if resume_text else ""

            prompt = (
                f"Generate exactly {limit} UNIQUE MCQ questions for a placement interview assessment.\n"
                f"Domain: {domain}\n"
                f"{resume_context_line}\n"
                "RULES:\n"
                "1. Questions MUST be specific to the domain — no generic programming questions.\n"
                "2. DISTRIBUTE the questions across these 4 depth dimensions:\n"
                "   - Core fundamentals and foundational theory\n"
                "   - Advanced concepts, design patterns, and optimization\n"
                "   - Tools, frameworks, libraries, and practical usage\n"
                "   - Real-world problem solving, debugging, and architecture\n"
                "3. SHUFFLE the questions — do NOT group by dimension. Randomize completely.\n"
                "4. Every question must test a DIFFERENT concept. Never repeat an idea.\n"
                "5. High difficulty suitable for professional placement interviews.\n"
                "6. Output RAW JSON only — NO markdown, NO preamble, NO explanation.\n"
                "7. Use EXACTLY this structure:\n"
                "[\n"
                "  {\n"
                "    \"question\": \"...\",\n"
                "    \"optionA\": \"...\",\n"
                "    \"optionB\": \"...\",\n"
                "    \"optionC\": \"...\",\n"
                "    \"optionD\": \"...\",\n"
                "    \"answer\": \"A\"\n"
                "  }\n"
                "]"
            )

            groq_api_key = os.environ.get('GROQ_API_KEY')
            if not groq_api_key:
                return resp(500, {"message": "Server configuration error: GROQ_API_KEY missing"})

            # Dynamic max_tokens: ~100 tokens per question (no explanation) + 200 buffer
            max_tokens = min(limit * 100 + 200, 6000)

            payload = json.dumps({
                "model": "llama-3.3-70b-versatile",
                "messages": [
                    {"role": "system", "content": "You are a senior technical interviewer. Output ONLY a valid JSON array of MCQ objects. No explanatory text."},
                    {"role": "user", "content": prompt}
                ],
                "temperature": 0.7,
                "max_tokens": max_tokens
            }).encode('utf-8')

            def build_request():
                return urllib.request.Request(
                    'https://api.groq.com/openai/v1/chat/completions',
                    data=payload,
                    headers={
                        'Authorization': f'Bearer {groq_api_key}',
                        'Content-Type': 'application/json',
                        'User-Agent': 'Mozilla/5.0'
                    },
                    method='POST'
                )

            print(f"[TECHNICAL] Generating {limit} questions for domain='{domain}', max_tokens={max_tokens}")

            try:
                res_data_raw, error = call_groq_with_retry(build_request)
                if error:
                    return resp(502, {"message": f"Error communicating with AI service: {error}"})

                res_data = json.loads(res_data_raw)
                content = res_data['choices'][0]['message']['content'].strip()
                match = re.search(r'\[[\s\S]*\]', content)
                
                if not match:
                    return resp(500, {"message": f"AI did not return a valid JSON array. Content: {content[:200]}"})
                
                generated = json.loads(match.group(0))
            except Exception as e:
                return resp(500, {"message": f"Error parsing AI response: {str(e)}"})

            formatted = []
            for i, q in enumerate(generated):
                def get_opt(char):
                    keys = [f"option{char}", char, char.lower(), f"option_{char.lower()}"]
                    for k in keys:
                        if k in q and q[k]: return q[k]
                    return ""

                ans_val = str(q.get("answer", "A")).strip().upper()
                answer = next((char for char in ans_val if char in "ABCD"), "A")
                
                formatted.append({
                    "id": i,
                    "text": q.get("question", q.get("text", "")),
                    "options": {"A": get_opt("A"), "B": get_opt("B"), "C": get_opt("C"), "D": get_opt("D")},
                    "answer": answer
                })
            return resp(200, formatted)

        return resp(404, {"message": "Route not found"})

    except Exception as e:
        return resp(500, {"message": f"Global error: {str(e)}"})
