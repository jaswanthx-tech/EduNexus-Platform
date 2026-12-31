import json
import random
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..ai_service import call_gemini, parse_json_safely, retrieve_relevant_chunks
from ..config import AI_ENABLED
from ..database import get_db
from ..migrations import notify_users
from ..models import (
    ClassEnrollment,
    Question,
    Quiz,
    QuizAttempt,
    User,
)
from ..security import get_current_user, log_audit, require_role

router = APIRouter(prefix="/api/quizzes", tags=["quizzes"])


class CreateQuizRequest(BaseModel):
    course_id: int = 1
    class_id: int | None = None
    title: str = Field(..., min_length=2, max_length=200)
    description: str = Field(default="", max_length=2000)
    module: str = Field(default="Module 1", max_length=80)
    topic: str = Field(default="", max_length=120)
    quiz_type: str = Field(default="practice", pattern="^(practice|mock_exam)$")
    difficulty: str = Field(default="medium", pattern="^(easy|medium|hard)$")
    duration_minutes: int = Field(default=15, ge=1, le=240)
    negative_marking: float = Field(default=0.0, ge=0.0, le=5.0)
    attempt_limit: int = Field(default=3, ge=1, le=50)
    randomize_questions: bool = True
    available_from: str | None = None
    available_until: str | None = None
    is_published: bool = True


class CreateQuestionRequest(BaseModel):
    course_id: int = 1
    quiz_id: int | None = None
    module: str = Field(default="Module 1", max_length=80)
    topic: str = Field(default="", max_length=120)
    qtype: str = Field(default="mcq", pattern="^(mcq|true_false|fill_blank|short_answer|descriptive)$")
    difficulty: str = Field(default="medium", pattern="^(easy|medium|hard)$")
    prompt: str = Field(..., min_length=3, max_length=3000)
    options: list[str] = Field(default_factory=list)
    correct_answer: str = Field(default="", max_length=2000)
    explanation: str = Field(default="", max_length=2000)
    marks: float = Field(default=1.0, ge=0.5, le=50.0)


class AIGenerateQuestionsRequest(BaseModel):
    course_id: int = 1
    quiz_id: int | None = None
    module: str = Field(default="Module 1", max_length=80)
    topic: str = Field(..., min_length=2, max_length=200)
    difficulty: str = Field(default="medium", pattern="^(easy|medium|hard)$")
    count: int = Field(default=3, ge=1, le=10)


class SubmitAttemptRequest(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)


class ManualGradeAttemptRequest(BaseModel):
    question_scores: dict[str, float] = Field(default_factory=dict)


def _parse_dt(val: str | None) -> datetime | None:
    if not val:
        return None
    s = val.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


@router.get("")
def list_quizzes(
    module: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Quiz)
    if user.role == "student":
        enrolled = [e.class_id for e in db.query(ClassEnrollment).filter(ClassEnrollment.student_user_id == user.id).all()]
        q = q.filter(Quiz.is_published == True)
        if enrolled:
            q = q.filter((Quiz.class_id.is_(None)) | (Quiz.class_id.in_(enrolled)))
    elif user.role == "faculty":
        q = q.filter(Quiz.created_by_id == user.id)

    if module:
        q = q.filter(Quiz.module == module)

    quizzes = q.order_by(Quiz.created_at.desc()).all()
    items = []
    for qz in quizzes:
        q_count = db.query(Question).filter(Question.quiz_id == qz.id, Question.is_approved == True).count()
        item = {
            "id": qz.id,
            "course_id": qz.course_id,
            "class_id": qz.class_id,
            "created_by_name": qz.created_by_name,
            "title": qz.title,
            "description": qz.description,
            "module": qz.module,
            "topic": qz.topic,
            "quiz_type": qz.quiz_type,
            "difficulty": qz.difficulty,
            "duration_minutes": qz.duration_minutes,
            "negative_marking": qz.negative_marking,
            "attempt_limit": qz.attempt_limit,
            "randomize_questions": qz.randomize_questions,
            "available_from": qz.available_from.isoformat() if qz.available_from else None,
            "available_until": qz.available_until.isoformat() if qz.available_until else None,
            "is_published": qz.is_published,
            "question_count": q_count,
            "created_at": qz.created_at.isoformat(),
        }
        if user.role == "student":
            attempts = (
                db.query(QuizAttempt)
                .filter(QuizAttempt.quiz_id == qz.id, QuizAttempt.student_user_id == user.id)
                .order_by(QuizAttempt.submitted_at.desc())
                .all()
            )
            item["attempts_used"] = len(attempts)
            item["best_score"] = max((a.score for a in attempts), default=None)
            item["max_score"] = attempts[0].max_score if attempts else None
        items.append(item)
    return {"quizzes": items}


