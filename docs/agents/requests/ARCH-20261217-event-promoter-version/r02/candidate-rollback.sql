-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Rollback of candidate-migration.sql, request ARCH-20261217-event-promoter-version r02. Not a file
-- of this repository's ops/ tree; if approved it is committed as
-- ops/supabase/event-promoter-version/rollback.sql. No database has run it.
--
-- ORDER INSIDE THIS FILE MATTERS: both triggers are dropped FIRST, then both columns. The touch
-- function assigns NEW.updated_at; with a trigger still attached and its column gone, every UPDATE
-- of the table would fail. Both steps are in one transaction, so no intermediate state is visible.
-- public.backbeat_touch_updated_at() is NOT dropped: artists, bookings and booking_payments use it.
--
-- Safe after rows were updated: the migration rewrote no data, and the rollback discards only
-- the version tokens (events.updated_at, promoters.updated_at). Every other column of every row,
-- including edits saved while the migration was live, is kept. No row is deleted.
-- DROP COLUMN is used without CASCADE: if anything created later depends on either column (a view,
-- an index, a constraint, a function's declared type), the statement fails and the whole rollback
-- is undone, rather than removing that object silently.
--
-- App order: first redeploy an app version that does not read or send updated_at for events and
-- promoters (the version before the app PR). With this rollback applied and that app PR still
-- live, the event and promoter pages fail to load (the select names a missing column).
-- Same explicit target as the migration. Refuses unless the full migration shape is present.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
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
  -- Exactly the migration's shape: both columns and both triggers on the touch function.
  IF (SELECT pg_catalog.count(*) FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name IN ('events', 'promoters') AND column_name = 'updated_at') <> 2
    OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger
      WHERE NOT tgisinternal
        AND tgfoid = pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()')
        AND (tgrelid, tgname) IN (
          ('public.events'::pg_catalog.regclass, 'events_updated_at'),
          ('public.promoters'::pg_catalog.regclass, 'promoters_updated_at'))) <> 2 THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_NOT_PRESENT_OR_PARTIAL';
  END IF;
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
