from collections import Counter
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import ReflectionEntry, User
from ..security import require_role

router = APIRouter(prefix="/api/reflections", tags=["reflections"])

CONCERN_CATEGORIES = [
    "Physical Facilities",
    "Academic",
    "Faculty and Teaching",
    "Wellbeing and Safety",
    "Fees and Administration",
    "Personal Development",
    "Relationships and Communication",
]


class CreateReflectionRequest(BaseModel):
    entry_type: str = Field(..., pattern="^(aspiration|achievement|concern|reflection)$")
    category: str = Field(default="Personal Development", max_length=120)
    title: str = Field(..., min_length=2, max_length=200)
    content: str = Field(..., min_length=3, max_length=5000)
    self_assessment: str = Field(default="", max_length=2000)
    is_private: bool = True


@router.get("/categories")
def get_categories():
    return {"concern_categories": CONCERN_CATEGORIES}


@router.get("/my")
def my_reflections(
    entry_type: str | None = None,
    category: str | None = None,
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    q = db.query(ReflectionEntry).filter(ReflectionEntry.student_user_id == user.id)
    if entry_type:
        q = q.filter(ReflectionEntry.entry_type == entry_type)
    if category:
        q = q.filter(ReflectionEntry.category == category)
    rows = q.order_by(ReflectionEntry.updated_at.desc()).all()
    return {
        "entries": [
            {
                "id": r.id,
                "entry_type": r.entry_type,
                "category": r.category,
                "title": r.title,
                "content": r.content,
                "self_assessment": r.self_assessment,
                "is_private": r.is_private,
                "created_at": r.created_at.isoformat(),
                "updated_at": r.updated_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.post("")
def create_reflection(
    payload: CreateReflectionRequest,
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    entry = ReflectionEntry(
        student_user_id=user.id,
        entry_type=payload.entry_type,
        category=payload.category.strip(),
        title=payload.title.strip(),
        content=payload.content.strip(),
        self_assessment=payload.self_assessment.strip(),
        is_private=payload.is_private,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return {"ok": True, "id": entry.id}


@router.put("/{entry_id}")
def update_reflection(
    entry_id: int,
    payload: CreateReflectionRequest,
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    entry = (
        db.query(ReflectionEntry)
        .filter(ReflectionEntry.id == entry_id, ReflectionEntry.student_user_id == user.id)
        .first()
    )
    if not entry:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reflection entry not found.")
    entry.entry_type = payload.entry_type
    entry.category = payload.category.strip()
    entry.title = payload.title.strip()
    entry.content = payload.content.strip()
    entry.self_assessment = payload.self_assessment.strip()
    entry.is_private = payload.is_private
    entry.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.delete("/{entry_id}")
def delete_reflection(
    entry_id: int,
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    entry = (
        db.query(ReflectionEntry)
        .filter(ReflectionEntry.id == entry_id, ReflectionEntry.student_user_id == user.id)
        .first()
    )
    if not entry:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reflection entry not found.")
    db.delete(entry)
    db.commit()
    return {"ok": True}


@router.get("/faculty-analytics")
def faculty_reflection_analytics(
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    all_entries = db.query(ReflectionEntry).all()
    type_counts = Counter(e.entry_type for e in all_entries)
    concern_counts = Counter(e.category for e in all_entries if e.entry_type == "concern")

    # Enforce privacy: never expose private student reflections to faculty/admin
    shared_rows = (
        db.query(ReflectionEntry, User)
        .join(User, ReflectionEntry.student_user_id == User.id)
        .filter(ReflectionEntry.is_private == False)
        .order_by(ReflectionEntry.updated_at.desc())
        .all()
    )
    return {
        "total_entries": len(all_entries),
        "private_count": sum(1 for e in all_entries if e.is_private),
        "shared_count": len(shared_rows),
        "by_type": dict(type_counts),
        "concerns_by_category": dict(concern_counts),
        "shared_entries": [
            {
                "id": r.id,
                "student_identifier": u.identifier,
                "student_name": u.full_name,
                "entry_type": r.entry_type,
                "category": r.category,
                "title": r.title,
                "content": r.content,
                "self_assessment": r.self_assessment,
                "updated_at": r.updated_at.isoformat(),
            }
            for r, u in shared_rows
        ],
    }
