"""Unit tests for DetectionService finding reconciliation on re-runs."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import Settings
from app.db.base import Base
from app.db.models.dataset import Dataset, DatasetVersion
from app.db.models.finding import Finding
from app.db.models.profile import ColumnProfile, DatasetProfile
from app.db.models.user import User
from app.db.repositories.findings import FindingRepository
from app.db.repositories.profiles import ProfileRepository
from app.detection.service import DetectionService
from app.profiling.types import ColumnSamplingFlag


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
def session(tmp_path: Path) -> Iterator[Session]:
    engine, factory = _create_sqlite_engine()
    sess = factory()
    try:
        yield sess
    finally:
        sess.close()
        engine.dispose()


def _seed_profile(session: Session, *, null_rate: float = 0.65) -> tuple[Dataset, DatasetProfile]:
    owner = User(email="owner@example.com", name="Owner", password_hash="scrypt$00$00")
    session.add(owner)
    session.flush()
    dataset = Dataset(name="customers", owner_id=owner.id)
    session.add(dataset)
    session.flush()
    version = DatasetVersion(
        dataset_id=dataset.id,
        version_number=1,
        format="csv",
        original_filename="customers.csv",
        media_type="text/csv",
        storage_key="datasets/customers.csv",
        content_sha256="0" * 64,
        size_bytes=512,
        row_count=200,
        column_count=2,
    )
    session.add(version)
    session.flush()
    profile = DatasetProfile(
        dataset_id=dataset.id,
        dataset_version_id=version.id,
        sample_size=200,
        sampled=ColumnSamplingFlag.FULL,
        duration_ms=5,
    )
    session.add(profile)
    session.flush()
    session.add_all(
        [
            ColumnProfile(
                dataset_profile_id=profile.id,
                name="email",
                ordinal_position=1,
                metrics={
                    "physical_type": "String",
                    "sample_size": 200,
                    "non_null_count": int(200 * (1 - null_rate)),
                    "null_count": int(200 * null_rate),
                    "null_rate": null_rate,
                    "distinct_count": 20,
                    "distinct_rate": 0.2,
                    "top_values": [],
                    "numeric": {
                        "min": None,
                        "max": None,
                        "mean": None,
                        "median": None,
                        "std": None,
                        "sum": None,
                    },
                    "temporal": {"min": None, "max": None},
                    "string_length": {"min": 5, "max": 20, "mean": 12.0},
                },
            ),
            ColumnProfile(
                dataset_profile_id=profile.id,
                name="id",
                ordinal_position=2,
                metrics={
                    "physical_type": "Int64",
                    "sample_size": 200,
                    "non_null_count": 200,
                    "null_count": 0,
                    "null_rate": 0.0,
                    "distinct_count": 200,
                    "distinct_rate": 1.0,
                    "top_values": [],
                    "numeric": {
                        "min": 1,
                        "max": 200,
                        "mean": 100.5,
                        "median": 100.5,
                        "std": 57.7,
                        "sum": 20100,
                    },
                    "temporal": {"min": None, "max": None},
                    "string_length": {"min": None, "max": None, "mean": None},
                },
            ),
        ]
    )
    session.commit()
    return dataset, profile


def _make_service(session: Session, tmp_path: Path, *, null_threshold: float) -> DetectionService:
    settings = Settings(
        _env_file=None,
        environment="test",
        database_url="postgresql+psycopg://test:test@localhost:5432/datalint_test",
        storage_path=tmp_path / "storage",
        profile_null_threshold=null_threshold,
    )
    return DetectionService(
        session=session,
        repository=FindingRepository(session),
        profile_repository=ProfileRepository(session),
        settings=settings,
    )


def test_rerun_identical_findings_keeps_ids_and_avoids_duplicates(
    session: Session, tmp_path: Path
) -> None:
    dataset, profile = _seed_profile(session, null_rate=0.65)
    service = _make_service(session, tmp_path, null_threshold=0.5)

    first = service.detect_latest(dataset.id)
    first_ids = sorted(row.id for row in first)
    assert len(first_ids) >= 2

    second = service.detect_latest(dataset.id)
    second_ids = sorted(row.id for row in second)

    assert second_ids == first_ids
    assert session.query(Finding).filter(Finding.profile_id == profile.id).count() == len(first_ids)


def test_rerun_updates_changed_inserts_new_and_deletes_stale_findings(
    session: Session, tmp_path: Path
) -> None:
    dataset, profile = _seed_profile(session, null_rate=0.65)
    # Run 1: threshold 0.5 -> missingness (email) + cardinality (id)
    service_a = _make_service(session, tmp_path, null_threshold=0.5)
    first = service_a.detect_latest(dataset.id)
    by_col_first = {row.column_name: row for row in first}
    email_id = by_col_first["email"].id
    id_card_id = by_col_first["id"].id

    # Run 2: threshold changes to 0.4 -> email updates, id stays identical
    service_b = _make_service(session, tmp_path, null_threshold=0.4)
    second = service_b.detect_latest(dataset.id)
    by_col_second = {row.column_name: row for row in second}
    assert by_col_second["email"].id == email_id
    assert by_col_second["email"].threshold == 0.4
    assert by_col_second["id"].id == id_card_id
    assert session.query(Finding).filter(Finding.profile_id == profile.id).count() == len(first)

    # Run 3: threshold raised to 0.9 -> email missingness no longer fires and must be deleted
    service_c = _make_service(session, tmp_path, null_threshold=0.9)
    third = service_c.detect_latest(dataset.id)
    assert "email" not in {row.column_name for row in third}
    assert len(third) == len(first) - 1
    assert session.query(Finding).filter(Finding.profile_id == profile.id).count() == len(first) - 1
