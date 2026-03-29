import os
import json
import logging
from groq import AsyncGroq

logger = logging.getLogger("prism.report")

client = None


def get_client() -> AsyncGroq:
    global client
    if client is None:
        api_key = os.getenv("GROQ_API_KEY", "")
        if not api_key:
            raise ValueError("GROQ_API_KEY not set in environment")
        client = AsyncGroq(api_key=api_key)
    return client


async def generate_report(
    roll_no: str,
    domain: str,
    prism_score: float,
    grade: dict,
    resume_score: float,
    resume_breakdown: dict | None,
    aptitude_score: float,
    technical_score: float,
    interview_score: float,
) -> dict:
    """
    Generate a comprehensive Prism Assessment Report using Groq LLM.
    Returns a structured dict with strengths, weaknesses, recommendations, improvement_plan.
    """
    breakdown_text = ""
    if resume_breakdown:
        breakdown_text = f"\nResume Breakdown: {json.dumps(resume_breakdown, indent=2)}"

    prompt = f"""You are PRISM — an AI placement readiness assessment engine.

You have just completed a full domain-specific assessment for a student.

Student Roll No: {roll_no}
Target Domain: {domain}
Overall Prism Score: {prism_score}/1000 (Grade: {grade['grade']} — {grade['label']})

Score Breakdown:
- Resume Analysis Score: {resume_score}/1000 (Weight: 30%)
- Aptitude Test Score: {aptitude_score}/1000 (Weight: 15%)
- Technical MCQ Score: {technical_score}/1000 (Weight: 15%)
- AI Interview Score: {interview_score}/1000 (Weight: 40%)
{breakdown_text}

Generate a comprehensive personalized assessment report. Be specific to the {domain} domain.
Be honest but encouraging. Be specific and actionable.

Return ONLY a valid JSON object with this exact structure (no markdown, no preamble):
{{
  "summary": "2-3 sentence overall assessment of the student's readiness for {domain} roles.",
  "strengths": [
    "Specific strength 1 relevant to their scores and domain",
    "Specific strength 2",
    "Specific strength 3"
  ],
  "weaknesses": [
    "Specific area needing improvement 1",
    "Specific area needing improvement 2",
    "Specific area needing improvement 3"
  ],
  "recommendations": [
    {{
      "priority": "High",
      "area": "Area name (e.g., Technical Skills, Interview Prep, Resume Quality)",
      "action": "Specific, actionable recommendation"
    }},
    {{
      "priority": "Medium",
      "area": "Area name",
      "action": "Specific, actionable recommendation"
    }},
    {{
      "priority": "Low",
      "area": "Area name",
      "action": "Specific, actionable recommendation"
    }}
  ],
  "improvement_plan": [
    {{
      "week": "Week 1-2",
      "focus": "Focus area for this period",
      "tasks": ["Task 1", "Task 2"]
    }},
    {{
      "week": "Week 3-4",
      "focus": "Focus area for this period",
      "tasks": ["Task 1", "Task 2"]
    }},
    {{
      "week": "Week 5-8",
      "focus": "Focus area for this period",
      "tasks": ["Task 1", "Task 2"]
    }}
  ],
  "placement_readiness": "A single sentence indicating whether this student is ready for placement, needs X more weeks of preparation, or needs significant improvement before applying."
}}"""

    try:
        groq_client = get_client()
        response = await groq_client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[
                {
                    "role": "system",
                    "content": "You are an expert placement counselor and AI assessment engine. Return only valid JSON with no extra text.",
                },
                {"role": "user", "content": prompt},
            ],
            temperature=0.5,
            max_tokens=2048,
        )

        content = response.choices[0].message.content.strip()

        # Extract JSON if wrapped in markdown
        if "```json" in content:
            content = content.split("```json")[1].split("```")[0].strip()
        elif "```" in content:
            content = content.split("```")[1].split("```")[0].strip()

        report = json.loads(content)
        logger.info(f"[REPORT] Generated for roll_no={roll_no} domain={domain}")
        return report

    except Exception as e:
        logger.error(f"[REPORT] Error generating report: {e}")
        # Return a fallback report
        return {
            "summary": f"Assessment completed for {domain} domain with a Prism Score of {prism_score}/100.",
            "strengths": [
                "Completed all three stages of the assessment",
                f"Showed interest in the {domain} domain",
                "Demonstrated commitment to placement preparation",
            ],
            "weaknesses": [
                "Report generation failed — please retry for detailed insights",
                "Manual review is recommended",
            ],
            "recommendations": [
                {
                    "priority": "High",
                    "area": "Technical Skills",
                    "action": f"Focus on core {domain} technical concepts and practice coding problems daily.",
                }
            ],
            "improvement_plan": [
                {
                    "week": "Week 1-2",
                    "focus": "Foundation",
                    "tasks": [f"Review {domain} fundamentals", "Practice aptitude daily"],
                }
            ],
            "placement_readiness": f"Score of {prism_score}/100 — continue preparation and retake assessment in 4-6 weeks.",
        }
