-- NOT APPLIED - FOR OWNER CHECK
-- Rollback of migrations/016_event_promoter_version.sql (request
-- ARCH-20261217-event-promoter-version r04). So far executed only on throwaway local PostgreSQL 17
-- clusters (tests/sql/event-promoter-version.sql), never on a hosted database.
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
--    list, no WHEN, no arguments, bound to public.backbeat_touch_updated_at();
--  * nothing depends on either column in pg_depend except that column's OWN default: an index
--    (also an expression or partial index), a constraint, a statistics object, a generated column
--    or any other expression, a view, a policy or an UPDATE OF trigger stops the rollback.
--    Function bodies are not tracked by pg_depend: a later plpgsql function that names the column
--    is not seen here.
-- This check is the only barrier for some of these: DROP COLUMN without CASCADE fails on a view or
-- a policy, but silently drops an index, a table constraint or a statistics object that uses the
-- column.
-- Both tables are locked, promoters then events, before these checks and until COMMIT, so nothing can
-- be added between the check and the DROP. Only the target and marker check comes before the locks:
-- a run on the wrong database stops without locking the two tables.
-- Same explicit target as the migration.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
-- Target and marker first, before any lock on the two tables: a run on the wrong database stops here
-- without locking promoters or events. The checks on their shape come after the locks, below.
DO $target$
DECLARE
  target text := pg_catalog.current_setting('backbeat.event_promoter_version_target', true);
  expected_id text;
  expected_environment text;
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
END
$target$;

-- Then the locks, promoters then events, held until COMMIT: no other session can change a table's
-- shape, or write to it, between the checks below and the statements that rely on them. ACCESS
-- EXCLUSIVE is the mode the DROP and ALTER statements need anyway, so no lock is upgraded later.
-- lock_timeout bounds each wait. A missing table fails here (42P01) and nothing is changed.
LOCK TABLE public.promoters IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.events IN ACCESS EXCLUSIVE MODE;
DO $guard$
DECLARE
  touch oid := pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()');
  tbl text;
  rel oid;
  col record;
BEGIN
  IF touch IS NULL THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_TOUCH_FUNCTION_MISSING';
  END IF;

  FOREACH tbl IN ARRAY ARRAY['promoters', 'events'] LOOP
    rel := pg_catalog.to_regclass('public.' || tbl);

    -- Column: exactly timestamptz NOT NULL DEFAULT now().
    SELECT a.attnum, d.oid AS default_oid, a.atttypid, a.atttypmod, a.attnotnull,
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

    -- Trigger: that name, enabled, BEFORE INSERT OR UPDATE FOR EACH ROW, no arguments, touch function.
    -- tgtype bits: ROW 1 + BEFORE 2 + INSERT 4 + UPDATE 16 = 23 (no DELETE, no TRUNCATE).
    IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid = rel AND t.tgname = tbl || '_updated_at' AND NOT t.tgisinternal
          AND t.tgenabled = 'O'
          AND t.tgfoid = touch
          AND t.tgtype = 23
          AND t.tgnargs = 0
          AND pg_catalog.cardinality(t.tgattr::pg_catalog.int2[]) = 0
          AND t.tgqual IS NULL) <> 1 THEN
      RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_TRIGGER_SHAPE_MISMATCH: %', tbl;
    END IF;

    -- Nothing else depends on the column. Only the column's own default row is excluded, by its
    -- oid: a generated column's expression is also a pg_attrdef row and must stop the rollback.
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_depend AS dep
        WHERE dep.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
          AND dep.refobjid = rel AND dep.refobjsubid = col.attnum
          AND NOT (dep.classid = 'pg_catalog.pg_attrdef'::pg_catalog.regclass
                   AND dep.objid = col.default_oid AND dep.objsubid = 0)) THEN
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
