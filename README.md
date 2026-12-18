# Student Performance Advisor — Interactive Edition

A redesigned, animated dark-mode frontend for the existing rule-based Student Performance Advisor. It uses the same `rule_engine.py` and academic rules; the interface is plain HTML/CSS/JavaScript and the local API is Python + Flask.

## Run on Windows
1. Extract this ZIP.
2. Open the extracted `Student_Performance_Advisor_Interactive` folder in VS Code.
3. In VS Code choose **Terminal → New Terminal**.
4. Run these commands one by one:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe server.py
```

5. Open Chrome and visit **http://127.0.0.1:5000**.
6. Keep the terminal open while using the website. Press `Ctrl+C` in the terminal to stop it.

## Features
- Animated background, glowing gradient cards, glassmorphism, hover states
- Dashboard overview and charts
- Student analysis using the existing explainable IF–THEN rule engine
- Triggered rule explanations and personalized recommendations
- Save analyzed students to local CSV
- Student records and study planner
- No paid API key required

## Notes
This is a local demo. Student data is stored locally in `data/student_data.csv`. Use fictional data for demonstrations.
