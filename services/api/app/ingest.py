"""Bounded, origin-checked event collection with schema validation and deduplication."""

import hashlib
import hmac
import json
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException, Request
from jsonschema import Draft202012Validator
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .db import (
    ROOT,
    TEST_RECEIPT_TTL,
    Budget,
    Consent,
    Diagnostic,
    Event,
    Project,
    Tenant,
    TestReceipt,
    Tombstone,
    utc_now,
)

CONTRACTS = ROOT / "packages" / "contracts"
PLAN = json.loads((CONTRACTS / "tracking-plan.json").read_text())
EVENT_SCHEMA = json.loads((CONTRACTS / "event.schema.json").read_text())
VALIDATOR = Draft202012Validator(EVENT_SCHEMA, format_checker=Draft202012Validator.FORMAT_CHECKER)
MAX_BODY = 128 * 1024
MAX_BATCH = 100
MAX_EVENT_BYTES = 1200
MAX_FUTURE_SECONDS = 300
MAX_LATE_DAYS = 7
TEST_RECEIPT_LIMIT = 20
TEST_RECEIPTS_PER_MINUTE = 30


def reject_constant(value):
    raise ValueError(f"Invalid constant {value}")


def unique_keys(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("Duplicate JSON field")
        result[key] = value
    return result


async def read_batch(request: Request, max_batch=MAX_BATCH):
    size = 0
    chunks = []
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BODY:
            raise HTTPException(413, "Batch exceeds 128 KiB")
        chunks.append(chunk)
    try:
        body = json.loads(b"".join(chunks), parse_constant=reject_constant, object_pairs_hook=unique_keys)
    except (ValueError, UnicodeError, RecursionError) as exc:
        raise HTTPException(400, "Malformed JSON") from exc
    if not isinstance(body, dict) or set(body) != {"events"} or not isinstance(body["events"], list):
        raise HTTPException(422, "Expected an events array")
    batch = body["events"]
    if max_batch == 1 and len(batch) != 1:
        raise HTTPException(422, "A setup test must contain exactly one event")
    if not 1 <= len(batch) <= max_batch:
        raise HTTPException(422, "Batch must contain 1–100 events")
    ids = {
        event["project_id"]
        for event in batch
        if isinstance(event, dict)
        and isinstance(event.get("project_id"), str)
        and len(event["project_id"]) <= 48
    }
    if len(ids) != 1:
        raise HTTPException(422, "Exactly one public project identifier is required")
    return batch, ids.pop()


def dialect_insert(db, model):
    return (pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert)(model)


def spend(db, scope, amount, limit, now):
    minute = int(now.timestamp()) // 60
    if amount > limit:
        return False
    statement = dialect_insert(db, Budget).values(scope=scope, minute=minute, used=amount)
    statement = statement.on_conflict_do_update(
        index_elements=[Budget.scope, Budget.minute],
        set_={"used": Budget.used + amount},
        where=Budget.used + amount <= limit,
    ).returning(Budget.used)
    return db.execute(statement).scalar_one_or_none() is not None


def subject_digest(key, project_id, subject):
    return hmac.new(
        key.encode(), f"pathstory-delete:{project_id}:{subject}".encode(), hashlib.sha256
    ).hexdigest()


def validate_event(event, project_id, earliest, now):
    try:
        if len(json.dumps(event, separators=(",", ":"), allow_nan=False).encode()) > MAX_EVENT_BYTES:
            return "event_too_large", None
    except (TypeError, ValueError, RecursionError):
        return "malformed_event", None
    if not VALIDATOR.is_valid(event):
        return "schema_mismatch", None
    if event["project_id"] != project_id:
        return "project_mismatch", None
    # Collectors accept only randomized browser identifiers. Fixture identities are seeded internally.
    try:
        suffix = event["anonymous_id"].removeprefix("anon-")
        browser_id = UUID(suffix)
        if str(browser_id) != suffix or browser_id.version != 4:
            return "invalid_browser_identifier", None
        if "user_id" in event:
            suffix = event["user_id"].removeprefix("person-")
            subject_id = UUID(suffix)
            if str(subject_id) != suffix or subject_id.version != 4:
                return "invalid_identified_subject", None
        occurred = datetime.fromisoformat(event["occurred_at"])
    except ValueError:
        return "invalid_timestamp_or_identifier", None
    if occurred < earliest:
        return "event_too_late", None
    if (occurred - now).total_seconds() > MAX_FUTURE_SECONDS:
        return "future_clock_skew", None
    return None, occurred


def collect_test_receipt(db, project, event, now):
    # The caller holds the project row lock, including while pruning old receipts.
    if not spend(db, f"test-receipts:{project.id}", 1, TEST_RECEIPTS_PER_MINUTE, now):
        raise HTTPException(429, "Project test budget exhausted", headers={"Retry-After": "60"})
    reason, occurred = validate_event(event, project.id, now - timedelta(days=MAX_LATE_DAYS), now)
    if reason or event["event_name"] != "app_opened" or "user_id" in event:
        return {"results": [{"status": "rejected", "reason": reason or "invalid_setup_event"}]}

    scope = TestReceipt.project_id == project.id
    db.execute(delete(TestReceipt).where(scope, TestReceipt.received_at <= now - TEST_RECEIPT_TTL))
    event_id = event["event_id"]
    if db.get(TestReceipt, (project.id, event_id)) is not None:
        return {"results": [{"status": "duplicate", "reason": "duplicate_event_id"}]}
    db.add(TestReceipt(
        project_id=project.id, event_id=event_id, event_name=event["event_name"],
        schema_version=event["schema_version"], occurred_at=occurred, received_at=now,
    ))
    db.flush()
    stale = select(TestReceipt.event_id).where(scope).order_by(
        TestReceipt.received_at.desc(), TestReceipt.event_id.desc()
    ).offset(TEST_RECEIPT_LIMIT)
    db.execute(delete(TestReceipt).where(scope, TestReceipt.event_id.in_(stale)))
    return {"results": [{"status": "accepted"}]}


def collect(db, settings, batch, project_id, origin, now=None):
    now = now or utc_now()
    project = db.scalar(select(Project).where(Project.id == project_id).with_for_update())
    if not project or origin not in project.allowed_origins or origin not in settings.collect_origins:
        raise HTTPException(403, "Project or origin is outside the collector allowlist")
    if not spend(db, f"collect:{project_id}", len(batch), settings.events_per_minute, now):
        raise HTTPException(429, "Project ingest budget exhausted", headers={"Retry-After": "60"})
    tenant = db.get(Tenant, project.tenant_id)
    earliest = now - timedelta(days=min(MAX_LATE_DAYS, tenant.retention_days))
    results = []
    accepted = []
    consent_subjects = {}
    diagnostics = []
    seen = set()
    validated = [(event, *validate_event(event, project.id, earliest, now)) for event in batch]
    subjects = {
        event[key]
        for event, reason, _ in validated
        if reason is None
        for key in ("anonymous_id", "user_id")
        if key in event
    }
    digests = {subject: subject_digest(settings.signing_key, project_id, subject) for subject in subjects}
    blocked = (
        set(
            db.scalars(
                select(Tombstone.subject_digest).where(
                    Tombstone.project_id == project_id,
                    Tombstone.subject_digest.in_(digests.values()),
                    Tombstone.expires_at > now,
                )
            )
        )
        if digests
        else set()
    )
    for event, reason, occurred in validated:
        status = "rejected"
        if reason is None:
            if digests[event["anonymous_id"]] in blocked or digests.get(event.get("user_id")) in blocked:
                reason = "subject_deleted"
            elif event["event_id"] in seen:
                status, reason = "duplicate", "duplicate_event_id"
            else:
                seen.add(event["event_id"])
                accepted.append(
                    {
                        "tenant_id": project.tenant_id,
                        "project_id": project_id,
                        "event_id": event["event_id"],
                        "anonymous_id": event["anonymous_id"],
                        "user_id": event.get("user_id"),
                        "event_name": event["event_name"],
                        "occurred_at": occurred,
                        "received_at": now,
                        "source": "browser",
                        "skew_seconds": int((now - occurred).total_seconds()),
                        "envelope": event,
                    }
                )
                status = "pending"
        results.append({"status": status, "reason": reason})
    inserted = set()
    if accepted:
        statement = (
            dialect_insert(db, Event)
            .values(accepted)
            .on_conflict_do_nothing(index_elements=[Event.tenant_id, Event.event_id])
            .returning(Event.event_id)
        )
        inserted = set(db.scalars(statement))
    accepted_rows = iter(accepted)
    for result in results:
        if result["status"] == "pending":
            row = next(accepted_rows)
            if row["event_id"] in inserted:
                result["status"] = "accepted"
                consent_subjects[row["anonymous_id"]] = {
                    "project_id": project_id,
                    "anonymous_id": row["anonymous_id"],
                    "effective_at": now,
                    "source": "browser",
                }
            else:
                result.update(status="duplicate", reason="duplicate_event_id")
        if result["reason"]:
            diagnostics.append(
                {
                    "id": str(uuid4()),
                    "project_id": project_id,
                    "status": result["status"],
                    "reason": result["reason"],
                    "received_at": now,
                }
            )
    if consent_subjects:
        db.execute(
            dialect_insert(db, Consent).values(list(consent_subjects.values())).on_conflict_do_nothing()
        )
    if diagnostics:
        db.execute(dialect_insert(db, Diagnostic).values(diagnostics))
    return {"results": results}
