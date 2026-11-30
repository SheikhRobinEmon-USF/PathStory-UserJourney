"""Database schema and application configuration."""

import json
import os
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import JSON, DateTime, ForeignKey, ForeignKeyConstraint, Index, String, create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

ROOT = Path(__file__).resolve().parents[3]
JSONValue = JSON().with_variant(JSONB, "postgresql")
TEST_RECEIPT_TTL = timedelta(hours=24)


def utc_now():
    return datetime.now(UTC)


def iso(value: datetime) -> str:
    return (
        value.replace(tzinfo=value.tzinfo or UTC)
        .astimezone(UTC)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


class Base(DeclarativeBase):
    pass


class Tenant(Base):
    __tablename__ = "tenants"
    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    retention_days: Mapped[int]


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    allowed_origins: Mapped[list] = mapped_column(JSONValue)
    demo: Mapped[bool]
    demo_seeded: Mapped[bool] = mapped_column(default=False)
    minimum_cohort: Mapped[int]
    tracking_plan_version: Mapped[str] = mapped_column(String(8))


class Event(Base):
    __tablename__ = "events"
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), primary_key=True)
    event_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"))
    anonymous_id: Mapped[str] = mapped_column(String(65))
    user_id: Mapped[str | None] = mapped_column(String(64))
    event_name: Mapped[str] = mapped_column(String(48))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    source: Mapped[str] = mapped_column(String(12))
    skew_seconds: Mapped[int]
    envelope: Mapped[dict] = mapped_column(JSONValue)
    __table_args__ = (
        Index("events_project_time", "tenant_id", "project_id", "occurred_at", "event_id"),
        Index("events_project_subject", "project_id", "anonymous_id", "occurred_at"),
        Index("events_project_name", "project_id", "event_name", "occurred_at"),
        Index("events_project_receipt", "project_id", "received_at", "event_id"),
        Index("events_project_identity", "project_id", "user_id"),
    )

    def record(self):
        return {
            **self.envelope,
            "received_at": iso(self.received_at),
            "source": self.source,
            "skew_seconds": self.skew_seconds,
        }


class TestReceipt(Base):
    __tablename__ = "setup_test_receipts"
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), primary_key=True)
    event_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    event_name: Mapped[str] = mapped_column(String(48))
    schema_version: Mapped[str] = mapped_column(String(8))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        Index("test_receipts_project_time", "project_id", "received_at", "event_id"),
        Index("test_receipts_expiry", "received_at"),
    )

    def record(self):
        return {
            "event_id": self.event_id,
            "project_id": self.project_id,
            "event_name": self.event_name,
            "schema_version": self.schema_version,
            "occurred_at": iso(self.occurred_at),
            "received_at": iso(self.received_at),
            "properties": {},
            "consent_category": "analytics",
        }


class Consent(Base):
    __tablename__ = "consent_states"
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), primary_key=True)
    anonymous_id: Mapped[str] = mapped_column(String(65), primary_key=True)
    effective_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    source: Mapped[str] = mapped_column(String(12))


class Diagnostic(Base):
    __tablename__ = "ingestion_diagnostics"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"))
    status: Mapped[str] = mapped_column(String(12))
    reason: Mapped[str] = mapped_column(String(60))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index("diagnostics_project_time", "project_id", "received_at"),)


class Budget(Base):
    __tablename__ = "rate_budgets"
    scope: Mapped[str] = mapped_column(String(160), primary_key=True)
    minute: Mapped[int] = mapped_column(primary_key=True)
    used: Mapped[int]


class Story(Base):
    __tablename__ = "stories"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    fact: Mapped[dict] = mapped_column(JSONValue)
    annotation: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    def record(self):
        return {
            "id": self.id,
            "fact": self.fact,
            "annotation": self.annotation,
            "created_at": iso(self.created_at),
        }


class DeleteJob(Base):
    __tablename__ = "delete_jobs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    deleted_events: Mapped[int]
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Tombstone(Base):
    __tablename__ = "deletion_tombstones"
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), primary_key=True)
    subject_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class DemoProfile(Base):
    __tablename__ = "demo_profiles"
    project_id: Mapped[str] = mapped_column(primary_key=True)
    anonymous_id: Mapped[str] = mapped_column(String(65), primary_key=True)
    label: Mapped[str] = mapped_column(String(48))
    __table_args__ = (
        ForeignKeyConstraint(
            ["project_id", "anonymous_id"], ["consent_states.project_id", "consent_states.anonymous_id"]
        ),
    )


@dataclass(frozen=True)
class Settings:
    database_url: str
    signing_key: str = field(repr=False)
    accounts: dict = field(repr=False)
    allowed_origins: tuple[str, ...]
    collect_origins: tuple[str, ...]
    events_per_minute: int = 6000
    report_event_limit: int = 100_000

    def __post_init__(self):
        if len(self.signing_key.encode()) < 32:
            raise ValueError("PATHSTORY_SIGNING_KEY must contain at least 32 bytes")

    @classmethod
    def load(cls):
        origins = os.getenv("PATHSTORY_WEB_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
        accounts = json.loads(os.getenv("PATHSTORY_ACCOUNTS", "{}"))
        return cls(
            os.environ["DATABASE_URL"],
            os.environ["PATHSTORY_SIGNING_KEY"],
            accounts,
            tuple(origin.strip() for origin in origins.split(",") if origin.strip()),
            tuple(
                origin.strip()
                for origin in os.getenv("PATHSTORY_COLLECT_ORIGINS", origins).split(",")
                if origin.strip()
            ),
            int(os.getenv("PATHSTORY_EVENTS_PER_MINUTE", "6000")),
            int(os.getenv("PATHSTORY_REPORT_EVENT_LIMIT", "100000")),
        )


def database(url):
    return create_engine(url, pool_pre_ping=True)


def sessions(engine):
    return sessionmaker(engine, expire_on_commit=False)
