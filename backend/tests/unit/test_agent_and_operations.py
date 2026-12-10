"""Unit tests for the 10-op Polars catalog, bug fixes, and LangGraph agent service."""

from __future__ import annotations

import io
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import UUID

import polars as pl
import pytest
from fastapi import UploadFile
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.agent.service import AgentService
from app.core.config import Settings
from app.db.base import Base
from app.db.models.ai_interpretation import AIInterpretation  # noqa: F401
from app.db.models.history_comparison import HistoryComparison  # noqa: F401
from app.db.models.user import User
from app.db.repositories.datasets import DatasetRepository
from app.db.repositories.findings import FindingRepository
from app.db.repositories.profiles import ProfileRepository
from app.detection.service import DetectionService
from app.ingestion.readers import (
    CsvMetadataReader,
    MetadataReaderRegistry,
    ParquetMetadataReader,
)
from app.ingestion.types import DatasetFormat
from app.ingestion.validators import DatasetFileValidator
from app.profiling.metrics import DatasetProfiler
from app.profiling.service import ProfilingService, to_api_profile
from app.recommendations.apply import apply_operation_to_frame
from app.recommendations.formula import build_recommendation
from app.recommendations.operations import ColumnFilter, compile_polars_filter
from app.recommendations.types import (
    OperationKind,
    Recommendation,
    RecommendationOperation,
    RecommendationSeverity,
)
from app.services.dataset_service import DatasetService
from app.storage.files import LocalFileStorage
from app.validation.formula import preview_recommendation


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
def session_factory() -> Iterator[sessionmaker[Session]]:
    engine, factory = _create_sqlite_engine()
    yield factory
    engine.dispose()


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        app_name="Agent Tests",
        environment="test",
        log_format="console",
        database_url="postgresql+psycopg://test:test@localhost:5432/datalint_test",
        storage_path=tmp_path / "storage",
    )


@pytest.fixture
def session(session_factory: sessionmaker[Session]) -> Iterator[Session]:
    sess = session_factory()
    try:
        yield sess
    finally:
        sess.close()


class _FakeToolCallingChatModel(BaseChatModel):
    """Minimal LangChain chat model simulating one tool call then final answer."""

    responses: list[AIMessage]
    idx: int = 0
    fail_with: str | None = None

    @property
    def _llm_type(self) -> str:
        return "fake-tool-calling"

    def bind_tools(self, tools: Any, **kwargs: Any) -> _FakeToolCallingChatModel:
        return self

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: Any = None,
        **kwargs: Any,
    ) -> ChatResult:
        if self.fail_with is not None:
            raise RuntimeError(self.fail_with)
        msg = self.responses[min(self.idx, len(self.responses) - 1)]
        self.idx += 1
        return ChatResult(generations=[ChatGeneration(message=msg)])


def _seed_owner(session: Session) -> User:
    owner = session.query(User).filter(User.email == "owner@example.com").first()
    if owner is None:
        owner = User(email="owner@example.com", name="Owner", password_hash="scrypt$00$00")
        session.add(owner)
        session.flush()
    return owner


def _ingest_csv(
    session: Session, settings: Settings, *, name: str, csv_bytes: bytes
) -> tuple[UUID, UUID, Path]:
    owner = _seed_owner(session)
    storage = LocalFileStorage(settings.storage_path)
    svc = DatasetService(
        session=session,
        repository=DatasetRepository(session),
        storage=storage,
        validator=DatasetFileValidator(),
        readers=MetadataReaderRegistry(
            {
                DatasetFormat.CSV: CsvMetadataReader(settings.csv_infer_schema_length),
                DatasetFormat.PARQUET: ParquetMetadataReader(),
            }
        ),
        settings=settings,
    )
    upload = UploadFile(filename=f"{name}.csv", file=io.BytesIO(csv_bytes))
    dataset = svc.ingest(upload=upload, name=name, description=f"{name} table", owner_id=owner.id)
    version = dataset.versions[0]
    return dataset.id, version.id, storage.path_for(version.storage_key)


