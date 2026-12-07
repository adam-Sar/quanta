"""API tests for the deterministic recommendations endpoints."""

from __future__ import annotations

import io
from collections.abc import Iterator
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies import (
    get_current_user,
    get_dataset_service,
    get_detection_service,
    get_profiling_service,
    get_recommendation_apply_service,
    get_recommendation_service,
    get_validation_service,
)
from app.db.base import Base
from app.db.models.user import User
from app.db.repositories.ai_interpretations import AIInterpretationRepository
from app.db.repositories.datasets import DatasetRepository
from app.db.repositories.findings import FindingRepository
from app.db.repositories.profiles import ProfileRepository
from app.db.repositories.quality_scores import QualityScoreRepository
from app.db.repositories.recommendations import RecommendationRepository
from app.db.repositories.validations import ValidationRepository
from app.db.session import get_db
from app.detection.service import DetectionService
from app.ingestion.readers import (
    CsvMetadataReader,
    MetadataReaderRegistry,
    ParquetMetadataReader,
)
from app.ingestion.types import DatasetFormat
from app.ingestion.validators import DatasetFileValidator
from app.profiling.metrics import DatasetProfiler
from app.profiling.service import ProfilingService
from app.recommendations.apply import RecommendationApplyService
from app.recommendations.service import RecommendationService
from app.services.dataset_service import DatasetService
from app.storage.files import LocalFileStorage
from app.validation.service import ValidationService


def _create_sqlite_engine() -> tuple[Engine, sessionmaker[Session]]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        future=True,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    return engine, sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


@pytest.fixture
def recommendations_environment(application: FastAPI) -> Iterator[None]:
    """Wire SQLite-backed dependencies for the recommendations endpoints."""

    _, factory = _create_sqlite_engine()
    with factory() as seed_session:
        owner = User(email="owner@example.com", name="Owner", password_hash="scrypt$00$00")
        seed_session.add(owner)
        seed_session.commit()
        seed_session.refresh(owner)
    settings = application.state.settings
    storage = LocalFileStorage(settings.storage_path)

    def _db() -> Iterator[Session]:
        session = factory()
        try:
            yield session
        finally:
            session.close()

    def _dataset_service() -> DatasetService:
        session = factory()
        readers = MetadataReaderRegistry(
            {
                DatasetFormat.CSV: CsvMetadataReader(10_000),
                DatasetFormat.PARQUET: ParquetMetadataReader(),
            }
        )
        return DatasetService(
            session=session,
            repository=DatasetRepository(session),
            storage=storage,
            validator=DatasetFileValidator(),
            readers=readers,
            settings=settings,
        )

    def _recommendation_service() -> RecommendationService:
        session = factory()
        return RecommendationService(
            session=session,
            repository=RecommendationRepository(session),
            finding_repository=FindingRepository(session),
            score_repository=QualityScoreRepository(session),
            interpretation_repository=AIInterpretationRepository(session),
            settings=settings,
        )

    def _profiling_service() -> ProfilingService:
        session = factory()
        profiler = DatasetProfiler(
            sample_size=settings.profile_default_sample_rows,
            csv_infer_length=settings.csv_infer_schema_length,
            top_values_limit=settings.profile_top_values_limit,
        )
        return ProfilingService(
            session=session,
            repository=ProfileRepository(session),
            storage=storage,
            profiler=profiler,
            settings=settings,
        )

    def _detection_service() -> DetectionService:
        session = factory()
        return DetectionService(
            session=session,
            repository=FindingRepository(session),
            profile_repository=ProfileRepository(session),
            settings=settings,
        )

    def _validation_service() -> ValidationService:
        session = factory()
        return ValidationService(
            session=session,
            repository=ValidationRepository(session),
            recommendation_repository=RecommendationRepository(session),
            recommendation_service=_recommendation_service(),
            storage=storage,
            settings=settings,
        )

    def _apply_service() -> RecommendationApplyService:
        session = factory()
        readers = MetadataReaderRegistry(
            {
                DatasetFormat.CSV: CsvMetadataReader(10_000),
                DatasetFormat.PARQUET: ParquetMetadataReader(),
            }
        )
        return RecommendationApplyService(
            session=session,
            recommendation_repository=RecommendationRepository(session),
            storage=storage,
            readers=readers,
            settings=settings,
        )

    application.dependency_overrides[get_db] = _db
    application.dependency_overrides[get_dataset_service] = _dataset_service
    application.dependency_overrides[get_profiling_service] = _profiling_service
    application.dependency_overrides[get_detection_service] = _detection_service
    application.dependency_overrides[get_recommendation_service] = _recommendation_service
    application.dependency_overrides[get_validation_service] = _validation_service
    application.dependency_overrides[get_recommendation_apply_service] = _apply_service
    application.dependency_overrides[get_current_user] = lambda: owner
    yield
    application.dependency_overrides.clear()


def _create_dataset(
    client: TestClient,
    name: str = "people",
    csv: str = "id,name\n1,alice\n2,bob\n",
) -> str:
    response = client.post(
        "/datasets",
        data={"name": name},
        files={
            "file": (
                "people.csv",
                io.BytesIO(csv.encode()),
                "text/csv",
            )
        },
    )
    assert response.status_code == 201, response.text
    return cast(str, response.json()["id"])


