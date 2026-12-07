"""Authentication and account registration errors."""

from __future__ import annotations

from http import HTTPStatus

from app.core.exceptions import ApplicationError


class AuthenticationRequiredError(ApplicationError):
    def __init__(self, reason: str = "Sign in to continue.") -> None:
        super().__init__(
            code="authentication_required",
            message=reason,
            status_code=HTTPStatus.UNAUTHORIZED,
        )


class InvalidCredentialsError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="invalid_credentials",
            message="Invalid email or password.",
            status_code=HTTPStatus.UNAUTHORIZED,
        )


class EmailAlreadyRegisteredError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="email_already_registered",
            message="An account with that email already exists.",
            status_code=HTTPStatus.CONFLICT,
        )


__all__ = [
    "AuthenticationRequiredError",
    "EmailAlreadyRegisteredError",
    "InvalidCredentialsError",
]
