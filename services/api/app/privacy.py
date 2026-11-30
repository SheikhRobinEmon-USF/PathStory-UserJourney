"""Atomic deletion and scheduled retention of browser-originated records."""

from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import delete, or_, select

from .db import (
    TEST_RECEIPT_TTL,
    Budget,
    Consent,
    DeleteJob,
    DemoProfile,
    Diagnostic,
    Event,
    Project,
    Story,
    Tenant,
    TestReceipt,
    Tombstone,
    iso,
    utc_now,
)
from .ingest import MAX_FUTURE_SECONDS, MAX_LATE_DAYS, dialect_insert, subject_digest


def invalidate_stories(db, project, event_scope):
    # A fact includes source counts and receipts for its entire analysis window.
    stories = db.scalars(select(Story).where(Story.project_id == project.id)).all()
    for story in stories:
        window = story.fact["query"]
        affected = db.scalar(
            select(Event.event_id)
            .where(
                *event_scope,
                Event.occurred_at >= datetime.fromisoformat(window["start"]),
                Event.occurred_at < datetime.fromisoformat(window["end"]),
            )
            .limit(1)
        )
        if affected is not None:
            db.delete(story)


def erase(db, project, subject, key):
    now = utc_now()
    scope = (Event.tenant_id == project.tenant_id, Event.project_id == project.id)
    linked = set(db.scalars(select(Event.anonymous_id).where(*scope, Event.user_id == subject)))
    if subject.startswith("anon-"):
        linked.add(subject)
    for identifier in linked | {subject}:
        tombstone = dialect_insert(db, Tombstone).values(
            project_id=project.id,
            subject_digest=subject_digest(key, project.id, identifier),
            expires_at=now + timedelta(days=MAX_LATE_DAYS, seconds=MAX_FUTURE_SECONDS),
        )
        db.execute(
            tombstone.on_conflict_do_update(
                index_elements=[Tombstone.project_id, Tombstone.subject_digest],
                set_={"expires_at": tombstone.excluded.expires_at},
            )
        )
    event_scope = (*scope, or_(Event.anonymous_id.in_(linked), Event.user_id == subject))
    invalidate_stories(db, project, event_scope)
    count = db.execute(delete(Event).where(*event_scope)).rowcount
    db.execute(
        delete(DemoProfile).where(DemoProfile.project_id == project.id, DemoProfile.anonymous_id.in_(linked))
    )
    db.execute(delete(Consent).where(Consent.project_id == project.id, Consent.anonymous_id.in_(linked)))
    job_id = str(uuid4())
    db.add(DeleteJob(id=job_id, project_id=project.id, deleted_events=count, completed_at=now))
    return {"job_id": job_id, "status": "completed", "deleted_events": count, "completed_at": iso(now)}


def sweep(db, now=None):
    now = now or utc_now()
    projects = db.scalars(select(Project).order_by(Project.id).with_for_update()).all()
    for project in projects:
        cutoff = now - timedelta(days=db.get(Tenant, project.tenant_id).retention_days)
        event_scope = (
            Event.tenant_id == project.tenant_id,
            Event.project_id == project.id,
            Event.source == "browser",
            Event.occurred_at < cutoff,
        )
        invalidate_stories(db, project, event_scope)
        db.execute(delete(Event).where(*event_scope))
        still_active = select(Event.anonymous_id).where(
            Event.tenant_id == project.tenant_id, Event.project_id == project.id
        )
        db.execute(
            delete(Consent).where(
                Consent.project_id == project.id,
                Consent.source == "browser",
                Consent.anonymous_id.not_in(still_active),
            )
        )
    db.execute(delete(Diagnostic).where(Diagnostic.received_at < now - timedelta(days=7)))
    db.execute(delete(DeleteJob).where(DeleteJob.completed_at < now - timedelta(days=30)))
    db.execute(delete(TestReceipt).where(TestReceipt.received_at <= now - TEST_RECEIPT_TTL))
    db.execute(delete(Budget).where(Budget.minute < int(now.timestamp()) // 60 - 5))
    db.execute(delete(Tombstone).where(Tombstone.expires_at <= now))
