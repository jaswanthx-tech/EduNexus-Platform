import json

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import FacultyProfile, StudentProfile, User, utcnow
from ..security import log_audit, require_role

router = APIRouter(prefix="/api/faculty", tags=["faculty"])


class FacultyUpdateRequest(BaseModel):
    faculty_data: dict


class StudentRecordUpdateRequest(BaseModel):
    student_data: dict
    learning_state: dict | None = None


@router.get("/me")
def get_my_faculty_portal(user: User = Depends(require_role("faculty")), db: Session = Depends(get_db)):
    fp = db.query(FacultyProfile).filter(FacultyProfile.user_id == user.id).first()
    if not fp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Faculty profile not found.")
    return {
        "faculty_number": fp.faculty_number,
        "full_name": user.full_name,
        "faculty_data": json.loads(fp.profile_json),
        "updated_at": fp.updated_at.isoformat() if fp.updated_at else None,
    }


@router.put("/me")
def update_my_faculty_portal(
    payload: FacultyUpdateRequest,
    user: User = Depends(require_role("faculty")),
    db: Session = Depends(get_db),
):
    fp = db.query(FacultyProfile).filter(FacultyProfile.user_id == user.id).first()
    if not fp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Faculty profile not found.")

    fp.profile_json = json.dumps(payload.faculty_data)
    if isinstance(payload.faculty_data.get("fullName"), str) and payload.faculty_data["fullName"].strip():
        user.full_name = payload.faculty_data["fullName"].strip()
    fp.updated_at = utcnow()
    db.commit()
    db.refresh(fp)
    log_audit(db, user, "faculty_profile_update", fp.faculty_number, "Updated shared faculty profile")
    return {"ok": True, "updated_at": fp.updated_at.isoformat()}


@router.get("/students")
def search_students(
    q: str = Query(default="", max_length=64),
    user: User = Depends(require_role("faculty")),
    db: Session = Depends(get_db),
):
    query = db.query(StudentProfile, User).join(User, StudentProfile.user_id == User.id)
    term = q.strip().upper()
    if term:
        query = query.filter(StudentProfile.registration_number.ilike(f"%{term}%"))
    rows = query.order_by(StudentProfile.registration_number.asc()).limit(50).all()

    results = []
    for sp, stu_user in rows:
        data = json.loads(sp.profile_json)
        metrics = {m.get("label"): m.get("value") for m in data.get("metrics", []) if isinstance(m, dict)}
        results.append(
            {
                "registration_number": sp.registration_number,
                "full_name": data.get("fullName") or stu_user.full_name,
                "department": metrics.get("Department", ""),
                "current_cgpa": metrics.get("Current CGPA", ""),
                "target_cgpa": metrics.get("Target CGPA", ""),
                "updated_at": sp.updated_at.isoformat() if sp.updated_at else None,
                "updated_by_name": sp.updated_by_name,
            }
        )
    return {"students": results}


@router.get("/students/{reg_no}")
def get_student_by_reg_no(
    reg_no: str,
    user: User = Depends(require_role("faculty")),
    db: Session = Depends(get_db),
):
    clean_reg = reg_no.strip().upper()
    sp = db.query(StudentProfile).filter(StudentProfile.registration_number == clean_reg).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"No student found with registration number {clean_reg}.")
    stu_user = db.query(User).filter(User.id == sp.user_id).first()
    return {
        "registration_number": sp.registration_number,
        "full_name": stu_user.full_name if stu_user else clean_reg,
        "student_data": json.loads(sp.profile_json),
        "learning_state": json.loads(sp.learning_json),
        "updated_by_name": sp.updated_by_name,
        "updated_at": sp.updated_at.isoformat() if sp.updated_at else None,
    }


@router.put("/students/{reg_no}")
def update_student_by_reg_no(
    reg_no: str,
    payload: StudentRecordUpdateRequest,
    user: User = Depends(require_role("faculty")),
    db: Session = Depends(get_db),
):
    clean_reg = reg_no.strip().upper()
    sp = db.query(StudentProfile).filter(StudentProfile.registration_number == clean_reg).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"No student found with registration number {clean_reg}.")

    sp.profile_json = json.dumps(payload.student_data)
    if payload.learning_state is not None:
        sp.learning_json = json.dumps(payload.learning_state)
    stu_user = db.query(User).filter(User.id == sp.user_id).first()
    if stu_user and isinstance(payload.student_data.get("fullName"), str) and payload.student_data["fullName"].strip():
        stu_user.full_name = payload.student_data["fullName"].strip()

    sp.updated_by_id = user.id
    sp.updated_by_name = user.full_name
    sp.updated_at = utcnow()
    db.commit()
    db.refresh(sp)

    log_audit(db, user, "faculty_student_update", clean_reg, f"Updated official student record for {clean_reg}")
    return {
        "ok": True,
        "registration_number": sp.registration_number,
        "updated_by_name": sp.updated_by_name,
        "updated_at": sp.updated_at.isoformat(),
    }
