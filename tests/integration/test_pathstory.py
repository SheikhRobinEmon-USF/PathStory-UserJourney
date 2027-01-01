import json
import os
import runpy
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from app.analytics import DEFAULT_STEPS
from app.db import ROOT, Base, Consent, Event, Settings, database, iso, sessions, utc_now
from app.db import TestReceipt as SetupReceipt
from app.ingest import CONTRACTS, PLAN, VALIDATOR
from app.main import create_app
from app.privacy import sweep
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.schema import CreateSchema, DropSchema

ORIGIN = "http://localhost:3000"
WINDOW = {"start": "2026-11-01T00:00:00.000Z", "end": "2026-11-15T00:00:00.000Z"}
FUNNEL = WINDOW | {"steps": DEFAULT_STEPS, "minutes": 30, "entity": "session", "segment": "all"}
PREFIX = "/v1/projects/demo-store"
NOW = utc_now()


@pytest.fixture
def stack(tmp_path):
    pg_url = os.environ.get("PATHSTORY_TEST_DATABASE_URL")
    schema = "test_" + uuid4().hex
    admin = database(pg_url) if pg_url else None
    if admin:
        with admin.begin() as connection:
            connection.execute(CreateSchema(schema))
        url = str(
            make_url(pg_url)
            .update_query_dict({"options": f"-csearch_path={schema}"})
            .render_as_string(hide_password=False)
        )
    else:
        url = f"sqlite:///{tmp_path / 'ledger.db'}"
    engine = database(url)
    Base.metadata.create_all(engine)
    if admin:
        function = runpy.run_path(str(ROOT / "services/api/alembic/versions/0003_funnel_scoring.py"))[
            "CREATE_FUNCTION"
        ]
        with engine.begin() as connection:
            connection.exec_driver_sql(function)
    accounts = {
        role: {"password": f"fixture-{role}-password", "tenant": "demo", "role": role}
        for role in ("viewer", "analyst", "admin")
    }
    accounts["other"] = {"password": "fixture-other-password", "tenant": "independent", "role": "admin"}
    settings = Settings(
        url, uuid4().hex + uuid4().hex, accounts, (ORIGIN,), (ORIGIN,), events_per_minute=1100
    )
    try:
        with TestClient(create_app(settings)) as client:
            yield client, sessions(engine)
    finally:
        engine.dispose()
        if admin:
            with admin.begin() as connection:
                connection.execute(DropSchema(schema, cascade=True))
            admin.dispose()


def login(client, name="admin"):
    response = client.post("/v1/auth/token", json={"username": name, "password": f"fixture-{name}-password"})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["access_token"]}


def event(name="product_viewed", **changes):
    properties = (
        {"product_id": "p-12", "category": "furniture"}
        if name in ("product_viewed", "add_to_cart")
        else {"cart_count": 1, "amount_band": "100-249"}
    )
    return {
        "event_id": str(uuid4()),
        "anonymous_id": f"anon-{uuid4()}",
        "session_id": f"session-{uuid4()}",
        "project_id": "demo-store",
        "schema_version": "1.0",
        "consent_category": "analytics",
        "occurred_at": iso(NOW - timedelta(minutes=45)),
        "event_name": name,
        "properties": properties,
    } | changes


def collect(client, events, origin=ORIGIN):
    return client.post("/v1/collect", json={"events": events}, headers={"Origin": origin})


def test_schema_contract():
    schema = json.loads((CONTRACTS / "tracking-plan.schema.json").read_text())
    Draft202012Validator(schema).validate(PLAN)
    cases = json.loads((ROOT / "fixtures" / "contract_cases.json").read_text())
    assert len(cases["valid"]) == 10 and len(cases["invalid"]) == 20
    assert all(VALIDATOR.is_valid(item) for item in cases["valid"])
    assert not any(VALIDATOR.is_valid(item) for item in cases["invalid"])


