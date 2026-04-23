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
                    f"FORMAT: Return ONLY a valid JSON array of objects. NO preamble, NO markdown.\n{json_structure}"
                )
            else:
                prompt = (
                    f"Generate exactly {limit} UNIQUE MCQ questions for:\nCategory: {category}\nTopic: {topic}\nDifficulty: {level}\n"
                    "RULES:\n"
                    "1. Every question must test a DIFFERENT concept or sub-topic. Do NOT repeat ideas.\n"
                    "2. Questions must be challenging and suitable for professional placement interviews.\n"
                    f"FORMAT: Return ONLY a valid JSON array of objects. NO preamble.\n{json_structure}"
                )

            groq_api_key = os.environ.get('GROQ_API_KEY')
            if not groq_api_key:
                return resp(500, {"message": "Server configuration error: GROQ_API_KEY missing"})

            # Dynamic max_tokens: ~160 tokens/question with explanation, ~110 without
            calculated_max_tokens = limit * (160 if needs_explanation else 110) + 300
            max_tokens = min(max(calculated_max_tokens, 2000), 6000)

            # Use the more reliable llama-3.3-70b model for better instruction following
            model_name = "llama-3.3-70b-versatile"
            
            payload = json.dumps({
                "model": model_name,
                "messages": [
                    {"role": "system", "content": "You are an expert aptitude question generator. Output ONLY a valid JSON array of MCQ objects. No explanatory text. No markdown blocks."},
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
 
            print(f"[APTITUDE] Generating {limit} questions using {model_name}, max_tokens={max_tokens}")
 
            def call_groq_with_retry_v2(req_builder):
                for attempt in range(MAX_RETRIES + 1):
                    try:
                        req = req_builder()
                        # Use 45s timeout for stability as requested
                        with urllib.request.urlopen(req, timeout=45) as response:
                            return response.read().decode('utf-8'), None
                    except urllib.error.HTTPError as e:
                        if e.code == 429:
                            wait = min(RETRY_BASE_DELAY * (1.5 ** attempt), 15)
                            print(f"[APTITUDE] Groq 429. Waiting {wait:.1f}s (attempt {attempt+1})")
                            if attempt < MAX_RETRIES:
                                time.sleep(wait)
                                continue
                        return None, f"HTTP {e.code}: {e.reason}"
                    except Exception as e:
                        return None, str(e)
                return None, "Max retries exceeded"

            # Expanded Fallback Questions (Total 20 to satisfy common limit requests)
            # These are used if Groq fails or times out.
            FALLBACK_QUESTIONS = [
                {"question": "A sum of money at simple interest amounts to Rs. 815 in 3 years and to Rs. 854 in 4 years. The sum is:", "optionA": "Rs. 650", "optionB": "Rs. 690", "optionC": "Rs. 698", "optionD": "Rs. 700", "answer": "C", "explanation": "Interest for 1 year = 854 - 815 = 39. Interest for 3 years = 39 * 3 = 117. Principal = 815 - 117 = 698."},
                {"question": "The ratio between the present ages of P and Q is 6:7. If Q is 4 years old than P, what will be the ratio of the ages of P and Q after 4 years?", "optionA": "3:4", "optionB": "3:5", "optionC": "4:3", "optionD": "7:8", "answer": "D", "explanation": "Let ages be 6x and 7x. 7x - 6x = 4 => x = 4. Ages are 24 and 28. After 4 years: 28 and 32. Ratio = 28:32 = 7:8."},
                {"question": "A, B and C can do a piece of work in 20, 30 and 60 days respectively. In how many days can A do the work if he is assisted by B and C on every third day?", "optionA": "12 days", "optionB": "15 days", "optionC": "16 days", "optionD": "18 days", "answer": "B", "explanation": "A's 2 day work = 2/20 = 1/10. (A+B+C)'s 1 day work = 1/20+1/30+1/60 = 6/60 = 1/10. 3 days work = 1/10+1/10 = 2/10 = 1/5. 1/5 work in 3 days => Full work in 15 days."},
                {"question": "A train 125 m long passes a man, running at 5 km/hr in the same direction in which the train is going, in 10 seconds. The speed of the train is:", "optionA": "45 km/hr", "optionB": "50 km/hr", "optionC": "54 km/hr", "optionD": "55 km/hr", "answer": "B", "explanation": "Relative speed = 125/10 = 12.5 m/s = 12.5 * 18/5 = 45 km/hr. Let train speed be x. x - 5 = 45 => x = 50 km/hr."},
                {"question": "Look at this series: 2, 1, (1/2), (1/4), ... What number should come next?", "optionA": "(1/3)", "optionB": "(1/8)", "optionC": "(2/8)", "optionD": "(1/16)", "answer": "B", "explanation": "Each number is half of the previous number. 1/4 * 1/2 = 1/8."},
                {"question": "SCD, TEF, UGH, ____, WKL", "optionA": "CMN", "optionB": "UJI", "optionC": "VIJ", "optionD": "IJT", "answer": "C", "explanation": "The first letters are alphabetical: S, T, U, V, W. The second and third letters are alphabetical pairs: CD, EF, GH, IJ, KL."},
                {"question": "Pointing to a photograph, a man said, 'I have no brother or sister but that man's father is my father's son.' Whose photograph was it?", "optionA": "His own", "optionB": "His son's", "optionC": "His father's", "optionD": "His nephew's", "answer": "B", "explanation": "'My father's son' with no siblings means 'Myself'. So the man's father is 'Myself'. The photograph is of his son."},
                {"question": "Find the odd one out: 3, 5, 11, 14, 17, 21", "optionA": "21", "optionB": "17", "optionC": "14", "optionD": "3", "answer": "C", "explanation": "All others are odd numbers, 14 is even. Also, most others are prime."},
                {"question": "Fill the blank: 'The ship was ____ in the middle of the ocean.'", "optionA": "deserted", "optionB": "abandoned", "optionC": "discarded", "optionD": "left", "answer": "B", "explanation": "'Abandoned' is the standard nautical term for a ship left by its crew."},
                {"question": "Choose the synonym of 'ADAPT':", "optionA": "Change", "optionB": "Adjust", "optionC": "Avoid", "optionD": "Accept", "answer": "B", "explanation": "To adapt means to adjust to new conditions."},
                {"question": "Find the correctly spelt word:", "optionA": "Accomodation", "optionB": "Accommodation", "optionC": "Accommadation", "optionD": "Accomodatiun", "answer": "B", "explanation": "Accommodation has double 'c' and double 'm'."},
                {"question": "What is the probability of getting a sum of 7 when two dice are thrown?", "optionA": "1/6", "optionB": "5/36", "optionC": "7/36", "optionD": "1/12", "answer": "A", "explanation": "Pairs with sum 7: (1,6), (2,5), (3,4), (4,3), (5,2), (6,1). Total 6. Total outcomes 36. 6/36 = 1/6."},
                {"question": "The difference between simple and compound interests compounded annually on a certain sum of money for 2 years at 4% per annum is Re. 1. The sum is:", "optionA": "Rs. 625", "optionB": "Rs. 630", "optionC": "Rs. 640", "optionD": "Rs. 650", "answer": "A", "explanation": "Difference = P(R/100)^2. 1 = P(4/100)^2 => 1 = P(1/25)^2 => P = 625."},
                {"question": "Two numbers are in the ratio 3:5. If 9 is subtracted from each, the new numbers are in the ratio 12:23. The smaller number is:", "optionA": "27", "optionB": "33", "optionC": "49", "optionD": "55", "answer": "B", "explanation": "(3x-9)/(5x-9) = 12/23. 23(3x-9) = 12(5x-9) => 69x - 207 = 60x - 108 => 9x = 99 => x = 11. Smaller number = 3x = 33."},
                {"question": "A man buys a cycle for Rs. 1400 and sells it at a loss of 15%. What is the selling price of the cycle?", "optionA": "Rs. 1090", "optionB": "Rs. 1160", "optionC": "Rs. 1190", "optionD": "Rs. 1202", "answer": "C", "explanation": "SP = 85% of 1400 = 0.85 * 1400 = 1190."},
                {"question": "If 'light' is called 'morning', 'morning' is called 'dark', 'dark' is called 'night', 'night' is called 'sunshine', and 'sunshine' is called 'dusk', when do we sleep?", "optionA": "night", "optionB": "sunshine", "optionC": "dark", "optionD": "dusk", "answer": "B", "explanation": "We sleep at 'night', and 'night' is called 'sunshine'."},
                {"question": "Statement: All mangoes are golden. No golden things are cheap. Conclusion: I. All mangoes are cheap. II. Golden-colored mangoes are not cheap.", "optionA": "Only I follows", "optionB": "Only II follows", "optionC": "Either I or II follows", "optionD": "Neither I nor II follows", "answer": "B", "explanation": "Mangoes are golden, and golden things are not cheap, so mangoes are not cheap. II follows."},
                {"question": "A clock is started at noon. By 10 minutes past 5, the hour hand has turned through:", "optionA": "145 degrees", "optionB": "150 degrees", "optionC": "155 degrees", "optionD": "160 degrees", "answer": "C", "explanation": "Angle moved by hour hand in 5h 10m = (5 + 10/60) * 30 = 5.166 * 30 = 155 degrees."},
                {"question": "Choose the word which is least like the other words in the group:", "optionA": "Copper", "optionB": "Zinc", "optionC": "Brass", "optionD": "Aluminum", "answer": "C", "explanation": "Brass is an alloy, others are pure metals."},
                {"question": "Pick the correct sentence:", "optionA": "He is more taller than me.", "optionB": "He is taller than I.", "optionC": "He is taller then me.", "optionD": "He is more tall then I.", "answer": "B", "explanation": "'Taller than I (am)' is grammatically correct in formal English, though 'taller than me' is common in speech. 'More taller' is redundant."}
            ]

            try:
                res_body, error = call_groq_with_retry_v2(build_request)
                if error:
                    print(f"[APTITUDE] Groq failed: {error} — serving fallback questions.")
                    generated = FALLBACK_QUESTIONS[:limit]
                else:
                    data = json.loads(res_body)
                    content = data['choices'][0]['message']['content'].strip()
                    
                    # Robust JSON extraction via regex
                    match = re.search(r'\[[\s\S]*\]', content)
                    if not match:
                        print(f"[APTITUDE] No JSON array found in content. Serving fallback.")
                        generated = FALLBACK_QUESTIONS[:limit]
                    else:
                        try:
                            generated = json.loads(match.group(0))
                            # Ensure we met the requested question count
                            if len(generated) < limit:
                                print(f"[APTITUDE] Under-generation ({len(generated)}/{limit}). Padding.")
                                padding_needed = limit - len(generated)
                                generated.extend(FALLBACK_QUESTIONS[:padding_needed])
                        except Exception as parse_err:
                            print(f"[APTITUDE] Parse error: {parse_err}. Using fallback.")
                            generated = FALLBACK_QUESTIONS[:limit]
                
                formatted = []
                for i, q in enumerate(generated):
                    if i >= limit: break # Hard cap at limit
                    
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
                print(f"[APTITUDE] Critical process error: {e} — final fallback safeguard.")
                final_safe = []
                for i, q in enumerate(FALLBACK_QUESTIONS[:limit]):
                    final_safe.append({
                        "id": i, "text": q["question"], 
                        "options": {"A": q["optionA"], "B": q["optionB"], "C": q["optionC"], "D": q["optionD"]}, 
                        "answer": q["answer"], 
                        "explanations": {"A": q.get("explanation", ""), "B": q.get("explanation", ""), "C": q.get("explanation", ""), "D": q.get("explanation", "")}
                    })
                return resp(200, final_safe)

        return resp(404, {"message": "Route not found"})

    except Exception as e:
        import traceback
        return resp(500, {"message": f"Global error: {str(e)}", "trace": traceback.format_exc()})
