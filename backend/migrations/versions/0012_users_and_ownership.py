"""Add users table and non-nullable owner_id on datasets and agent_threads.

Revision ID: 0012_users_and_ownership
Revises: 0011_create_agent_threads
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0012_users_and_ownership"
down_revision: str | None = "0011_create_agent_threads"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("token_version", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_users")),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    # Clear legacy unowned rows for a clean multi-tenant start.
    op.execute(sa.text("DELETE FROM agent_threads"))
    op.execute(sa.text("DELETE FROM datasets"))

    op.add_column(
        "datasets",
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=False),
    )
    op.create_foreign_key(
        op.f("fk_datasets_owner_id_users"),
        "datasets",
        "users",
        ["owner_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_datasets_owner_created", "datasets", ["owner_id", "created_at"])

    op.add_column(
        "agent_threads",
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=False),
    )
    op.create_foreign_key(
        op.f("fk_agent_threads_owner_id_users"),
        "agent_threads",
        "users",
        ["owner_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_agent_threads_owner_updated", "agent_threads", ["owner_id", "updated_at"])


def downgrade() -> None:
    op.drop_index("ix_agent_threads_owner_updated", table_name="agent_threads")
    op.drop_constraint(
        op.f("fk_agent_threads_owner_id_users"), "agent_threads", type_="foreignkey"
    )
    op.drop_column("agent_threads", "owner_id")

    op.drop_index("ix_datasets_owner_created", table_name="datasets")
    op.drop_constraint(op.f("fk_datasets_owner_id_users"), "datasets", type_="foreignkey")
    op.drop_column("datasets", "owner_id")

    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
