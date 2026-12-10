"""API and agent tests for authentication and multi-tenant isolation."""

from __future__ import annotations

import io
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import Engine, create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.agent.tools import AgentRunAccumulator, build_agent_tools
from app.auth.security import AUTH_COOKIE_NAME, create_session_token
from app.core.config import Settings
from app.core.middleware import reset_limiter
from app.db.base import Base
from app.db.models.user import User
from app.db.session import get_db
from app.main import create_app


def _create_sqlite_engine() -> tuple[Engine, sessionmaker[Session]]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        future=True,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    return engine, sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def _make_settings(tmp_path: Path, *, auth_rate_limit_capacity: int = 20) -> Settings:
    return Settings(
        _env_file=None,
        app_name="DataLint Auth Tests",
        environment="test",
        debug=False,
        log_format="console",
        database_url="postgresql+psycopg://test:test@localhost:5432/datalint_test",
        storage_path=tmp_path / "storage",
        auth_secret_key="test-secret-key-with-plenty-of-entropy-123456",
        auth_rate_limit_capacity=auth_rate_limit_capacity,
    )


@pytest.fixture
def auth_app(tmp_path: Path) -> Iterator[tuple[FastAPI, sessionmaker[Session]]]:
    reset_limiter()
    engine, factory = _create_sqlite_engine()
    application = create_app(_make_settings(tmp_path))

    def _db() -> Iterator[Session]:
        session = factory()
        try:
            yield session
        finally:
            session.close()

    application.dependency_overrides[get_db] = _db
    try:
        yield application, factory
    finally:
        application.dependency_overrides.clear()
        engine.dispose()
        reset_limiter()


def test_production_requires_strong_auth_secret(tmp_path: Path) -> None:
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            database_url="postgresql+psycopg://test:test@localhost:5432/datalint_prod",
            storage_path=tmp_path / "storage",
        )

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            database_url="postgresql+psycopg://test:test@localhost:5432/datalint_prod",
            storage_path=tmp_path / "storage",
            auth_secret_key="short-secret",
        )

    prod = Settings(
        _env_file=None,
        environment="production",
        database_url="postgresql+psycopg://test:test@localhost:5432/datalint_prod",
        storage_path=tmp_path / "storage",
        auth_secret_key="a-very-long-production-secret-value-at-least-32",
    )
    assert prod.resolved_cookie_secure is True


def test_unauthenticated_requests_rejected_and_public_routes_open(
    auth_app: tuple[FastAPI, sessionmaker[Session]],
) -> None:
    application, _ = auth_app
    with TestClient(application) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/limits").status_code == 200

        assert client.get("/auth/me").status_code == 401
        assert client.get("/datasets").status_code == 401
        assert client.get("/agent/threads").status_code == 401

        upload_resp = client.post(
            "/datasets",
            data={"name": "unauth"},
            files={"file": ("data.csv", io.BytesIO(b"id\n1\n"), "text/csv")},
        )
        assert upload_resp.status_code == 401
        assert upload_resp.json()["error"]["code"] == "authentication_required"


def test_register_login_logout_me_and_validation(
    auth_app: tuple[FastAPI, sessionmaker[Session]],
) -> None:
    application, factory = auth_app
    with TestClient(application) as client:
        reg = client.post(
            "/auth/register",
            json={
                "email": "Alice@Example.com ",
                "name": " Alice ",
                "password": "correct-horse-battery",
            },
        )
        assert reg.status_code == 201
        body = reg.json()
        assert body["email"] == "alice@example.com"
        assert body["name"] == "Alice"
        assert "password" not in body
        assert "password_hash" not in body
        assert AUTH_COOKIE_NAME in client.cookies

        me = client.get("/auth/me")
        assert me.status_code == 200
        assert me.json()["id"] == body["id"]

        dup = client.post(
            "/auth/register",
            json={
                "email": "alice@example.com",
                "name": "Another",
                "password": "correct-horse-battery",
            },
        )
        assert dup.status_code == 409
        assert dup.json()["error"]["code"] == "email_already_registered"

        out = client.post("/auth/logout")
        assert out.status_code == 200
        assert out.json() == {"ok": True}
        assert client.get("/auth/me").status_code == 401

        bad_pw = client.post(
            "/auth/login",
            json={"email": "alice@example.com", "password": "wrong-password"},
        )
        assert bad_pw.status_code == 401
        assert bad_pw.json()["error"]["code"] == "invalid_credentials"

        missing_user = client.post(
            "/auth/login",
            json={"email": "nobody@example.com", "password": "wrong-password"},
        )
        assert missing_user.status_code == 401

        good = client.post(
            "/auth/login",
            json={"email": "ALICE@example.com", "password": "correct-horse-battery"},
        )
        assert good.status_code == 200
        assert client.get("/auth/me").status_code == 200

    with factory() as session:
        user = session.scalar(select(User).where(User.email == "alice@example.com"))
        assert user is not None
        assert user.password_hash.startswith("scrypt$")
        assert "correct-horse-battery" not in user.password_hash

        # Expired or tampered token should return 401.
        expired = create_session_token(
            user_id=user.id,
            token_version=user.token_version,
            secret_key="test-secret-key-with-plenty-of-entropy-123456",
            ttl_seconds=-10,
        )
    with TestClient(application) as fresh:
        fresh.cookies.set(AUTH_COOKIE_NAME, "tampered.token")
        assert fresh.get("/auth/me").status_code == 401
        fresh.cookies.set(AUTH_COOKIE_NAME, expired)
        assert fresh.get("/auth/me").status_code == 401


