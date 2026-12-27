import base64
import hashlib
import hmac
import secrets
from datetime import timedelta, timezone

from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from .config import (
    COOKIE_SAMESITE,
    COOKIE_SECURE,
    LOCKOUT_MINUTES,
    MAX_LOGIN_ATTEMPTS,
    SESSION_COOKIE_NAME,
    SESSION_TTL_HOURS,
)
from .database import get_db
from .models import AuditLog, LoginAttempt, SessionToken, User, utcnow

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, n_s, r_s, p_s, salt_b64, dk_b64 = stored_hash.split("$")
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(dk_b64)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_s),
            r=int(r_s),
            p=int(p_s),
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_session(db: Session, response: Response, user: User) -> SessionToken:
    raw_token = secrets.token_urlsafe(32)
    expires_at = utcnow() + timedelta(hours=SESSION_TTL_HOURS)
    sess = SessionToken(token_hash=_hash_token(raw_token), user_id=user.id, expires_at=expires_at)
    db.add(sess)
    db.commit()
    db.refresh(sess)

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,
        max_age=SESSION_TTL_HOURS * 3600,
        path="/",
    )
    return sess


def revoke_session(db: Session, request: Request, response: Response) -> None:
    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    if raw_token:
        sess = db.query(SessionToken).filter(SessionToken.token_hash == _hash_token(raw_token)).first()
        if sess:
            sess.revoked = True
            db.commit()
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    sess = db.query(SessionToken).filter(SessionToken.token_hash == _hash_token(raw_token)).first()
    if not sess or sess.revoked:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or revoked.")

    exp = sess.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < utcnow():
        sess.revoked = True
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please log in again.")

    user = db.query(User).filter(User.id == sess.user_id, User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account inactive or not found.")
    return user


def require_role(*roles: str):
    def _dep(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions for this action.")
        return user

    return _dep


def check_rate_limit(db: Session, identifier: str) -> None:
    window_start = utcnow() - timedelta(minutes=LOCKOUT_MINUTES)
    recent_failures = (
        db.query(func.count(LoginAttempt.id))
        .filter(
            LoginAttempt.identifier == identifier,
            LoginAttempt.success.is_(False),
            LoginAttempt.created_at >= window_start,
        )
        .scalar()
        or 0
    )
    if recent_failures >= MAX_LOGIN_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Try again after {LOCKOUT_MINUTES} minutes.",
        )


def record_login_attempt(db: Session, identifier: str, ip_address: str, success: bool) -> None:
    db.add(LoginAttempt(identifier=identifier, ip_address=ip_address or "unknown", success=success))
    db.commit()


def log_audit(db: Session, actor: User, action: str, target_identifier: str | None = None, details: str = "") -> None:
    db.add(
        AuditLog(
            actor_id=actor.id,
            actor_identifier=actor.identifier,
            action=action,
            target_identifier=target_identifier,
            details=details,
        )
    )
    db.commit()
