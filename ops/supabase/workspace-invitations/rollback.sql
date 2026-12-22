-- Rollback of migrations/017_workspace_invitations.sql. Switch TEAM_INVITES_ENABLED off (or
-- redeploy the app version without the Team section) first: the app then shows "Team management
-- is not available". Removes the scheduled purge, every 017 function and the
-- one-active-membership index. KEEPS, renamed to *_rollback_backup and readable by no
-- application role: workspace_invitations and workspace_member_audit with every row (the audit
-- stays append-only).
-- Owner decision D10 (Alberto): MEMBERSHIPS CREATED OR REACTIVATED BY ACCEPTANCE STAY ACTIVE.
-- No workspace_members or onboarding_status row is changed by this file.
-- After it, nothing enforces one active membership per person except the bootstrap's own checks.
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
-- Same explicit target as 017: SET backbeat.workspace_invitations_target = '...';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.workspace_invitations_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'INVITES_017_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'INVITES_017_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'INVITES_017_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_invitations') IS NULL
     OR pg_catalog.to_regclass('public.workspace_member_audit') IS NULL THEN
    RAISE EXCEPTION 'INVITES_017_NOT_PRESENT';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_invitations_rollback_backup') IS NOT NULL
     OR pg_catalog.to_regclass('public.workspace_member_audit_rollback_backup') IS NOT NULL THEN
    RAISE EXCEPTION 'INVITES_017_ROLLBACK_BACKUP_ALREADY_EXISTS';
  END IF;
END
$guard$;

DO $rollback$
DECLARE
  live text;
  idx record;
BEGIN
  -- The purge stops first: no row is deleted after this point.
  IF pg_catalog.to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job AS j WHERE j.jobname = 'backbeat-invite-purge';
  END IF;
  DROP FUNCTION public.backbeat_invite_purge();
  DROP FUNCTION public.backbeat_workspace_team_list(uuid);
  DROP FUNCTION public.backbeat_member_set_role(uuid, uuid, text);
  DROP FUNCTION public.backbeat_member_set_status(uuid, uuid, text);
  DROP FUNCTION public.backbeat_invite_pending_for_me();
  DROP FUNCTION public.backbeat_invite_accept_pending(uuid);
  DROP FUNCTION public.backbeat_invite_accept(text);
  DROP FUNCTION public.backbeat_invite_accept_core(uuid, text);
  DROP FUNCTION public.backbeat_invite_revoke(uuid);
  DROP FUNCTION public.backbeat_invite_create(uuid, text, text);
  DROP FUNCTION public.backbeat_is_active_master(uuid);
  DROP INDEX public.workspace_members_one_active_per_user;

  FOREACH live IN ARRAY ARRAY['workspace_invitations', 'workspace_member_audit']
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role', live);
    -- Index and constraint names are schema-wide: free them so a later re-apply of 017 can
    -- recreate them (renaming a constraint's index renames the constraint too).
    FOR idx IN
      SELECT c.relname FROM pg_catalog.pg_index AS i
      JOIN pg_catalog.pg_class AS c ON c.oid = i.indexrelid
      WHERE i.indrelid = pg_catalog.to_regclass('public.' || live)
    LOOP
      EXECUTE pg_catalog.format('ALTER INDEX public.%I RENAME TO %I', idx.relname,
        'rb_' || pg_catalog.left(pg_catalog.md5(idx.relname), 12) || '_' || pg_catalog.left(idx.relname, 44));
    END LOOP;
    EXECUTE pg_catalog.format('ALTER TABLE public.%I RENAME TO %I', live, live || '_rollback_backup');
  END LOOP;
END
$rollback$;
-- Kept: backbeat_member_audit_guard and its two triggers on workspace_member_audit_rollback_backup.
NOTIFY pgrst, 'reload schema';
COMMIT;
