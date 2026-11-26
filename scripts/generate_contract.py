"""Regenerate the event contract from the canonical tracking plan."""

import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "packages" / "contracts"
plan = json.loads((root / "tracking-plan.json").read_text())
fields = {
    "schema_version": {"const": plan["version"]},
    "event_id": {
        "type": "string",
        "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    },
    "project_id": {"type": "string", "pattern": "^[a-z0-9][a-z0-9-]{1,47}$"},
    "anonymous_id": {"type": "string", "pattern": "^anon-[a-z0-9-]{1,60}$"},
    "session_id": {"type": "string", "pattern": "^session-[a-z0-9-]{1,56}$"},
    "user_id": {"type": "string", "pattern": "^person-[a-z0-9-]{1,57}$"},
    "occurred_at": {"type": "string", "format": "date-time", "maxLength": 35},
    "consent_category": {"const": "analytics"},
    "event_name": {"enum": list(plan["events"])},
    "properties": {"type": "object"},
}
schema = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "PathStory event envelope",
    "type": "object",
    "additionalProperties": False,
    "required": [key for key in fields if key != "user_id"],
    "properties": fields,
    "allOf": [
        {
            "if": {"properties": {"event_name": {"const": name}}},
            "then": {
                "properties": {
                    "properties": {
                        "type": "object",
                        "properties": event["properties"],
                        "required": list(event["properties"]),
                        "additionalProperties": False,
                    }
                }
            },
        }
        for name, event in plan["events"].items()
    ],
}
(root / "event.schema.json").write_text(json.dumps(schema, indent=2) + "\n")
