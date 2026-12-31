import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..ai_service import (
    call_gemini,
    is_uhv_related,
    retrieve_relevant_chunks,
)
from ..config import AI_ENABLED, GEMINI_MODEL
from ..database import get_db
from ..models import (
    ChatConversation,
    ChatMessage,
    ClassEnrollment,
    ClassFacultyAllocation,
    ClassSection,
    KnowledgeChunk,
    StudyMaterial,
    User,
)

from ..security import get_current_user

router = APIRouter(prefix="/api/ai", tags=["ai-assistant"])

SUGGESTED_QUESTIONS = [
    "What is the difference between happiness and prosperity in UHV?",
    "Explain Right Understanding, Relationship, and Physical Facility in order of priority.",
    "What are the four levels of harmony in Universal Human Values?",
    "How is Human Being a coexistence of Self (I) and Body?",
    "What is Natural Acceptance and how does it help in Self-Exploration?",
    "Compare Animal Consciousness and Human Consciousness with practical examples.",
]


class CreateConversationRequest(BaseModel):
    title: str = Field(default="New UHV Doubt Session", min_length=1, max_length=200)


class ChatRequest(BaseModel):
    conversation_id: int | None = None
    message: str = Field(..., min_length=1, max_length=4000)


def _user_course_ids(db: Session, user: User) -> list[int] | None:
    if user.role == "admin":
        return None
    if user.role == "student":
        rows = (
            db.query(ClassSection.course_id)
            .join(ClassEnrollment, ClassEnrollment.class_id == ClassSection.id)
            .filter(ClassEnrollment.student_user_id == user.id)
            .all()
        )
        return [r[0] for r in rows] or None
    if user.role == "faculty":
        rows = (
            db.query(ClassSection.course_id)
            .join(ClassFacultyAllocation, ClassFacultyAllocation.class_id == ClassSection.id)
            .filter(ClassFacultyAllocation.faculty_user_id == user.id)
            .all()
        )
        return [r[0] for r in rows] or None
    return None


