-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Rollback of candidate-migration.sql, request ARCH-20261217-event-promoter-version r03. Not a file
-- of this repository's ops/ tree; if approved it is committed as
-- ops/supabase/event-promoter-version/rollback.sql. No database has run it.
--
-- RUN ONLY AFTER THE APP PR THAT USES THE TOKEN HAS BEEN REMOVED: first redeploy an app version
-- that does not read or send updated_at for events and promoters (the version before that app
-- PR), then run this file. With this rollback applied and that app PR still deployed, the event
-- and promoter pages fail to load (the select names a missing column). The guard below cannot
-- see which app is deployed; this order is the operator's responsibility.
--
-- ORDER INSIDE THIS FILE MATTERS: both triggers are dropped FIRST, then both columns. The touch
-- function assigns NEW.updated_at; with a trigger still attached and its column gone, every INSERT
-- and UPDATE of the table would fail. Both steps are in one transaction, so no intermediate state
-- is visible. public.backbeat_touch_updated_at() is NOT dropped: artists, bookings and
-- booking_payments use it.
--
-- Safe after rows were written: the migration rewrote no data, and the rollback discards only
-- the version tokens (events.updated_at, promoters.updated_at). Every other column of every row,
-- including rows created and edits saved while the migration was live, is kept. No row is deleted.
--
-- The guard aborts unless the database holds exactly the migration's shape, on both tables:
--  * column updated_at: timestamptz, NOT NULL, DEFAULT now();
--  * trigger <table>_updated_at: enabled (O), BEFORE INSERT OR UPDATE FOR EACH ROW, no column
--    list, no WHEN, bound to public.backbeat_touch_updated_at();
--  * no other object depends on either column (view, index, constraint, policy, statistics,
--    UPDATE OF trigger...; pg_depend, the column default excepted). Function bodies are not
--    tracked by pg_depend: a later plpgsql function that names the column is not seen here.
-- DROP COLUMN is also used without CASCADE, as a second barrier: if a dependent object appears
-- anyway, the statement fails and the whole rollback is undone.
-- Same explicit target as the migration.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.event_promoter_version_target', true);
  expected_id text;
  expected_environment text;
  touch oid := pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()');
  tbl text;
  rel oid;
  col record;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_MARKER_MISMATCH';
  END IF;
  IF touch IS NULL THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_TOUCH_FUNCTION_MISSING';
  END IF;

  FOREACH tbl IN ARRAY ARRAY['events', 'promoters'] LOOP
    rel := pg_catalog.to_regclass('public.' || tbl);
    IF rel IS NULL THEN
      RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_TABLE_MISSING: %', tbl;
    END IF;

    -- Column: exactly timestamptz NOT NULL DEFAULT now().
    SELECT a.attnum, a.atttypid, a.atttypmod, a.attnotnull,
           pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default_expr
      INTO col
      FROM pg_catalog.pg_attribute AS a
      LEFT JOIN pg_catalog.pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = rel AND a.attname = 'updated_at' AND NOT a.attisdropped;
    IF NOT FOUND
       OR col.atttypid <> 'pg_catalog.timestamptz'::pg_catalog.regtype
       OR col.atttypmod <> -1
       OR NOT col.attnotnull
       OR col.default_expr IS DISTINCT FROM 'now()' THEN
      RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_COLUMN_SHAPE_MISMATCH: %', tbl;
    END IF;

    -- Trigger: exactly one, enabled, BEFORE INSERT OR UPDATE FOR EACH ROW on the touch function.
    -- tgtype bits: ROW 1 + BEFORE 2 + INSERT 4 + UPDATE 16 = 23 (no DELETE, no TRUNCATE).
    IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid = rel AND t.tgname = tbl || '_updated_at' AND NOT t.tgisinternal
          AND t.tgenabled = 'O'
          AND t.tgfoid = touch
          AND t.tgtype = 23
          AND pg_catalog.cardinality(t.tgattr::pg_catalog.int2[]) = 0
          AND t.tgqual IS NULL) <> 1 THEN
      RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_TRIGGER_SHAPE_MISMATCH: %', tbl;
    END IF;

    -- Nothing else depends on the column (its own default excepted).
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_depend AS dep
        WHERE dep.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
          AND dep.refobjid = rel AND dep.refobjsubid = col.attnum
          AND dep.classid <> 'pg_catalog.pg_attrdef'::pg_catalog.regclass) THEN
      RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_COLUMN_HAS_DEPENDENTS: %', tbl;
    END IF;
  END LOOP;
END
$guard$;

-- 1. Triggers first.
DROP TRIGGER events_updated_at ON public.events;
DROP TRIGGER promoters_updated_at ON public.promoters;
-- 2. Then the columns (the tokens only).
ALTER TABLE public.events DROP COLUMN updated_at;
ALTER TABLE public.promoters DROP COLUMN updated_at;

NOTIFY pgrst, 'reload schema';
COMMIT;