def test_polars_new_catalog_operations_and_preview_diffs(tmp_path: Path) -> None:
    df = pl.DataFrame(
        {
            "name": ["  alice  smith ", "bob", "bad_user"],
            "country": ["US", "USA", "FR"],
            "status": ["active", "active", "banned"],
            "score": [10, 20, -5],
        }
    )

    norm = apply_operation_to_frame(
        df,
        operation_kind=OperationKind.NORMALIZE_TEXT,
        params={"column": "name", "trim": True, "case": "title", "collapse_whitespace": True},
        affected_columns=("name",),
    )
    assert norm["name"].to_list()[0] == "Alice Smith"

    replaced = apply_operation_to_frame(
        norm,
        operation_kind=OperationKind.REPLACE_VALUES,
        params={"column": "country", "mapping": {"USA": "US"}},
        affected_columns=("country",),
    )
    assert replaced["country"].to_list() == ["US", "US", "FR"]

    filled = apply_operation_to_frame(
        replaced,
        operation_kind=OperationKind.FILL_CONDITIONAL,
        params={
            "column": "score",
            "filters": [{"column": "score", "op": "lt", "value": 0}],
            "new_value": 0,
        },
        affected_columns=("score",),
    )
    assert filled["score"].to_list() == [10, 20, 0]

    filtered = apply_operation_to_frame(
        filled,
        operation_kind=OperationKind.FILTER_ROWS,
        params={
            "filters": [{"column": "status", "op": "eq", "value": "banned"}],
            "action": "remove",
        },
        affected_columns=("status",),
    )
    assert filtered.height == 2

    csv_path = tmp_path / "sample.csv"
    df.write_csv(csv_path)
    rec = Recommendation(
        kind="data_quality_fix",  # type: ignore[arg-type]
        severity=RecommendationSeverity.MEDIUM,
        title="Trim name",
        rationale="Normalize whitespace",
        affected_columns=("name",),
        operation=RecommendationOperation(
            kind=OperationKind.NORMALIZE_TEXT,
            params={"column": "name", "trim": True, "case": "title", "collapse_whitespace": True},
        ),
    )
    preview = preview_recommendation(rec, path=csv_path, fmt=DatasetFormat.CSV, sample_size=100)
    assert preview.impact.affected_rows >= 2
    assert len(preview.impact.sample_diffs) >= 1
    assert compile_polars_filter([ColumnFilter(column="score", op="gt", value=5)]) is not None


def test_currency_lookup_is_not_collapsed_and_duplicates_are_exact(
    session: Session,
    settings: Settings,
) -> None:
    # Two unique lookup columns + one 2-value active flag, zero duplicate rows.
    rows = ["code,name,active"] + [f"C{i:03d},Currency {i},{i % 2 == 0}" for i in range(120)]
    csv_bytes = ("\n".join(rows) + "\n").encode("utf-8")
    ds_id, _, _ = _ingest_csv(session, settings, name="currency", csv_bytes=csv_bytes)

    storage = LocalFileStorage(settings.storage_path)
    prof_svc = ProfilingService(
        session=session,
        repository=ProfileRepository(session),
        storage=storage,
        profiler=DatasetProfiler(sample_size=1000, csv_infer_length=100, top_values_limit=10),
        settings=settings,
    )
    profile_row = prof_svc.profile_latest_version(ds_id)
    domain_profile = to_api_profile(profile_row)
    assert domain_profile.exact_duplicate_count == 0

    det_svc = DetectionService(
        session=session,
        repository=FindingRepository(session),
        profile_repository=ProfileRepository(session),
        settings=settings,
    )
    findings = det_svc.detect_profile(profile_row.id)
    # No false duplicate finding despite boolean column having only 2 distinct values.
    assert all(f.kind != "duplicates" for f in findings)

    # Every cardinality finding must map to REVIEW, never collapsing currency into Other.
    from app.detection.types import Finding as DomainFinding
    from app.detection.types import FindingKind, FindingSeverity

    for f in findings:
        if f.kind == "cardinality":
            rec = build_recommendation(
                DomainFinding(
                    kind=FindingKind.CARDINALITY,
                    severity=FindingSeverity(f.severity),
                    column_name=f.column_name,
                    metric=f.metric,
                    value=f.value,
                    threshold=f.threshold,
                    description=f.description,
                    details=dict(f.details or {}),
                )
            )
            assert rec.operation is not None
            assert rec.operation.kind is OperationKind.REVIEW