def test_auth_endpoints_are_rate_limited(tmp_path: Path) -> None:
    reset_limiter()
    engine, factory = _create_sqlite_engine()
    application = create_app(_make_settings(tmp_path, auth_rate_limit_capacity=3))

    def _db() -> Iterator[Session]:
        session = factory()
        try:
            yield session
        finally:
            session.close()

    application.dependency_overrides[get_db] = _db
    try:
        with TestClient(application) as client:
            for _ in range(3):
                resp = client.post(
                    "/auth/login",
                    json={"email": "alice@example.com", "password": "bad-password"},
                )
                assert resp.status_code == 401
            blocked = client.post(
                "/auth/login",
                json={"email": "alice@example.com", "password": "bad-password"},
            )
            assert blocked.status_code == 429
            assert blocked.json()["error"]["code"] == "rate_limit_exceeded"
            assert int(blocked.headers["Retry-After"]) >= 1
    finally:
        application.dependency_overrides.clear()
        engine.dispose()
        reset_limiter()


def test_cross_tenant_isolation_across_api_and_agent_tools(
    auth_app: tuple[FastAPI, sessionmaker[Session]],
) -> None:
    application, factory = auth_app
    with TestClient(application) as alice, TestClient(application) as bob:
        assert (
            alice.post(
                "/auth/register",
                json={"email": "alice@example.com", "name": "Alice", "password": "password-123"},
            ).status_code
            == 201
        )
        bob_reg = bob.post(
            "/auth/register",
            json={"email": "bob@example.com", "name": "Bob", "password": "password-456"},
        )
        assert bob_reg.status_code == 201
        bob_id = bob_reg.json()["id"]

        upload = alice.post(
            "/datasets",
            data={"name": "alice_secret_sales"},
            files={
                "file": (
                    "sales.csv",
                    io.BytesIO(b"id,secret_note\n1,alice-only\n2,vip\n"),
                    "text/csv",
                )
            },
        )
        assert upload.status_code == 201
        ds_id = upload.json()["id"]
        ver_id = upload.json()["current_version"]["id"]

        job_resp = alice.post(f"/datasets/{ds_id}/jobs", json={"kind": "profile"})
        assert job_resp.status_code == 201
        job_id = job_resp.json()["job_id"]

        thread_resp = alice.post("/agent/threads", json={"dataset_id": ds_id})
        assert thread_resp.status_code == 201
        thread_id = thread_resp.json()["thread_id"]

        # Bob cannot list Alice's datasets or threads.
        bob_list = bob.get("/datasets")
        assert bob_list.status_code == 200
        assert bob_list.json()["items"] == []
        assert bob.get("/agent/threads").json() == []

        # Foreign UUIDs return 404 across datasets, versions, files, analyses, jobs, and threads.
        for path in [
            f"/datasets/{ds_id}",
            f"/datasets/{ds_id}/versions",
            f"/datasets/{ds_id}/versions/{ver_id}/rows",
            f"/datasets/{ds_id}/versions/{ver_id}/download",
            f"/datasets/{ds_id}/profiles/latest",
            f"/datasets/{ds_id}/scores/latest",
            f"/datasets/{ds_id}/jobs",
            f"/datasets/jobs/{job_id}",
            f"/agent/threads/{thread_id}",
        ]:
            assert bob.get(path).status_code == 404, f"Expected 404 for Bob on {path}"

        assert bob.post(f"/datasets/{ds_id}/jobs", json={"kind": "profile"}).status_code == 404
        assert bob.delete(f"/datasets/{ds_id}").status_code == 404
        assert bob.post("/agent/threads", json={"dataset_id": ds_id}).status_code == 404
        assert (
            bob.post(f"/agent/threads/{thread_id}/messages", json={"content": "hi"}).status_code
            == 404
        )

        # Agent tools created for Bob must never see or inspect Alice's dataset.
        with factory() as session:
            settings = application.state.settings
            acc = AgentRunAccumulator()
            bob_tools = {
                t.name: t
                for t in build_agent_tools(
                    session=session,
                    settings=settings,
                    owner_id=__import__("uuid").UUID(bob_id),
                    default_dataset_id=None,
                    default_version_id=None,
                    focus_recommendation_id=None,
                    acc=acc,
                )
            }
            assert "alice_secret_sales" not in bob_tools["list_datasets"].invoke({})
            ctx_out = bob_tools["inspect_dataset_context"].invoke({"dataset_id": ds_id})
            assert "Dataset not found" in ctx_out
            assert "alice_secret_sales" not in ctx_out
            with pytest.raises(ValueError, match="Dataset not found"):
                bob_tools["sample_dataset_rows"].invoke({"dataset_id": ds_id})


def test_agent_thread_creation_rate_limit(
    auth_app: tuple[FastAPI, sessionmaker[Session]],
) -> None:
    application, _ = auth_app
    with TestClient(application) as client:
        reg = client.post(
            "/auth/register",
            json={"email": "chatcap@example.com", "name": "Chat Cap", "password": "password-123"},
        )
        assert reg.status_code == 201

        upload = client.post(
            "/datasets",
            data={"name": "sample"},
            files={"file": ("sample.csv", io.BytesIO(b"id\n1\n"), "text/csv")},
        )
        assert upload.status_code == 201
        ds_id = upload.json()["id"]

        for _ in range(application.state.settings.agent_thread_rate_limit_capacity):
            resp = client.post("/agent/threads", json={"dataset_id": ds_id})
            assert resp.status_code == 201

        blocked = client.post("/agent/threads", json={"dataset_id": ds_id})
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "rate_limit_exceeded"
        assert int(blocked.headers["Retry-After"]) >= 1