@router.get("/status")
def get_ai_status(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chunk_count = db.query(KnowledgeChunk).count()
    mat_count = db.query(StudyMaterial).filter(StudyMaterial.kb_indexed == True).count()
    return {
        "ai_enabled": AI_ENABLED,
        "model": GEMINI_MODEL,
        "indexed_chunks": chunk_count,
        "indexed_materials": mat_count,
    }


@router.get("/suggested-questions")
def get_suggested_questions(user: User = Depends(get_current_user)):
    return {"questions": SUGGESTED_QUESTIONS}


@router.get("/conversations")
def list_conversations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    convs = (
        db.query(ChatConversation)
        .filter(ChatConversation.user_id == user.id)
        .order_by(ChatConversation.updated_at.desc())
        .all()
    )
    return {
        "conversations": [
            {
                "id": c.id,
                "title": c.title,
                "created_at": c.created_at.isoformat(),
                "updated_at": c.updated_at.isoformat(),
            }
            for c in convs
        ]
    }


@router.post("/conversations")
def create_conversation(
    payload: CreateConversationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = ChatConversation(user_id=user.id, title=payload.title.strip())
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return {"id": conv.id, "title": conv.title, "created_at": conv.created_at.isoformat()}


@router.delete("/conversations/{conv_id}")
def delete_conversation(
    conv_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = (
        db.query(ChatConversation)
        .filter(ChatConversation.id == conv_id, ChatConversation.user_id == user.id)
        .first()
    )
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    db.query(ChatMessage).filter(ChatMessage.conversation_id == conv.id).delete()
    db.delete(conv)
    db.commit()
    return {"ok": True}


@router.get("/conversations/{conv_id}/messages")
def get_messages(
    conv_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = (
        db.query(ChatConversation)
        .filter(ChatConversation.id == conv_id, ChatConversation.user_id == user.id)
        .first()
    )
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    msgs = (
        db.query(ChatMessage)
        .filter(ChatMessage.conversation_id == conv.id)
        .order_by(ChatMessage.created_at.asc())
        .all()
    )
    return {
        "conversation": {"id": conv.id, "title": conv.title},
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "sources": json.loads(m.sources_json or "[]"),
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
    }


@router.post("/chat")
async def chat_with_assistant(
    payload: ChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    question = payload.message.strip()
    if payload.conversation_id:
        conv = (
            db.query(ChatConversation)
            .filter(ChatConversation.id == payload.conversation_id, ChatConversation.user_id == user.id)
            .first()
        )
        if not conv:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    else:
        title = question[:60] + ("..." if len(question) > 60 else "")
        conv = ChatConversation(user_id=user.id, title=title)
        db.add(conv)
        db.flush()

    course_ids = _user_course_ids(db, user)
    retrieved = retrieve_relevant_chunks(db, question, course_ids=course_ids, top_k=5)

    # Strict UHV subject restriction
    if not is_uhv_related(question, retrieved):
        user_msg = ChatMessage(conversation_id=conv.id, role="user", content=question, sources_json="[]")
        rejection = (
            "I am your Universal Human Values (UHV) Teaching Assistant, and I can only answer "
            "questions related to the UHV course (such as happiness, prosperity, self-exploration, "
            "natural acceptance, Self and Body, harmony in family/society/nature, or your UHV study materials). "
            "Please ask a UHV-related question!"
        )
        bot_msg = ChatMessage(conversation_id=conv.id, role="assistant", content=rejection, sources_json="[]")
        conv.updated_at = datetime.now(timezone.utc)
        db.add(user_msg)
        db.add(bot_msg)
        db.commit()
        return {
            "conversation_id": conv.id,
            "conversation_title": conv.title,
            "user_message": {"id": user_msg.id, "role": "user", "content": question, "created_at": user_msg.created_at.isoformat()},
            "assistant_message": {"id": bot_msg.id, "role": "assistant", "content": rejection, "sources": [], "created_at": bot_msg.created_at.isoformat()},
        }

    # Never simulate/fake AI responses if Gemini is not configured
    if not AI_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Gemini API key is not configured (GEMINI_API_KEY). Set GEMINI_API_KEY in backend/.env to enable the AI UHV Teaching Assistant.",
        )

    history = (
        db.query(ChatMessage)
        .filter(ChatMessage.conversation_id == conv.id)
        .order_by(ChatMessage.created_at.desc())
        .limit(6)
        .all()
    )
    history_text = "\n".join(
        f"{m.role.upper()}: {m.content}" for m in reversed(history)
    )

    if retrieved:
        context_block = "\n\n".join(
            f"[Source: {c.get('title', 'Material')} | {c.get('module', '')} | {c.get('page_or_slide', '')}]\n{c.get('excerpt', '')}"
            for c in retrieved
        )
    else:
        context_block = "(No matching chunks were found in the uploaded UHV Knowledge Base.)"

    system_prompt = (
        "You are a helpful, clear, and encouraging Universal Human Values (UHV) Teaching Assistant "
        "acting on behalf of the course faculty.\n"
        "RULES:\n"
        "1. Answer ONLY UHV course topics in clear, simple English with step-by-step explanations and practical examples.\n"
        "2. Ground your answer in the retrieved faculty course materials below when available. "
        "NEVER claim an answer comes from a faculty document unless it is in the retrieved context.\n"
        "3. If the retrieved context does not contain specific details needed to answer, state honestly "
        "that the specific detail was not found in the uploaded faculty materials.\n"
        "4. Keep the tone academic, supportive, and concise."
    )
    user_prompt = (
        f"RECENT CONVERSATION:\n{history_text or '(none)'}\n\n"
        f"RETRIEVED FACULTY MATERIALS:\n{context_block}\n\n"
        f"STUDENT QUESTION:\n{question}"
    )

    answer_text = await call_gemini(system_prompt, user_prompt, json_mode=False)

    sources_payload = [
        {
            "material_id": c["material_id"],
            "title": c.get("title", "Material"),
            "module": c.get("module", ""),
            "page_or_slide": c.get("page_or_slide", ""),
        }
        for c in retrieved
    ]

    user_msg = ChatMessage(conversation_id=conv.id, role="user", content=question, sources_json="[]")
    bot_msg = ChatMessage(
        conversation_id=conv.id,
        role="assistant",
        content=answer_text,
        sources_json=json.dumps(sources_payload),
    )
    conv.updated_at = datetime.now(timezone.utc)
    db.add(user_msg)
    db.add(bot_msg)
    db.commit()

    return {
        "conversation_id": conv.id,
        "conversation_title": conv.title,
        "user_message": {"id": user_msg.id, "role": "user", "content": question, "created_at": user_msg.created_at.isoformat()},
        "assistant_message": {
            "id": bot_msg.id,
            "role": "assistant",
            "content": answer_text,
            "sources": sources_payload,
            "created_at": bot_msg.created_at.isoformat(),
        },
    }
