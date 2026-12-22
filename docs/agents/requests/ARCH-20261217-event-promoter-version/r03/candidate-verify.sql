-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Post-apply verification of candidate-migration.sql, request ARCH-20261217-event-promoter-version
-- r03. Not a file of this repository's ops/ tree; if approved it is committed as
-- ops/supabase/event-promoter-version/verify.sql. No database has run it. For the staging SQL
-- editor (one paste), run by Alberto after the migration and before the app PR.
--
-- Everything it writes is inside a block that always ends with an exception, so PostgreSQL rolls
-- it back: a synthetic workspace, promoter and event are created and nothing is left behind, even
-- when the editor runs the script in autocommit. No existing row is read or changed. The report
-- leaves the block through a session setting and is the result of the final SELECT:
--   first row "SUMMARY | ALL PASS | pass=9 fail=0 skip=0", then one row per check.
-- "FAILED" or "INCOMPLETE" in the summary means do not merge the app PR.
--
-- It proves, on both tables:
--  * stamp on insert: a row inserted with updated_at = 'infinity' stores now() instead;
--  * stamp on update: an UPDATE that sends updated_at = '2000-01-01' stores now() instead;
--  * an old token updates nothing: an UPDATE filtered on a token the row no longer holds
--    (one microsecond before the current one, i.e. an earlier version) matches zero rows and the
--    row keeps its values;
--  * the current token matches: the same UPDATE filtered on the stored token matches one row.
-- Limit: now() is the transaction time, so inside this one transaction the insert and the update
-- get the same value; the script proves that the trigger overrides every written value, not that
-- two separate transactions get different values (that follows from now() itself).
-- Runs as the database owner; the triggers fire for every role, so no role switch is needed.
-- RLS and grants are not exercised here (unchanged by the migration).
-- Same explicit target as the migration:
--   SET backbeat.event_promoter_version_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
DO $verify$
DECLARE
  target text := pg_catalog.current_setting('backbeat.event_promoter_version_target', true);
  expected_id text;
  expected_environment text;
  results text[] := ARRAY[]::text[];
  ws uuid;
  promoter uuid;
  event uuid;
  token timestamptz;
  stored timestamptz;
  stored_name text;
  stored_title text;
  affected bigint;
