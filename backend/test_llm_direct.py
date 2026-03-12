import openai
import os
import sys
from dotenv import load_dotenv

def test_groq():
    load_dotenv()
    api_key = os.environ.get("GROQ_API_KEY")
    model = os.environ.get("GROQ_MODEL", "llama-3.1-8b-instant")
    
    if not api_key:
        print("❌ FAILED: GROQ_API_KEY not found in .env")
        return

    print(f"Testing Groq connection with model {model}...")
    
    client = openai.OpenAI(
        api_key=api_key,
        base_url="https://api.groq.com/openai/v1",
        timeout=30.0
    )
    
    try:
        response = client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": "Say hello!"}],
            max_tokens=10
        )
        print("✅ SUCCESS!")
        print(f"Content: '{response.choices[0].message.content}'")
    except Exception as e:
        print(f"❌ FAILED: {e}")

if __name__ == "__main__":
    test_groq()
