
from flask import Flask, jsonify, request, send_from_directory, g
from pathlib import Path
from functools import wraps
from urllib.parse import urlparse
import os
import uuid

import jwt
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from jwt import PyJWKClient

from rule_engine import analyze_student, load_rules


ROOT = Path(__file__).parent
app = Flask(__name__, static_folder="static")

DATABASE_URL = os.environ.get("DATABASE_URL")

AUTH_BASE_URL = os.environ.get(
    "NEON_AUTH_BASE_URL",
    "https://ep-round-forest-bfrhzect.neonauth.c-5.us-west-2.aws.neon.tech/neondb/auth"
)

AUTH_JWKS_URL = os.environ.get(
    "NEON_AUTH_JWKS_URL",
    f"{AUTH_BASE_URL}/.well-known/jwks.json"
)

AUTH_ISSUER = (
    f"{urlparse(AUTH_BASE_URL).scheme}://"
    f"{urlparse(AUTH_BASE_URL).netloc}"
)

jwks_client = PyJWKClient(AUTH_JWKS_URL)


def get_db():
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not configured.")

    return psycopg.connect(
        DATABASE_URL,
        row_factory=dict_row
    )


def require_login(func):
    @wraps(func)
    def wrapper(*args, **kwargs):

        header = request.headers.get("Authorization", "")

        if not header.startswith("Bearer "):
            return jsonify({"error": "Please sign in first."}), 401

        token = header.split(" ", 1)[1].strip()

        try:
            signing_key = jwks_client.get_signing_key_from_jwt(token)

            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=["EdDSA"],
                issuer=AUTH_ISSUER,
                options={
                    "verify_aud": False,
                    "require": ["exp", "iat", "sub", "iss"]
                }
            )

            user_id = claims.get("sub")

            if not user_id:
                raise ValueError("Missing user ID.")

            g.user_id = user_id

        except Exception:
            return jsonify({
                "error": "Your session is invalid or expired. Please sign in again."
            }), 401

        return func(*args, **kwargs)

    return wrapper


@app.get("/")
def home():
    return send_from_directory("static", "index.html")


@app.post("/api/analyze")
def analyze():

    data = request.get_json(force=True)

    name = str(data.get("name", "")).strip()
    marks = data.get("marks", {})

    if not name:
        return jsonify({"error": "Please enter a student name."}), 400

    if not isinstance(marks, dict) or not marks:
        return jsonify({
            "error": "Enter marks for at least one subject."
        }), 400

    try:
        for key, value in marks.items():
            if not str(key).strip() or not 0 <= float(value) <= 100:
                raise ValueError()

        attendance = float(data.get("attendance", 0))
        hours = float(data.get("study_hours", 0))
        assignments = float(data.get("assignment_completion", 0))

        if (
            not 0 <= attendance <= 100
            or not 0 <= assignments <= 100
            or not 0 <= hours <= 24
        ):
            raise ValueError()

    except (TypeError, ValueError):
        return jsonify({
            "error": "Check your inputs: marks, attendance and assignments must be 0–100; study hours must be 0–24."
        }), 400

    student = {
        "name": name,
        "attendance": attendance,
        "study_hours": hours,
        "assignment_completion": assignments,
        "marks": {
            key: float(value)
            for key, value in marks.items()
        }
    }

    result = analyze_student(student)

    result["student"] = student
    result["id"] = str(uuid.uuid4())[:8]

    return jsonify(result)


