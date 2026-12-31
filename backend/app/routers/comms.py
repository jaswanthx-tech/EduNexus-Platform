import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..migrations import notify_users
from ..models import (
    Announcement,
    Assignment,
    ClassEnrollment,
    ClassFacultyAllocation,
    ClassSection,
    Course,
    Notification,
    Quiz,
    QuizAttempt,
    Submission,
    User,
)
from ..security import get_current_user, require_role

router = APIRouter(prefix="/api", tags=["comms-and-performance"])


class CreateAnnouncementRequest(BaseModel):
    course_id: int = 1
    class_id: int | None = None
    title: str = Field(..., min_length=2, max_length=200)
    body: str = Field(..., min_length=3, max_length=5000)


@router.get("/announcements")
def list_announcements(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(Announcement)
    if user.role == "student":
        enrolled = [e.class_id for e in db.query(ClassEnrollment).filter(ClassEnrollment.student_user_id == user.id).all()]
        if enrolled:
            q = q.filter((Announcement.class_id.is_(None)) | (Announcement.class_id.in_(enrolled)))
    rows = q.order_by(Announcement.created_at.desc()).all()
    return {
        "announcements": [
            {
                "id": a.id,
                "course_id": a.course_id,
                "class_id": a.class_id,
                "author_name": a.author_name,
                "title": a.title,
                "body": a.body,
                "created_at": a.created_at.isoformat(),
            }
            for a in rows
        ]
    }


@router.post("/announcements")
def create_announcement(
    payload: CreateAnnouncementRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    ann = Announcement(
        course_id=payload.course_id,
        class_id=payload.class_id,
        author_id=user.id,
        author_name=user.full_name,
        title=payload.title.strip(),
        body=payload.body.strip(),
    )
    db.add(ann)
    db.flush()
    students = [u.id for u in db.query(User).filter(User.role == "student", User.is_active == True).all()]
    notify_users(db, students, "announcement", f"Announcement: {ann.title}", ann.body[:160])
    db.commit()
    return {"ok": True, "id": ann.id}


@router.delete("/announcements/{ann_id}")
def delete_announcement(
    ann_id: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    ann = db.query(Announcement).filter(Announcement.id == ann_id).first()
    if not ann:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found.")
    if user.role == "faculty" and ann.author_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized.")
    db.delete(ann)
    db.commit()
    return {"ok": True}


@router.get("/notifications")
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(Notification)
        .filter(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(80)
        .all()
    )
    unread = sum(1 for r in rows if not r.is_read)
    return {
        "unread_count": unread,
        "notifications": [
            {
                "id": n.id,
                "category": n.category,
                "title": n.title,
                "message": n.message,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in rows
        ],
    }


@router.post("/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    n.is_read = True
    db.commit()
    return {"ok": True}


@router.post("/notifications/read-all")
def mark_all_notifications_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read == False).update({"is_read": True})
    db.commit()
    return {"ok": True}


@router.get("/performance/student")
def student_performance(user: User = Depends(require_role("student")), db: Session = Depends(get_db)):
    enrollments = (
        db.query(ClassSection, Course)
        .join(ClassEnrollment, ClassEnrollment.class_id == ClassSection.id)
        .join(Course, ClassSection.course_id == Course.id)
        .filter(ClassEnrollment.student_user_id == user.id)
        .all()
    )
    assigned_faculty = []
    for sec, _course in enrollments:
        facs = (
            db.query(User)
            .join(ClassFacultyAllocation, ClassFacultyAllocation.faculty_user_id == User.id)
            .filter(ClassFacultyAllocation.class_id == sec.id)
            .all()
        )
        for f in facs:
            assigned_faculty.append({"identifier": f.identifier, "full_name": f.full_name, "class_name": sec.name})

    # Published assignment marks only
    subs = (
        db.query(Submission, Assignment)
        .join(Assignment, Submission.assignment_id == Assignment.id)
        .filter(Submission.student_user_id == user.id)
        .all()
    )
    assignment_marks = []
    pending_eval_count = 0
    for s, a in subs:
        if s.is_published and s.final_score is not None:
            assignment_marks.append(
                {
                    "assignment_id": a.id,
                    "title": a.title,
                    "module": a.module,
                    "score": s.final_score,
                    "max_marks": a.max_marks,
                    "feedback": s.final_feedback,
                    "published_at": s.published_at.isoformat() if s.published_at else None,
                }
            )
        else:
            pending_eval_count += 1

    attempts = (
        db.query(QuizAttempt, Quiz)
        .join(Quiz, QuizAttempt.quiz_id == Quiz.id)
        .filter(QuizAttempt.student_user_id == user.id)
        .order_by(QuizAttempt.submitted_at.desc())
        .all()
    )
    quiz_marks = [
        {
            "attempt_id": at.id,
            "quiz_id": qz.id,
            "title": qz.title,
            "module": qz.module,
            "score": at.score,
            "max_score": at.max_score,
            "submitted_at": at.submitted_at.isoformat(),
        }
        for at, qz in attempts
    ]

    total_earned = sum(m["score"] for m in assignment_marks) + sum(q["score"] for q in quiz_marks)
    total_possible = sum(m["max_marks"] for m in assignment_marks) + sum(q["max_score"] for q in quiz_marks)

    return {
        "courses": [
            {"course_id": c.id, "code": c.code, "title": c.title, "class_name": sec.name, "department": sec.department}
            for sec, c in enrollments
        ],
        "assigned_faculty": assigned_faculty,
        "assignment_marks": assignment_marks,
        "quiz_marks": quiz_marks,
        "pending_evaluations": pending_eval_count,
        "total_earned": round(total_earned, 2),
        "total_possible": round(total_possible, 2),
        "percentage": round((total_earned / total_possible) * 100, 1) if total_possible > 0 else 0.0,
    }


@router.get("/performance/gradebook")
def faculty_gradebook(
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    students = db.query(User).filter(User.role == "student").order_by(User.identifier.asc()).all()
    rows = []
    for st in students:
        subs = (
            db.query(Submission, Assignment)
            .join(Assignment, Submission.assignment_id == Assignment.id)
            .filter(Submission.student_user_id == st.id, Submission.is_published == True)
            .all()
        )
        attempts = db.query(QuizAttempt).filter(QuizAttempt.student_user_id == st.id).all()
        a_earned = sum(s.final_score or 0.0 for s, _ in subs)
        a_max = sum(a.max_marks for _, a in subs)
        q_earned = sum(at.score for at in attempts)
        q_max = sum(at.max_score for at in attempts)
        total_e = round(a_earned + q_earned, 2)
        total_m = round(a_max + q_max, 2)
        rows.append(
            {
                "registration_number": st.identifier,
                "full_name": st.full_name,
                "published_assignments": len(subs),
                "assignment_score": round(a_earned, 2),
                "assignment_max": round(a_max, 2),
                "quiz_attempts": len(attempts),
                "quiz_score": round(q_earned, 2),
                "quiz_max": round(q_max, 2),
                "total_score": total_e,
                "total_max": total_m,
                "percentage": round((total_e / total_m) * 100, 1) if total_m > 0 else 0.0,
            }
        )
    return {"gradebook": rows}


@router.get("/performance/gradebook/export")
def export_gradebook_csv(
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    data = faculty_gradebook(user=user, db=db)["gradebook"]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Registration Number", "Full Name", "Assignments", "Assignment Score", "Assignment Max", "Quiz Attempts", "Quiz Score", "Quiz Max", "Total Score", "Total Max", "Percentage"])
    for r in data:
        writer.writerow([
            r["registration_number"], r["full_name"], r["published_assignments"],
            r["assignment_score"], r["assignment_max"], r["quiz_attempts"],
            r["quiz_score"], r["quiz_max"], r["total_score"], r["total_max"], r["percentage"],
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="uhv_gradebook.csv"'},
    )
