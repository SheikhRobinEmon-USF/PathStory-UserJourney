"""Score an ordered funnel once per visitor or session inside PostgreSQL."""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

CREATE_FUNCTION = """
CREATE FUNCTION pathstory_funnel_score(
    names text[], stamps double precision[], categories text[], steps text[],
    seconds double precision, cutoff double precision, segment text
) RETURNS integer LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
    first_index integer;
    next_index integer;
    best integer := 0;
    reached integer;
    total_steps integer := cardinality(steps);
    size integer := cardinality(names);
    deadline double precision;
    immature boolean := false;
BEGIN
    FOR first_index IN 1..size LOOP
        CONTINUE WHEN names[first_index] <> steps[1];
        CONTINUE WHEN segment <> 'all' AND categories[first_index] IS DISTINCT FROM segment;
        deadline := stamps[first_index] + seconds;
        IF deadline >= cutoff THEN
            immature := true;
            CONTINUE;
        END IF;
        reached := 1;
        FOR next_index IN first_index+1..size LOOP
            EXIT WHEN stamps[next_index] > deadline;
            IF names[next_index] = steps[reached+1] THEN
                reached := reached + 1;
                EXIT WHEN reached = total_steps;
            END IF;
        END LOOP;
        best := greatest(best, reached);
        EXIT WHEN best = total_steps;
    END LOOP;
    IF best = 0 AND immature THEN
        RETURN -1;
    END IF;
    RETURN best;
END;
$$;
"""


def upgrade() -> None:
    op.execute(CREATE_FUNCTION)


def downgrade() -> None:
    op.execute(
        "DROP FUNCTION pathstory_funnel_score(text[], double precision[], text[], text[], double precision, double precision, text)"
    )