def test_permissions_and_exact_reports(stack):
    client, _ = stack
    viewer, analyst, other = (login(client, role) for role in ("viewer", "analyst", "other"))
    expected = json.loads((ROOT / "fixtures" / "expected_reports.json").read_text())
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get(PREFIX + "/overview").status_code == 401
    assert client.get(PREFIX + "/overview", headers=other).status_code == 404
    assert client.get("/v1/projects/independent-store/overview", headers=other).json()["events"] == 0
    assert client.get(PREFIX + "/events", headers=viewer).status_code == 403
    assert client.get(PREFIX + "/sessions/anon-00001", headers=viewer).status_code == 403
    assert client.get(PREFIX + "/sessions/anon-00002", headers=analyst).status_code == 404
    assert len(client.get(PREFIX + "/sessions/anon-00001", headers=analyst).json()) > 1
    assert (
        client.post(PREFIX + "/privacy/delete", headers=analyst, json={"subject": "anon-00001"}).status_code
        == 403
    )
    data = client.post(PREFIX + "/funnels/query", headers=viewer, json=FUNNEL).json()
    assert data["counts"] == expected["funnel"]
    result = client.post(
        PREFIX + "/paths/query",
        headers=viewer,
        json=WINDOW | {"anchor": "checkout_started", "direction": "after", "depth": 2, "minimum": 5},
    ).json()
    assert result["anchored"] == expected["path"]["anchored"]
    assert result["edges"] == expected["path"]["edges"]
    result = client.post(
        PREFIX + "/retention/query",
        headers=viewer,
        json=WINDOW | {"cohort": "product_viewed", "returning": "product_viewed", "interval": "day"},
    ).json()
    assert result[0] == expected["retention_first"]
    page = client.get(PREFIX + "/events?limit=5", headers=analyst).json()
    next_page = client.get(
        PREFIX + "/events", params={"limit": 5, "cursor": page["next_cursor"]}, headers=analyst
    ).json()
    assert len(page["events"]) == len(next_page["events"]) == 5
    assert {item["event_id"] for item in page["events"]}.isdisjoint(
        item["event_id"] for item in next_page["events"]
    )
    assert client.get(PREFIX + "/events?cursor=bad", headers=analyst).status_code == 422


def test_1000_late_and_duplicate_inputs_with_idempotency(stack, monkeypatch):
    monkeypatch.setattr("app.ingest.utc_now", lambda: NOW)
    client, _ = stack
    original = [event(occurred_at=iso(NOW - timedelta(days=2, minutes=i))) for i in range(500)]
    ordered = list(reversed(original)) + original
    statuses = []
    for start in range(0, 1000, 100):
        response = collect(client, ordered[start : start + 100])
        assert response.status_code == 200, response.text
        statuses.extend(item["status"] for item in response.json()["results"])
    assert statuses.count("accepted") == statuses.count("duplicate") == 500
    assert collect(client, [event()] * 100).status_code == 200
    assert collect(client, [event()]).status_code == 429


def test_collection_bounds_clock_and_sanitized_diagnostics(stack):
    client, _ = stack
    e = event()
    assert collect(client, [e], "https://unauthorized.example").status_code == 403
    assert collect(client, [e | {"project_id": "forged-project"}]).status_code == 403
    assert collect(client, [e] * 101).status_code == 422
    assert client.post("/v1/collect", content="x" * 140000, headers={"Origin": ORIGIN}).status_code == 413
    assert (
        client.post(
            "/v1/collect", content='{"events":[],"events":[]}', headers={"Origin": ORIGIN}
        ).status_code
        == 400
    )
    response = collect(
        client,
        [
            e,
            e,
            e | {"properties": {"email": "fictional@example.test"}},
            event(occurred_at=iso(NOW + timedelta(minutes=10))),
            event(occurred_at=iso(NOW - timedelta(days=8))),
            event(tenant_id="independent"),
        ],
    )
    assert [item["reason"] for item in response.json()["results"]] == [
        None,
        "duplicate_event_id",
        "schema_mismatch",
        "future_clock_skew",
        "event_too_late",
        "schema_mismatch",
    ]
    result = client.get(PREFIX + "/events", headers=login(client)).json()
    assert result["events"][0]["event_id"] == e["event_id"]
    assert result["events"][0]["source"] == "browser"
    assert len(result["diagnostics"]) == 5
    assert "fictional@example.test" not in str(result)


