
from datetime import datetime, timedelta, timezone

from database import get_db
from models import RevokedToken


def test_register_user(unauthenticated_client):
    response = unauthenticated_client.post(
        "/api/auth/register",
        json={
            "full_name": "New User",
            "email": "newuser@example.com",
            "password": "NewPassword123!",
        },
    )

    assert response.status_code == 201

    data = response.json()

    assert data["id"] > 0
    assert data["full_name"] == "New User"
    assert data["email"] == "newuser@example.com"
    assert "hashed_password" not in data

    me_response = unauthenticated_client.get("/api/auth/me")
    assert me_response.status_code == 200
    assert me_response.json()["email"] == "newuser@example.com"


def test_register_duplicate_email(client):
    response = client.post(
        "/api/auth/register",
        json={
            "full_name": "Another User",
            "email": "testuser@example.com",
            "password": "AnotherPassword123!",
        },
    )

    assert response.status_code == 409


def test_login_success(unauthenticated_client):
    unauthenticated_client.post(
        "/api/auth/register",
        json={
            "full_name": "Login User",
            "email": "loginuser@example.com",
            "password": "LoginPassword123!",
        },
    )

    unauthenticated_client.post("/api/auth/logout")

    response = unauthenticated_client.post(
        "/api/auth/login",
        json={
            "email": "loginuser@example.com",
            "password": "LoginPassword123!",
        },
    )

    assert response.status_code == 200
    assert response.json()["email"] == "loginuser@example.com"

    me_response = unauthenticated_client.get("/api/auth/me")
    assert me_response.status_code == 200


def test_login_wrong_password(unauthenticated_client):
    unauthenticated_client.post(
        "/api/auth/register",
        json={
            "full_name": "Login User",
            "email": "loginuser@example.com",
            "password": "LoginPassword123!",
        },
    )

    unauthenticated_client.post("/api/auth/logout")

    response = unauthenticated_client.post(
        "/api/auth/login",
        json={
            "email": "loginuser@example.com",
            "password": "WrongPassword123!",
        },
    )

    assert response.status_code == 401


def test_login_unknown_email(unauthenticated_client):
    response = unauthenticated_client.post(
        "/api/auth/login",
        json={
            "email": "unknown@example.com",
            "password": "SomePassword123!",
        },
    )

    assert response.status_code == 401


def test_logout(client):
    response = client.post("/api/auth/logout")

    assert response.status_code == 200
    assert response.json()["message"] == "Logged out successfully."

    me_response = client.get("/api/auth/me")
    assert me_response.status_code == 401


def test_revoked_token_cannot_be_reused(unauthenticated_client):
    # Register a user and obtain an authenticated JWT.
    register_response = unauthenticated_client.post(
        "/api/auth/register",
        json={
            "full_name": "Revocation Test User",
            "email": "revocation@example.com",
            "password": "RevocationPassword123!",
        },
    )

    assert register_response.status_code == 201

    # Preserve a copy of the original token.
    original_token = unauthenticated_client.cookies.get("session_token")

    assert original_token is not None

    # Confirm that the token works before logout.
    before_logout = unauthenticated_client.get("/api/auth/me")
    assert before_logout.status_code == 200

    # Log out and revoke the original token.
    logout_response = unauthenticated_client.post("/api/auth/logout")

    assert logout_response.status_code == 200

    # Simulate someone reusing a stolen copy of the original token.
    unauthenticated_client.cookies.set(
        "session_token",
        original_token,
    )

    after_logout = unauthenticated_client.get("/api/auth/me")

    assert after_logout.status_code == 401


def test_logout_removes_expired_revocation_records(unauthenticated_client):
    from main import app

    # Get a database session using the test database override.
    db_generator = app.dependency_overrides[get_db]()
    db = next(db_generator)

    try:
        expired_record = RevokedToken(
            jti="expired-test-token",
            expires_at=datetime.now(timezone.utc) - timedelta(days=1),
        )

        db.add(expired_record)
        db.commit()

        # Confirm the expired record exists.
        existing_record = (
            db.query(RevokedToken)
            .filter(RevokedToken.jti == "expired-test-token")
            .first()
        )

        assert existing_record is not None

    finally:
        db_generator.close()

    # Logout should clean expired records even without a session cookie.
    response = unauthenticated_client.post("/api/auth/logout")

    assert response.status_code == 200

    # Check the database again.
    db_generator = app.dependency_overrides[get_db]()
    db = next(db_generator)

    try:
        remaining_record = (
            db.query(RevokedToken)
            .filter(RevokedToken.jti == "expired-test-token")
            .first()
        )

        assert remaining_record is None

    finally:
        db_generator.close()


def test_unauthenticated_access_is_rejected(unauthenticated_client):
    profiles_response = unauthenticated_client.get("/api/profiles/")
    recommendations_response = unauthenticated_client.get(
        "/api/recommendations/"
    )

    assert profiles_response.status_code == 401
    assert recommendations_response.status_code == 401


