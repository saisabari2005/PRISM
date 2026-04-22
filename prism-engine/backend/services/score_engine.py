"""
Prism Engine — Score Calculation Engine
Applies the weighted formula to produce the final Prism Score (0-1000).
"""

# Weights (must sum to 1.0)
RESUME_WEIGHT = 0.25
APTITUDE_WEIGHT = 0.20
TECHNICAL_WEIGHT = 0.25
INTERVIEW_WEIGHT = 0.30


def calculate_prism_score(
    resume_score: float,
    aptitude_score: float,
    technical_score: float,
    interview_score: float,
) -> float:
    """
    Calculate the Prism Score using the weighted formula:
      Prism Score = resume * 25% + aptitude * 20% + technical * 25% + interview * 30%

    All inputs and output are on a 0-1000 scale.
    Returns the score rounded to 2 decimal places.
    """
    score = (
        resume_score * RESUME_WEIGHT
        + aptitude_score * APTITUDE_WEIGHT
        + technical_score * TECHNICAL_WEIGHT
        + interview_score * INTERVIEW_WEIGHT
    )
    return round(min(max(score, 0.0), 1000.0), 2)


def get_grade(prism_score: float) -> dict:
    """
    Convert a Prism Score (0-1000) to a letter grade + label + color.
    """
    if prism_score >= 850:
        return {"grade": "A+", "label": "Outstanding", "color": "#10b981"}
    elif prism_score >= 750:
        return {"grade": "A", "label": "Excellent", "color": "#22c55e"}
    elif prism_score >= 650:
        return {"grade": "B+", "label": "Very Good", "color": "#84cc16"}
    elif prism_score >= 550:
        return {"grade": "B", "label": "Good", "color": "#eab308"}
    elif prism_score >= 450:
        return {"grade": "C", "label": "Average", "color": "#f97316"}
    elif prism_score >= 350:
        return {"grade": "D", "label": "Below Average", "color": "#ef4444"}
    else:
        return {"grade": "F", "label": "Needs Significant Improvement", "color": "#dc2626"}


def normalize_resume_score(raw_score: float) -> float:
    """
    The Resume Analyzer returns an 'overall_score' on a 0-1000 scale.
    For the Prism formula (which is now also 0-1000), pass it through directly.
    """
    return round(min(max(raw_score, 0.0), 1000.0), 2)
