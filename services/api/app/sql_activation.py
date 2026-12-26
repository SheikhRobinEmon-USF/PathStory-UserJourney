"""Compute activation timing on indexed PostgreSQL source rows."""

from collections import Counter

from sqlalchemy import text

from .analytics import activation_result, milliseconds
from .db import iso

# Event times are truncated to whole milliseconds and ties are ordered by the byte order of the event ID,
# matching the browser engine. The query returns an aggregate distribution, never visitor identifiers.
FIND_ACTIVATION = text("""
WITH starts AS (
    SELECT anonymous_id, event_id COLLATE "C" AS event_id, occurred_at,
           floor(extract(epoch FROM occurred_at) * 1000)::bigint AS ms,
           envelope -> 'properties' ->> 'category' AS category
    FROM events
    WHERE tenant_id = :tenant AND project_id = :project AND event_name = :start_event
      AND occurred_at < :end
), entries AS (
    SELECT DISTINCT ON (anonymous_id) anonymous_id, event_id, occurred_at, ms, category
    FROM starts
    ORDER BY anonymous_id, ms, event_id
), scored AS (
    SELECT entries.category,
           entries.ms + :window_ms >= :end_ms AS immature,
           CASE WHEN entries.ms + :window_ms < :end_ms THEN (
               SELECT min(candidate.ms) - entries.ms
               FROM (
                   SELECT floor(extract(epoch FROM later.occurred_at) * 1000)::bigint AS ms,
                          later.event_id COLLATE "C" AS event_id
                   FROM events AS later
                   WHERE later.tenant_id = :tenant AND later.project_id = :project
                     AND later.anonymous_id = entries.anonymous_id
                     AND later.event_name = :activation_event
                     AND later.occurred_at >= date_trunc('milliseconds', entries.occurred_at)
                     AND later.occurred_at < date_trunc('milliseconds', entries.occurred_at)
                         + make_interval(secs => (:window_ms + 1) / 1000.0)
               ) AS candidate
               WHERE (candidate.ms > entries.ms OR (candidate.ms = entries.ms AND candidate.event_id > entries.event_id))
                 AND candidate.ms <= entries.ms + :window_ms
           ) END AS duration_ms
    FROM entries
    WHERE entries.ms >= :start_ms
)
SELECT category, immature, duration_ms, count(*) AS entities
FROM scored
GROUP BY category, immature, duration_ms
""")

SOURCE_EVENTS = text("""
SELECT count(*) AS events, max(received_at) AS watermark
FROM events
WHERE tenant_id = :tenant AND project_id = :project AND occurred_at >= :start AND occurred_at < :end
""")


def postgres_activation(db, project, query):
    scope = {"tenant": project.tenant_id, "project": project.id}
    rows = db.execute(
        FIND_ACTIVATION,
        scope
        | {
            "start_event": query.start_event,
            "activation_event": query.activation_event,
            "end": query.end,
            "start_ms": milliseconds(query.start),
            "end_ms": milliseconds(query.end),
            "window_ms": query.hours * 3_600_000,
        },
    ).all()
    entries = Counter(
        {(row.category, row.immature, row.duration_ms): row.entities for row in rows}
    )
    source = db.execute(SOURCE_EVENTS, scope | {"start": query.start, "end": query.end}).one()
    return activation_result(
        entries,
        source.events,
        iso(source.watermark) if source.watermark else None,
        query,
        project.minimum_cohort,
        project.id,
    )
