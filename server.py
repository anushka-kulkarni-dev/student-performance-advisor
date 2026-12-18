from flask import Flask, jsonify, request, send_from_directory
from pathlib import Path
import csv, json, uuid
from rule_engine import analyze_student, load_rules

ROOT = Path(__file__).parent
DATA_FILE = ROOT / "data" / "student_data.csv"
app = Flask(__name__, static_folder="static")

def read_students():
    if not DATA_FILE.exists(): return []
    with open(DATA_FILE, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))

def write_students(rows):
    fields = ["id","name","roll_no","attendance","study_hours","assignment_completion","marks_json","average_marks","status"]
    with open(DATA_FILE, "w", newline="", encoding="utf-8") as f:
        w=csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)

@app.get("/")
def home():
    return send_from_directory("static", "index.html")

@app.get("/api/overview")
def overview():
    students=read_students()
    vals=[]
    for s in students:
        try: vals.append(float(s.get("average_marks",0)))
        except: pass
    alerts=sum(1 for s in students if float(s.get("attendance") or 0)<75)
    return jsonify({"count":len(students),"average":round(sum(vals)/len(vals),1) if vals else 0,"alerts":alerts,"rules":len(load_rules()),"students":students[-8:]})

@app.post("/api/analyze")
def analyze():
    data=request.get_json(force=True)
    name=str(data.get("name","")).strip()
    marks=data.get("marks",{})
    if not name: return jsonify({"error":"Please enter a student name."}),400
    if not isinstance(marks,dict) or not marks: return jsonify({"error":"Enter marks for at least one subject."}),400
    try:
        for k,v in marks.items():
            if not str(k).strip() or not 0 <= float(v) <= 100: raise ValueError()
        attendance=float(data.get("attendance",0)); hours=float(data.get("study_hours",0)); assignments=float(data.get("assignment_completion",0))
        if not 0<=attendance<=100 or not 0<=assignments<=100 or not 0<=hours<=24: raise ValueError()
    except (TypeError,ValueError):
        return jsonify({"error":"Check your inputs: marks, attendance and assignments must be 0–100; study hours must be 0–24."}),400
    student={"name":name,"attendance":attendance,"study_hours":hours,"assignment_completion":assignments,"marks":{k:float(v) for k,v in marks.items()}}
    result=analyze_student(student)
    result["student"]=student
    result["id"]=str(uuid.uuid4())[:8]
    return jsonify(result)

@app.post("/api/students")
def save_student():
    data=request.get_json(force=True)
    result=data.get("result",{})
    student=result.get("student",{})
    if not student: return jsonify({"error":"Analyze a student first."}),400
    rows=read_students()
    row={"id":result.get("id",str(uuid.uuid4())[:8]),"name":student.get("name",""),"roll_no":data.get("roll_no","—"),"attendance":student.get("attendance",0),"study_hours":student.get("study_hours",0),"assignment_completion":student.get("assignment_completion",0),"marks_json":json.dumps(student.get("marks",{})),"average_marks":result.get("average_marks",0),"status":result.get("status","")}
    rows.append(row); write_students(rows)
    return jsonify({"ok":True})

@app.get("/api/students")
def students():
    rows=read_students()
    out=[]
    for r in rows:
        try: marks=json.loads(r.get("marks_json","{}"))
        except: marks={}
        out.append({**r,"marks":marks})
    return jsonify(out)

@app.put("/api/students/<student_id>")
def update_student(student_id):
    data = request.get_json(force=True)
    rows = read_students()
    index = next((i for i, row in enumerate(rows) if row.get("id") == student_id), None)
    if index is None:
        return jsonify({"error": "Student record not found."}), 404
    try:
        name = str(data.get("name", rows[index].get("name", ""))).strip()
        roll_no = str(data.get("roll_no", rows[index].get("roll_no", "—"))).strip() or "—"
        marks = data.get("marks", json.loads(rows[index].get("marks_json", "{}")))
        attendance = float(data.get("attendance", rows[index].get("attendance", 0)))
        study_hours = float(data.get("study_hours", rows[index].get("study_hours", 0)))
        assignments = float(data.get("assignment_completion", rows[index].get("assignment_completion", 0)))
        if not name:
            raise ValueError("Enter a student name.")
        if not isinstance(marks, dict) or not marks:
            raise ValueError("Enter marks for at least one subject.")
        clean_marks = {}
        for subject, value in marks.items():
            subject = str(subject).strip()
            score = float(value)
            if not subject or not 0 <= score <= 100:
                raise ValueError("Subject names are required and marks must be from 0 to 100.")
            clean_marks[subject] = score
        if not 0 <= attendance <= 100 or not 0 <= assignments <= 100 or not 0 <= study_hours <= 24:
            raise ValueError("Attendance and assignments must be 0–100; study hours must be 0–24.")
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        return jsonify({"error": str(exc) or "Please check the submitted values."}), 400

    student = {"name": name, "attendance": attendance, "study_hours": study_hours,
               "assignment_completion": assignments, "marks": clean_marks}
    result = analyze_student(student)
    rows[index].update({"name": name, "roll_no": roll_no, "attendance": attendance,
                        "study_hours": study_hours, "assignment_completion": assignments,
                        "marks_json": json.dumps(clean_marks), "average_marks": result["average_marks"],
                        "status": result["status"]})
    write_students(rows)
    return jsonify({"ok": True, "record": {**rows[index], "marks": clean_marks}, "analysis": result})

@app.delete("/api/students/<student_id>")
def delete_student(student_id):
    rows = read_students()
    filtered = [row for row in rows if row.get("id") != student_id]
    if len(filtered) == len(rows):
        return jsonify({"error": "Student record not found."}), 404
    write_students(filtered)
    return jsonify({"ok": True})

@app.get("/api/rules")
def rules(): return jsonify(load_rules())

@app.get("/api/study-plan")
def study_plan():
    subjects=request.args.get("subjects","Mathematics,Programming,Database Systems,Operating Systems").split(",")
    subjects=[s.strip() for s in subjects if s.strip()][:7] or ["Mathematics"]
    mins=int(request.args.get("minutes",40))
    days=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"]
    return jsonify([{"day":days[i],"subject":subjects[i%len(subjects)],"minutes":mins if i%2==0 else max(20,mins-10),"task":"Review notes and practise exam-style questions"} for i in range(7)])

if __name__ == "__main__":
    app.run(host="127.0.0.1",port=5000,debug=False)