def test_agent_service_tool_loop_proposes_and_prepares_apply(
    session: Session,
    settings: Settings,
) -> None:
    csv_bytes = b"code,name\n usd , US Dollar \n usd , US Dollar \neur,Euro\n"
    ds_id, ver_id, _ = _ingest_csv(session, settings, name="currencies", csv_bytes=csv_bytes)

    fake_llm = _FakeToolCallingChatModel(
        responses=[
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "name": "propose_recommendation",
                        "args": {
                            "title": "Normalize currency codes",
                            "rationale": "Trim whitespace and uppercase ISO currency codes.",
                            "severity": "medium",
                            "kind": "data_quality_fix",
                            "operation_kind": "normalize_text",
                            "operation_params": {
                                "column": "code",
                                "trim": True,
                                "case": "upper",
                                "collapse_whitespace": True,
                            },
                            "affected_columns": ["code"],
                        },
                        "id": "call_1",
                        "type": "tool_call",
                    }
                ],
            ),
            AIMessage(content="I proposed normalizing whitespace and casing on `code`."),
        ]
    )

    owner = _seed_owner(session)
    agent_svc = AgentService(session=session, settings=settings, chat_model_override=fake_llm)
    thread = agent_svc.create_thread(
        owner_id=owner.id, dataset_id=ds_id, dataset_version_id=ver_id
    )
    updated_thread, user_msg, assistant_msg, updated_recs = agent_svc.send_message(
        thread.id,
        owner_id=owner.id,
        content="Clean the code column safely.",
    )

    assert user_msg.content == "Clean the code column safely."
    assert "normalizing" in assistant_msg.content
    assert len(assistant_msg.tool_events) == 1
    assert len(updated_recs) == 1
    assert updated_recs[0].operation_kind == "normalize_text"
    assert len(updated_thread.messages) == 2

    # Offline noop fallback test (no LLM credentials configured).
    offline_svc = AgentService(session=session, settings=settings)
    offline_thread = offline_svc.create_thread(
        owner_id=owner.id,
        dataset_id=ds_id,
        focus_recommendation_id=updated_recs[0].id,
    )
    _, _, offline_reply, _ = offline_svc.send_message(
        offline_thread.id,
        owner_id=owner.id,
        content="Explain this recommendation",
    )
    assert "Normalize currency codes" in offline_reply.content


