import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import ALLOWED_ORIGINS, APP_ENV, DB_ENGINE_KIND, FRONTEND_DIR
from .database import SessionLocal
from .migrations import run_safe_migrations
from .models import User
from .routers import admin, ai_assistant, assignments, auth, comms, faculty, materials, quizzes, reflections, student
from .seed import seed_database

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("eduagent")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Starting EduAgent UHV (env=%s, db=%s)", APP_ENV, DB_ENGINE_KIND)
    run_safe_migrations()
    with SessionLocal() as db:
        if db.query(User).count() == 0:
            logger.info("Empty users table detected; bootstrapping initial demo accounts from SEED_* env vars.")
            seed_database()
            run_safe_migrations()
    yield


app = FastAPI(
    title="EduAgent UHV — Student & Faculty Academic Portal API",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})


@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


app.include_router(auth.router)
app.include_router(student.router)
app.include_router(faculty.router)
app.include_router(admin.router)
app.include_router(materials.router)
app.include_router(assignments.router)
app.include_router(ai_assistant.router)
app.include_router(quizzes.router)
app.include_router(reflections.router)
app.include_router(comms.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "version": "2.0.0", "env": APP_ENV, "db_engine": DB_ENGINE_KIND}


if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
