import mimetypes
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..ai_service import index_material_chunks
from ..config import ALLOWED_MATERIAL_EXTENSIONS, MATERIALS_UPLOAD_DIR, MAX_UPLOAD_SIZE_MB
from ..database import get_db
from ..migrations import notify_users
from ..models import (
    ClassEnrollment,
    ClassFacultyAllocation,
    ClassSection,
    Course,
    StudyMaterial,
    User,
    utcnow,
)
from ..security import get_current_user, log_audit, require_role

router = APIRouter(prefix="/api/materials", tags=["materials"])


class MaterialEditRequest(BaseModel):
    title: str | None = None
    description: str | None = None
    module: str | None = None
    unit: str | None = None
    topic: str | None = None
    resource_type: str | None = None
    class_id: int | None = None
    is_published: bool | None = None


def _get_student_class_ids(db: Session, student_user_id: int) -> list[int]:
    return [r[0] for r in db.query(ClassEnrollment.class_id).filter(ClassEnrollment.student_user_id == student_user_id).all()]


def _get_faculty_class_ids(db: Session, faculty_user_id: int) -> list[int]:
    return [r[0] for r in db.query(ClassFacultyAllocation.class_id).filter(ClassFacultyAllocation.faculty_user_id == faculty_user_id).all()]


def _serialize_material(m: StudyMaterial) -> dict:
    return {
        "id": m.id,
        "course_id": m.course_id,
        "class_id": m.class_id,
        "title": m.title,
        "description": m.description,
        "module": m.module,
        "unit": m.unit,
        "topic": m.topic,
        "resource_type": m.resource_type,
        "original_filename": m.original_filename,
        "file_size_bytes": m.file_size_bytes,
        "mime_type": m.mime_type,
        "is_published": m.is_published,
        "kb_indexed": m.kb_indexed,
        "kb_chunk_count": m.kb_chunk_count,
        "uploaded_by_name": m.uploaded_by_name,
        "created_at": m.created_at.isoformat() if m.created_at else None,
        "updated_at": m.updated_at.isoformat() if m.updated_at else None,
    }


def _save_upload_file(upload: UploadFile, target_dir: Path, allowed_exts: set[str], max_mb: int) -> tuple[str, int, str]:
    orig = Path(upload.filename or "file").name
    ext = Path(orig).suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type '{ext}' not allowed. Allowed: {', '.join(sorted(allowed_exts))}",
        )
    content = upload.file.read()
    size = len(content)
    if size == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if size > max_mb * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=f"File exceeds {max_mb} MB limit.")

    stored = f"{uuid.uuid4().hex}{ext}"
    (target_dir / stored).write_bytes(content)
    mime = upload.content_type or mimetypes.guess_type(orig)[0] or "application/octet-stream"
    return stored, size, mime


