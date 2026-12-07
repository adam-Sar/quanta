"""User registration, login, and token verification orchestration."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.exceptions import (
    AuthenticationRequiredError,
    EmailAlreadyRegisteredError,
    InvalidCredentialsError,
)
from app.auth.security import (
    create_session_token,
    hash_password,
    verify_dummy_password,
    verify_password,
    verify_session_token,
)
from app.core.config import Settings
from app.db.models.user import User


def normalize_email(email: str) -> str:
    return email.strip().lower()


class AuthService:
    """Manage user accounts and signed cookie sessions."""

    def __init__(self, *, session: Session, settings: Settings) -> None:
        self.session = session
        self.settings = settings

    def register(self, *, email: str, name: str, password: str) -> tuple[User, str]:
        normalized = normalize_email(email)
        existing = self.session.scalar(select(User.id).where(User.email == normalized).limit(1))
        if existing is not None:
            raise EmailAlreadyRegisteredError()

        user = User(
            email=normalized,
            name=name.strip(),
            password_hash=hash_password(password),
        )
        self.session.add(user)
        try:
            self.session.commit()
        except IntegrityError as exc:
            self.session.rollback()
            raise EmailAlreadyRegisteredError() from exc
        self.session.refresh(user)
        return user, self._issue_token(user)

    def login(self, *, email: str, password: str) -> tuple[User, str]:
        normalized = normalize_email(email)
        user = self.session.scalar(select(User).where(User.email == normalized).limit(1))
        if user is None:
            verify_dummy_password(password)
            raise InvalidCredentialsError()
        if not verify_password(password, user.password_hash) or not user.is_active:
            raise InvalidCredentialsError()
        return user, self._issue_token(user)

    def authenticate_token(self, token: str | None) -> User:
        if not token:
            raise AuthenticationRequiredError()
        parsed = verify_session_token(
            token,
            secret_key=self.settings.auth_secret_key.get_secret_value(),
        )
        if parsed is None:
            raise AuthenticationRequiredError("Session expired or invalid.")
        user_id, token_version = parsed
        user = self.session.get(User, user_id)
        if user is None or not user.is_active or user.token_version != token_version:
            raise AuthenticationRequiredError("Session expired or invalid.")
        return user

    def _issue_token(self, user: User) -> str:
        return create_session_token(
            user_id=user.id,
            token_version=user.token_version,
            secret_key=self.settings.auth_secret_key.get_secret_value(),
            ttl_seconds=self.settings.auth_session_ttl_seconds,
        )