def test_deletion_invalidates_raw_derived_and_late_retry(stack):
    client, session = stack
    token = login(client)
    pinned = client.post(
        PREFIX + "/stories", json={"query": FUNNEL, "annotation": "Check instrumentation"}, headers=token
    )
    assert pinned.status_code == 201, pinned.text
    assert (
        pinned.json()["fact"]["eligible"]
        == client.post(PREFIX + "/funnels/query", json=FUNNEL, headers=token).json()["counts"][0]
    )
    raw = event()
    assert collect(client, [raw]).json()["results"][0]["status"] == "accepted"
    assert client.get(PREFIX + "/sessions/" + raw["anonymous_id"], headers=token).status_code == 404
    deleted = client.post(
        PREFIX + "/privacy/delete", json={"subject": raw["anonymous_id"]}, headers=token
    ).json()
    assert deleted["deleted_events"] == 1
    assert collect(client, [raw]).json()["results"][0]["reason"] == "subject_deleted"
    assert client.get(PREFIX + "/stories", headers=token).json() == [pinned.json()]
    with session() as db:
        assert db.scalar(select(Event).where(Event.anonymous_id == raw["anonymous_id"])) is None
        assert db.get(Consent, ("demo-store", raw["anonymous_id"])) is None
    initial = client.get(PREFIX + "/overview", headers=token).json()["events"]
    deleted = client.post(PREFIX + "/privacy/delete", json={"subject": "anon-00001"}, headers=token).json()
    assert deleted["deleted_events"] > 0
    assert client.get(PREFIX + "/stories", headers=token).json() == []
    assert client.get(PREFIX + "/sessions/anon-00001", headers=token).status_code == 404
    assert (
        client.get(PREFIX + "/overview", headers=token).json()["events"]
        == initial - deleted["deleted_events"]
    )
    assert client.post(PREFIX + "/demo/reset", json={}, headers=token).status_code == 200
    assert client.get(PREFIX + "/sessions/anon-00001", headers=token).status_code == 200


def test_retention_cleans_browser_events_but_retains_fictional_seed(stack):
    client, session = stack
    item = event()
    assert collect(client, [item]).json()["results"][0]["status"] == "accepted"
    with session.begin() as db:
        sweep(db, NOW + timedelta(days=31))
    with session() as db:
        assert db.scalar(select(Event).where(Event.anonymous_id == item["anonymous_id"])) is None
        assert db.get(Consent, ("demo-store", item["anonymous_id"])) is None
        assert db.scalar(select(Event).where(Event.source == "synthetic").limit(1)) is not None


def test_indexed_funnel_matches_reference_on_repeated_starts_and_segments(stack):
    from app.analytics import FunnelQuery, funnel, prepare

    client, session = stack
    records = []
    for _ in range(5):
        subject = f"anon-{uuid4()}"
        for name, minutes, category in [
            ("product_viewed", -95, "lighting"),
            ("product_viewed", -69, "furniture"),
            ("product_viewed", -66, "furniture"),
            ("purchase_completed", -63, None),
            ("product_viewed", -8, "furniture"),
        ]:
            changes = {"anonymous_id": subject, "occurred_at": iso(NOW + timedelta(minutes=minutes))}
            if category:
                changes["properties"] = {"product_id": "p-12", "category": category}
            records.append(event(name, **changes))
    result = collect(client, list(reversed(records)))
    assert [item["status"] for item in result.json()["results"]] == ["accepted"] * len(records)
    query = {
        "start": iso(NOW - timedelta(hours=2)),
        "end": iso(NOW),
        "steps": ["product_viewed", "product_viewed", "purchase_completed"],
        "minutes": 15,
        "entity": "session",
        "segment": "furniture",
    }
    headers = login(client)
    with session() as db:
        source = prepare(item.record() for item in db.scalars(select(Event).where(Event.source == "browser")))
    expected = funnel(source, FunnelQuery(**query), 5, "demo-store")
    actual = client.post(PREFIX + "/funnels/query", headers=headers, json=query)
    assert actual.status_code == 200, actual.text
    assert actual.json() == expected
    assert actual.json()["counts"] == [5, 5, 5]
    assert actual.json()["immature"] == 5