@app.get("/api/overview")
@require_login
def overview():

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT id, name, roll_no, attendance, study_hours,
                       assignment_completion, marks_json,
                       average_marks, status
                FROM student_records
                WHERE user_id = %s
                ORDER BY created_at DESC
            """, (g.user_id,))

            students = cur.fetchall()

    values = [
        float(s["average_marks"] or 0)
        for s in students
    ]

    alerts = sum(
        1 for s in students
        if float(s["attendance"] or 0) < 75
    )

    recent = [
        {
            **student,
            "marks": student["marks_json"]
        }
        for student in students[:8]
    ]

    return jsonify({
        "count": len(students),
        "average": round(sum(values) / len(values), 1) if values else 0,
        "alerts": alerts,
        "rules": len(load_rules()),
        "students": recent
    })


@app.post("/api/students")
@require_login
def save_student():

    data = request.get_json(force=True)

    result = data.get("result", {})
    student = result.get("student", {})

    if not student:
        return jsonify({
            "error": "Analyze a student first."
        }), 400

    student_id = result.get("id") or str(uuid.uuid4())[:8]

    try:
        with get_db() as conn:
            with conn.cursor() as cur:

                cur.execute("""
                    INSERT INTO student_records (
                        id, user_id, name, roll_no,
                        attendance, study_hours,
                        assignment_completion, marks_json,
                        average_marks, status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """, (
                    student_id,
                    g.user_id,
                    student.get("name", ""),
                    data.get("roll_no", "—"),
                    student.get("attendance", 0),
                    student.get("study_hours", 0),
                    student.get("assignment_completion", 0),
                    Jsonb(student.get("marks", {})),
                    result.get("average_marks", 0),
                    result.get("status", "")
                ))

        return jsonify({"ok": True})

    except Exception:
        app.logger.exception("Could not save student")

        return jsonify({
            "error": "Could not save the student record."
        }), 500


@app.get("/api/students")
@require_login
def students():

    with get_db() as conn:
        with conn.cursor() as cur:

            cur.execute("""
                SELECT id, name, roll_no, attendance,
                       study_hours, assignment_completion,
                       marks_json, average_marks, status
                FROM student_records
                WHERE user_id = %s
                ORDER BY created_at DESC
            """, (g.user_id,))

            rows = cur.fetchall()

    return jsonify([
        {
            **row,
            "marks": row["marks_json"]
        }
        for row in rows
    ])


@app.put("/api/students/<student_id>")
@require_login
def update_student(student_id):

    data = request.get_json(force=True)

    with get_db() as conn:
        with conn.cursor() as cur:

            cur.execute("""
                SELECT *
                FROM student_records
                WHERE id = %s AND user_id = %s
            """, (student_id, g.user_id))

            existing = cur.fetchone()

            if not existing:
                return jsonify({
                    "error": "Student record not found."
                }), 404

            try:
                name = str(
                    data.get("name", existing["name"])
                ).strip()

                roll_no = str(
                    data.get("roll_no", existing["roll_no"])
                ).strip() or "—"

                marks = data.get(
                    "marks",
                    existing["marks_json"]
                )

                attendance = float(
                    data.get("attendance", existing["attendance"])
                )

                hours = float(
                    data.get("study_hours", existing["study_hours"])
                )

                assignments = float(
                    data.get(
                        "assignment_completion",
                        existing["assignment_completion"]
                    )
                )

                if not name:
                    raise ValueError("Enter a student name.")

                if not isinstance(marks, dict) or not marks:
                    raise ValueError(
                        "Enter marks for at least one subject."
                    )

                clean_marks = {}

                for subject, value in marks.items():

                    subject = str(subject).strip()
                    score = float(value)

                    if not subject or not 0 <= score <= 100:
                        raise ValueError(
                            "Subject names are required and marks must be from 0 to 100."
                        )

                    clean_marks[subject] = score

                if (
                    not 0 <= attendance <= 100
                    or not 0 <= assignments <= 100
                    or not 0 <= hours <= 24
                ):
                    raise ValueError(
                        "Attendance and assignments must be 0–100; study hours must be 0–24."
                    )

            except (TypeError, ValueError) as exc:
                return jsonify({"error": str(exc)}), 400

            student = {
                "name": name,
                "attendance": attendance,
                "study_hours": hours,
                "assignment_completion": assignments,
                "marks": clean_marks
            }

            result = analyze_student(student)

            cur.execute("""
                UPDATE student_records
                SET name = %s,
                    roll_no = %s,
                    attendance = %s,
                    study_hours = %s,
                    assignment_completion = %s,
                    marks_json = %s,
                    average_marks = %s,
                    status = %s
                WHERE id = %s AND user_id = %s
            """, (
                name,
                roll_no,
                attendance,
                hours,
                assignments,
                Jsonb(clean_marks),
                result["average_marks"],
                result["status"],
                student_id,
                g.user_id
            ))

    return jsonify({
        "ok": True,
        "record": {
            "id": student_id,
            "name": name,
            "roll_no": roll_no,
            "attendance": attendance,
            "study_hours": hours,
            "assignment_completion": assignments,
            "marks": clean_marks,
            "average_marks": result["average_marks"],
            "status": result["status"]
        },
        "analysis": result
    })


@app.delete("/api/students/<student_id>")
@require_login
def delete_student(student_id):

    with get_db() as conn:
        with conn.cursor() as cur:

            cur.execute("""
                DELETE FROM student_records
                WHERE id = %s AND user_id = %s
                RETURNING id
            """, (student_id, g.user_id))

            deleted = cur.fetchone()

    if not deleted:
        return jsonify({
            "error": "Student record not found."
        }), 404

    return jsonify({"ok": True})


@app.get("/api/rules")
def rules():
    return jsonify(load_rules())


@app.get("/api/study-plan")
def study_plan():

    subjects = request.args.get(
        "subjects",
        "Mathematics,Programming,Database Systems,Operating Systems"
    ).split(",")

    subjects = [
        s.strip()
        for s in subjects
        if s.strip()
    ][:7] or ["Mathematics"]

    mins = int(request.args.get("minutes", 40))

    days = [
        "Monday", "Tuesday", "Wednesday", "Thursday",
        "Friday", "Saturday", "Sunday"
    ]

    return jsonify([
        {
            "day": days[i],
            "subject": subjects[i % len(subjects)],
            "minutes": mins if i % 2 == 0 else max(20, mins - 10),
            "task": "Review notes and practise exam-style questions"
        }
        for i in range(7)
    ])


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=False
    )
