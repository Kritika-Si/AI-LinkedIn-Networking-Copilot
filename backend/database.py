
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker

# Store the default SQLite database inside the backend folder.
BASE_DIR = Path(__file__).resolve().parent

load_dotenv(BASE_DIR / ".env")

DATABASE_PATH = BASE_DIR / "networking.db"

# Read the database URL from the environment.
# Fall back to the existing SQLite database location.
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{DATABASE_PATH.as_posix()}",
).strip()

if not DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL is missing. Configure it in backend/.env."
    )

# Configure connection arguments based on the database type.
database_backend = make_url(DATABASE_URL).get_backend_name()

connect_args = (
    {"check_same_thread": False}
    if database_backend == "sqlite"
    else {}
)

# Create database engine.
engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
)

# Create database sessions.
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

# Base class for database models.
Base = declarative_base()


# Database session dependency for FastAPI.
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