def test_project_onboarding_is_tenant_scoped_and_collects_first_event(stack):
    client, _ = stack
    admin, viewer, other = (login(client, role) for role in ("admin", "viewer", "other"))
    properties = {"name": "Example App", "allowed_origins": [ORIGIN]}
    assert client.post("/v1/projects", json=properties, headers=viewer).status_code == 403
    assert (
        client.post(
            "/v1/projects",
            json=properties | {"allowed_origins": ["https://wrong.example"]},
            headers=admin,
        ).status_code
        == 422
    )
    response = client.post("/v1/projects", json=properties, headers=admin)
    assert response.status_code == 201, response.text
    project = response.json()
    assert not project["demo"]
    assert project in client.get("/v1/projects", headers=viewer).json()
    assert project["id"] not in {item["id"] for item in client.get("/v1/projects", headers=other).json()}
    scoped = "/v1/projects/" + project["id"]
    assert client.get(scoped + "/events", headers=other).status_code == 404
    body = event("app_opened", project_id=project["id"], properties={})
    assert collect(client, [body]).json()["results"][0]["status"] == "accepted"
    recorded = client.get(scoped + "/events", headers=admin).json()["events"]
    assert len(recorded) == 1 and recorded[0]["event_name"] == "app_opened"
    receipt = {"receipt": body["event_id"]}
    assert client.get(scoped + "/events", params=receipt, headers=admin).json() == {
        "events": recorded, "next_cursor": None, "diagnostics": []
    }
    assert client.get(PREFIX + "/events", params=receipt, headers=admin).json()["events"] == []
    assert client.get(scoped + "/events", params=receipt, headers=viewer).status_code == 403
    assert client.get(scoped + "/events", params=receipt, headers=other).status_code == 404
    assert client.post(scoped + "/origins", headers=other, json={"allowed_origins": []}).status_code == 404
    assert client.post(scoped + "/origins", headers=admin, json={"allowed_origins": []}).status_code == 200
    assert collect(client, [body]).status_code == 403


