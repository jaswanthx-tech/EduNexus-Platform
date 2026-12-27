from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import AI_ENABLED, DB_ENGINE_KIND, GEMINI_MODEL
from ..database import get_db
from ..models import User
from ..security import (
    check_rate_limit,
    create_session,
    get_current_user,
    hash_password,
    log_audit,
    record_login_attempt,
    revoke_session,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class StudentLoginRequest(BaseModel):
    registration_number: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=1, max_length=256)


class FacultyLoginRequest(BaseModel):
    faculty_number: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=1, max_length=256)


class AdminLoginRequest(BaseModel):
    admin_id: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=1, max_length=256)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=256)
    new_password: str = Field(..., min_length=8, max_length=256)


@router.get("/config")
def auth_config():
    return {
        "db_engine": DB_ENGINE_KIND,
        "ai_enabled": AI_ENABLED,
        "ai_model": GEMINI_MODEL if AI_ENABLED else None,
        "captcha_enabled": False,
    }


def _handle_login(
    db: Session,
    request: Request,
    response: Response,
    identifier: str,
    password: str,
    expected_role: str,
):
    ident = identifier.strip().upper()
    ip = request.client.host if request.client else "unknown"

    check_rate_limit(db, ident)

    user = db.query(User).filter(User.identifier == ident, User.role == expected_role).first()
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        record_login_attempt(db, ident, ip, success=False)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials. Please check your ID and password.",
        )

    record_login_attempt(db, ident, ip, success=True)
    create_session(db, response, user)
    return {
        "id": user.id,
        "identifier": user.identifier,
        "role": user.role,
        "full_name": user.full_name,
    }


@router.post("/student/login")
def student_login(payload: StudentLoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    return _handle_login(db, request, response, payload.registration_number, payload.password, "student")


@router.post("/faculty/login")
def faculty_login(payload: FacultyLoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    return _handle_login(db, request, response, payload.faculty_number, payload.password, "faculty")


@router.post("/admin/login")
def admin_login(payload: AdminLoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    return _handle_login(db, request, response, payload.admin_id, payload.password, "admin")


@router.get("/me")
def get_me(user: User = Depends(get_current_user)):
    return {
        "id": user.id,
        "identifier": user.identifier,
        "role": user.role,
        "full_name": user.full_name,
    }


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    log_audit(db, user, "password_changed", user.identifier, "User changed own password")
    return {"ok": True, "message": "Password updated successfully."}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    revoke_session(db, request, response)
    return {"ok": True}
