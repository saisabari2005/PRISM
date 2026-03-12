import os
import sys

def main():
    print("⚠️  NOTICE: Ollama has been removed from the core Resume Analyzer project.")
    print("🚀 The project has been migrated to GROQ (llama-3.1-8b-instant) for faster, reliable inference.")
    print("\nTo test your LLM connection, please use: python test_llm_direct.py")
    print("-" * 60)
    
    # Run the new test script automatically
    os.system("python test_llm_direct.py")

if __name__ == "__main__":
    main()
