-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Request ARCH-20261217-event-promoter-version r04. This file is part of the request package, not a
-- migration of this repository: it is not under migrations/ and must not be run until Alberto
-- approves these exact bytes, the staging target and the order. So far executed only on a
-- throwaway local PostgreSQL 17 cluster (EVIDENCE E12), never on a hosted database.
-- If approved, it is committed as migrations/016_event_promoter_version.sql: 016 proposed, not
-- reserved until the file enters migrations/. Whichever of F4 (PR #99, candidate 017) and PR #94
-- is applied first takes the lower number.
--
-- Owner proposal 2026-12-18 (Alberto): 1a (token = database-maintained updated_at with the
-- existing touch trigger), 2d (events and promoters here; artists, payment edit and transport
-- in a separate app-only PR), 3a (DEFAULT now() at migration time, no row rewritten),
-- 4a (fail closed), 5a (this migration on staging first, then the app PR), 6a (r02).
-- Owner review of r02 (r03 changes): the triggers stamp INSERT as well as UPDATE; the guard no
-- longer requires bookings_updated_at; the exact function-body check stays.
-- Owner review of r03 (r04 change): the forward is accepted; for consistency with the rollback it
-- now locks promoters, then events, before the checks and holds both locks until COMMIT.
--
-- What it changes, copying the column of migration 001 (bookings.updated_at at 001:122) and its
-- later reuse on booking_payments (007:155):
--  * events.updated_at and promoters.updated_at: timestamptz NOT NULL DEFAULT pg_catalog.now().
--    Existing rows get the value of now() for this transaction (the migration's start time). On
--    PostgreSQL 11+ (staging: 17.11) a non-volatile default is stored once, so no row is
--    rewritten (decision 3a).
--  * Triggers events_updated_at and promoters_updated_at: BEFORE INSERT OR UPDATE, FOR EACH ROW,
--    executing the existing public.backbeat_touch_updated_at() (001:165-173). Unlike
--    bookings_updated_at (001:176-177, BEFORE UPDATE only), INSERT is covered too: otherwise a
--    client with the table INSERT grant chooses the initial token, and a value such as
--    'infinity' is not a token the app accepts, so the row could never be saved from the editor
--    (fail closed, 4a). The function is reused, not created or replaced: its body and its ACL
--    (REVOKE ALL FROM PUBLIC, anon, authenticated) stay as 001 left them. Every INSERT and every
--    UPDATE of a row, from any writer (the app, the 008 cancellation cascade, the ON DELETE SET
--    NULL of a deleted artist or promoter), sets updated_at to now(), overriding any value the
--    writer sent.
--  * now() is the transaction time: two writes to the same row in one transaction get the same
--    token. The app writes each row once per transaction, so a token still moves on every save.
-- What it does not change: no grant, role, policy or RLS. The 001 table grants (SELECT, INSERT,
-- UPDATE, DELETE to authenticated, 001:203-204) and the FOR ALL active-member policies
-- (001:248-253) cover the new columns as they cover every other column; no column grant is
-- added. No existing column, constraint, trigger or function is altered. No other table.
-- Deletion is unchanged (owner, r02 question 1): a delete carries no token, as for bookings.
-- On events the existing BEFORE triggers (events_enforce_booking on INSERT and UPDATE OF
-- booking_id, workspace_id; events_keep_cancelled on UPDATE OF status, booking_id; 008) fire
-- before events_updated_at (alphabetical order); a refusal there still writes nothing.
--
-- Preconditions (the guard refuses otherwise):
--  * explicit target and its single synthetic marker row (as 008 and 015);
--  * public.events and public.promoters exist (the LOCK statements fail otherwise);
--  * public.backbeat_touch_updated_at() exists with exactly the 001 body (md5 of prosrc; owner:
--    the hash matches on staging);
--  * neither updated_at column nor either new trigger exists yet (no partial state).
-- Requires 001; written against the 008 shape of events (its triggers are left untouched).
-- Independent of 009-015: it reads and writes nothing they own.
-- Explicit target:
--   SET backbeat.event_promoter_version_target = 'development';                 -- synthetic local
--   SET backbeat.event_promoter_version_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging (backbeat-staging)
-- Production has no marker table and is not an allowed target of this file.
-- Verify: candidate-verify.sql (rolled back). Rollback: candidate-rollback.sql, only after the app
-- PR that uses the token has been removed from the deployed app.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
-- Locks first, promoters then events, held until COMMIT: no other session can change a table's
-- shape, or write to it, between the checks below and the statements that rely on them. ACCESS
-- EXCLUSIVE is the mode the ALTER TABLE statements need anyway, so no lock is upgraded later.
-- lock_timeout bounds each wait. A missing table fails here (42P01) and nothing is changed.
LOCK TABLE public.promoters IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.events IN ACCESS EXCLUSIVE MODE;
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
  -- Reuse only the function this repository holds (001:165-172, body byte for byte).
  IF (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc
      WHERE oid = pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()')
        AND prorettype = 'pg_catalog.trigger'::pg_catalog.regtype)
       IS DISTINCT FROM 'ae8bee386e572d0d47bc511145201666' THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_TOUCH_FUNCTION_NOT_001';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name IN ('events', 'promoters') AND column_name = 'updated_at')
    OR EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
      WHERE tgrelid IN ('public.events'::pg_catalog.regclass, 'public.promoters'::pg_catalog.regclass)
        AND tgname IN ('events_updated_at', 'promoters_updated_at')) THEN
    RAISE EXCEPTION 'EVENT_PROMOTER_VERSION_ALREADY_PRESENT';
  END IF;
END
$guard$;

-- Both tables are already locked (see above).
ALTER TABLE public.promoters
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog.now();
ALTER TABLE public.events
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog.now();

CREATE TRIGGER promoters_updated_at BEFORE INSERT OR UPDATE ON public.promoters
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at();
CREATE TRIGGER events_updated_at BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at();

NOTIFY pgrst, 'reload schema';
COMMIT;
