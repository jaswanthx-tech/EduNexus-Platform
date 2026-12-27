import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR.parent / "frontend"

_uploads_env = os.getenv("UPLOADS_DIR", "").strip()
UPLOADS_DIR = Path(_uploads_env) if _uploads_env else (BASE_DIR / "uploads")
MATERIALS_UPLOAD_DIR = UPLOADS_DIR / "materials"
SUBMISSIONS_UPLOAD_DIR = UPLOADS_DIR / "submissions"


def _load_dotenv(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        os.environ.setdefault(key, val)


_load_dotenv(BASE_DIR / ".env")

MATERIALS_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
SUBMISSIONS_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

APP_ENV = os.getenv("APP_ENV", "development").lower()


def _normalize_database_url(raw_url: str) -> str:
    url = raw_url.strip()
    if not url:
        return f"sqlite:///{(BASE_DIR / 'portal.db').as_posix()}"
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    if url.startswith("postgresql://") and "+psycopg" not in url.split("://", 1)[0]:
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = _normalize_database_url(os.getenv("DATABASE_URL", ""))
SESSION_COOKIE_NAME = os.getenv("SESSION_COOKIE_NAME", "sf_portal_session")
SESSION_TTL_HOURS = int(os.getenv("SESSION_TTL_HOURS", "12"))
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "true" if APP_ENV == "production" else "false").lower() == "true"
COOKIE_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax").lower()

# AI integration (Gemini API) — never hardcoded; must come from environment variable.
GEMINI_API_KEY = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash").strip()
AI_ENABLED = bool(GEMINI_API_KEY)

MAX_LOGIN_ATTEMPTS = int(os.getenv("MAX_LOGIN_ATTEMPTS", "5"))
LOCKOUT_MINUTES = int(os.getenv("LOCKOUT_MINUTES", "15"))

MAX_UPLOAD_SIZE_MB = int(os.getenv("MAX_UPLOAD_SIZE_MB", "25"))
ALLOWED_MATERIAL_EXTENSIONS = {".pdf", ".ppt", ".pptx", ".doc", ".docx", ".txt", ".md"}
ALLOWED_SUBMISSION_EXTENSIONS = {".pdf", ".doc", ".docx", ".txt", ".md", ".ppt", ".pptx"}

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://127.0.0.1:8002,http://localhost:8002",
    ).split(",")
    if origin.strip()
]

_render_url = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
if _render_url and _render_url not in ALLOWED_ORIGINS:
    ALLOWED_ORIGINS.append(_render_url)

DB_ENGINE_KIND = "postgresql" if DATABASE_URL.startswith("postgresql") else "sqlite"
