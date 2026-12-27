"""Real document extraction (PDF/PPTX/DOCX/TXT/MD), local knowledge-base chunking/retrieval,
and Gemini API integration for EduAgent UHV.
Never simulates AI responses when GEMINI_API_KEY is missing.
"""

import json
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import httpx
from pypdf import PdfReader
from sqlalchemy.orm import Session

from .config import AI_ENABLED, GEMINI_API_KEY, GEMINI_MODEL
from .models import KnowledgeChunk, StudyMaterial

STOPWORDS = {
    "the", "a", "an", "is", "are", "was", "were", "be", "been", "to", "of", "in", "on", "for",
    "and", "or", "with", "that", "this", "what", "how", "why", "who", "when", "where", "from",
    "about", "can", "could", "should", "would", "please", "explain", "tell", "me", "my", "our",
    "we", "you", "your", "it", "its", "as", "at", "by", "not", "do", "does", "did", "have", "has",
}

UHV_KEYWORDS = {
    "uhv", "universal", "human", "values", "harmony", "happiness", "prosperity", "aspiration",
    "aspirations", "self", "body", "relationship", "trust", "respect", "affection", "care",
    "guidance", "reverence", "glory", "gratitude", "love", "right", "understanding", "facility",
    "facilities", "physical", "natural", "acceptance", "exploration", "dialogue", "proposal",
    "consciousness", "animal", "family", "society", "nature", "existence", "mutual", "fulfilment",
    "fulfillment", "ethical", "ethics", "conduct", "values", "holistic", "education", "reflection",
    "coexistence", "co-existence", "imagination", "desire", "thought", "expectation", "continuous",
    "temporary", "qualitative", "quantitative", "physio-chemical", "concern", "concerns",
    "achievement", "achievements", "peer", "stress", "pressure", "sensation", "sweet", "clothes",
    "fear", "confusion", "question", "sukh", "samriddhi", "samaj", "parivar", "prakriti",
}


def extract_pages_from_file(file_path: Path) -> list[tuple[str, str]]:
    """Return list of (page_or_slide_label, extracted_text) tuples."""
    ext = file_path.suffix.lower()
    pages: list[tuple[str, str]] = []

    if ext == ".pdf":
        reader = PdfReader(str(file_path))
        for idx, page in enumerate(reader.pages, start=1):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append((f"Page {idx}", txt))
    elif ext == ".pptx":
        with zipfile.ZipFile(file_path, "r") as zf:
            slide_names = sorted(
                (n for n in zf.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n)),
                key=lambda s: int(re.findall(r"\d+", s)[-1]),
            )
            for idx, sname in enumerate(slide_names, start=1):
                root = ET.fromstring(zf.read(sname))
                texts = [el.text.strip() for el in root.iter() if el.tag.endswith("}t") and el.text and el.text.strip()]
                if texts:
                    pages.append((f"Slide {idx}", " ".join(texts)))
    elif ext == ".docx":
        with zipfile.ZipFile(file_path, "r") as zf:
            if "word/document.xml" in zf.namelist():
                root = ET.fromstring(zf.read("word/document.xml"))
                paras = []
                for p in root.iter():
                    if p.tag.endswith("}p"):
                        t = "".join(el.text for el in p.iter() if el.tag.endswith("}t") and el.text).strip()
                        if t:
                            paras.append(t)
                if paras:
                    chunk_buf: list[str] = []
                    sec_idx = 1
                    cur_len = 0
                    for para in paras:
                        chunk_buf.append(para)
                        cur_len += len(para)
                        if cur_len >= 1200:
                            pages.append((f"Section {sec_idx}", "\n".join(chunk_buf)))
                            sec_idx += 1
                            chunk_buf = []
                            cur_len = 0
                    if chunk_buf:
                        pages.append((f"Section {sec_idx}", "\n".join(chunk_buf)))
    elif ext in {".txt", ".md"}:
        txt = file_path.read_text(encoding="utf-8", errors="ignore").strip()
        if txt:
            pages.append(("Text", txt))
    return pages