def test_setup_receipts_are_separate_from_reports_and_consent(stack, monkeypatch):
    client, session = stack
    auth = login(client, "analyst")
    setup = PREFIX + "/test-receipts"
    clock = datetime.fromisoformat("2026-11-05T12:00:00Z")
    monkeypatch.setattr("app.main.utc_now", lambda: clock)
    monkeypatch.setattr("app.ingest.utc_now", lambda: clock)

    def reports():
        return {
            "overview": client.get(PREFIX + "/overview", headers=auth, params=WINDOW).json(),
            "funnel": client.post(PREFIX + "/funnels/query", headers=auth, json=FUNNEL).json(),
            "paths": client.post(PREFIX + "/paths/query", headers=auth, json=WINDOW | {
                "anchor": "checkout_started", "direction": "after", "depth": 2, "minimum": 5
            }).json(),
            "retention": client.post(PREFIX + "/retention/query", headers=auth, json=WINDOW | {
                "cohort": "product_viewed", "returning": "product_viewed", "interval": "day"
            }).json(),
            "story": client.post(PREFIX + "/stories", headers=auth, json={"query": FUNNEL}).json()["fact"],
        }

    baseline = reports()
    setup_headers = auth | {"Origin": ORIGIN}
    submitted = [event("app_opened", properties={}, occurred_at=iso(clock)) for _ in range(5)]
    for item in submitted:
        response = client.post(setup, headers=setup_headers, json={"events": [item]})
        assert response.json() == {"results": [{"status": "accepted"}]}
        receipt = client.get(setup + "/" + item["event_id"], headers=auth).json()
        assert receipt == {
            key: value for key, value in item.items() if key not in ("anonymous_id", "session_id")
        } | {"received_at": iso(clock)}
        assert client.get(PREFIX + "/events", headers=auth, params={"receipt": item["event_id"]}).json()["events"] == []

    response = client.post(setup, headers=setup_headers, json={"events": [submitted[0]]})
    assert response.json() == {"results": [{"status": "duplicate", "reason": "duplicate_event_id"}]}
    with session() as db:
        assert len(db.scalars(select(SetupReceipt)).all()) == 5
        assert not db.scalars(select(Consent).where(
            Consent.anonymous_id.in_([item["anonymous_id"] for item in submitted])
        )).all()
    assert reports() == baseline

    genuine = event("app_opened", properties={}, occurred_at=iso(clock))
    assert collect(client, [genuine]).json()["results"] == [{"status": "accepted", "reason": None}]
    after = client.get(PREFIX + "/overview", headers=auth, params=WINDOW).json()
    assert after["events"] == baseline["overview"]["events"] + 1


def test_setup_receipt_permissions_bounds_and_expiry(stack, monkeypatch):
    client, session = stack
    admin, viewer, other = (login(client, role) for role in ("admin", "viewer", "other"))
    path = PREFIX + "/test-receipts"
    clock = NOW
    monkeypatch.setattr("app.main.utc_now", lambda: clock)
    sent = event("app_opened", properties={}, occurred_at=iso(NOW))
    body = {"events": [sent]}
    receipt_path = path + "/" + sent["event_id"]
    origin = {"Origin": ORIGIN}
    assert client.post(path, headers=origin, json=body).status_code == 401
    assert client.get(receipt_path).status_code == 401
    assert client.post(path, headers=origin | viewer, json=body).status_code == 403
    assert client.get(receipt_path, headers=viewer).status_code == 403
    assert client.post(path, headers=origin | other, json=body).status_code == 404
    assert client.get(receipt_path, headers=other).status_code == 404
    assert client.post(path, headers=admin | {"Origin": "https://outside.example"}, json=body).status_code == 403
    assert client.post(path, headers=admin, json=body).status_code == 403
    assert client.post(path, headers=admin | origin, json={"events": [sent, sent]}).status_code == 422
    assert client.post(path, headers=admin | origin, json={"events": [event()]}).json()["results"][0]["status"] == "rejected"
    assert client.post(path, headers=admin | origin, json=body).json()["results"][0]["status"] == "accepted"

    project = client.post("/v1/projects", headers=admin, json={"name": "Separate project"}).json()["id"]
    separate = "/v1/projects/" + project + "/test-receipts"
    assert client.get(separate + "/" + sent["event_id"], headers=admin).status_code == 404
    assert client.post(separate, headers=admin | origin, json=body).status_code == 403

    for index in range(1, 21):
        clock = NOW + timedelta(seconds=index * 60)
        latest = event("app_opened", properties={}, occurred_at=iso(clock))
        assert client.post(path, headers=admin | origin, json={"events": [latest]}).json()["results"][0]["status"] == "accepted"
    assert client.get(receipt_path, headers=admin).status_code == 404
    latest_path = path + "/" + latest["event_id"]
    assert client.get(latest_path, headers=admin).status_code == 200
    with session() as db:
        assert len(db.scalars(select(SetupReceipt)).all()) == 20
    clock += timedelta(hours=24)
    assert client.get(latest_path, headers=admin).status_code == 404
    with session.begin() as db:
        sweep(db, now=clock)
        assert not db.scalars(select(SetupReceipt)).all()


