import json

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import FacultyProfile, StudentProfile, User, utcnow
from ..security import log_audit, require_role

router = APIRouter(prefix="/api/student", tags=["student"])


class LearningUpdateRequest(BaseModel):
    learning: dict


@router.get("/me")
def get_my_student_portal(user: User = Depends(require_role("student")), db: Session = Depends(get_db)):
    sp = db.query(StudentProfile).filter(StudentProfile.user_id == user.id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found.")

    fp = db.query(FacultyProfile).order_by(FacultyProfile.id.asc()).first()
    return {
        "registration_number": sp.registration_number,
        "full_name": user.full_name,
        "student_data": json.loads(sp.profile_json),
        "learning_state": json.loads(sp.learning_json),
        "updated_by_name": sp.updated_by_name,
        "updated_at": sp.updated_at.isoformat() if sp.updated_at else None,
        "shared_faculty": {
            "faculty_number": fp.faculty_number,
            "faculty_data": json.loads(fp.profile_json),
            "updated_at": fp.updated_at.isoformat() if fp.updated_at else None,
        }
        if fp
        else None,
    }


@router.put("/me/learning")
def update_my_learning_workspace(
    payload: LearningUpdateRequest,
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    sp = db.query(StudentProfile).filter(StudentProfile.user_id == user.id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found.")

    sp.learning_json = json.dumps(payload.learning)
    sp.updated_at = utcnow()
    db.commit()
    db.refresh(sp)
    log_audit(db, user, "student_learning_update", sp.registration_number, "Updated own Learning & Assignments Workspace")
    return {"ok": True, "updated_at": sp.updated_at.isoformat()}