@router.post("")
def create_quiz(
    payload: CreateQuizRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    qz = Quiz(
        course_id=payload.course_id,
        class_id=payload.class_id,
        created_by_id=user.id,
        created_by_name=user.full_name,
        title=payload.title.strip(),
        description=payload.description.strip(),
        module=payload.module.strip(),
        topic=payload.topic.strip(),
        quiz_type=payload.quiz_type,
        difficulty=payload.difficulty,
        duration_minutes=payload.duration_minutes,
        negative_marking=payload.negative_marking,
        attempt_limit=payload.attempt_limit,
        randomize_questions=payload.randomize_questions,
        available_from=_parse_dt(payload.available_from),
        available_until=_parse_dt(payload.available_until),
        is_published=payload.is_published,
    )
    db.add(qz)
    db.commit()
    db.refresh(qz)
    if qz.is_published:
        students = [u.id for u in db.query(User).filter(User.role == "student", User.is_active == True).all()]
        notify_users(db, students, "quiz", f"New Quiz Available: {qz.title}", f"{qz.module} • {qz.duration_minutes} min")
        db.commit()
    log_audit(db, user, "quiz_create", str(qz.id), qz.title)
    return {"ok": True, "id": qz.id}


@router.put("/{quiz_id}")
def update_quiz(
    quiz_id: int,
    payload: CreateQuizRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    qz = db.query(Quiz).filter(Quiz.id == quiz_id).first()
    if not qz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found.")
    if user.role == "faculty" and qz.created_by_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized.")
    qz.title = payload.title.strip()
    qz.description = payload.description.strip()
    qz.module = payload.module.strip()
    qz.topic = payload.topic.strip()
    qz.quiz_type = payload.quiz_type
    qz.difficulty = payload.difficulty
    qz.duration_minutes = payload.duration_minutes
    qz.negative_marking = payload.negative_marking
    qz.attempt_limit = payload.attempt_limit
    qz.randomize_questions = payload.randomize_questions
    qz.available_from = _parse_dt(payload.available_from)
    qz.available_until = _parse_dt(payload.available_until)
    qz.is_published = payload.is_published
    db.commit()
    return {"ok": True}


@router.delete("/{quiz_id}")
def delete_quiz(
    quiz_id: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    qz = db.query(Quiz).filter(Quiz.id == quiz_id).first()
    if not qz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found.")
    if user.role == "faculty" and qz.created_by_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized.")
    db.query(Question).filter(Question.quiz_id == qz.id).update({"quiz_id": None})
    db.query(QuizAttempt).filter(QuizAttempt.quiz_id == qz.id).delete()
    db.delete(qz)
    db.commit()
    return {"ok": True}


@router.get("/questions/bank")
def list_question_bank(
    quiz_id: int | None = None,
    module: str | None = None,
    difficulty: str | None = None,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    q = db.query(Question)
    if quiz_id is not None:
        q = q.filter(Question.quiz_id == quiz_id)
    if module:
        q = q.filter(Question.module == module)
    if difficulty:
        q = q.filter(Question.difficulty == difficulty)
    rows = q.order_by(Question.created_at.desc()).all()
    return {
        "questions": [
            {
                "id": r.id,
                "quiz_id": r.quiz_id,
                "module": r.module,
                "topic": r.topic,
                "qtype": r.qtype,
                "difficulty": r.difficulty,
                "prompt": r.prompt,
                "options": json.loads(r.options_json or "[]"),
                "correct_answer": r.correct_answer,
                "explanation": r.explanation,
                "marks": r.marks,
                "is_approved": r.is_approved,
                "source": r.source,
            }
            for r in rows
        ]
    }


@router.post("/questions")
def create_question(
    payload: CreateQuestionRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    qn = Question(
        course_id=payload.course_id,
        quiz_id=payload.quiz_id,
        created_by_id=user.id,
        module=payload.module.strip(),
        topic=payload.topic.strip(),
        qtype=payload.qtype,
        difficulty=payload.difficulty,
        prompt=payload.prompt.strip(),
        options_json=json.dumps(payload.options),
        correct_answer=payload.correct_answer.strip(),
        explanation=payload.explanation.strip(),
        marks=payload.marks,
        is_approved=True,
        source="manual",
    )
    db.add(qn)
    db.commit()
    db.refresh(qn)
    return {"ok": True, "id": qn.id}


@router.post("/questions/{qid}/approve")
def toggle_approve_question(
    qid: int,
    approved: bool = True,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    qn = db.query(Question).filter(Question.id == qid).first()
    if not qn:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")
    qn.is_approved = approved
    db.commit()
    return {"ok": True, "is_approved": qn.is_approved}


@router.delete("/questions/{qid}")
def delete_question(
    qid: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    qn = db.query(Question).filter(Question.id == qid).first()
    if not qn:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found.")
    db.delete(qn)
    db.commit()
    return {"ok": True}


@router.post("/questions/ai-generate")
async def ai_generate_questions(
    payload: AIGenerateQuestionsRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    if not AI_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Gemini API key is not configured (GEMINI_API_KEY). Set GEMINI_API_KEY in backend/.env to generate AI question drafts.",
        )

    chunks = retrieve_relevant_chunks(db, f"{payload.module} {payload.topic}", course_ids=[payload.course_id], top_k=4)
    context = "\n\n".join(c.get("excerpt", "") for c in chunks) if chunks else "General UHV-I syllabus concepts."
    system_prompt = (
        "You are a UHV-I faculty assessment designer. Generate clear, accurate MCQ and True/False draft questions "
        "grounded in the provided UHV context. Return JSON only: {\"questions\": [{\"qtype\": \"mcq\"|\"true_false\", "
        "\"prompt\": \"...\", \"options\": [\"...\"], \"correct_answer\": \"...\", \"explanation\": \"...\", \"marks\": 1.0}]}"
    )
    user_prompt = (
        f"Generate {payload.count} {payload.difficulty} UHV questions for {payload.module} - Topic: {payload.topic}.\n"
        f"Context:\n{context}"
    )
    raw = await call_gemini(system_prompt, user_prompt, json_mode=True)
    parsed = parse_json_safely(raw)
    if not parsed or "questions" not in parsed:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="AI returned an unexpected format.")

    created_ids = []
    for item in parsed["questions"][: payload.count]:
        qn = Question(
            course_id=payload.course_id,
            quiz_id=payload.quiz_id,
            created_by_id=user.id,
            module=payload.module.strip(),
            topic=payload.topic.strip(),
            qtype=item.get("qtype", "mcq") if item.get("qtype") in ("mcq", "true_false", "fill_blank", "short_answer") else "mcq",
            difficulty=payload.difficulty,
            prompt=str(item.get("prompt", "")).strip() or "Draft question",
            options_json=json.dumps(item.get("options", [])),
            correct_answer=str(item.get("correct_answer", "")).strip(),
            explanation=str(item.get("explanation", "")).strip(),
            marks=float(item.get("marks", 1.0)),
            is_approved=False,
            source="ai_draft",
        )
        db.add(qn)
        db.flush()
        created_ids.append(qn.id)
    db.commit()
    return {"ok": True, "created_count": len(created_ids), "question_ids": created_ids, "note": "Drafts require faculty approval before appearing to students."}


@router.get("/my-attempts")
def my_attempts(user: User = Depends(require_role("student")), db: Session = Depends(get_db)):
    rows = (
        db.query(QuizAttempt, Quiz)
        .join(Quiz, QuizAttempt.quiz_id == Quiz.id)
        .filter(QuizAttempt.student_user_id == user.id)
        .order_by(QuizAttempt.submitted_at.desc())
        .all()
    )
    return {
        "attempts": [
            {
                "id": a.id,
                "quiz_id": a.quiz_id,
                "quiz_title": qz.title,
                "module": qz.module,
                "score": a.score,
                "max_score": a.max_score,
                "needs_manual_review": a.needs_manual_review,
                "results": json.loads(a.results_json or "[]"),
                "submitted_at": a.submitted_at.isoformat(),
            }
            for a, qz in rows
        ]
    }


@router.get("/{quiz_id}/take")
def take_quiz(
    quiz_id: int,
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    qz = db.query(Quiz).filter(Quiz.id == quiz_id, Quiz.is_published == True).first()
    if not qz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found.")
    now = datetime.now(timezone.utc)
    if qz.available_from and now < _as_utc(qz.available_from):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Quiz is not open yet.")
    if qz.available_until and now > _as_utc(qz.available_until):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Quiz window has closed.")

    used = db.query(QuizAttempt).filter(QuizAttempt.quiz_id == qz.id, QuizAttempt.student_user_id == user.id).count()
    if used >= qz.attempt_limit:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Maximum attempt limit reached.")

    questions = db.query(Question).filter(Question.quiz_id == qz.id, Question.is_approved == True).all()
    if qz.randomize_questions:
        questions = list(questions)
        random.shuffle(questions)

    # Protect official answer keys & explanations before submission
    return {
        "quiz": {
            "id": qz.id,
            "title": qz.title,
            "description": qz.description,
            "module": qz.module,
            "duration_minutes": qz.duration_minutes,
            "negative_marking": qz.negative_marking,
            "attempts_used": used,
            "attempt_limit": qz.attempt_limit,
        },
        "questions": [
            {
                "id": q.id,
                "qtype": q.qtype,
                "difficulty": q.difficulty,
                "prompt": q.prompt,
                "options": json.loads(q.options_json or "[]"),
                "marks": q.marks,
            }
            for q in questions
        ],
    }


@router.post("/{quiz_id}/attempt")
def submit_quiz_attempt(
    quiz_id: int,
    payload: SubmitAttemptRequest,
    user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    qz = db.query(Quiz).filter(Quiz.id == quiz_id, Quiz.is_published == True).first()
    if not qz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found.")
    now = datetime.now(timezone.utc)
    if qz.available_until and now > _as_utc(qz.available_until):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Quiz window has closed.")
    used = db.query(QuizAttempt).filter(QuizAttempt.quiz_id == qz.id, QuizAttempt.student_user_id == user.id).count()
    if used >= qz.attempt_limit:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Attempt limit reached.")

    questions = db.query(Question).filter(Question.quiz_id == qz.id, Question.is_approved == True).all()
    total_score = 0.0
    max_score = 0.0
    needs_manual = False
    results = []

    for q in questions:
        max_score += q.marks
        given = str(payload.answers.get(str(q.id), "")).strip()
        if q.qtype in ("mcq", "true_false", "fill_blank"):
            is_correct = bool(given) and given.lower() == q.correct_answer.strip().lower()
            awarded = q.marks if is_correct else (-qz.negative_marking if given else 0.0)
            total_score += awarded
            results.append(
                {
                    "question_id": q.id,
                    "prompt": q.prompt,
                    "qtype": q.qtype,
                    "given_answer": given,
                    "correct_answer": q.correct_answer,
                    "is_correct": is_correct,
                    "awarded_marks": awarded,
                    "max_marks": q.marks,
                    "explanation": q.explanation,
                }
            )
        else:
            needs_manual = True
            results.append(
                {
                    "question_id": q.id,
                    "prompt": q.prompt,
                    "qtype": q.qtype,
                    "given_answer": given,
                    "correct_answer": q.correct_answer,
                    "is_correct": None,
                    "awarded_marks": 0.0,
                    "max_marks": q.marks,
                    "explanation": q.explanation,
                }
            )

    total_score = round(max(0.0, total_score), 2)
    attempt = QuizAttempt(
        quiz_id=qz.id,
        student_user_id=user.id,
        answers_json=json.dumps(payload.answers),
        results_json=json.dumps(results),
        score=total_score,
        max_score=round(max_score, 2),
        needs_manual_review=needs_manual,
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)
    return {
        "ok": True,
        "attempt_id": attempt.id,
        "score": attempt.score,
        "max_score": attempt.max_score,
        "needs_manual_review": attempt.needs_manual_review,
        "results": results,
    }


@router.get("/{quiz_id}/results")
def get_quiz_results(
    quiz_id: int,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(QuizAttempt, User)
        .join(User, QuizAttempt.student_user_id == User.id)
        .filter(QuizAttempt.quiz_id == quiz_id)
        .order_by(QuizAttempt.submitted_at.desc())
        .all()
    )
    return {
        "attempts": [
            {
                "id": a.id,
                "student_identifier": u.identifier,
                "student_name": u.full_name,
                "score": a.score,
                "max_score": a.max_score,
                "needs_manual_review": a.needs_manual_review,
                "results": json.loads(a.results_json or "[]"),
                "submitted_at": a.submitted_at.isoformat(),
            }
            for a, u in rows
        ]
    }


@router.post("/attempts/{attempt_id}/manual-grade")
def manual_grade_attempt(
    attempt_id: int,
    payload: ManualGradeAttemptRequest,
    user: User = Depends(require_role("faculty", "admin")),
    db: Session = Depends(get_db),
):
    attempt = db.query(QuizAttempt).filter(QuizAttempt.id == attempt_id).first()
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attempt not found.")
    results = json.loads(attempt.results_json or "[]")
    new_total = 0.0
    for r in results:
        qid = str(r["question_id"])
        if qid in payload.question_scores:
            r["awarded_marks"] = float(payload.question_scores[qid])
        new_total += float(r.get("awarded_marks", 0.0))
    attempt.results_json = json.dumps(results)
    attempt.score = round(max(0.0, new_total), 2)
    attempt.needs_manual_review = False
    db.commit()
    return {"ok": True, "score": attempt.score}
