-- NOT APPLIED - FOR OWNER CHECK
-- Post-apply verification of migrations/016_event_promoter_version.sql (request
-- ARCH-20261217-event-promoter-version r04). So far executed only on throwaway local PostgreSQL 17
-- clusters (tests/sql/event-promoter-version.sql), never on a hosted database. For the staging
-- SQL editor (one paste), run by Alberto after the migration and before the app PR is merged.
--
-- One explicit transaction, BEGIN to ROLLBACK, never committed: a synthetic workspace, promoter and
-- event, and the short disabling of the two triggers, are all undone. No existing row is read or
-- changed. It stops at the first error: a failed check raises
-- EVENT_PROMOTER_VERSION_VERIFY_FAILED with the check's name, and nothing after it runs.
-- Outcome:
--  * success: the SELECT before the ROLLBACK returns "SUMMARY | ALL PASS | pass=11 ..." and one row
--    per check. The report setting is local to this transaction, so it can only be this run's;
--  * failure: the error message is the outcome and there is no report. Do not merge the app PR. The
--    transaction is aborted and cannot commit; if the client keeps the session open, send ROLLBACK;.
-- With psql use -v ON_ERROR_STOP=1.
--
-- It proves, on both tables:
--  * stamp on insert: a row inserted with updated_at = 'infinity' stores now() instead;
--  * the row then holds an old token (2000-01-01), different from now(). The trigger overrides every
--    written value, so preparing it needs that table's trigger disabled, only here, and enabled
--    again before the next step;
--  * update replaces the token: an UPDATE filtered on the old token, not sending updated_at (the
--    app's save), matches one row and stores now(). An UPDATE that kept the old token fails here;
--  * the old token then updates nothing: zero rows, values unchanged;
--  * the new token updates one row, and a value sent for updated_at (infinity) is overridden.
-- Limit: now() is the transaction time, so the token does not move again within this transaction.
-- Locks: SHARE ROW EXCLUSIVE on promoters, then events (what DISABLE TRIGGER takes), until the
-- ROLLBACK: reads continue; writes to the two tables wait for it, so no other session ever writes
-- while a trigger is off. The target and marker check comes before these locks: a run on the wrong
-- database stops without taking them.
-- Runs as the owner of the tables. RLS and grants are not exercised here (unchanged by the
-- migration). Same explicit target as the migration, set before this file:
--   SET backbeat.event_promoter_version_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
BEGIN;
-- Before the DO blocks: a statement_timeout set inside one would not apply to the block itself.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
-- Target and marker first, before any lock on the two tables: a run on the wrong database stops here
-- without locking promoters or events. The checks come after the locks, below.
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
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL
     OR (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.runtime_environment
       WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE) THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_MARKER_MISMATCH';
  END IF;
END
$target$;

LOCK TABLE public.promoters IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.events IN SHARE ROW EXCLUSIVE MODE;
DO $verify$
DECLARE
  results text[] := ARRAY[]::text[];
  old_token constant timestamptz := '2000-01-01T00:00:00Z';
  new_token timestamptz;
  stored timestamptz;
  ws uuid;
  promoter uuid;
  event uuid;
  label text;
  affected bigint;
BEGIN
  -- Shape: the trigger definition the rollback also requires (tgtype 23 = ROW, BEFORE, INSERT, UPDATE).
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t
      WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgtype = 23 AND t.tgnargs = 0
        AND pg_catalog.cardinality(t.tgattr::pg_catalog.int2[]) = 0 AND t.tgqual IS NULL
        AND t.tgfoid = pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()')
        AND (t.tgrelid, t.tgname) IN (
          ('public.promoters'::pg_catalog.regclass, 'promoters_updated_at'),
          ('public.events'::pg_catalog.regclass, 'events_updated_at'))) <> 2 THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: shape: promoters_updated_at / events_updated_at missing or different';
  END IF;
  results := results || 'shape|both triggers enabled, BEFORE INSERT OR UPDATE, no arguments, touch function'::text;

  -- created_by NULL: the test workspace belongs to no user, whatever auth.uid() returns.
  INSERT INTO public.workspaces (name, created_by) VALUES ('BB VERIFY event promoter version', NULL)
    RETURNING id INTO ws;

  -- promoters
  INSERT INTO public.promoters (workspace_id, name, updated_at)
    VALUES (ws, 'BB VERIFY promoter', 'infinity')
    RETURNING id, updated_at INTO promoter, stored;
  IF stored IS DISTINCT FROM pg_catalog.now() THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: promoters: stamp on insert (sent infinity, stored %)', stored;
  END IF;
  results := results || ('promoters: stamp on insert|sent infinity, stored ' || stored::text);

  -- Put an old token in the row. Only possible with the trigger off; undone by the final ROLLBACK
  -- even if the ENABLE below is never reached.
  ALTER TABLE public.promoters DISABLE TRIGGER promoters_updated_at;
  UPDATE public.promoters SET updated_at = old_token WHERE id = promoter;
  ALTER TABLE public.promoters ENABLE TRIGGER promoters_updated_at;
  SELECT updated_at INTO stored FROM public.promoters WHERE id = promoter;
  IF stored IS DISTINCT FROM old_token OR stored = pg_catalog.now()
     OR (SELECT tgenabled FROM pg_catalog.pg_trigger
         WHERE tgrelid = 'public.promoters'::pg_catalog.regclass AND tgname = 'promoters_updated_at') IS DISTINCT FROM 'O' THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: promoters: old token not prepared (stored %)', stored;
  END IF;
  results := results || ('promoters: row holds an old token|stored ' || stored::text || ', trigger enabled again');

  -- The app's save: filtered on the token it read, updated_at not sent.
  UPDATE public.promoters SET notes = 'BB VERIFY first save'
    WHERE id = promoter AND updated_at = old_token;
  GET DIAGNOSTICS affected = ROW_COUNT;
  SELECT updated_at INTO new_token FROM public.promoters WHERE id = promoter;
  IF affected <> 1 OR new_token IS DISTINCT FROM pg_catalog.now() THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: promoters: update replaces the token (rows=%, stored %)', affected, new_token;
  END IF;
  results := results || ('promoters: update replaces the token|rows=1, ' || old_token::text || ' -> ' || new_token::text);

  UPDATE public.promoters SET name = 'BB VERIFY stale'
    WHERE id = promoter AND updated_at = old_token;
  GET DIAGNOSTICS affected = ROW_COUNT;
  SELECT name INTO label FROM public.promoters WHERE id = promoter;
  IF affected <> 0 OR label IS DISTINCT FROM 'BB VERIFY promoter' THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: promoters: old token updates nothing (rows=%, name %)', affected, label;
  END IF;
  results := results || ('promoters: old token updates nothing|rows=0, name unchanged')::text;

  -- The new token matches one row; a value sent for updated_at is overridden.
  UPDATE public.promoters SET name = 'BB VERIFY current', updated_at = 'infinity'
    WHERE id = promoter AND updated_at = new_token;
  GET DIAGNOSTICS affected = ROW_COUNT;
  SELECT name, updated_at INTO label, stored FROM public.promoters WHERE id = promoter;
  IF affected <> 1 OR label IS DISTINCT FROM 'BB VERIFY current' OR stored IS DISTINCT FROM pg_catalog.now() THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: promoters: new token updates one row (rows=%, stored %)', affected, stored;
  END IF;
  results := results || ('promoters: new token updates one row|rows=1, sent infinity, stored ' || stored::text);

  -- events
  -- Standalone event: booking_id NULL, so the 008 booking guards do not apply.
  INSERT INTO public.events (workspace_id, title, date, promoter_id, updated_at)
    VALUES (ws, 'BB VERIFY event', CURRENT_DATE + 30, promoter, 'infinity')
    RETURNING id, updated_at INTO event, stored;
  IF stored IS DISTINCT FROM pg_catalog.now() THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: events: stamp on insert (sent infinity, stored %)', stored;
  END IF;
  results := results || ('events: stamp on insert|sent infinity, stored ' || stored::text);

  -- Put an old token in the row. Only possible with the trigger off; undone by the final ROLLBACK
  -- even if the ENABLE below is never reached.
  ALTER TABLE public.events DISABLE TRIGGER events_updated_at;
  UPDATE public.events SET updated_at = old_token WHERE id = event;
  ALTER TABLE public.events ENABLE TRIGGER events_updated_at;
  SELECT updated_at INTO stored FROM public.events WHERE id = event;
  IF stored IS DISTINCT FROM old_token OR stored = pg_catalog.now()
     OR (SELECT tgenabled FROM pg_catalog.pg_trigger
         WHERE tgrelid = 'public.events'::pg_catalog.regclass AND tgname = 'events_updated_at') IS DISTINCT FROM 'O' THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: events: old token not prepared (stored %)', stored;
  END IF;
  results := results || ('events: row holds an old token|stored ' || stored::text || ', trigger enabled again');

  -- The app's save: filtered on the token it read, updated_at not sent.
  UPDATE public.events SET location = 'BB VERIFY first save'
    WHERE id = event AND updated_at = old_token;
  GET DIAGNOSTICS affected = ROW_COUNT;
  SELECT updated_at INTO new_token FROM public.events WHERE id = event;
  IF affected <> 1 OR new_token IS DISTINCT FROM pg_catalog.now() THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: events: update replaces the token (rows=%, stored %)', affected, new_token;
  END IF;
  results := results || ('events: update replaces the token|rows=1, ' || old_token::text || ' -> ' || new_token::text);

  UPDATE public.events SET title = 'BB VERIFY stale'
    WHERE id = event AND updated_at = old_token;
  GET DIAGNOSTICS affected = ROW_COUNT;
  SELECT title INTO label FROM public.events WHERE id = event;
  IF affected <> 0 OR label IS DISTINCT FROM 'BB VERIFY event' THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: events: old token updates nothing (rows=%, title %)', affected, label;
  END IF;
  results := results || ('events: old token updates nothing|rows=0, title unchanged')::text;

  -- The new token matches one row; a value sent for updated_at is overridden.
  UPDATE public.events SET title = 'BB VERIFY current', updated_at = 'infinity'
    WHERE id = event AND updated_at = new_token;
  GET DIAGNOSTICS affected = ROW_COUNT;
  SELECT title, updated_at INTO label, stored FROM public.events WHERE id = event;
  IF affected <> 1 OR label IS DISTINCT FROM 'BB VERIFY current' OR stored IS DISTINCT FROM pg_catalog.now() THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: events: new token updates one row (rows=%, stored %)', affected, stored;
  END IF;
  results := results || ('events: new token updates one row|rows=1, sent infinity, stored ' || stored::text);

  -- Local to this transaction: gone after the ROLLBACK.
  PERFORM pg_catalog.set_config('backbeat.event_promoter_version_report',
    pg_catalog.array_to_string(results, E'\n'), true);
END
$verify$;
-- This run's outcome, before the ROLLBACK. Reached only if every check passed.
WITH lines AS (
  SELECT ordinality AS ord, split_part(line, '|', 1) AS item, split_part(line, '|', 2) AS detail
  FROM unnest(string_to_array(nullif(current_setting('backbeat.event_promoter_version_report', true), ''), E'\n'))
    WITH ORDINALITY AS r(line, ordinality)
)
SELECT 0 AS ord, 'SUMMARY' AS item, CASE WHEN count(*) = 11 THEN 'ALL PASS' ELSE 'INCOMPLETE' END AS result,
       'pass=' || count(*) || ' of 11, run at ' || now()::text AS detail
FROM lines
UNION ALL
SELECT ord, item, 'PASS', detail FROM lines
ORDER BY ord;
ROLLBACK;
