"""Public service-layer resource failures."""

from http import HTTPStatus
from uuid import UUID

from app.core.exceptions import ApplicationError


class DatasetNotFoundError(ApplicationError):
    def __init__(self, dataset_id: UUID) -> None:
        super().__init__(
            code="dataset_not_found",
            message="The requested dataset does not exist.",
            status_code=HTTPStatus.NOT_FOUND,
            details={"dataset_id": str(dataset_id)},
        )


class DatasetVersionNotFoundError(ApplicationError):
    def __init__(self, dataset_id: UUID, version_id: UUID) -> None:
        super().__init__(
            code="dataset_version_not_found",
            message="The requested dataset version does not exist.",
            status_code=HTTPStatus.NOT_FOUND,
            details={"dataset_id": str(dataset_id), "version_id": str(version_id)},
        )


class DatasetLimitExceededError(ApplicationError):
    def __init__(self, limit: int) -> None:
        super().__init__(
            code="dataset_limit_exceeded",
            message=(
                f"You can store up to {limit} datasets. "
                "Delete an old dataset before uploading another."
            ),
            status_code=HTTPStatus.CONFLICT,
            details={"max_datasets_per_user": limit},
        )