ACTIVATION_CASES = json.loads((ROOT / "fixtures" / "activation_cases.json").read_text())
ACTIVATION_CLOCK = datetime.fromisoformat("2026-11-11T00:05:00Z")


def activation_project(client, monkeypatch, admin):
    """Collect the declared activation fixture into a fresh project through the normal ingest path."""
    monkeypatch.setattr("app.ingest.utc_now", lambda: ACTIVATION_CLOCK)
    project = client.post(
        "/v1/projects", headers=admin, json={"name": "Activation fixture", "allowed_origins": [ORIGIN]}
    ).json()["id"]
    # The collector accepts only randomized browser IDs, so each readable fixture visitor gets one.
    browsers = {item["anonymous_id"]: f"anon-{uuid4()}" for item in ACTIVATION_CASES["events"]}
    records = [
        item | {"project_id": project, "anonymous_id": browsers[item["anonymous_id"]]}
        for item in ACTIVATION_CASES["events"]
    ]
    for start in range(0, len(records), 100):
        results = collect(client, records[start : start + 100]).json()["results"]
        assert {(item["status"], item["reason"]) for item in results} == {("accepted", None)}
    return project, records, browsers


def test_activation_timing_matches_declared_fixture_in_each_engine(stack, monkeypatch):
    from app.analytics import ActivationQuery, activation, prepare

    client, session = stack
    admin, viewer, other = (login(client, role) for role in ("admin", "viewer", "other"))
    project, records, _ = activation_project(client, monkeypatch, admin)
    path = f"/v1/projects/{project}/activation/query"
    body = ACTIVATION_CASES["query"] | {"segments": ACTIVATION_CASES["segments"]}
    expected = ACTIVATION_CASES["expected"]

    assert client.post(path, json=body).status_code == 401
    assert client.post(path, headers=other, json=body).status_code == 404
    response = client.post(path, headers=viewer, json=body)
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["overall"] == expected["overall"]
    assert report["immature"] == expected["immature"]
    assert report["comparison"] == expected["comparison"]
    assert report["comparison_status"] == "shown"
    assert report["fact"]["source_event_count"] == expected["source_event_count"]
    assert report["fact"]["source_watermark"] == iso(ACTIVATION_CLOCK)
    assert report["fact"]["query_version"] == "activation-v1"
    assert "anon-" not in json.dumps(report) and "event_id" not in json.dumps(report)

    # The SQL engine and the in-process reference agree on the same stored rows.
    with session() as db:
        stored = prepare(row.record() for row in db.scalars(select(Event).where(Event.project_id == project)))
    reference = activation(stored, ActivationQuery(**body), 5, project)
    assert report == reference

    # Repeated deliveries are deduplicated and do not change the report.
    statuses = {item["status"] for item in collect(client, records[:50]).json()["results"]}
    assert statuses == {"duplicate"}
    assert client.post(path, headers=viewer, json=body).json() == report

    # Invalid definitions are rejected before any query runs.
    for invalid in (
        body | {"activation_event": body["start_event"]},
        body | {"hours": 721},
        body | {"hours": 0},
        body | {"segments": ["furniture"]},
        body | {"segments": ["furniture", "furniture"]},
        body | {"start_event": "app_opened", "activation_event": "signup_completed"},
        body | {"end": "2027-03-01T00:00:00Z"},
    ):
        assert client.post(path, headers=viewer, json=invalid).status_code == 422