@router.get("")
def list_materials(
    search: str = Query(default=""),
    module: str = Query(default=""),
    resource_type: str = Query(default=""),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(StudyMaterial)
    if user.role == "student":
        class_ids = _get_student_class_ids(db, user.id)
        q = q.filter(StudyMaterial.is_published.is_(True))
        if class_ids:
            q = q.filter((StudyMaterial.class_id.in_(class_ids)) | (StudyMaterial.class_id.is_(None)))
        else:
            q = q.filter(StudyMaterial.class_id.is_(None))
    elif user.role == "faculty":
        class_ids = _get_faculty_class_ids(db, user.id)
        if class_ids:
            q = q.filter(
                (StudyMaterial.class_id.in_(class_ids))
                | (StudyMaterial.class_id.is_(None))
                | (StudyMaterial.uploaded_by_id == user.id)
            )

    if module.strip():
        q = q.filter(StudyMaterial.module == module.strip())
    if resource_type.strip():
        q = q.filter(StudyMaterial.resource_type == resource_type.strip())
    if search.strip():
        term = f"%{search.strip()}%"
        q = q.filter(
            StudyMaterial.title.ilike(term)
            | StudyMaterial.topic.ilike(term)
            | StudyMaterial.description.ilike(term)
        )

    rows = q.order_by(StudyMaterial.updated_at.desc()).all()
    return {"materials": [_serialize_material(m) for m in rows]}


@router.post("/upload")
def upload_material(
    title: str = Form(...),
    description: str = Form(""),
    module: str = Form("Module 1"),
    unit: str = Form(""),
    topic: str = Form(""),
    resource_type: str = Form(""),
    course_id: int | None = Form(None),
    class_id: int | None = Form(None),
    is_published: bool = Form(True),
    file: UploadFile = File(...),
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    if not course_id:
        course = db.query(Course).order_by(Course.id.asc()).first()
        if not course:
            raise HTTPException(status_code=400, detail="No course available.")
        course_id = course.id

    stored, size, mime = _save_upload_file(file, MATERIALS_UPLOAD_DIR, ALLOWED_MATERIAL_EXTENSIONS, MAX_UPLOAD_SIZE_MB)
    orig = Path(file.filename or "resource").name
    inferred_type = resource_type.strip().upper() or Path(orig).suffix.lstrip(".").upper() or "FILE"

    mat = StudyMaterial(
        course_id=course_id,
        class_id=class_id,
        uploaded_by_id=user.id,
        uploaded_by_name=user.full_name,
        title=title.strip(),
        description=description.strip(),
        module=module.strip() or "Module 1",
        unit=unit.strip(),
        topic=topic.strip(),
        resource_type=inferred_type,
        original_filename=orig,
        stored_filename=stored,
        file_size_bytes=size,
        mime_type=mime,
        is_published=is_published,
    )
    db.add(mat)
    db.commit()
    db.refresh(mat)

    chunks = index_material_chunks(db, mat, MATERIALS_UPLOAD_DIR / stored)

    if is_published:
        if class_id:
            s_ids = [r[0] for r in db.query(ClassEnrollment.student_user_id).filter(ClassEnrollment.class_id == class_id).all()]
        else:
            s_ids = [r[0] for r in db.query(User.id).filter(User.role == "student", User.is_active.is_(True)).all()]
        notify_users(db, s_ids, "material", f"New Material: {mat.title}", f"{mat.module} ({mat.resource_type}) uploaded by {user.full_name}.")
        db.commit()

    log_audit(db, user, "material_upload", str(mat.id), f"Uploaded '{mat.title}' ({chunks} KB chunks)")
    return {"ok": True, "material": _serialize_material(mat)}


@router.put("/{material_id}")
def update_material(
    material_id: int,
    payload: MaterialEditRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    mat = db.query(StudyMaterial).filter(StudyMaterial.id == material_id).first()
    if not mat:
        raise HTTPException(status_code=404, detail="Study material not found.")

    was_published = mat.is_published
    for field in ("title", "description", "module", "unit", "topic", "resource_type", "class_id", "is_published"):
        val = getattr(payload, field)
        if val is not None:
            setattr(mat, field, val)
    mat.updated_at = utcnow()
    db.commit()
    db.refresh(mat)

    if was_published != mat.is_published:
        index_material_chunks(db, mat, MATERIALS_UPLOAD_DIR / mat.stored_filename)

    log_audit(db, user, "material_update", str(mat.id), f"Updated '{mat.title}'")
    return {"ok": True, "material": _serialize_material(mat)}


@router.post("/{material_id}/replace-file")
def replace_material_file(
    material_id: int,
    file: UploadFile = File(...),
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    mat = db.query(StudyMaterial).filter(StudyMaterial.id == material_id).first()
    if not mat:
        raise HTTPException(status_code=404, detail="Study material not found.")

    stored, size, mime = _save_upload_file(file, MATERIALS_UPLOAD_DIR, ALLOWED_MATERIAL_EXTENSIONS, MAX_UPLOAD_SIZE_MB)
    old_path = MATERIALS_UPLOAD_DIR / mat.stored_filename
    mat.original_filename = Path(file.filename or "resource").name
    mat.stored_filename = stored
    mat.file_size_bytes = size
    mat.mime_type = mime
    mat.updated_at = utcnow()
    db.commit()
    if old_path.exists():
        old_path.unlink(missing_ok=True)

    index_material_chunks(db, mat, MATERIALS_UPLOAD_DIR / stored)
    log_audit(db, user, "material_replace", str(mat.id), f"Replaced file for '{mat.title}'")
    return {"ok": True, "material": _serialize_material(mat)}


@router.delete("/{material_id}")
def delete_material(
    material_id: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    mat = db.query(StudyMaterial).filter(StudyMaterial.id == material_id).first()
    if not mat:
        raise HTTPException(status_code=404, detail="Study material not found.")

    file_path = MATERIALS_UPLOAD_DIR / mat.stored_filename
    title = mat.title
    db.delete(mat)
    db.commit()
    if file_path.exists():
        file_path.unlink(missing_ok=True)

    log_audit(db, user, "material_delete", str(material_id), f"Deleted '{title}'")
    return {"ok": True}


@router.get("/{material_id}/download")
def download_material(
    material_id: int,
    inline: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mat = db.query(StudyMaterial).filter(StudyMaterial.id == material_id).first()
    if not mat:
        raise HTTPException(status_code=404, detail="Study material not found.")

    if user.role == "student":
        if not mat.is_published:
            raise HTTPException(status_code=403, detail="This material is not published.")
        class_ids = _get_student_class_ids(db, user.id)
        if mat.class_id is not None and mat.class_id not in class_ids:
            raise HTTPException(status_code=403, detail="You are not authorised to access this material.")

    file_path = MATERIALS_UPLOAD_DIR / mat.stored_filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Stored file not found on server.")

    disp = "inline" if inline else "attachment"
    return FileResponse(
        path=str(file_path),
        media_type=mat.mime_type,
        filename=mat.original_filename,
        headers={"Content-Disposition": f'{disp}; filename="{mat.original_filename}"'},
    )