def extract_plain_text(file_path: Path) -> str:
    try:
        pages = extract_pages_from_file(file_path)
        return "\n\n".join(f"[{label}]\n{txt}" for label, txt in pages)
    except Exception:
        return ""


def _chunk_text(text: str, max_chars: int = 900, overlap: int = 120) -> list[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    if len(clean) <= max_chars:
        return [clean]
    chunks = []
    start = 0
    while start < len(clean):
        end = min(len(clean), start + max_chars)
        chunks.append(clean[start:end].strip())
        if end == len(clean):
            break
        start = max(end - overlap, start + 1)
    return chunks


def index_material_chunks(db: Session, material: StudyMaterial, file_path: Path) -> int:
    """Re-extract and replace knowledge_chunks for a study material."""
    db.query(KnowledgeChunk).filter(KnowledgeChunk.material_id == material.id).delete()
    if not material.is_published:
        material.kb_indexed = False
        material.kb_chunk_count = 0
        db.commit()
        return 0

    try:
        pages = extract_pages_from_file(file_path)
    except Exception:
        material.kb_indexed = False
        material.kb_chunk_count = 0
        db.commit()
        return 0

    count = 0
    for label, txt in pages:
        for ch in _chunk_text(txt):
            db.add(
                KnowledgeChunk(
                    material_id=material.id,
                    course_id=material.course_id,
                    page_or_slide=label,
                    chunk_index=count,
                    content=ch,
                )
            )
            count += 1

    material.kb_indexed = count > 0
    material.kb_chunk_count = count
    db.commit()
    return count


def _tokenize(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-zA-Z0-9\-]{2,}", text.lower()) if w not in STOPWORDS}


def retrieve_relevant_chunks(db: Session, query: str, course_ids: list[int] | None = None, top_k: int = 5) -> list[dict]:
    q_tokens = _tokenize(query)
    if not q_tokens:
        return []

    q = (
        db.query(KnowledgeChunk, StudyMaterial)
        .join(StudyMaterial, KnowledgeChunk.material_id == StudyMaterial.id)
        .filter(StudyMaterial.is_published.is_(True))
    )
    if course_ids:
        q = q.filter(KnowledgeChunk.course_id.in_(course_ids))
    rows = q.all()

    scored = []
    for chunk, mat in rows:
        c_tokens = _tokenize(chunk.content + " " + mat.title + " " + mat.topic + " " + mat.module)
        overlap = len(q_tokens & c_tokens)
        if overlap > 0:
            score = overlap / (len(q_tokens) ** 0.5)
            scored.append(
                {
                    "score": round(score, 3),
                    "material_id": mat.id,
                    "title": mat.title,
                    "module": mat.module,
                    "page_or_slide": chunk.page_or_slide,
                    "excerpt": chunk.content[:420],
                }
            )
    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored[:top_k]


def is_uhv_related(question: str, retrieved: list[dict]) -> bool:
    tokens = _tokenize(question)
    if tokens & UHV_KEYWORDS:
        return True
    if retrieved and retrieved[0]["score"] >= 0.8:
        return True
    return False


async def call_gemini(system_prompt: str, user_prompt: str, json_mode: bool = False) -> str:
    if not AI_ENABLED:
        raise RuntimeError("GEMINI_API_KEY is not configured in backend/.env.")

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={GEMINI_API_KEY}"
    body: dict = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.3},
    }
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(url, json=body)
        if resp.status_code != 200:
            raise RuntimeError(f"Gemini API error ({resp.status_code}): {resp.text[:250]}")
        data = resp.json()
        try:
            return data["candidates"][0]["content"]["parts"][0]["text"]
        except Exception:
            raise RuntimeError("Unexpected Gemini API response structure.")


def parse_json_safely(raw: str) -> dict | list | None:
    try:
        return json.loads(raw)
    except Exception:
        m = re.search(r"(\{.*\}|\[.*\])", raw, re.S)
        if m:
            try:
                return json.loads(m.group(1))
            except Exception:
                return None
    return None
