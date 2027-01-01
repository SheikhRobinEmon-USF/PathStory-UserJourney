"""PathStory collector, analytics and governance API."""

import base64
import json
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import and_, func, or_, select, text
from starlette.concurrency import run_in_threadpool

from . import analytics
from .analytics import (
    DEMO_END,
    DEMO_START,
    ActivationQuery,
    FunnelQuery,
    PathQuery,
    ReleaseQuery,
    RetentionQuery,
    Window,
)
from .auth import Login, authorize, issue
from .db import (
    TEST_RECEIPT_TTL,
    DemoProfile,
    Diagnostic,
    Event,
    Project,
    Settings,
    Story,
    Tenant,
    TestReceipt,
    database,
    iso,
    sessions,
    utc_now,
)
from .ingest import PLAN, collect, collect_test_receipt, read_batch, spend
from .privacy import erase
from .seed import bootstrap, reset, seed_if_new
from .sql_activation import postgres_activation
from .sql_funnel import postgres_funnel


class Pin(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: FunnelQuery
    annotation: str = Field(default="", max_length=500)


class DeleteSubject(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject: str = Field(pattern=r"^(?:anon|person)-[a-z0-9-]{1,60}$", max_length=65)


class ProjectOrigins(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allowed_origins: list[str] = Field(default_factory=list, max_length=10)

    @field_validator("allowed_origins")
    @classmethod
    def unique_origins(cls, origins):
        return sorted({origin.strip() for origin in origins if origin.strip()})


class CreateProject(ProjectOrigins):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)


def project_record(project):
    return {
        "id": project.id,
        "name": project.name,
        "demo": project.demo,
        "allowed_origins": project.allowed_origins,
    }


def create_app(settings: Settings):
    engine = database(settings.database_url)
    session = sessions(engine)

    @asynccontextmanager
    async def lifespan(_app):
        with session.begin() as db:
            bootstrap(db, settings)
            seed_if_new(db)
        yield
        engine.dispose()

    app = FastAPI(title="PathStory", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(set(settings.allowed_origins) | set(settings.collect_origins)),
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.middleware("http")
    async def no_cache(request, call_next):
        if request.method == "POST" and request.url.path != "/v1/collect":
            declared = request.headers.get("content-length", "0")
            if not declared.isdecimal() or int(declared) > 16 * 1024:
                from fastapi.responses import JSONResponse

                return JSONResponse({"detail": "Request too large"}, status_code=413)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    def project_for(db, request, project_id, role="viewer", lock=False):
        claims = authorize(request, settings, role)
        statement = select(Project).where(Project.id == project_id, Project.tenant_id == claims["tenant"])
        project = db.scalar(statement.with_for_update() if lock else statement)
        if project is None:
            raise HTTPException(404, "Project unavailable")
        return project

    def scope(project):
        return Event.tenant_id == project.tenant_id, Event.project_id == project.id

    def report_events(db, project, window, history=None):
        conditions = [*scope(project), Event.occurred_at < window.end]
        if history is not None:
            conditions.append(Event.occurred_at >= window.start - history)
        rows = db.scalars(select(Event).where(*conditions).limit(settings.report_event_limit + 1)).all()
        if len(rows) > settings.report_event_limit:
            raise HTTPException(422, "Report exceeds the event budget. Choose a shorter date range.")
        return analytics.prepare(event.record() for event in rows)

    @app.get("/health")
    def health():
        with session() as db:
            db.execute(text("select 1"))
        return {"status": "ok"}

    @app.post("/v1/auth/token")
    def login(body: Login, request: Request):
        # Global budget prevents arbitrary usernames or client addresses from growing limiter state.
        if request.headers.get("Origin") not in {*settings.allowed_origins, None}:
            raise HTTPException(403, "Origin outside dashboard allowlist")
        with session.begin() as db:
            if not spend(db, "auth:global", 1, 30, utc_now()):
                raise HTTPException(429, "Try again in one minute")
        return issue(settings, body)

    @app.post("/v1/collect")
    async def ingest(request: Request):
        batch, project_id = await read_batch(request)

        def persist():
            with session.begin() as db:
                return collect(db, settings, batch, project_id, request.headers.get("Origin"))

        return await run_in_threadpool(persist)

    def validate_origin_selection(origins):
        if any(origin not in settings.collect_origins for origin in origins):
            raise HTTPException(422, "An origin is outside the collector deployment's allowlist")

    @app.get("/v1/projects")
    def list_projects(request: Request):
        claims = authorize(request, settings)
        with session() as db:
            projects = db.scalars(
                select(Project)
                .where(Project.tenant_id == claims["tenant"])
                .order_by(Project.demo.desc(), Project.name, Project.id)
            )
            return [project_record(project) for project in projects]

    @app.post("/v1/projects", status_code=201)
    def create_project(request: Request, body: CreateProject):
        claims = authorize(request, settings, "admin")
        validate_origin_selection(body.allowed_origins)
        with session.begin() as db:
            tenant = db.scalar(select(Tenant).where(Tenant.id == claims["tenant"]).with_for_update())
            if tenant is None:
                raise HTTPException(404, "Workspace unavailable")
            count = db.scalar(select(func.count()).select_from(Project).where(Project.tenant_id == tenant.id))
            if count >= 50:
                raise HTTPException(409, "Workspace project limit reached")
            row = Project(
                id=f"project-{uuid4().hex}",
                tenant_id=tenant.id,
                name=body.name,
                demo=False,
                allowed_origins=body.allowed_origins,
                minimum_cohort=5,
                tracking_plan_version=PLAN["version"],
            )
            db.add(row)
            return project_record(row)

    prefix = "/v1/projects/{project_id}"

    @app.post(prefix + "/test-receipts")
    async def create_test_receipt(request: Request, project_id: str):
        origin = request.headers.get("Origin")
        claims = authorize(request, settings, "analyst")
        if origin not in settings.allowed_origins or origin not in settings.collect_origins:
            raise HTTPException(403, "Origin outside dashboard or collector allowlist")
        batch, payload_project = await read_batch(request, max_batch=1)

        def persist():
            with session.begin() as db:
                project = db.scalar(select(Project).where(
                    Project.id == project_id, Project.tenant_id == claims["tenant"]
                ).with_for_update())
                if project is None:
                    raise HTTPException(404, "Project unavailable")
                if origin not in project.allowed_origins:
                    raise HTTPException(403, "Origin outside project allowlist")
                if payload_project != project.id:
                    return {"results": [{"status": "rejected", "reason": "project_mismatch"}]}
                return collect_test_receipt(db, project, batch[0], utc_now())

        return await run_in_threadpool(persist)

    @app.get(prefix + "/test-receipts/{receipt_id}")
    def read_test_receipt(request: Request, project_id: str, receipt_id: UUID):
        with session() as db:
            project = project_for(db, request, project_id, "analyst")
            if request.headers.get("Origin") not in {*settings.allowed_origins, None}:
                raise HTTPException(403, "Origin outside dashboard allowlist")
            receipt = db.scalar(select(TestReceipt).where(
                TestReceipt.project_id == project.id, TestReceipt.event_id == str(receipt_id),
                TestReceipt.received_at > utc_now() - TEST_RECEIPT_TTL,
            ))
            if receipt is None:
                raise HTTPException(404, "Test receipt has expired or is unavailable")
            return receipt.record()

    @app.get(prefix + "/overview")
    def overview(request: Request, project_id: str, start: datetime = DEMO_START, end: datetime = DEMO_END):
        with session() as db:
            project = project_for(db, request, project_id)
            try:
                window = Window(start=start, end=end)
            except ValidationError as exc:
                raise HTTPException(422, "Invalid UTC report window") from exc
            report = report_events(db, project, window, timedelta(minutes=30))
            in_window = [event for event in report if event["_occurred"] >= window.start.timestamp()]
            by_day = {}
            for event in in_window:
                day = iso(datetime.fromisoformat(event["occurred_at"]))[:10]
                by_day[day] = by_day.get(day, 0) + 1
            return {
                "events": len(in_window),
                "visitors": len({event["anonymous_id"] for event in in_window}),
                "sessions": sum(
                    any(event["_occurred"] >= window.start.timestamp() for event in group)
                    for group in analytics.sessions(report)
                ),
                "days": [{"day": day, "count": count} for day, count in sorted(by_day.items())],
            }

    @app.get(prefix + "/events")
    def events(
        request: Request,
        project_id: str,
        cursor: str | None = Query(None, max_length=160),
        limit: int = Query(25, ge=1, le=100),
        receipt: UUID | None = None,
    ):
        with session() as db:
            project = project_for(db, request, project_id, "analyst")
            statement = select(Event).where(*scope(project))
            if receipt:
                statement = statement.where(Event.event_id == str(receipt))
            if cursor:
                try:
                    cursor_time, event_id = json.loads(
                        base64.b64decode(cursor, altchars=b"-_", validate=True)
                    )
                    stamp = datetime.fromisoformat(cursor_time)
                    if stamp.tzinfo is None:
                        raise ValueError
                    # Stored receipt times are UTC; SQLite compares them without an offset.
                    stamp = stamp.astimezone(UTC)
                    UUID(event_id)
                except (TypeError, ValueError, OverflowError) as exc:
                    raise HTTPException(422, "Invalid cursor") from exc
                statement = statement.where(
                    or_(
                        Event.received_at < stamp, and_(Event.received_at == stamp, Event.event_id < event_id)
                    )
                )
            rows = db.scalars(
                statement.order_by(Event.received_at.desc(), Event.event_id.desc()).limit(limit + 1)
            ).all()
            diagnostics = (
                db.scalars(
                    select(Diagnostic)
                    .where(Diagnostic.project_id == project.id)
                    .order_by(Diagnostic.received_at.desc())
                    .limit(25)
                ).all()
                if not cursor and not receipt
                else []
            )
            last = rows[limit - 1] if len(rows) > limit else None
            return {
                "events": [row.record() for row in rows[:limit]],
                "next_cursor": base64.urlsafe_b64encode(
                    # SQLite returns naive UTC values. Keep microseconds so pages neither skip nor repeat rows.
                    json.dumps([
                        last.received_at.replace(tzinfo=last.received_at.tzinfo or UTC).astimezone(UTC).isoformat(),
                        last.event_id,
                    ]).encode()
                ).decode()
                if last
                else None,
                "diagnostics": [
                    {
                        "id": item.id,
                        "status": item.status,
                        "reason": item.reason,
                        "received_at": iso(item.received_at),
                    }
                    for item in diagnostics
                ],
            }

    def funnel_report(db, project, query):
        if engine.dialect.name == "postgresql":
            return postgres_funnel(db, project, query)
        return analytics.funnel(
            report_events(db, project, query, timedelta(minutes=30)),
            query,
            project.minimum_cohort,
            project.id,
        )

    @app.post(prefix + "/funnels/query")
    def funnel(request: Request, project_id: str, body: FunnelQuery):
        with session() as db:
            return funnel_report(db, project_for(db, request, project_id), body)

    @app.post(prefix + "/activation/query")
    def activation(request: Request, project_id: str, body: ActivationQuery):
        with session() as db:
            project = project_for(db, request, project_id)
            if engine.dialect.name == "postgresql":
                return postgres_activation(db, project, body)
            # The first known start can precede the window, so the reference reads all history before the cutoff.
            return analytics.activation(report_events(db, project, body), body, project.minimum_cohort, project.id)

    @app.post(prefix + "/releases/compare")
    def release(request: Request, project_id: str, body: ReleaseQuery):
        with session() as db:
            project = project_for(db, request, project_id)

            def run(window):
                if engine.dialect.name == "postgresql":
                    return postgres_activation(db, project, window)
                return analytics.activation(report_events(db, project, window), window, project.minimum_cohort, project.id)

            return analytics.release_comparison(run, body, utc_now(), project.minimum_cohort, project.id)

    @app.post(prefix + "/paths/query")
    def path(request: Request, project_id: str, body: PathQuery):
        with session() as db:
            project = project_for(db, request, project_id)
            return analytics.paths(
                report_events(db, project, body, timedelta(minutes=30)), body, project.minimum_cohort
            )

    @app.post(prefix + "/retention/query")
    def retention(request: Request, project_id: str, body: RetentionQuery):
        with session() as db:
            project = project_for(db, request, project_id)
            return analytics.retention(report_events(db, project, body), body, project.minimum_cohort)

    @app.get(prefix + "/people")
    def people(request: Request, project_id: str):
        with session() as db:
            project = project_for(db, request, project_id, "analyst")
            profiles = db.scalars(
                select(DemoProfile)
                .where(DemoProfile.project_id == project.id)
                .order_by(DemoProfile.anonymous_id)
            )
            return (
                [{"id": item.anonymous_id, "label": item.label} for item in profiles] if project.demo else []
            )

    @app.get(prefix + "/sessions/{subject_id}")
    def journeys(request: Request, project_id: str, subject_id: str):
        with session() as db:
            project = project_for(db, request, project_id, "analyst")
            profile = db.get(DemoProfile, (project.id, subject_id))
            if not project.demo or not profile:
                raise HTTPException(404, "Consented fictional profile unavailable")
            events = db.scalars(
                select(Event).where(
                    *scope(project), Event.anonymous_id == subject_id, Event.source == "synthetic"
                )
            ).all()
            return [
                {
                    "id": group[0]["event_id"],
                    "visitor": subject_id,
                    "events": [
                        {key: value for key, value in event.items() if key != "_occurred"} for event in group
                    ],
                }
                for group in analytics.sessions(analytics.prepare(e.record() for e in events))
            ]

    @app.get(prefix + "/stories")
    def stories(request: Request, project_id: str):
        with session() as db:
            project = project_for(db, request, project_id)
            rows = db.scalars(
                select(Story)
                .where(Story.project_id == project.id)
                .order_by(Story.created_at.desc())
                .limit(50)
            )
            return [row.record() for row in rows]

    @app.post(prefix + "/stories", status_code=201)
    def save_story(request: Request, project_id: str, body: Pin):
        with session.begin() as db:
            project = project_for(db, request, project_id, "analyst", lock=True)
            if db.scalar(select(func.count()).select_from(Story).where(Story.project_id == project.id)) >= 50:
                raise HTTPException(409, "Story limit reached")
            report = funnel_report(db, project, body.query)
            fact = report["fact"]
            if fact["eligible"] is None:
                raise HTTPException(422, "Cohort is below the publication threshold")
            row = Story(
                id=str(uuid4()),
                project_id=project.id,
                fact=fact,
                annotation=body.annotation.strip(),
                created_at=utc_now(),
            )
            db.add(row)
            return row.record()

    @app.post(prefix + "/privacy/delete")
    def delete(request: Request, project_id: str, body: DeleteSubject):
        with session.begin() as db:
            project = project_for(db, request, project_id, "admin", lock=True)
            return erase(db, project, body.subject, settings.signing_key)

    @app.post(prefix + "/origins")
    def update_origins(request: Request, project_id: str, body: ProjectOrigins):
        with session.begin() as db:
            project = project_for(db, request, project_id, "admin", lock=True)
            if project.demo or project.id == "independent-store":
                raise HTTPException(422, "Built-in project origins are configured by the collector operator")
            validate_origin_selection(body.allowed_origins)
            project.allowed_origins = body.allowed_origins
            return project_record(project)

    @app.get(prefix + "/tracking-plan")
    def tracking_plan(request: Request, project_id: str):
        with session() as db:
            project = project_for(db, request, project_id)
            return {
                "plan": PLAN,
                "origins": project.allowed_origins,
                "retention_days": db.get(Tenant, project.tenant_id).retention_days,
                "minimum_cohort": project.minimum_cohort,
            }

    @app.post(prefix + "/demo/reset")
    def reset_demo(request: Request, project_id: str):
        with session.begin() as db:
            project = project_for(db, request, project_id, "admin", lock=True)
            if not project.demo:
                raise HTTPException(404, "Demo reset unavailable")
            return {"events": reset(db, project), "status": "completed"}

    return app


def factory():
    return create_app(Settings.load())
