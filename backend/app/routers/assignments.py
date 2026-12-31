import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..ai_service import call_gemini, extract_plain_text, parse_json_safely
from ..config import AI_ENABLED, ALLOWED_SUBMISSION_EXTENSIONS, SUBMISSIONS_UPLOAD_DIR
from ..database import get_db
from ..migrations import notify_users
from ..models import (
    Assignment,
    ClassEnrollment,
    Course,
    DeadlineExtension,
    GradingAuditLog,
    Submission,
    User,
    utcnow,
)
from ..security import get_current_user, log_audit, require_role

router = APIRouter(prefix="/api/assignments", tags=["assignments"])


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_dt(value: str | None) -> datetime | None:
    if not value or not value.strip():
        return None
    raw = value.strip().replace("Z", "+00:00")
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def effective_deadline(db: Session, assignment: Assignment, student_user_id: int | None) -> datetime:
    base_dl = _as_utc(assignment.deadline_at)
    q = db.query(DeadlineExtension).filter(DeadlineExtension.assignment_id == assignment.id)
    if student_user_id is not None:
        q = q.filter((DeadlineExtension.student_user_id == student_user_id) | (DeadlineExtension.student_user_id.is_(None)))
    else:
        q = q.filter(DeadlineExtension.student_user_id.is_(None))
    exts = q.order_by(DeadlineExtension.extended_deadline_at.desc()).all()
    for ext in exts:
        ext_dl = _as_utc(ext.extended_deadline_at)
        if ext_dl and ext_dl > base_dl:
            base_dl = ext_dl
    return base_dl


def _assignment_student_status(a: Assignment, sub: Submission | None, eff_dl: datetime, now: datetime) -> str:
    release = _as_utc(a.release_at)
    if sub:
        if sub.is_published:
            return "evaluated"
        return "submitted"
    if release and now < release:
        return "upcoming"
    if now > eff_dl:
        return "overdue" if a.late_policy != "strict_close" else "closed"
    return "pending"


def _serialize_assignment(db: Session, a: Assignment, user: User) -> dict:
    now = utcnow()
    eff_dl = effective_deadline(db, a, user.id if user.role == "student" else None)
    sub = None
    if user.role == "student":
        sub = (
            db.query(Submission)
            .filter(Submission.assignment_id == a.id, Submission.student_user_id == user.id)
            .first()
        )
    student_status = _assignment_student_status(a, sub, eff_dl, now) if user.role == "student" else a.status
    sub_count = db.query(Submission).filter(Submission.assignment_id == a.id).count()
    return {
        "id": a.id,
        "course_id": a.course_id,
        "class_id": a.class_id,
        "created_by_name": a.created_by_name,
        "title": a.title,
        "description": a.description,
        "instructions": a.instructions,
        "module": a.module,
        "release_at": _as_utc(a.release_at).isoformat() if a.release_at else None,
        "deadline_at": _as_utc(a.deadline_at).isoformat() if a.deadline_at else None,
        "effective_deadline_at": eff_dl.isoformat(),
        "is_past_deadline": now > eff_dl,
        "max_marks": a.max_marks,
        "allowed_formats": a.allowed_formats,
        "max_file_size_mb": a.max_file_size_mb,
        "allow_resubmission": a.allow_resubmission,
        "late_policy": a.late_policy,
        "rubric": json.loads(a.rubric_json or "[]"),
        "attachment_material_id": a.attachment_material_id,
        "status": a.status,
        "student_status": student_status,
        "submission_count": sub_count,
        "my_submission": _serialize_submission(sub, for_student=True) if (user.role == "student" and sub) else None,
        "created_at": _as_utc(a.created_at).isoformat() if a.created_at else None,
    }


def _serialize_submission(sub: Submission, for_student: bool = False, student_user: User | None = None) -> dict:
    base = {
        "id": sub.id,
        "assignment_id": sub.assignment_id,
        "student_user_id": sub.student_user_id,
        "student_name": student_user.full_name if student_user else None,
        "student_reg_no": student_user.identifier if student_user else None,
        "text_response": sub.text_response,
        "original_filename": sub.original_filename,
        "file_size_bytes": sub.file_size_bytes,
        "attempt_number": sub.attempt_number,
        "submitted_at": _as_utc(sub.submitted_at).isoformat() if sub.submitted_at else None,
        "status": sub.status,
        "is_published": sub.is_published,
        "final_score": sub.final_score if (not for_student or sub.is_published) else None,
        "final_feedback": sub.final_feedback if (not for_student or sub.is_published) else "",
        "graded_by_name": sub.graded_by_name if (not for_student or sub.is_published) else "",
        "published_at": _as_utc(sub.published_at).isoformat() if (sub.published_at and (not for_student or sub.is_published)) else None,
    }
    if not for_student:
        base.update(
            {
                "ai_suggested_score": sub.ai_suggested_score,
                "ai_criteria": json.loads(sub.ai_criteria_json or "[]"),
                "ai_strengths": sub.ai_strengths,
                "ai_improvements": sub.ai_improvements,
                "ai_feedback": sub.ai_feedback,
                "ai_explanation": sub.ai_explanation,
                "ai_status": sub.ai_status,
            }
        )
    return base


class CreateAssignmentRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=220)
    description: str = ""
    instructions: str = ""
    module: str = "Module 1"
    course_id: int | None = None
    class_id: int | None = None
    release_at: str | None = None
    deadline_at: str
    max_marks: float = Field(default=10.0, gt=0)
    allowed_formats: str = ".pdf,.docx,.txt"
    max_file_size_mb: int = Field(default=10, ge=1, le=50)
    allow_resubmission: bool = True
    late_policy: str = "strict_close"
    rubric: list[dict] = Field(default_factory=list)
    attachment_material_id: int | None = None
    status: str = Field(default="published", pattern="^(draft|published|archived)$")


class ExtendDeadlineRequest(BaseModel):
    extended_deadline_at: str
    student_user_id: int | None = None
    reason: str = ""


class GradeSubmissionRequest(BaseModel):
    action: str = Field(..., pattern="^(accept_ai|override|manual|publish)$")
    score: float | None = Field(default=None, ge=0)
    feedback: str | None = None
    reason: str = ""
    publish: bool = False


@router.get("")
def list_assignments(
    filter_status: str = Query(default="all"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Assignment)
    if user.role == "student":
        class_ids = [r[0] for r in db.query(ClassEnrollment.class_id).filter(ClassEnrollment.student_user_id == user.id).all()]
        q = q.filter(Assignment.status == "published")
        if class_ids:
            q = q.filter((Assignment.class_id.in_(class_ids)) | (Assignment.class_id.is_(None)))
        else:
            q = q.filter(Assignment.class_id.is_(None))
    rows = q.order_by(Assignment.deadline_at.asc()).all()
    items = [_serialize_assignment(db, a, user) for a in rows]

    fs = filter_status.strip().lower()
    if user.role == "student" and fs != "all":
        items = [it for it in items if it["student_status"] == fs]
    return {"assignments": items, "server_time_utc": utcnow().isoformat()}


@router.post("")
def create_assignment(
    payload: CreateAssignmentRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    course_id = payload.course_id
    if not course_id:
        course = db.query(Course).order_by(Course.id.asc()).first()
        if not course:
            raise HTTPException(status_code=400, detail="No course found.")
        course_id = course.id

    dl = _parse_dt(payload.deadline_at)
    if not dl:
        raise HTTPException(status_code=400, detail="Valid deadline_at ISO timestamp is required.")
    rel = _parse_dt(payload.release_at)

    rubric = payload.rubric or [
        {"criterion": "Conceptual understanding", "max_marks": round(payload.max_marks * 0.4, 2)},
        {"criterion": "Explanation & clarity", "max_marks": round(payload.max_marks * 0.3, 2)},
        {"criterion": "Real-life examples & application", "max_marks": round(payload.max_marks * 0.3, 2)},
    ]

    a = Assignment(
        course_id=course_id,
        class_id=payload.class_id,
        created_by_id=user.id,
        created_by_name=user.full_name,
        title=payload.title.strip(),
        description=payload.description.strip(),
        instructions=payload.instructions.strip(),
        module=payload.module.strip() or "Module 1",
        release_at=rel,
        deadline_at=dl,
        max_marks=payload.max_marks,
        allowed_formats=payload.allowed_formats.strip(),
        max_file_size_mb=payload.max_file_size_mb,
        allow_resubmission=payload.allow_resubmission,
        late_policy=payload.late_policy,
        rubric_json=json.dumps(rubric),
        attachment_material_id=payload.attachment_material_id,
        status=payload.status,
    )
    db.add(a)
    db.commit()
    db.refresh(a)

    if a.status == "published":
        s_ids = [r[0] for r in db.query(User.id).filter(User.role == "student", User.is_active.is_(True)).all()]
        notify_users(db, s_ids, "assignment", f"New Assignment: {a.title}", f"Due: {dl.isoformat()} | Max marks: {a.max_marks}")
        db.commit()

    log_audit(db, user, "assignment_create", str(a.id), f"Created assignment '{a.title}' ({a.status})")
    return {"ok": True, "assignment": _serialize_assignment(db, a, user)}


@router.put("/{assignment_id}")
def update_assignment(
    assignment_id: int,
    payload: CreateAssignmentRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    a = db.query(Assignment).filter(Assignment.id == assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found.")
    a.title = payload.title.strip()
    a.description = payload.description.strip()
    a.instructions = payload.instructions.strip()
    a.module = payload.module.strip() or a.module
    a.deadline_at = _parse_dt(payload.deadline_at) or a.deadline_at
    a.release_at = _parse_dt(payload.release_at)
    a.max_marks = payload.max_marks
    a.allowed_formats = payload.allowed_formats.strip()
    a.max_file_size_mb = payload.max_file_size_mb
    a.allow_resubmission = payload.allow_resubmission
    a.late_policy = payload.late_policy
    if payload.rubric:
        a.rubric_json = json.dumps(payload.rubric)
    a.status = payload.status
    a.updated_at = utcnow()
    db.commit()
    db.refresh(a)
    log_audit(db, user, "assignment_update", str(a.id), f"Updated assignment '{a.title}'")
    return {"ok": True, "assignment": _serialize_assignment(db, a, user)}


@router.post("/{assignment_id}/extend-deadline")
def extend_deadline(
    assignment_id: int,
    payload: ExtendDeadlineRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    a = db.query(Assignment).filter(Assignment.id == assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found.")
    new_dl = _parse_dt(payload.extended_deadline_at)
    if not new_dl:
        raise HTTPException(status_code=400, detail="Valid extended_deadline_at ISO timestamp is required.")
    prev_dl = effective_deadline(db, a, payload.student_user_id)
    if new_dl <= prev_dl:
        raise HTTPException(status_code=400, detail="Extended deadline must be later than current effective deadline.")

    ext = DeadlineExtension(
        assignment_id=a.id,
        student_user_id=payload.student_user_id,
        previous_deadline_at=prev_dl,
        extended_deadline_at=new_dl,
        reason=payload.reason.strip(),
        granted_by_id=user.id,
        granted_by_name=user.full_name,
    )
    db.add(ext)
    db.commit()

    if payload.student_user_id:
        notify_users(db, [payload.student_user_id], "deadline", f"Deadline Extended: {a.title}", f"New deadline: {new_dl.isoformat()}. Reason: {ext.reason or 'Granted by faculty'}")
    else:
        s_ids = [r[0] for r in db.query(User.id).filter(User.role == "student", User.is_active.is_(True)).all()]
        notify_users(db, s_ids, "deadline", f"Deadline Extended: {a.title}", f"New class deadline: {new_dl.isoformat()}. Reason: {ext.reason or 'Granted by faculty'}")
    db.commit()

    log_audit(db, user, "deadline_extended", str(a.id), f"Extended deadline to {new_dl.isoformat()} (student={payload.student_user_id})")
    return {"ok": True, "extended_deadline_at": new_dl.isoformat()}


@router.post("/{assignment_id}/submit")
def submit_assignment(
    assignment_id: int,
    text_response: str = Form(""),
    file: UploadFile | None = File(None),
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    a = db.query(Assignment).filter(Assignment.id == assignment_id, Assignment.status == "published").first()
    if not a:
        raise HTTPException(status_code=404, detail="Published assignment not found.")

    # STRICT SERVER-SIDE DEADLINE ENFORCEMENT (cannot be bypassed by frontend)
    now = utcnow()
    eff_dl = effective_deadline(db, a, user.id)
    if now > eff_dl:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Submission Closed. Deadline expired at {eff_dl.isoformat()} (server time: {now.isoformat()}).",
        )

    existing = (
        db.query(Submission)
        .filter(Submission.assignment_id == a.id, Submission.student_user_id == user.id)
        .first()
    )
    if existing and not a.allow_resubmission:
        raise HTTPException(status_code=403, detail="Resubmission is not allowed for this assignment.")

    allowed = {e.strip().lower() for e in (a.allowed_formats or ".pdf,.docx,.txt").split(",") if e.strip()} | ALLOWED_SUBMISSION_EXTENSIONS
    stored = None
    orig_name = None
    size = 0
    extracted = text_response.strip()

    if file and file.filename:
        orig_name = Path(file.filename).name
        ext = Path(orig_name).suffix.lower()
        if ext not in allowed:
            raise HTTPException(status_code=400, detail=f"Format '{ext}' not allowed. Allowed: {', '.join(sorted(allowed))}")
        raw_bytes = file.file.read()
        size = len(raw_bytes)
        if size == 0:
            raise HTTPException(status_code=400, detail="Uploaded submission file is empty.")
        if size > a.max_file_size_mb * 1024 * 1024:
            raise HTTPException(status_code=413, detail=f"Submission exceeds {a.max_file_size_mb} MB limit.")
        stored = f"{uuid.uuid4().hex}{ext}"
        fpath = SUBMISSIONS_UPLOAD_DIR / stored
        fpath.write_bytes(raw_bytes)
        file_text = extract_plain_text(fpath)
        if file_text:
            extracted = (extracted + "\n\n" + file_text).strip()

    if not extracted:
        raise HTTPException(status_code=400, detail="Please enter a text response or attach a valid file.")

    if existing:
        existing.text_response = text_response.strip()
        if stored:
            existing.original_filename = orig_name
            existing.stored_filename = stored
            existing.file_size_bytes = size
        existing.extracted_text = extracted
        existing.attempt_number += 1
        existing.submitted_at = now
        existing.status = "submitted"
        existing.is_published = False
        sub = existing
    else:
        sub = Submission(
            assignment_id=a.id,
            student_user_id=user.id,
            text_response=text_response.strip(),
            original_filename=orig_name,
            stored_filename=stored,
            file_size_bytes=size,
            extracted_text=extracted,
            attempt_number=1,
            submitted_at=now,
            status="submitted",
        )
        db.add(sub)

    db.commit()
    db.refresh(sub)

    # Notify faculty of new submission
    fac_ids = [r[0] for r in db.query(User.id).filter(User.role == "faculty", User.is_active.is_(True)).all()]
    notify_users(db, fac_ids, "submission", f"New Submission: {a.title}", f"{user.full_name} ({user.identifier}) submitted attempt #{sub.attempt_number}.")
    db.commit()

    log_audit(db, user, "assignment_submit", str(a.id), f"Submitted attempt #{sub.attempt_number}")
    return {"ok": True, "submission": _serialize_submission(sub, for_student=True)}


@router.get("/{assignment_id}/submissions")
def list_submissions(
    assignment_id: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Submission, User)
        .join(User, Submission.student_user_id == User.id)
        .filter(Submission.assignment_id == assignment_id)
        .order_by(Submission.submitted_at.desc())
        .all()
    )
    return {"submissions": [_serialize_submission(sub, for_student=False, student_user=stu) for sub, stu in rows]}


@router.get("/submissions/{submission_id}/download")
def download_submission(
    submission_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found.")
    if user.role == "student" and sub.student_user_id != user.id:
        raise HTTPException(status_code=403, detail="Unauthorised file access blocked.")
    if not sub.stored_filename:
        raise HTTPException(status_code=404, detail="No file attached to this submission.")
    fpath = SUBMISSIONS_UPLOAD_DIR / sub.stored_filename
    if not fpath.exists():
        raise HTTPException(status_code=404, detail="File missing on disk.")
    return FileResponse(path=str(fpath), filename=sub.original_filename or "submission")


@router.post("/submissions/{submission_id}/ai-evaluate")
async def ai_evaluate_submission(
    submission_id: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found.")
    a = db.query(Assignment).filter(Assignment.id == sub.assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found.")

    if not AI_ENABLED:
        sub.ai_status = "ai_not_configured"
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Gemini AI is not configured (set GEMINI_API_KEY in backend/.env). No fake AI score was generated; please grade manually or configure your key.",
        )

    rubric = json.loads(a.rubric_json or "[]")
    system_prompt = (
        "You are an academic UHV faculty evaluator. Grade the student's submission strictly against the rubric. "
        "Return valid JSON ONLY with keys: total_score (number), criteria (array of {criterion, score, max_marks, comment}), "
        "strengths (string), improvements (string), feedback (string), explanation (string)."
    )
    user_prompt = (
        f"Assignment: {a.title}\nInstructions: {a.instructions}\nMax Marks: {a.max_marks}\n"
        f"Rubric: {json.dumps(rubric)}\n\nStudent Submission:\n{sub.extracted_text[:12000]}"
    )

    try:
        raw = await call_gemini(system_prompt, user_prompt, json_mode=True)
        parsed = parse_json_safely(raw)
        if not isinstance(parsed, dict):
            raise ValueError("Invalid JSON evaluation response from Gemini.")
        sub.ai_suggested_score = min(float(parsed.get("total_score", 0)), float(a.max_marks))
        sub.ai_criteria_json = json.dumps(parsed.get("criteria", []))
        sub.ai_strengths = str(parsed.get("strengths", ""))
        sub.ai_improvements = str(parsed.get("improvements", ""))
        sub.ai_feedback = str(parsed.get("feedback", ""))
        sub.ai_explanation = str(parsed.get("explanation", ""))
        sub.ai_status = "completed"
        sub.status = "ai_evaluated"
        db.commit()
        db.refresh(sub)
    except Exception as exc:
        sub.ai_status = "failed"
        db.commit()
        raise HTTPException(status_code=502, detail=f"AI evaluation failed: {exc}")

    log_audit(db, user, "ai_evaluation", str(sub.id), f"AI suggested {sub.ai_suggested_score}/{a.max_marks}")
    return {"ok": True, "submission": _serialize_submission(sub, for_student=False)}


@router.post("/submissions/{submission_id}/grade")
def grade_submission(
    submission_id: int,
    payload: GradeSubmissionRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found.")
    a = db.query(Assignment).filter(Assignment.id == sub.assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found.")

    final_score = sub.final_score
    if payload.action == "accept_ai":
        if sub.ai_suggested_score is None:
            raise HTTPException(status_code=400, detail="No AI evaluation score available to accept.")
        final_score = sub.ai_suggested_score
    elif payload.action in ("override", "manual"):
        if payload.score is None:
            raise HTTPException(status_code=400, detail="Score is required.")
        if payload.score > a.max_marks:
            raise HTTPException(status_code=400, detail=f"Score cannot exceed max marks ({a.max_marks}).")
        final_score = payload.score
    elif payload.action == "publish":
        if payload.score is not None:
            if payload.score > a.max_marks:
                raise HTTPException(status_code=400, detail=f"Score cannot exceed max marks ({a.max_marks}).")
            final_score = payload.score
        if final_score is None:
            raise HTTPException(status_code=400, detail="Set a score before publishing.")

    sub.final_score = final_score
    if payload.feedback is not None:
        sub.final_feedback = payload.feedback.strip()
    elif payload.action == "accept_ai" and sub.ai_feedback:
        sub.final_feedback = sub.ai_feedback

    sub.graded_by_id = user.id
    sub.graded_by_name = user.full_name
    should_publish = payload.publish or payload.action == "publish"
    if should_publish:
        sub.is_published = True
        sub.published_at = utcnow()
        sub.status = "published"
    else:
        sub.status = "graded"

    db.add(
        GradingAuditLog(
            submission_id=sub.id,
            assignment_id=a.id,
            student_user_id=sub.student_user_id,
            original_ai_score=sub.ai_suggested_score,
            modified_score=final_score,
            final_published_score=final_score if sub.is_published else None,
            reason=payload.reason.strip(),
            action=payload.action,
            faculty_user_id=user.id,
            faculty_name=user.full_name,
        )
    )
    db.commit()
    db.refresh(sub)

    if should_publish:
        notify_users(
            db,
            [sub.student_user_id],
            "grade",
            f"Marks Published: {a.title}",
            f"Final score: {sub.final_score}/{a.max_marks} by {user.full_name}.",
        )
        db.commit()

    log_audit(db, user, f"grade_{payload.action}", str(sub.id), f"Score={final_score}/{a.max_marks}, published={sub.is_published}")
    return {"ok": True, "submission": _serialize_submission(sub, for_student=False)}


@router.get("/submissions/{submission_id}/grading-history")
def get_grading_history(
    submission_id: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    logs = (
        db.query(GradingAuditLog)
        .filter(GradingAuditLog.submission_id == submission_id)
        .order_by(GradingAuditLog.created_at.desc())
        .all()
    )
    return {
        "history": [
            {
                "id": l.id,
                "action": l.action,
                "original_ai_score": l.original_ai_score,
                "modified_score": l.modified_score,
                "final_published_score": l.final_published_score,
                "reason": l.reason,
                "faculty_name": l.faculty_name,
                "created_at": _as_utc(l.created_at).isoformat() if l.created_at else None,
            }
            for l in logs
        ]
    }