def test_post_recommendations_unknown_dataset_returns_404(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    response = client.post("/datasets/00000000-0000-0000-0000-000000000000/recommendations")
    assert response.status_code == 404


def test_post_recommendations_returns_409_without_findings(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    dataset_id = _create_dataset(client)
    response = client.post(f"/datasets/{dataset_id}/recommendations")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "recommendations_not_available"


def test_list_recommendations_unknown_dataset_returns_404(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    response = client.get("/datasets/00000000-0000-0000-0000-000000000000/recommendations")
    assert response.status_code == 404


def test_list_recommendations_empty_for_new_dataset(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    dataset_id = _create_dataset(client)
    response = client.get(f"/datasets/{dataset_id}/recommendations")
    assert response.status_code == 200
    body = response.json()
    assert body["items"] == []
    assert body["pagination"]["total_items"] == 0


def test_get_recommendation_unknown_id_returns_404(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    dataset_id = _create_dataset(client)
    response = client.get(
        f"/datasets/{dataset_id}/recommendations/00000000-0000-0000-0000-000000000000"
    )
    assert response.status_code == 404


def test_openapi_documents_recommendation_endpoints(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    document = client.get("/openapi.json").json()
    paths = document["paths"]
    assert "/datasets/{dataset_id}/recommendations" in paths
    assert "post" in paths["/datasets/{dataset_id}/recommendations"]
    assert (
        paths["/datasets/{dataset_id}/recommendations"]["post"]["operationId"]
        == "create_dataset_recommendations"
    )
    assert (
        paths["/datasets/{dataset_id}/recommendations/{recommendation_id}"]["get"][
            "operationId"
        ]
        == "get_dataset_recommendation"
    )
    assert (
        paths["/datasets/{dataset_id}/recommendations"]["get"]["operationId"]
        == "list_dataset_recommendations"
    )
    assert (
        paths["/datasets/{dataset_id}/recommendations/{recommendation_id}/apply"][
            "post"
        ]["operationId"]
        == "apply_dataset_recommendation"
    )


def test_apply_recommendation_requires_validation_and_creates_new_version(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    csv_data = (
        "id,sparse\n"
        "1,\n"
        "2,\n"
        "3,\n"
        "4,\n"
        "5,\n"
        "6,ok\n"
    )
    dataset_id = _create_dataset(client, name="people_sparse", csv=csv_data)
    assert client.post(f"/datasets/{dataset_id}/profile").status_code == 201
    assert client.post(f"/datasets/{dataset_id}/detections").status_code == 201
    rec_resp = client.post(f"/datasets/{dataset_id}/recommendations")
    assert rec_resp.status_code == 201
    drop_rec = next(
        item
        for item in rec_resp.json()
        if item["operation"]["kind"] == "drop_column"
    )
    rec_id = drop_rec["recommendation_id"]

    # Unvalidated apply must be rejected with 409.
    unvalidated = client.post(f"/datasets/{dataset_id}/recommendations/{rec_id}/apply")
    assert unvalidated.status_code == 409
    assert unvalidated.json()["error"]["code"] == "recommendation_not_validated"

    # Validate first, then apply to materialize v2.
    val_resp = client.post(f"/datasets/{dataset_id}/recommendations/{rec_id}/validate")
    assert val_resp.status_code == 201
    assert val_resp.json()["status"] == "valid"

    apply_resp = client.post(f"/datasets/{dataset_id}/recommendations/{rec_id}/apply")
    assert apply_resp.status_code == 201, apply_resp.text
    body = apply_resp.json()
    assert body["recommendation_id"] == rec_id
    assert body["operation_kind"] == "drop_column"
    assert body["version"]["version_number"] == 2
    assert body["version"]["column_count"] == 1
    assert [c["name"] for c in body["version"]["columns"]] == ["id"]

    # Subsequent version comparison works organically between v1 and v2.
    versions = client.get(f"/datasets/{dataset_id}/versions").json()["items"]
    assert [v["version_number"] for v in versions] == [2, 1]


def test_apply_keeps_remaining_recommendations_and_removes_applied(
    application: FastAPI,
    client: TestClient,
    recommendations_environment: None,
) -> None:
    csv_data = (
        "id,sparse,dup_col\n"
        "1,,a\n"
        "1,,a\n"
        "2,,b\n"
        "3,,c\n"
        "4,,d\n"
        "5,,e\n"
        "6,ok,f\n"
    )
    dataset_id = _create_dataset(client, name="multi_fix", csv=csv_data)
    assert client.post(f"/datasets/{dataset_id}/profile").status_code == 201
    assert client.post(f"/datasets/{dataset_id}/detections").status_code == 201
    recs = client.post(f"/datasets/{dataset_id}/recommendations").json()
    assert len(recs) >= 2

    dup_rec = next(r for r in recs if r["operation"]["kind"] == "drop_duplicates")
    assert (
        client.post(
            f"/datasets/{dataset_id}/recommendations/{dup_rec['recommendation_id']}/validate"
        ).status_code
        == 201
    )
    apply_body = client.post(
        f"/datasets/{dataset_id}/recommendations/{dup_rec['recommendation_id']}/apply"
    ).json()
    v2_id = apply_body["version"]["id"]

    v2_recs = client.get(f"/datasets/{dataset_id}/recommendations?version_id={v2_id}").json()[
        "items"
    ]
    assert len(v2_recs) == len(recs) - 1
    assert all(r["operation"]["kind"] != "drop_duplicates" for r in v2_recs)
    # New version is already profiled, so remaining recommendations can be validated cleanly.
    assert (
        client.post(
            f"/datasets/{dataset_id}/recommendations/{v2_recs[0]['recommendation_id']}/validate"
        ).status_code
        == 201
    )