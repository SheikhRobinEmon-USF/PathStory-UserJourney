"""Compute funnel counts on indexed PostgreSQL source rows."""

from sqlalchemy import text

from .analytics import funnel_result
from .db import iso

FIND_REPORT = text("""
WITH project_events AS NOT MATERIALIZED (
    SELECT anonymous_id, event_id, event_name, occurred_at, received_at,
           CASE WHEN :segment <> 'all' THEN envelope -> 'properties' ->> 'category' END AS category
    FROM events
    WHERE tenant_id = :tenant AND project_id = :project AND occurred_at >= :start AND occurred_at < :end
), neighbors AS (
    SELECT *,
           CASE WHEN :entity = 'session' AND occurred_at - lag(occurred_at) OVER journey >= interval '30 minutes'
                THEN 1 ELSE 0 END AS new_session
    FROM project_events
    WINDOW journey AS (PARTITION BY anonymous_id ORDER BY occurred_at, event_id)
), sequence AS (
    SELECT *,
           sum(new_session) OVER (PARTITION BY anonymous_id ORDER BY occurred_at, event_id ROWS UNBOUNDED PRECEDING)
               AS session_index
    FROM neighbors
), groups AS (
    SELECT count(*) AS event_count, max(received_at) AS last_receipt, bool_or(event_name = :first) AS has_start,
        array_agg(event_name::text ORDER BY occurred_at, event_id) AS names,
        array_agg(extract(epoch FROM occurred_at)::double precision ORDER BY occurred_at, event_id) AS stamps,
        array_agg(category ORDER BY occurred_at, event_id) AS categories
    FROM sequence
    GROUP BY anonymous_id, session_index
), histogram AS (
    SELECT CASE
               WHEN NOT has_start THEN 0
               WHEN names = CAST(:steps AS text[])
                    AND (:segment = 'all' OR categories[1] = :segment)
                    AND stamps[1] + :seconds < :cutoff
                    AND stamps[cardinality(stamps)] <= stamps[1] + :seconds
                   THEN cardinality(names)
               ELSE pathstory_funnel_score(names, stamps, categories, CAST(:steps AS text[]),
                    :seconds, :cutoff, :segment)
           END AS score,
           count(*) AS groups, sum(event_count) AS events, max(last_receipt) AS watermark
    FROM groups
    GROUP BY 1
)
SELECT coalesce(jsonb_object_agg(score, groups), '{}'::jsonb) AS counts,
       coalesce(sum(events), 0)::bigint AS events, max(watermark) AS watermark
FROM histogram
""")


def postgres_funnel(db, project, query):
    # Each starter is inside the report window. Events before it can only name the first session and
    # cannot change the inactivity gaps among the events being scored.
    result = db.execute(
        FIND_REPORT,
        {
            "tenant": project.tenant_id,
            "project": project.id,
            "start": query.start,
            "end": query.end,
            "entity": query.entity,
            "segment": query.segment,
            "first": query.steps[0],
            "steps": query.steps,
            "seconds": query.minutes * 60.0,
            "cutoff": query.end.timestamp(),
        },
    ).one()
    counts = [
        sum(result.counts.get(str(score), 0) for score in range(step, len(query.steps) + 1))
        for step in range(1, len(query.steps) + 1)
    ]
    watermark = iso(result.watermark) if result.watermark else None
    return funnel_result(
        counts,
        result.counts.get("-1", 0),
        result.events,
        watermark,
        query,
        project.minimum_cohort,
        project.id,
    )