def test_agent_tools_and_api_routes(
    session: Session,
    settings: Settings,
) -> None:
    import json

    from fastapi.testclient import TestClient

    from app.agent.tools import AgentRunAccumulator, build_agent_tools
    from app.api.dependencies import get_agent_service, get_current_user
    from app.db.session import get_db
    from app.main import create_app

    csv_bytes = (
        b"code,name,amount,start_day,end_day\n"
        b"USD,US Dollar,10.0,5,3\n"
        b"EUR,Euro,25.0,1,4\n"
        b"GBP,British Pound,100.0,2,8\n"
    )
    ds_id, ver_id, _ = _ingest_csv(session, settings, name="orders", csv_bytes=csv_bytes)
    owner = _seed_owner(session)

    acc = AgentRunAccumulator()
    tools = {
        t.name: t
        for t in build_agent_tools(
            session=session,
            settings=settings,
            owner_id=owner.id,
            default_dataset_id=ds_id,
            default_version_id=ver_id,
            focus_recommendation_id=None,
            acc=acc,
        )
    }

    assert "orders" in tools["list_datasets"].invoke({})
    assert "orders" in tools["inspect_dataset_context"].invoke({})
    assert "USD" in tools["sample_dataset_rows"].invoke({"limit": 2})
    assert "entries" in tools["inspect_value_distribution"].invoke(
        {"column": "code", "rare_first": True}
    )
    assert "p99" in tools["column_quantiles"].invoke({"column": "amount"})
    matched = json.loads(
        tools["query_matching_rows"].invoke(
            {"filters": [{"column": "amount", "op": "gte", "value": 25.0}]}
        )
    )
    assert matched["matching_count"] == 2

    cross = json.loads(
        tools["cross_column_check"].invoke(
            {"left_column": "start_day", "op": "gt", "right_column": "end_day"}
        )
    )
    assert cross["matching_count"] == 1

    analysis = json.loads(tools["run_analysis_stage"].invoke({}))
    assert analysis["version_number"] == 1

    finding = json.loads(
        tools["propose_custom_finding"].invoke(
            {
                "column": "code",
                "filters": [{"column": "code", "op": "regex_not_match", "value": "^[A-Z]{3}$"}],
                "severity": "low",
                "description": "Code must be 3 uppercase letters",
            }
        )
    )
    assert finding["matched_rows"] == 0
    finding_again = json.loads(
        tools["propose_custom_finding"].invoke(
            {
                "column": "code",
                "filters": [{"column": "code", "op": "regex_not_match", "value": "^[A-Z]{3}$"}],
                "severity": "medium",
                "description": "Code must be 3 uppercase letters",
            }
        )
    )
    assert finding_again["finding_id"] == finding["finding_id"]

    proposed = json.loads(
        tools["propose_recommendation"].invoke(
            {
                "title": "Drop exact duplicates",
                "rationale": "Clean duplicate records",
                "operation_kind": "drop_duplicates",
                "operation_params": {},
            }
        )
    )
    rec_id = proposed["recommendation_id"]
    validated = json.loads(tools["validate_recommendation"].invoke({"recommendation_id": rec_id}))
    assert validated["status"] in {"valid", "warning"}
    staged = json.loads(tools["request_apply_action"].invoke({"recommendation_id": rec_id}))
    assert staged["status"] == "confirmation_ready"
    assert acc.pending_action is not None

    discarded = json.loads(tools["discard_recommendation"].invoke({"recommendation_id": rec_id}))
    assert discarded["discarded"] is True

    # Test /agent/threads API endpoints via TestClient with session override.
    app = create_app()
    app.dependency_overrides[get_db] = lambda: session
    app.dependency_overrides[get_current_user] = lambda: owner
    app.dependency_overrides[get_agent_service] = lambda: AgentService(
        session=session, settings=settings
    )
    client = TestClient(app)

    create_resp = client.post("/agent/threads", json={"dataset_id": str(ds_id)})
    assert create_resp.status_code == 201
    thread_id = create_resp.json()["thread_id"]

    list_resp = client.get(f"/agent/threads?dataset_id={ds_id}")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) >= 1

    get_resp = client.get(f"/agent/threads/{thread_id}")
    assert get_resp.status_code == 200

    msg_resp = client.post(
        f"/agent/threads/{thread_id}/messages",
        json={"content": "Explain the dataset"},
    )
    assert msg_resp.status_code == 200
    assert "orders" in msg_resp.json()["assistant_message"]["content"]

    app.dependency_overrides[get_agent_service] = lambda: AgentService(
        session=session,
        settings=settings,
        chat_model_override=_FakeToolCallingChatModel(
            responses=[],
            fail_with="504 DEADLINE_EXCEEDED",
        ),
    )
    err_resp = client.post(
        f"/agent/threads/{thread_id}/messages",
        json={"content": "Trigger provider failure"},
    )
    assert err_resp.status_code == 502
    assert err_resp.json()["error"]["code"] == "ai_provider_error"
    assert "DEADLINE_EXCEEDED" in err_resp.json()["error"]["message"]

    # Enforce max 6 user messages per chat thread.
    app.dependency_overrides[get_agent_service] = lambda: AgentService(
        session=session, settings=settings
    )
    capped_thread = client.post("/agent/threads", json={"dataset_id": str(ds_id)})
    assert capped_thread.status_code == 201
    capped_id = capped_thread.json()["thread_id"]
    for idx in range(settings.agent_max_messages_per_thread):
        ok_msg = client.post(
            f"/agent/threads/{capped_id}/messages",
            json={"content": f"Message {idx + 1}"},
        )
        assert ok_msg.status_code == 200

    blocked_msg = client.post(
        f"/agent/threads/{capped_id}/messages",
        json={"content": "One message too many"},
    )
    assert blocked_msg.status_code == 409
    assert blocked_msg.json()["error"]["code"] == "chat_message_limit_reached"


def test_column_named_count_profiles_and_transforms_without_duplicate_error(
    session: Session,
    settings: Settings,
) -> None:
    ds_id, _, _ = _ingest_csv(
        session,
        settings,
        name="outliers_ranking",
        csv_bytes=b"item,count\na,1\nb,1\nc,2\n",
    )
    prof_svc = ProfilingService(
        session=session,
        repository=ProfileRepository(session),
        storage=LocalFileStorage(settings.storage_path),
        profiler=DatasetProfiler(sample_size=100, csv_infer_length=100, top_values_limit=10),
        settings=settings,
    )
    profile = prof_svc.profile_latest_version(ds_id)
    count_col = next(c for c in profile.columns if c.name == "count")
    assert count_col.metrics["top_values"]

    grouped = apply_operation_to_frame(
        pl.DataFrame({"count": ["a", "a", "rare"]}),
        operation_kind=OperationKind.GROUP_RARE_CATEGORICAL,
        params={"column": "count", "min_count": 2, "bucket_label": "Other"},
        affected_columns=("count",),
    )
    assert grouped["count"].to_list() == ["a", "a", "Other"]
