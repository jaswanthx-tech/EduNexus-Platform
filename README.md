# EduAgent UHV — Academic Profile & Digital Classroom (Version 1.0)

Unified FastAPI + SQLAlchemy + vanilla HTML/CSS/JS platform providing role-based Student, Faculty, and Admin portals, Study Materials Library, Classroom Assignments, Practice Quizzes, Reflections, Gradebook, and optional Gemini AI UHV Teaching Assistant.

## Deployment (Render Free Tier)
- `render.yaml` provisions a free Python Web Service (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`) and a free PostgreSQL database.
- Note: Free-tier container filesystem is ephemeral; uploaded files in `backend/uploads/` do not persist across restarts or redeployments.
- Set `GEMINI_API_KEY`, `SEED_STUDENT_PASSWORD`, `SEED_FACULTY_PASSWORD`, and `SEED_ADMIN_PASSWORD` in Render Environment Variables.
