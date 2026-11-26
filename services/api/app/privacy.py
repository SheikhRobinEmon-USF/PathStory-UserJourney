"""Atomic deletion and scheduled retention of browser-originated records."""

from datetime import timedelta
from uuid import uuid4

from sqlalchemy import delete, or_, select

from .db import (
    Budget,
    Consent,
    DeleteJob,
    DemoProfile,
    Diagnostic,
    Event,
    Project,
    Story,
    Tenant,
    Tombstone,
    iso,
    utc_now,
)
from .ingest import MAX_FUTURE_SECONDS, MAX_LATE_DAYS, dialect_insert, subject_digest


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
    count = db.execute(
        delete(Event).where(*scope, or_(Event.anonymous_id.in_(linked), Event.user_id == subject))
    ).rowcount
    db.execute(
        delete(DemoProfile).where(DemoProfile.project_id == project.id, DemoProfile.anonymous_id.in_(linked))
    )
    db.execute(delete(Consent).where(Consent.project_id == project.id, Consent.anonymous_id.in_(linked)))
    # Saved aggregates may have used the deleted rows. Live reports are read-through over the remaining events.
    if count:
        db.execute(delete(Story).where(Story.project_id == project.id))
    job_id = str(uuid4())
    db.add(DeleteJob(id=job_id, project_id=project.id, deleted_events=count, completed_at=now))
    return {"job_id": job_id, "status": "completed", "deleted_events": count, "completed_at": iso(now)}


def sweep(db, now=None):
    now = now or utc_now()
    projects = db.scalars(select(Project).order_by(Project.id).with_for_update()).all()
    for project in projects:
        cutoff = now - timedelta(days=db.get(Tenant, project.tenant_id).retention_days)
        removed = db.execute(
            delete(Event).where(
                Event.tenant_id == project.tenant_id,
                Event.project_id == project.id,
                Event.source == "browser",
                Event.occurred_at < cutoff,
            )
        ).rowcount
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
        if removed:
            db.execute(delete(Story).where(Story.project_id == project.id))
    db.execute(delete(Diagnostic).where(Diagnostic.received_at < now - timedelta(days=7)))
    db.execute(delete(DeleteJob).where(DeleteJob.completed_at < now - timedelta(days=30)))
    db.execute(delete(Budget).where(Budget.minute < int(now.timestamp()) // 60 - 5))
    db.execute(delete(Tombstone).where(Tombstone.expires_at <= now))