BEGIN
  PERFORM pg_catalog.set_config('backbeat.event_promoter_version_report', '', false);
  PERFORM pg_catalog.set_config('lock_timeout', '3s', true);
  PERFORM pg_catalog.set_config('statement_timeout', '15s', true);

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

  -- Shape present (same trigger definition the rollback requires: tgtype 23 = ROW, BEFORE,
  -- INSERT, UPDATE).
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t
      WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgtype = 23
        AND t.tgfoid = pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()')
        AND (t.tgrelid, t.tgname) IN (
          ('public.events'::pg_catalog.regclass, 'events_updated_at'),
          ('public.promoters'::pg_catalog.regclass, 'promoters_updated_at'))) = 2 THEN
    results := results || 'PASS|shape|both triggers enabled, BEFORE INSERT OR UPDATE, touch function'::text;
  ELSE
    results := results || 'FAIL|shape|events_updated_at / promoters_updated_at missing or not BEFORE INSERT OR UPDATE'::text;
  END IF;

  BEGIN
    INSERT INTO public.workspaces (name) VALUES ('BB VERIFY event promoter version')
      RETURNING id INTO ws;

    -- Promoters.
    INSERT INTO public.promoters (workspace_id, name, updated_at)
      VALUES (ws, 'BB VERIFY promoter', 'infinity')
      RETURNING id, updated_at INTO promoter, stored;
    results := results || (CASE WHEN stored = pg_catalog.now() THEN 'PASS' ELSE 'FAIL' END
      || '|promoters: stamp on insert|sent infinity, stored ' || stored::text);

    UPDATE public.promoters SET notes = 'BB VERIFY', updated_at = '2000-01-01T00:00:00Z'
      WHERE id = promoter RETURNING updated_at INTO stored;
    results := results || (CASE WHEN stored = pg_catalog.now() THEN 'PASS' ELSE 'FAIL' END
      || '|promoters: stamp on update|sent 2000-01-01, stored ' || stored::text);

    token := stored;
    UPDATE public.promoters SET name = 'BB VERIFY stale'
      WHERE id = promoter AND updated_at = token - interval '1 microsecond';
    GET DIAGNOSTICS affected = ROW_COUNT;
    SELECT name INTO stored_name FROM public.promoters WHERE id = promoter;
    results := results || (CASE WHEN affected = 0 AND stored_name = 'BB VERIFY promoter' THEN 'PASS' ELSE 'FAIL' END
      || '|promoters: old token updates nothing|rows=' || affected || ' name=' || stored_name);

    UPDATE public.promoters SET name = 'BB VERIFY current'
      WHERE id = promoter AND updated_at = token;
    GET DIAGNOSTICS affected = ROW_COUNT;
    results := results || (CASE WHEN affected = 1 THEN 'PASS' ELSE 'FAIL' END
      || '|promoters: current token updates|rows=' || affected);

    -- Events (standalone: booking_id NULL, so the 008 booking gate does not apply).
    INSERT INTO public.events (workspace_id, title, date, promoter_id, updated_at)
      VALUES (ws, 'BB VERIFY event', CURRENT_DATE + 30, promoter, 'infinity')
      RETURNING id, updated_at INTO event, stored;
    results := results || (CASE WHEN stored = pg_catalog.now() THEN 'PASS' ELSE 'FAIL' END
      || '|events: stamp on insert|sent infinity, stored ' || stored::text);

    UPDATE public.events SET location = 'BB VERIFY', updated_at = '2000-01-01T00:00:00Z'
      WHERE id = event RETURNING updated_at INTO stored;
    results := results || (CASE WHEN stored = pg_catalog.now() THEN 'PASS' ELSE 'FAIL' END
      || '|events: stamp on update|sent 2000-01-01, stored ' || stored::text);

    token := stored;
    UPDATE public.events SET title = 'BB VERIFY stale'
      WHERE id = event AND updated_at = token - interval '1 microsecond';
    GET DIAGNOSTICS affected = ROW_COUNT;
    SELECT title INTO stored_title FROM public.events WHERE id = event;
    results := results || (CASE WHEN affected = 0 AND stored_title = 'BB VERIFY event' THEN 'PASS' ELSE 'FAIL' END
      || '|events: old token updates nothing|rows=' || affected || ' title=' || stored_title);

    UPDATE public.events SET title = 'BB VERIFY current'
      WHERE id = event AND updated_at = token;
    GET DIAGNOSTICS affected = ROW_COUNT;
    results := results || (CASE WHEN affected = 1 THEN 'PASS' ELSE 'FAIL' END
      || '|events: current token updates|rows=' || affected);

    RAISE EXCEPTION 'BB_VERIFY_ROLLBACK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'BB_VERIFY_ROLLBACK' THEN
      results := results || ('FAIL|verification aborted|' || SQLSTATE || ' ' || SQLERRM);
    END IF;
  END;

  -- Everything written above is rolled back. The report leaves the block through a session
  -- setting, because the SQL editor shows only the result of the last statement.
  PERFORM pg_catalog.set_config('backbeat.event_promoter_version_report',
    pg_catalog.array_to_string(results, E'\n'), false);
END
$verify$;
WITH lines AS (
  SELECT ordinality AS ord, split_part(line, '|', 1) AS result,
         split_part(line, '|', 2) AS item, split_part(line, '|', 3) AS detail
  FROM unnest(string_to_array(nullif(current_setting('backbeat.event_promoter_version_report', true), ''), E'\n'))
    WITH ORDINALITY AS r(line, ordinality)
)
SELECT 0 AS ord, 'SUMMARY' AS item,
       CASE WHEN count(*) = 0 OR count(*) FILTER (WHERE result = 'FAIL') > 0 THEN 'FAILED'
            WHEN count(*) FILTER (WHERE result = 'SKIP') > 0 THEN 'INCOMPLETE'
            WHEN count(*) FILTER (WHERE result = 'PASS') <> 9 THEN 'INCOMPLETE'
            ELSE 'ALL PASS' END AS result,
       'pass=' || count(*) FILTER (WHERE result = 'PASS') || ' fail=' || count(*) FILTER (WHERE result = 'FAIL')
         || ' skip=' || count(*) FILTER (WHERE result = 'SKIP') AS detail
FROM lines
UNION ALL
SELECT ord, item, result, detail FROM lines
ORDER BY ord;
