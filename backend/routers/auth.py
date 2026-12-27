
import os
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError

from rate_limiter import limiter
from database import get_db
from models import User, RevokedToken
from schemas import UserRegister, UserLogin, AuthUserResponse
from security import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token,
    ACCESS_TOKEN_EXPIRE_MINUTES,
)
from dependencies import get_current_user


router = APIRouter(prefix="/api/auth", tags=["Authentication"])

COOKIE_NAME = "session_token"

# Use secure cookies in production when HTTPS is enabled.
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"


# Commit database changes safely
def commit_with_rollback(db: Session):
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise


def set_session_cookie(response: Response, token: str):
    """Set a secure session cookie for the authenticated user."""
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )


@router.post(
    "/register",
    response_model=AuthUserResponse,
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit("5/minute")
def register(
    request: Request,
    user_data: UserRegister,
    response: Response,
    db: Session = Depends(get_db),
):
    existing_user = (
        db.query(User)
        .filter(User.email == user_data.email)
        .first()
    )

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    new_user = User(
        full_name=user_data.full_name,
        email=user_data.email,
        hashed_password=hash_password(user_data.password),
    )

    db.add(new_user)
    commit_with_rollback(db)
    db.refresh(new_user)

    token = create_access_token(new_user.id)
    set_session_cookie(response, token)

    return new_user


@router.post("/login", response_model=AuthUserResponse)
@limiter.limit("5/minute")
def login(
    request: Request,
    user_data: UserLogin,
    response: Response,
    db: Session = Depends(get_db),
):
    user = (
        db.query(User)
        .filter(User.email == user_data.email)
        .first()
    )

    if user is None or not verify_password(
        user_data.password,
        user.hashed_password,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    token = create_access_token(user.id)
    set_session_cookie(response, token)

    return user


@router.get("/me", response_model=AuthUserResponse)
def get_me(
    current_user: User = Depends(get_current_user),
):
    return current_user


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    # Remove expired revocation records on every logout.
    now = datetime.now(timezone.utc)

    db.query(RevokedToken).filter(
        RevokedToken.expires_at < now
    ).delete(synchronize_session=False)

    # Read the current JWT from the session cookie.
    token = request.cookies.get(COOKIE_NAME)

    if token:
        payload = decode_access_token(token)

        if payload is not None:
            token_id = payload.get("jti")
            expires_at = payload.get("exp")

            if (
                isinstance(token_id, str)
                and token_id
                and isinstance(expires_at, (int, float))
            ):
                # Avoid inserting the same revoked token twice.
                existing_token = (
                    db.query(RevokedToken)
                    .filter(RevokedToken.jti == token_id)
                    .first()
                )

                if existing_token is None:
                    revoked_token = RevokedToken(
                        jti=token_id,
                        expires_at=datetime.fromtimestamp(
                            expires_at,
                            tz=timezone.utc,
                        ),
                    )

                    db.add(revoked_token)

    # Commit cleanup and any new revocation together.
    commit_with_rollback(db)

    # Clear the browser's session cookie.
    response.delete_cookie(
        key=COOKIE_NAME,
        path="/",
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
    )

    return {"message": "Logged out successfully."}