def test_users_cannot_access_each_others_profiles(client, second_client):
    create_response = client.post(
        "/api/profiles/",
        json={
            "linkedin_profile": "First user's Python and SQL profile",
        },
    )

    assert create_response.status_code == 200
    profile_id = create_response.json()["id"]

    second_user_profiles = second_client.get("/api/profiles/")

    assert second_user_profiles.status_code == 200
    assert second_user_profiles.json() == []

    second_user_profile = second_client.get(
        f"/api/profiles/{profile_id}"
    )

    assert second_user_profile.status_code == 404

    update_response = second_client.put(
        f"/api/profiles/{profile_id}",
        json={
            "linkedin_profile": "Trying to update another user's profile",
        },
    )

    assert update_response.status_code == 404

    delete_response = second_client.delete(
        f"/api/profiles/{profile_id}"
    )

    assert delete_response.status_code == 404

    original_response = client.get(
        f"/api/profiles/{profile_id}"
    )

    assert original_response.status_code == 200
    assert (
        original_response.json()["linkedin_profile"]
        == "First user's Python and SQL profile"
    )


def test_recommendations_use_only_logged_in_users_profile(
    client,
    second_client,
):
    first_profile = client.post(
        "/api/profiles/",
        json={
            "linkedin_profile": "Python, SQL and Data Science",
            "career_goals": "Become a Data Analyst",
            "preferred_roles": "Data Analyst",
        },
    )

    assert first_profile.status_code == 200

    first_profile_id = first_profile.json()["id"]

    second_response = second_client.get("/api/recommendations/")
    assert second_response.status_code == 404

    second_profile = second_client.post(
        "/api/profiles/",
        json={
            "linkedin_profile": "Java and Backend Development",
            "career_goals": "Become a Backend Developer",
            "preferred_roles": "Backend Developer",
        },
    )

    assert second_profile.status_code == 200

    second_profile_id = second_profile.json()["id"]

    first_recommendations = client.get("/api/recommendations/")
    second_recommendations = second_client.get("/api/recommendations/")

    assert first_recommendations.status_code == 200
    assert second_recommendations.status_code == 200

    assert first_recommendations.json()["profile_id"] == first_profile_id
    assert second_recommendations.json()["profile_id"] == second_profile_id

    assert first_profile_id != second_profile_id


def test_rejects_untrusted_origin(unauthenticated_client):
    response = unauthenticated_client.post(
        "/api/auth/register",
        headers={"Origin": "https://evil.example"},
        json={
            "full_name": "Untrusted User",
            "email": "untrusted@example.com",
            "password": "UntrustedPassword123!",
        },
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "Request origin is not allowed."


def test_allows_trusted_frontend_origin(unauthenticated_client):
    response = unauthenticated_client.post(
        "/api/auth/register",
        headers={"Origin": "http://localhost:5173"},
        json={
            "full_name": "Frontend User",
            "email": "frontend@example.com",
            "password": "FrontendPassword123!",
        },
    )

    assert response.status_code == 201


def test_allows_request_without_origin_header(unauthenticated_client):
    response = unauthenticated_client.post(
        "/api/auth/register",
        json={
            "full_name": "API User",
            "email": "apiuser@example.com",
            "password": "ApiUserPassword123!",
        },
    )

    assert response.status_code == 201


def test_registration_rate_limit(unauthenticated_client):
    for number in range(1, 6):
        response = unauthenticated_client.post(
            "/api/auth/register",
            json={
                "full_name": f"Rate Limit User {number}",
                "email": f"ratelimit{number}@example.com",
                "password": "RateLimitPassword123!",
            },
        )

        assert response.status_code == 201, response.text

    response = unauthenticated_client.post(
        "/api/auth/register",
        json={
            "full_name": "Sixth User",
            "email": "ratelimit6@example.com",
            "password": "RateLimitPassword123!",
        },
    )

    assert response.status_code == 429
    assert "Rate limit exceeded" in response.json()["error"]


def test_login_rate_limit(unauthenticated_client):
    register_response = unauthenticated_client.post(
        "/api/auth/register",
        json={
            "full_name": "Login Rate Limit User",
            "email": "loginratelimit@example.com",
            "password": "RateLimitPassword123!",
        },
    )

    assert register_response.status_code == 201

    unauthenticated_client.post("/api/auth/logout")

    for _ in range(5):
        response = unauthenticated_client.post(
            "/api/auth/login",
            json={
                "email": "loginratelimit@example.com",
                "password": "RateLimitPassword123!",
            },
        )

        assert response.status_code == 200, response.text

    response = unauthenticated_client.post(
        "/api/auth/login",
        json={
            "email": "loginratelimit@example.com",
            "password": "RateLimitPassword123!",
        },
    )

    assert response.status_code == 429
    assert "Rate limit exceeded" in response.json()["error"]