def test_activation_timing_excludes_deleted_subjects_and_setup_receipts(stack, monkeypatch):
    client, _ = stack
    admin = login(client)
    project, _, browsers = activation_project(client, monkeypatch, admin)
    path = f"/v1/projects/{project}/activation/query"
    body = ACTIVATION_CASES["query"] | {"segments": []}
    setup_query = body | {"start_event": "app_opened", "activation_event": "product_viewed"}
    before = client.post(path, headers=admin, json=body).json()
    setup_before = client.post(path, headers=admin, json=setup_query).json()
    assert setup_before["suppressed"] is True

    # Five receipts would reach the publication threshold if setup events leaked into reports.
    monkeypatch.setattr("app.main.utc_now", lambda: ACTIVATION_CLOCK)
    setup = f"/v1/projects/{project}/test-receipts"
    for minutes in range(1, 6):
        receipt = event(
            "app_opened",
            project_id=project,
            properties={},
            occurred_at=iso(ACTIVATION_CLOCK - timedelta(days=5, minutes=minutes)),
        )
        response = client.post(setup, headers=admin | {"Origin": ORIGIN}, json={"events": [receipt]})
        assert response.json()["results"][0]["status"] == "accepted"
    assert client.post(path, headers=admin, json=body).json() == before
    assert client.post(path, headers=admin, json=setup_query).json() == setup_before

    deleted = client.post(
        f"/v1/projects/{project}/privacy/delete", headers=admin, json={"subject": browsers["anon-act-f30"]}
    ).json()
    assert deleted["deleted_events"] == 2
    after = client.post(path, headers=admin, json=body).json()
    assert after["overall"]["eligible"] == before["overall"]["eligible"] - 1
    assert after["overall"]["activated"] == before["overall"]["activated"] - 1
    assert after["fact"]["source_event_count"] == before["fact"]["source_event_count"] - 2

    small = body | {"start": "2026-11-09T00:00:00.000Z"}
    hidden = client.post(path, headers=admin, json=small).json()
    assert hidden["suppressed"] is True and hidden["fact"]["source_event_count"] is None
    assert hidden["overall"]["histogram"] is None


def test_event_pages_cover_every_event_once(stack):
    client, session = stack
    analyst = login(client, "analyst")
    seen, cursor, pages = [], None, 0
    while True:
        params = {"limit": 100} | ({"cursor": cursor} if cursor else {})
        response = client.get(PREFIX + "/events", params=params, headers=analyst)
        assert response.status_code == 200, response.text
        page = response.json()
        seen += [item["event_id"] for item in page["events"]]
        pages += 1
        cursor = page["next_cursor"]
        if not cursor:
            break
    with session() as db:
        stored = db.scalars(select(Event.event_id).where(Event.project_id == "demo-store")).all()
    assert pages > 1
    assert len(seen) == len(set(seen)) == len(stored)


RELEASE_CASES = json.loads((ROOT / "fixtures" / "release_cases.json").read_text())
RELEASE_CLOCK = datetime.fromisoformat(RELEASE_CASES["clock"])


def release_project(client, monkeypatch, admin):
    """Collect the declared release fixture into a fresh project through the normal ingest path."""
    monkeypatch.setattr("app.ingest.utc_now", lambda: RELEASE_CLOCK)
    project = client.post(
        "/v1/projects", headers=admin, json={"name": "Release fixture", "allowed_origins": [ORIGIN]}
    ).json()["id"]
    browsers = {item["anonymous_id"]: f"anon-{uuid4()}" for item in RELEASE_CASES["events"]}
    records = [
        item | {"project_id": project, "anonymous_id": browsers[item["anonymous_id"]]}
        for item in RELEASE_CASES["events"]
    ]
    for start in range(0, len(records), 100):
        results = collect(client, records[start : start + 100]).json()["results"]
        assert {(item["status"], item["reason"]) for item in results} == {("accepted", None)}
    return project, browsers


