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
                # Try to read Groq's retry-after header
                retry_after = e.headers.get('retry-after')
                if retry_after:
                    try:
                        wait = min(float(retry_after), 15)  # cap at 15s to stay within Lambda timeout
                    except ValueError:
                        wait = RETRY_BASE_DELAY
                else:
                    wait = RETRY_BASE_DELAY * (1.5 ** attempt)  # 8s, 12s, 18s
                wait = min(wait, 15)  # never wait more than 15s
                print(f"[APTITUDE] Groq 429. Waiting {wait:.1f}s (attempt {attempt+1}/{MAX_RETRIES+1})")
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
    print(f"DEBUG PRISM - Received event: {json.dumps(event)}")
    try:
        method = event.get("requestContext", {}).get("http", {}).get("method", "")
        path   = event.get("rawPath", "")

        if method == "OPTIONS":
            return {"statusCode": 200, "headers": CORS, "body": ""}

        if method == "POST" and path.endswith("/student/aptitude/generate"):
            groups = get_groups(event)
            if "STUDENT" not in groups:
                return resp(403, {"message": "Forbidden: STUDENT role required"})

            try:
                body = json.loads(event.get("body") or "{}")
                category = body.get("category", "Quantitative Aptitude")
                topic = body.get("topic", "General")
                level = body.get("level", "Easy")
                limit = min(body.get("limit", 5), 25)   # Allow up to 25 questions
                needs_explanation = body.get("needs_explanation", True)
            except json.JSONDecodeError:
                return resp(400, {"message": "Invalid JSON body"})

            json_structure = (
                "[\n"
                "  {\n"
                "    \"question\": \"...\",\n"
                "    \"optionA\": \"...\",\n"
                "    \"optionB\": \"...\",\n"
                "    \"optionC\": \"...\",\n"
                "    \"optionD\": \"...\",\n"
                "    \"answer\": \"A, B, C, or D\""
            )
            if needs_explanation:
                json_structure += ",\n    \"explanation\": \"...\"\n  }\n]"
            else:
                json_structure += "\n  }\n]"

            # Build prompt based on category
            if category == "Mixed":
                prompt = (
                    f"Generate exactly {limit} UNIQUE MCQ questions for a placement aptitude assessment.\n"
                    f"DISTRIBUTE EVENLY: ~{limit//3 + 1} Quantitative, ~{limit//3} Logical Reasoning, ~{limit - 2*(limit//3) - 1} Verbal Ability.\n"
                    "RULES:\n"
                    "1. Quantitative topics: Number System, Percentages, Ratio, Averages, Profit/Loss, Time/Work, Probability, SI/CI, Speed/Distance.\n"
                    "2. Logical topics: Number Series, Coding-Decoding, Blood Relations, Direction Sense, Syllogisms, Analogy, Seating Arrangement.\n"
                    "3. Verbal topics: Synonyms, Antonyms, Reading Comprehension, Sentence Correction, Error Spotting, Para Jumbles.\n"
                    "4. SHUFFLE the order — do NOT group by category. Randomize completely.\n"
                    "5. Every question must test a DIFFERENT sub-topic. Never repeat a concept.\n"
                    f"Difficulty: {level}.\n\n"
                    f"FORMAT: Return ONLY a valid JSON array. NO preamble, NO markdown.\n{json_structure}"
                )
            else:
                prompt = (
                    f"Generate exactly {limit} UNIQUE MCQ questions for:\nCategory: {category}\nTopic: {topic}\nDifficulty: {level}\n"
                    f"Every question must test a DIFFERENT concept. Do NOT repeat ideas.\n"
                    f"Return ONLY a valid JSON array. NO preamble.\n{json_structure}"
                )

            groq_api_key = os.environ.get('GROQ_API_KEY')
            if not groq_api_key:
                return resp(500, {"message": "Server configuration error: GROQ_API_KEY missing"})

            # Dynamic max_tokens: ~150 tokens/question with explanation, ~100 without
            # Add 200 token buffer for JSON formatting overhead
            calculated_max_tokens = limit * (150 if needs_explanation else 100) + 200
            max_tokens = min(max(calculated_max_tokens, 1500), 6000)  # clamp between 1500-6000

            payload = json.dumps({
                "model": "llama-3.3-70b-versatile",
                "messages": [
                    {"role": "system", "content": "You are an expert aptitude question generator. Output ONLY a valid JSON array of MCQ objects. No explanatory text."},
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

            print(f"[APTITUDE] Generating {limit} questions, max_tokens={max_tokens}, explanation={needs_explanation}")

            FALLBACK_QUESTIONS = [
                {"question": f"Which of the following best describes a key concept in {topic}?", "optionA": "Option A", "optionB": "Option B", "optionC": "Option C", "optionD": "Option D", "answer": "A", "explanation": "Service temporarily unavailable. Please retry."},
                {"question": f"In aptitude problems related to {topic}, what is the standard approach?", "optionA": "Systematic analysis", "optionB": "Random guessing", "optionC": "Skipping the problem", "optionD": "None of the above", "answer": "A", "explanation": "Systematic analysis is always the best approach."},
                {"question": "If A can complete a task in 10 days and B in 15 days, how many days do they take together?", "optionA": "4", "optionB": "5", "optionC": "6", "optionD": "7", "answer": "C", "explanation": "Combined rate = 1/10 + 1/15 = 1/6, so 6 days."},
                {"question": "A train travels 300 km in 5 hours. What is its speed in km/h?", "optionA": "50", "optionB": "55", "optionC": "60", "optionD": "65", "answer": "C", "explanation": "Speed = Distance / Time = 300/5 = 60 km/h."},
                {"question": "What is 15% of 200?", "optionA": "25", "optionB": "30", "optionC": "35", "optionD": "40", "answer": "B", "explanation": "15/100 * 200 = 30."},
            ]

            try:
                res_body, error = call_groq_with_retry(build_request)
                if error:
                    if not needs_explanation:
                        return resp(502, {"message": f"Error communicating with AI service: {error}"})
                    print(f"[APTITUDE] Groq failed: {error} — serving fallback questions.")
                    generated = FALLBACK_QUESTIONS[:limit]
                else:
                    data = json.loads(res_body)
                    content = data['choices'][0]['message']['content'].strip()
                    
                    match = re.search(r'\[[\s\S]*\]', content)
                    if not match:
                        if not needs_explanation:
                            return resp(500, {"message": f"AI did not return a valid JSON array. Content: {content[:200]}"})
                        print(f"[APTITUDE] Bad content, using fallback: {content[:200]}")
                        generated = FALLBACK_QUESTIONS[:limit]
                    else:
                        generated = json.loads(match.group(0))
                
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
                        "options": {
                            "A": get_opt("A"),
                            "B": get_opt("B"),
                            "C": get_opt("C"),
                            "D": get_opt("D")
                        },
                        "answer": answer,
                        "explanations": {
                            "A": q.get("explanation", q.get("explanationA", "")),
                            "B": q.get("explanation", q.get("explanationB", "")),
                            "C": q.get("explanation", q.get("explanationC", "")),
                            "D": q.get("explanation", q.get("explanationD", ""))
                        }
                    })
                return resp(200, formatted)
            except Exception as e:
                if not needs_explanation:
                    return resp(500, {"message": f"Error parsing AI response: {str(e)}"})
                print(f"[APTITUDE] Exception: {e} — serving fallback questions.")
                formatted = [{"id": i, "text": q["question"], "options": {"A": q["optionA"], "B": q["optionB"], "C": q["optionC"], "D": q["optionD"]}, "answer": q["answer"], "explanations": {"A": q["explanation"], "B": q["explanation"], "C": q["explanation"], "D": q["explanation"]}} for i, q in enumerate(FALLBACK_QUESTIONS[:limit])]
                return resp(200, formatted)

        return resp(404, {"message": "Route not found"})

    except Exception as e:
        import traceback
        return resp(500, {"message": f"Global error: {str(e)}", "trace": traceback.format_exc()})
