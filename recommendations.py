def build_study_plan(marks, daily_hours):
    if not marks:
        return []
    subjects = sorted(marks.items(), key=lambda item: float(item[1]))
    # Give weaker subjects greater weight, while ensuring every subject receives time.
    weights = {name: max(1.0, 100.0 - float(mark)) for name, mark in subjects}
    total_weight = sum(weights.values())
    total_minutes = int(float(daily_hours) * 60)
    allocations = {name: max(10, int(total_minutes * weight / total_weight)) for name, weight in weights.items()}
    # Normalize over-allocation caused by the 10-minute minimum.
    while sum(allocations.values()) > total_minutes:
        candidate = max(allocations, key=lambda k: allocations[k])
        if allocations[candidate] > 10:
            allocations[candidate] -= 5
        else:
            break
    while sum(allocations.values()) < total_minutes:
        candidate = min(allocations, key=lambda k: float(marks[k]))
        allocations[candidate] += 5
        if sum(allocations.values()) > total_minutes:
            allocations[candidate] -= sum(allocations.values()) - total_minutes
    days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    rows = []
    for i, (subject, mark) in enumerate(subjects):
        minutes = allocations[subject]
        rows.append({
            "Day": days[i % len(days)],
            "Subject": subject,
            "Current Marks": f"{float(mark):.0f}/100",
            "Suggested Daily Time": f"{minutes} min",
            "Focus Activity": "Review concepts and solve practice questions" if float(mark) < 50 else "Revise notes and practise exam-style questions"
        })
    return rows
