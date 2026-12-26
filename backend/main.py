
import asyncio
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Configure application logging.
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)

logger = logging.getLogger(__name__)

# Load backend environment variables before reading configuration.
BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")

# Read allowed frontend origins from the environment.
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

if not ALLOWED_ORIGINS:
    raise RuntimeError(
        "ALLOWED_ORIGINS is missing or empty. "
        "Configure it in backend/.env."
    )

from routers.auth import router as auth_router
from routers.profiles import router as profiles_router
from routers.recommendations import router as recommendations_router

from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from rate_limiter import limiter
import database
from models import RevokedToken


CLEANUP_INTERVAL_SECONDS = 24 * 60 * 60


def cleanup_expired_revoked_tokens():
    """Delete expired JWT revocation records."""
    db = database.SessionLocal()

    try:
        now = datetime.now(timezone.utc)

        deleted_count = (
            db.query(RevokedToken)
            .filter(RevokedToken.expires_at < now)
            .delete(synchronize_session=False)
        )

        db.commit()
        return deleted_count

    except Exception:
        db.rollback()
        raise

    finally:
        db.close()


async def scheduled_token_cleanup():
    """Run expired-token cleanup every 24 hours."""
    while True:
        try:
            deleted_count = await asyncio.to_thread(
                cleanup_expired_revoked_tokens
            )

            logger.info(
                "[Token Cleanup] Removed %s expired revocation records.",
                deleted_count,
            )

        except Exception:
            logger.exception("[Token Cleanup] Cleanup failed.")

        await asyncio.sleep(CLEANUP_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage the scheduled cleanup task."""
    cleanup_task = asyncio.create_task(
        scheduled_token_cleanup()
    )

    try:
        yield
    finally:
        cleanup_task.cancel()

        try:
            await cleanup_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="AI LinkedIn Networking Copilot",
    description="An AI-powered assistant for professional networking.",
    version="1.0.0",
    lifespan=lifespan,
)

# Configure API rate limiting.
app.state.limiter = limiter
app.add_exception_handler(
    RateLimitExceeded,
    _rate_limit_exceeded_handler,
)


# Handle unexpected application errors safely.
@app.exception_handler(Exception)
async def unexpected_exception_handler(
    request: Request,
    exc: Exception,
):
    logger.exception(
        "Unexpected error while processing %s %s",
        request.method,
        request.url.path,
        exc_info=exc,
    )

    return JSONResponse(
        status_code=500,
        content={
            "detail": "An unexpected server error occurred. Please try again later."
        },
    )


# Validate browser origins for state-changing requests.
@app.middleware("http")
async def validate_request_origin(request: Request, call_next):
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        origin = request.headers.get("origin")

        if origin and origin not in ALLOWED_ORIGINS:
            return JSONResponse(
                status_code=403,
                content={
                    "detail": "Request origin is not allowed."
                },
            )

    return await call_next(request)


# Configure CORS.
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=[
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
    ],
    allow_headers=[
        "Content-Type",
        "Authorization",
    ],
)


# Register API routes.
app.include_router(auth_router)
app.include_router(profiles_router)
app.include_router(recommendations_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to AI LinkedIn Networking Copilot!",
        "status": "Backend is running successfully",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": "AI LinkedIn Networking Copilot",
    }
