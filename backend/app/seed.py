"""Idempotent database seeder reading canonical data directly from frontend/data.js."""

import json
import os
import re

from .config import FRONTEND_DIR
from .database import Base, SessionLocal, engine
from .models import FacultyProfile, StudentProfile, User
from .security import hash_password


def _js_obj_to_json(js_literal: str) -> str:
    # Remove single-line JS comments outside strings
    out = []
    i = 0
    n = len(js_literal)
    in_str = False
    while i < n:
        ch = js_literal[i]
        if in_str:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(js_literal[i + 1])
                i += 2
                continue
            if ch == '"':
                in_str = False
            i += 1
            continue
        if ch == '"':
            in_str = True
            out.append(ch)
            i += 1
            continue
        if ch == "/" and i + 1 < n and js_literal[i + 1] == "/":
            while i < n and js_literal[i] != "\n":
                i += 1
            continue
        if ch == "/" and i + 1 < n and js_literal[i + 1] == "*":
            i += 2
            while i + 1 < n and not (js_literal[i] == "*" and js_literal[i + 1] == "/"):
                i += 1
            i += 2
            continue
        out.append(ch)
        i += 1
    cleaned = "".join(out)
    # Quote unquoted JS object keys outside double-quoted strings
    token_re = re.compile(r'("(?:\\.|[^"\\])*")|(\b[A-Za-z_][A-Za-z0-9_]*\b(?=\s*:))')
    cleaned = token_re.sub(lambda m: m.group(1) if m.group(1) else f'"{m.group(2)}"', cleaned)
    # Remove trailing commas before } or ]
    cleaned = re.sub(r",(\s*[}\]])", r"\1", cleaned)
    return cleaned


def _extract_assignment(src: str, var_name: str) -> dict:
    marker = f"window.PORTAL_DATA.{var_name} = {{"
    start = src.find(marker)
    if start < 0:
        raise ValueError(f"Could not locate {marker} in data.js")
    brace_start = src.find("{", start)
    depth = 0
    in_str = False
    i = brace_start
    while i < len(src):
        ch = src[i]
        if in_str:
            if ch == "\\":
                i += 2
                continue
            if ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    raw_obj = src[brace_start : i + 1]
                    return json.loads(_js_obj_to_json(raw_obj))
        i += 1
    raise ValueError(f"Unclosed brace for {var_name} in data.js")


def load_v1_portal_data() -> dict:
    src = (FRONTEND_DIR / "data.js").read_text(encoding="utf-8")
    return {
        "STUDENT_DATA": _extract_assignment(src, "STUDENT_DATA"),
        "FACULTY_DATA": _extract_assignment(src, "FACULTY_DATA"),
        "LEARNING_DATA": _extract_assignment(src, "LEARNING_DATA"),
    }


def build_default_learning_state(learning_data: dict) -> dict:
    records = {}
    for assignment in learning_data.get("assignments", []):
        completed = bool(assignment.get("defaultCompleted"))
        records[assignment["id"]] = {
            "completed": completed,
            "updatedAt": "Seeded from Version 1.0 portfolio" if completed else "",
            "answer": assignment.get("defaultAnswer", {}),
        }
    sessions = learning_data.get("sessions", [])
    return {
        "activeSessionId": sessions[0]["id"] if sessions else "session-1-2",
        "filterStatus": "all",
        "records": records,
    }


def seed_database() -> None:
    Base.metadata.create_all(bind=engine)
    portal_data = load_v1_portal_data()
    student_data = portal_data["STUDENT_DATA"]
    faculty_data = portal_data["FACULTY_DATA"]
    learning_data = portal_data.get("LEARNING_DATA", {"sessions": [], "assignments": []})

    student_reg = os.getenv("SEED_STUDENT_REG", "DEMO_STU_001").strip().upper()
    student_pw = os.getenv("SEED_STUDENT_PASSWORD", "")
    faculty_no = os.getenv("SEED_FACULTY_NO", "DEMO_FAC_001").strip().upper()
    faculty_pw = os.getenv("SEED_FACULTY_PASSWORD", "")
    admin_id = os.getenv("SEED_ADMIN_ID", "DEMO_ADMIN_001").strip().upper()
    admin_pw = os.getenv("SEED_ADMIN_PASSWORD", "")

    with SessionLocal() as db:
        stu_user = db.query(User).filter(User.identifier == student_reg).first()
        if not stu_user and student_pw:
            stu_user = User(
                identifier=student_reg,
                role="student",
                full_name=student_data.get("fullName", "Student"),
                password_hash=hash_password(student_pw),
                is_active=True,
            )
            db.add(stu_user)
            db.flush()
            db.add(
                StudentProfile(
                    user_id=stu_user.id,
                    registration_number=student_reg,
                    profile_json=json.dumps(student_data),
                    learning_json=json.dumps(build_default_learning_state(learning_data)),
                )
            )

        fac_user = db.query(User).filter(User.identifier == faculty_no).first()
        if not fac_user and faculty_pw:
            fac_user = User(
                identifier=faculty_no,
                role="faculty",
                full_name=faculty_data.get("fullName", "Faculty"),
                password_hash=hash_password(faculty_pw),
                is_active=True,
            )
            db.add(fac_user)
            db.flush()
            db.add(
                FacultyProfile(
                    user_id=fac_user.id,
                    faculty_number=faculty_no,
                    profile_json=json.dumps(faculty_data),
                )
            )

        adm_user = db.query(User).filter(User.identifier == admin_id).first()
        if not adm_user and admin_pw:
            db.add(
                User(
                    identifier=admin_id,
                    role="admin",
                    full_name="Portal Administrator",
                    password_hash=hash_password(admin_pw),
                    is_active=True,
                )
            )

        db.commit()


if __name__ == "__main__":
    seed_database()
    print("Database schema ready and seed check complete.")
