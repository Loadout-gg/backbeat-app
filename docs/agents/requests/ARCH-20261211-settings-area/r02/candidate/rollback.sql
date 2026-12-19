-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Non-destructive rollback of candidate/workspace_settings.sql (request ARCH-20261211-settings-area
-- r02, phase A). Redeploy the app version that does not read workspace_settings FIRST: the phase A
-- app fails closed when it cannot read the settings (SPEC-PHASE-A.md section 7).
-- Closes the table to members: revokes every member privilege on workspace_settings and EXECUTE on
-- the role helper. KEEPS the table, every row, the trigger and both functions, so a re-apply of the
-- grants restores the saved settings. Dropping them is a separate destructive operation that Alberto
-- authorizes on its own; no script for it is provided.
-- After this rollback and the app revert, "today" is again BACKBEAT_CALENDAR_TIME_ZONE, then UTC.
-- Same explicit target as the forward file: SET backbeat.workspace_settings_target = '...';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.workspace_settings_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'WORKSPACE_SETTINGS_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_SETTINGS_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'WORKSPACE_SETTINGS_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_settings') IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_SETTINGS_NOT_PRESENT';
  END IF;
END
$guard$;

REVOKE ALL ON TABLE public.workspace_settings FROM PUBLIC, anon, authenticated;
-- A table-level REVOKE leaves column-level grants in place: name them, exactly as granted.
REVOKE INSERT (workspace_id, time_zone, date_format, time_format, default_currency)
  ON public.workspace_settings FROM authenticated;
REVOKE UPDATE (time_zone, date_format, time_format, default_currency)
  ON public.workspace_settings FROM authenticated;
REVOKE ALL ON FUNCTION public.backbeat_workspace_settings_master(uuid) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
