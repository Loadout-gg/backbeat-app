-- Non-destructive rollback of migrations/011_referente.sql. Redeploy the app version that does
-- not read referente first. Removes enforcement, audit writing, the membership-end trigger, the
-- colleague-name read and the audit read access. KEEPS the referente_user_id columns, their FKs
-- and indexes, and every referente_audit row (still append-only, now readable by no app role).
-- A destructive rollback (dropping columns or audit data) is not provided.
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
-- Same explicit target as 011: SET backbeat.referente_target = '...';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.referente_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'REFERENTE_011_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'REFERENTE_011_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'REFERENTE_011_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regprocedure('public.backbeat_referente_enforce()') IS NULL THEN
    RAISE EXCEPTION 'REFERENTE_011_NOT_PRESENT';
  END IF;
END
$guard$;

DROP TRIGGER workspace_members_referente_end ON public.workspace_members;
DROP TRIGGER bookings_referente_audit_update ON public.bookings;
DROP TRIGGER bookings_referente_audit_insert ON public.bookings;
DROP TRIGGER artists_referente_audit_update ON public.artists;
DROP TRIGGER artists_referente_audit_insert ON public.artists;
DROP TRIGGER bookings_referente_enforce ON public.bookings;
DROP TRIGGER artists_referente_enforce ON public.artists;
DROP FUNCTION public.backbeat_workspace_member_names(uuid);
DROP FUNCTION public.backbeat_referente_membership_end();
DROP FUNCTION public.backbeat_referente_audit_write();
DROP FUNCTION public.backbeat_referente_enforce();
DROP FUNCTION public.backbeat_referente_is_active(uuid, uuid);
DROP POLICY referente_audit_read ON public.referente_audit;
REVOKE SELECT ON public.referente_audit FROM authenticated;
-- Kept: referente_audit rows and its append-only guard (backbeat_referente_audit_guard and
-- triggers referente_audit_append_only / referente_audit_no_truncate), the referente_user_id
-- columns, artists_referente_fkey / bookings_referente_fkey and the four filter indexes.
NOTIFY pgrst, 'reload schema';
COMMIT;
