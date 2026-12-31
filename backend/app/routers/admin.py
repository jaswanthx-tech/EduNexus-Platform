import json

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    Assignment,
    AuditLog,
    ClassEnrollment,
    ClassFacultyAllocation,
    ClassSection,
    Course,
    FacultyProfile,
    Quiz,
    QuizAttempt,
    ReflectionEntry,
    StudentProfile,
    StudyMaterial,
    Submission,
    SystemSetting,
    User,
)
from ..security import hash_password, log_audit, require_role

router = APIRouter(prefix="/api/admin", tags=["admin"])


class CreateAccountRequest(BaseModel):
    identifier: str = Field(..., min_length=2, max_length=64)
    role: str = Field(..., pattern="^(student|faculty)$")
    full_name: str = Field(..., min_length=2, max_length=160)
    password: str = Field(..., min_length=8, max_length=256)
    profile_data: dict = Field(default_factory=dict)


class ResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=256)


@router.post("/accounts")
def create_account(
    payload: CreateAccountRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    ident = payload.identifier.strip().upper()
    if db.query(User).filter(User.identifier == ident).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Account {ident} already exists.")

    user = User(
        identifier=ident,
        role=payload.role,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.flush()

    if payload.role == "student":
        db.add(
            StudentProfile(
                user_id=user.id,
                registration_number=ident,
                profile_json=json.dumps(payload.profile_data or {"fullName": user.full_name, "metrics": []}),
                learning_json=json.dumps({"activeSessionId": "session-1-2", "filterStatus": "all", "records": {}}),
            )
        )
    else:
        db.add(
            FacultyProfile(
                user_id=user.id,
                faculty_number=ident,
                profile_json=json.dumps(payload.profile_data or {"fullName": user.full_name, "metrics": []}),
            )
        )
    db.commit()
    log_audit(db, admin, "admin_create_account", ident, f"Created {payload.role} account")
    return {"ok": True, "identifier": ident, "role": payload.role}


@router.post("/accounts/{identifier}/reset-password")
def reset_password(
    identifier: str,
    payload: ResetPasswordRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    ident = identifier.strip().upper()
    user = db.query(User).filter(User.identifier == ident).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    log_audit(db, admin, "admin_reset_password", ident, "Password reset by administrator")
    return {"ok": True, "identifier": ident}


@router.get("/audit-logs")
def get_audit_logs(admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(100).all()
    return {
        "logs": [
            {
                "actor": l.actor_identifier,
                "action": l.action,
                "target": l.target_identifier,
                "details": l.details,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ]
    }



class ToggleStatusRequest(BaseModel):
    is_active: bool


class CreateCourseRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=32)
    title: str = Field(..., min_length=2, max_length=200)
    description: str = Field(default="", max_length=2000)
    department: str = Field(default="CSE-CORE", max_length=80)


class CreateClassSectionRequest(BaseModel):
    course_id: int
    name: str = Field(..., min_length=1, max_length=100)
    semester: str = Field(default="2026-27", max_length=40)
    department: str = Field(default="CSE-CORE", max_length=80)


class AllocationRequest(BaseModel):
    class_id: int
    identifier: str = Field(..., min_length=2, max_length=64)


class UpdateSettingRequest(BaseModel):
    key: str = Field(..., min_length=2, max_length=80)
    value: str = Field(..., max_length=2000)


@router.get("/accounts")
def list_accounts(admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.role.asc(), User.identifier.asc()).all()
    return {
        "accounts": [
            {
                "id": u.id,
                "identifier": u.identifier,
                "role": u.role,
                "full_name": u.full_name,
                "is_active": u.is_active,
                "created_at": u.created_at.isoformat(),
            }
            for u in users
        ]
    }


@router.post("/accounts/{identifier}/status")
def toggle_account_status(
    identifier: str,
    payload: ToggleStatusRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    ident = identifier.strip().upper()
    if ident == admin.identifier:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot deactivate your own admin account.")
    user = db.query(User).filter(User.identifier == ident).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    user.is_active = payload.is_active
    db.commit()
    log_audit(db, admin, "admin_toggle_status", ident, f"is_active={payload.is_active}")
    return {"ok": True, "identifier": ident, "is_active": user.is_active}


@router.get("/courses")
def list_courses(admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    rows = db.query(Course).order_by(Course.code.asc()).all()
    return {
        "courses": [
            {
                "id": c.id,
                "code": c.code,
                "title": c.title,
                "description": c.description,
                "department": c.department,
                "is_active": c.is_active,
            }
            for c in rows
        ]
    }


@router.post("/courses")
def create_course(
    payload: CreateCourseRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    code = payload.code.strip().upper()
    if db.query(Course).filter(Course.code == code).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Course {code} already exists.")
    c = Course(
        code=code,
        title=payload.title.strip(),
        description=payload.description.strip(),
        department=payload.department.strip(),
        is_active=True,
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    log_audit(db, admin, "admin_create_course", code, c.title)
    return {"ok": True, "id": c.id, "code": c.code}


@router.get("/classes")
def list_classes(admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    secs = db.query(ClassSection).all()
    items = []
    for s in secs:
        course = db.query(Course).filter(Course.id == s.course_id).first()
        facs = (
            db.query(User)
            .join(ClassFacultyAllocation, ClassFacultyAllocation.faculty_user_id == User.id)
            .filter(ClassFacultyAllocation.class_id == s.id)
            .all()
        )
        studs = (
            db.query(User)
            .join(ClassEnrollment, ClassEnrollment.student_user_id == User.id)
            .filter(ClassEnrollment.class_id == s.id)
            .all()
        )
        items.append(
            {
                "id": s.id,
                "course_id": s.course_id,
                "course_code": course.code if course else "",
                "course_title": course.title if course else "",
                "name": s.name,
                "semester": s.semester,
                "department": s.department,
                "faculty": [{"identifier": f.identifier, "full_name": f.full_name} for f in facs],
                "students": [{"identifier": st.identifier, "full_name": st.full_name} for st in studs],
            }
        )
    return {"classes": items}


@router.post("/classes")
def create_class_section(
    payload: CreateClassSectionRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    if not db.query(Course).filter(Course.id == payload.course_id).first():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")
    sec = ClassSection(
        course_id=payload.course_id,
        name=payload.name.strip(),
        semester=payload.semester.strip(),
        department=payload.department.strip(),
    )
    db.add(sec)
    db.commit()
    db.refresh(sec)
    log_audit(db, admin, "admin_create_class", sec.name, f"course_id={sec.course_id}")
    return {"ok": True, "id": sec.id}


@router.post("/allocations/faculty")
def allocate_faculty(
    payload: AllocationRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    ident = payload.identifier.strip().upper()
    fac = db.query(User).filter(User.identifier == ident, User.role == "faculty").first()
    if not fac:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Faculty account not found.")
    existing = (
        db.query(ClassFacultyAllocation)
        .filter(ClassFacultyAllocation.class_id == payload.class_id, ClassFacultyAllocation.faculty_user_id == fac.id)
        .first()
    )
    if not existing:
        db.add(ClassFacultyAllocation(class_id=payload.class_id, faculty_user_id=fac.id))
        db.commit()
        log_audit(db, admin, "admin_allocate_faculty", ident, f"class_id={payload.class_id}")
    return {"ok": True}


@router.post("/allocations/student")
def enroll_student(
    payload: AllocationRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    ident = payload.identifier.strip().upper()
    st = db.query(User).filter(User.identifier == ident, User.role == "student").first()
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student account not found.")
    existing = (
        db.query(ClassEnrollment)
        .filter(ClassEnrollment.class_id == payload.class_id, ClassEnrollment.student_user_id == st.id)
        .first()
    )
    if not existing:
        db.add(ClassEnrollment(class_id=payload.class_id, student_user_id=st.id))
        db.commit()
        log_audit(db, admin, "admin_enroll_student", ident, f"class_id={payload.class_id}")
    return {"ok": True}


@router.get("/settings")
def get_system_settings(admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    rows = db.query(SystemSetting).order_by(SystemSetting.key.asc()).all()
    return {"settings": [{"key": r.key, "value": r.value, "updated_at": r.updated_at.isoformat()} for r in rows]}


@router.put("/settings")
def update_system_setting(
    payload: UpdateSettingRequest,
    admin: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
):
    row = db.query(SystemSetting).filter(SystemSetting.key == payload.key.strip()).first()
    if row:
        row.value = payload.value.strip()
    else:
        db.add(SystemSetting(key=payload.key.strip(), value=payload.value.strip()))
    db.commit()
    log_audit(db, admin, "admin_update_setting", payload.key.strip(), payload.value.strip())
    return {"ok": True}


@router.get("/reports")
def get_institutional_reports(admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    return {
        "users": {
            "total": db.query(User).count(),
            "students": db.query(User).filter(User.role == "student").count(),
            "faculty": db.query(User).filter(User.role == "faculty").count(),
            "admins": db.query(User).filter(User.role == "admin").count(),
            "active": db.query(User).filter(User.is_active == True).count(),
        },
        "academics": {
            "courses": db.query(Course).count(),
            "classes": db.query(ClassSection).count(),
            "materials": db.query(StudyMaterial).count(),
            "assignments": db.query(Assignment).count(),
            "submissions": db.query(Submission).count(),
            "published_grades": db.query(Submission).filter(Submission.is_published == True).count(),
            "quizzes": db.query(Quiz).count(),
            "quiz_attempts": db.query(QuizAttempt).count(),
            "reflections_total": db.query(ReflectionEntry).count(),
            "reflections_private": db.query(ReflectionEntry).filter(ReflectionEntry.is_private == True).count(),
        },
    }
