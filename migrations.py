"""Non-destructive database bootstrap & migration helper.
Creates new LMS tables via SQLAlchemy create_all() without touching existing rows,
and ensures the default UHV-I course/class exists linking existing faculty & student accounts.
"""

from .database import Base, SessionLocal, engine
from .models import (
    ClassEnrollment,
    ClassFacultyAllocation,
    ClassSection,
    Course,
    Notification,
    SystemSetting,
    User,
)


def notify_users(db, user_ids: list[int], category: str, title: str, message: str = "") -> None:
    seen = set()
    for uid in user_ids:
        if not uid or uid in seen:
            continue
        seen.add(uid)
        db.add(Notification(user_id=uid, category=category, title=title, message=message))


def run_safe_migrations() -> None:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        # Ensure one base UHV-I course exists if courses table is empty
        course = db.query(Course).filter(Course.code == "UHV-101").first()
        if not course:
            course = Course(
                code="UHV-101",
                title="Universal Human Values (UHV-I)",
                description="Foundational course exploring human aspirations, harmony across self, family, society, and nature, and holistic living.",
                department="CSE-CORE",
                is_active=True,
            )
            db.add(course)
            db.flush()

        # Ensure default class section exists
        section = db.query(ClassSection).filter(ClassSection.course_id == course.id, ClassSection.name == "CSE-CORE A").first()
        if not section:
            section = ClassSection(
                course_id=course.id,
                name="CSE-CORE A",
                semester="2026-27",
                department="CSE-CORE",
            )
            db.add(section)
            db.flush()

        # Link existing faculty users to this class only if not already allocated
        existing_faculty = db.query(User).filter(User.role == "faculty").all()
        for fac in existing_faculty:
            has_alloc = (
                db.query(ClassFacultyAllocation)
                .filter(ClassFacultyAllocation.class_id == section.id, ClassFacultyAllocation.faculty_user_id == fac.id)
                .first()
            )
            if not has_alloc:
                db.add(ClassFacultyAllocation(class_id=section.id, faculty_user_id=fac.id))

        # Enroll existing students in this class only if not already enrolled
        existing_students = db.query(User).filter(User.role == "student").all()
        for stu in existing_students:
            has_enr = (
                db.query(ClassEnrollment)
                .filter(ClassEnrollment.class_id == section.id, ClassEnrollment.student_user_id == stu.id)
                .first()
            )
            if not has_enr:
                db.add(ClassEnrollment(class_id=section.id, student_user_id=stu.id))

        # Ensure default platform settings exist
        defaults = {
            "platform_name": "EduAgent UHV — Student & Faculty Academic Portal",
            "allow_student_reflections": "true",
            "strict_deadline_enforcement": "true",
        }
        for k, v in defaults.items():
            if not db.query(SystemSetting).filter(SystemSetting.key == k).first():
                db.add(SystemSetting(key=k, value=v))

        db.commit()