def test_release_comparison_matches_declared_fixture_in_each_engine(stack, monkeypatch):
    from app.analytics import ReleaseQuery, activation, prepare, release_comparison

    client, session = stack
    admin, viewer, other = (login(client, role) for role in ("admin", "viewer", "other"))
    project, _ = release_project(client, monkeypatch, admin)
    path = f"/v1/projects/{project}/releases/compare"
    first = RELEASE_CASES["cases"][0]["query"]
    assert client.post(path, json=first).status_code == 401
    assert client.post(path, headers=other, json=first).status_code == 404

    with session() as db:
        stored = prepare(row.record() for row in db.scalars(select(Event).where(Event.project_id == project)))
    for case in RELEASE_CASES["cases"]:
        cutoff = datetime.fromisoformat(case["cutoff"])
        monkeypatch.setattr("app.main.utc_now", lambda cutoff=cutoff: cutoff)
        response = client.post(path, headers=viewer, json=case["query"])
        assert response.status_code == 200, response.text
        report = response.json()
        expected = case["expected"]
        assert report["status"] == expected["status"], case["name"]
        assert report["difference"] == expected["difference"], case["name"]
        assert report["pre"] == expected["pre"], case["name"]
        assert report["post"] == expected["post"], case["name"]
        assert report["fact"]["query_version"] == "release-v1"
        if expected["status"] == "compared":
            assert report["fact"]["source_watermark"] == iso(RELEASE_CLOCK)
        assert "anon-" not in json.dumps(report) and "event_id" not in json.dumps(report)

        # The SQL engine and the in-process reference agree on the same stored rows.
        reference = release_comparison(
            lambda window: activation(stored, window, 5, project), ReleaseQuery(**case["query"]), cutoff, 5, project
        )
        assert report == reference, case["name"]

    base = RELEASE_CASES["cases"][0]["query"]
    for invalid in (
        base | {"release": "has space"},
        base | {"release": ""},
        base | {"activation_event": base["start_event"]},
        base | {"days": 0},
        base | {"days": 46},
        base | {"hours": 72},
        base | {"deployed_at": "2026-12-04T00:00:00"},
        base | {"extra": True},
    ):
        assert client.post(path, headers=viewer, json=invalid).status_code == 422


def test_release_comparison_excludes_deleted_subjects_and_setup_receipts(stack, monkeypatch):
    client, _ = stack
    admin = login(client)
    project, browsers = release_project(client, monkeypatch, admin)
    path = f"/v1/projects/{project}/releases/compare"
    monkeypatch.setattr("app.main.utc_now", lambda: RELEASE_CLOCK)
    body = RELEASE_CASES["cases"][0]["query"]
    setup_query = body | {"start_event": "app_opened", "activation_event": "product_viewed"}
    before = client.post(path, headers=admin, json=body).json()
    assert before["status"] == "compared"
    assert client.post(path, headers=admin, json=setup_query).json()["status"] == "insufficient"

    # Setup receipts on both sides of the release would reach the threshold if they leaked into reports.
    setup = f"/v1/projects/{project}/test-receipts"
    for hours in (-30, -20, -10, -5, 5, 10, 20, 30, 40, 50):
        occurred = datetime.fromisoformat(body["deployed_at"]) + timedelta(hours=hours)
        receipt = event("app_opened", project_id=project, properties={}, occurred_at=iso(occurred))
        monkeypatch.setattr("app.main.utc_now", lambda occurred=occurred: occurred + timedelta(seconds=1))
        response = client.post(setup, headers=admin | {"Origin": ORIGIN}, json={"events": [receipt]})
        assert response.json()["results"][0]["status"] == "accepted", response.text
    monkeypatch.setattr("app.main.utc_now", lambda: RELEASE_CLOCK)
    assert client.post(path, headers=admin, json=body).json() == before
    assert client.post(path, headers=admin, json=setup_query).json()["status"] == "insufficient"

    # The visitor at the release instant is a post-release entry that purchased 30 minutes later.
    deleted = client.post(
        f"/v1/projects/{project}/privacy/delete", headers=admin, json={"subject": browsers["anon-rel-at-release"]}
    ).json()
    assert deleted["deleted_events"] == 2
    after = client.post(path, headers=admin, json=body).json()
    assert after["pre"] == before["pre"]
    assert after["post"]["eligible"] == before["post"]["eligible"] - 1
    assert after["post"]["activated"] == before["post"]["activated"] - 1
    assert after["fact"]["source_event_count"] == before["fact"]["source_event_count"] - 2
