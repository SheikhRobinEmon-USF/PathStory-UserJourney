"""Store short-lived setup test receipts separately from analytics."""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "setup_test_receipts",
        sa.Column("project_id", sa.String(48), sa.ForeignKey("projects.id"), primary_key=True),
        sa.Column("event_id", sa.String(36), primary_key=True),
        sa.Column("event_name", sa.String(48), nullable=False),
        sa.Column("schema_version", sa.String(8), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("test_receipts_project_time", "setup_test_receipts", ["project_id", "received_at", "event_id"])
    op.create_index("test_receipts_expiry", "setup_test_receipts", ["received_at"])


def downgrade() -> None:
    op.drop_table("setup_test_receipts")
