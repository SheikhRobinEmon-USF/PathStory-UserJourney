"""Idempotent bootstrap and deterministic demo reset."""

import json
from datetime import datetime, timedelta

from sqlalchemy import delete, select

from .db import ROOT, Consent, DeleteJob, DemoProfile, Diagnostic, Event, Project, Story, Tenant
from .ingest import dialect_insert

PROFILES = {
    "anon-00001": "Studio shopper A",
    "anon-00004": "Studio shopper B",
    "anon-00007": "Studio shopper C",
}
DEMO_ID = "demo-store"


def bootstrap(db, settings):
    tenants = [
        {"id": "demo", "name": "PathStory Studio", "retention_days": 30},
        {"id": "independent", "name": "Independent Workspace", "retention_days": 30},
    ]
    projects = [
        {"id": DEMO_ID, "tenant_id": "demo", "name": "Northstar Supply", "demo": True},
        {"id": "independent-store", "tenant_id": "independent", "name": "Independent Store", "demo": False},
    ]
    db.execute(dialect_insert(db, Tenant).values(tenants).on_conflict_do_nothing())
    for project in projects:
        db.execute(
            dialect_insert(db, Project)
            .values(
                **project,
                minimum_cohort=5,
                tracking_plan_version="1.0",
                allowed_origins=list(settings.collect_origins),
            )
            .on_conflict_do_update(
                index_elements=[Project.id], set_={"allowed_origins": list(settings.collect_origins)}
            )
        )


def reset(db, project):
    for table in [DemoProfile, Consent, Event, Story, Diagnostic, DeleteJob]:
        db.execute(delete(table).where(table.project_id == project.id))
    # Keep browser-subject tombstones across reset so delayed retries cannot restore erased activity.
    rows = json.loads((ROOT / "fixtures" / "synthetic_events.json").read_text())
    for index in range(0, len(rows), 250):
        batch = []
        for event in rows[index : index + 250]:
            stamp = datetime.fromisoformat(event["occurred_at"])
            batch.append(
                {
                    "tenant_id": project.tenant_id,
                    "project_id": project.id,
                    "event_id": event["event_id"],
                    "anonymous_id": event["anonymous_id"],
                    "user_id": None,
                    "event_name": event["event_name"],
                    "occurred_at": stamp,
                    "received_at": stamp + timedelta(seconds=1),
                    "source": "synthetic",
                    "skew_seconds": 1,
                    "envelope": event,
                }
            )
        db.execute(dialect_insert(db, Event).values(batch))
    for subject, label in PROFILES.items():
        event = next(row for row in rows if row["anonymous_id"] == subject)
        db.add(
            Consent(
                project_id=project.id,
                anonymous_id=subject,
                effective_at=datetime.fromisoformat(event["occurred_at"]),
                source="synthetic",
            )
        )
        db.flush()
        db.add(DemoProfile(project_id=project.id, anonymous_id=subject, label=label))
    project.demo_seeded = True
    return len(rows)


def seed_if_new(db):
    project = db.scalar(select(Project).where(Project.id == DEMO_ID).with_for_update())
    if not project.demo_seeded:
        reset(db, project)
