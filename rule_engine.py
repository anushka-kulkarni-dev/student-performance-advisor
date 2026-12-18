import json
from pathlib import Path

DATA_DIR = Path(__file__).parent / "data"
RULES_FILE = DATA_DIR / "academic_rules.json"

def load_rules():
    with open(RULES_FILE, "r", encoding="utf-8") as f:
        return json.load(f)

def analyze_student(student, rules=None):
    rules = rules if rules is not None else load_rules()
    marks = {str(k): float(v) for k, v in student.get("marks", {}).items()}
    average = sum(marks.values()) / len(marks) if marks else 0.0
    attendance = float(student.get("attendance", 0))
    study_hours = float(student.get("study_hours", 0))
    assignments = float(student.get("assignment_completion", 0))
    triggered = []
    recommendations = []

    context = {
        "attendance": attendance,
        "study_hours": study_hours,
        "assignment_completion": assignments,
        "average_marks": average,
        "marks": marks
    }

    for rule in rules:
        condition = rule.get("condition", {})
        kind = condition.get("type")
        fired = False
        if kind == "attendance_below":
            fired = attendance < float(condition["value"])
        elif kind == "study_hours_below":
            fired = study_hours < float(condition["value"])
        elif kind == "assignment_below":
            fired = assignments < float(condition["value"])
        elif kind == "average_below":
            fired = average < float(condition["value"])
        elif kind == "average_at_least":
            fired = average >= float(condition["value"])
        elif kind == "attendance_at_least":
            fired = attendance >= float(condition["value"])
        elif kind == "subject_below":
            fired = any(v < float(condition["value"]) for v in marks.values())
        elif kind == "subject_at_least":
            fired = any(v >= float(condition["value"]) for v in marks.values())
        elif kind == "combined_good":
            fired = average >= float(condition["average"]) and attendance >= float(condition["attendance"])
        if fired:
            triggered.append({"id": rule["id"], "name": rule["name"], "reason": rule["reason"]})
            if rule.get("recommendation"):
                recommendations.append(rule["recommendation"])

    strengths = [subject for subject, mark in marks.items() if mark >= 75]
    weak_subjects = [subject for subject, mark in marks.items() if mark < 40]

    if average >= 85 and attendance >= 85:
        status = "Excellent"
    elif average >= 70 and attendance >= 75:
        status = "Good"
    elif average >= 50:
        status = "Average"
    else:
        status = "Needs Improvement"

    if weak_subjects:
        recommendations.append("Prioritize " + ", ".join(weak_subjects) + " with short, regular practice sessions.")
    if not recommendations:
        recommendations.append("Maintain a consistent routine, review notes weekly, and practise with questions.")
    # Deduplicate while preserving order.
    recommendations = list(dict.fromkeys(recommendations))
    return {
        "average_marks": round(average, 2),
        "status": status,
        "strengths": strengths,
        "weak_subjects": weak_subjects,
        "recommendations": recommendations,
        "triggered_rules": triggered,
        "context": context
    }
