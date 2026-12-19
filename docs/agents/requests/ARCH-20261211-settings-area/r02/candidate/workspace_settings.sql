-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Request ARCH-20261211-settings-area r02, phase A (SPEC-PHASE-A.md). Review-only file inside the
-- request package; it is NOT under migrations/ and has no migration number. Next free number on
-- origin/staging 039155e is 015 (open PR #92 uses 015, open PR #94 uses 016); none is reserved.
-- Basis: Alberto's proposal of 2026-12-18, options 1b (dedicated 1:1 table), 2a (active master
-- writes settings; the workspace name keeps its creator rule), 3a (no row or no value: fall back to
-- BACKBEAT_CALENDAR_TIME_ZONE, then UTC), 4a (time zone validated by the app only), 8a (default
-- currency is a prefill; nothing is written on bookings). Not approved until Alberto approves
-- these exact bytes, the staging target and the order.
--
-- Adds: workspace_settings (at most one row per workspace: time_zone, date_format, time_format,
-- default_currency, all nullable = "not set"), the role helper backbeat_workspace_settings_master,
-- a stamp trigger, RLS, column grants and three policies.
-- Access (RESERVED): every active member reads its workspace row; only an active member with role
-- 'master' inserts and updates; nobody deletes; anon has nothing.
-- Changes no existing table, column, row, policy, grant or function. No backfill: a workspace
-- without a row behaves exactly as today.
-- Format vocabularies below are the r01 proposal (REQUEST r02 Q1); time_zone has a length bound
-- only, not a list (4a; REQUEST r02 Q7).
-- ORDER: apply before the app version that reads workspace_settings. Requires 001 and 003.
-- Independent of 004-014. Explicit target:
--   SET backbeat.workspace_settings_target = 'development';                 -- synthetic local
--   SET backbeat.workspace_settings_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Rollback (keeps the table and every row): candidate/rollback.sql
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
  -- 001 gives the active-member helper; 003 gives the master/admin/member role CHECK.
  IF pg_catalog.to_regprocedure('public.backbeat_is_active_member(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid = 'public.workspace_members'::pg_catalog.regclass AND contype = 'c'
        AND conname = 'workspace_members_role_check'
        AND pg_catalog.pg_get_constraintdef(oid) LIKE '%master%') THEN
    RAISE EXCEPTION 'WORKSPACE_SETTINGS_PREREQUISITE_MISSING';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_settings') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.backbeat_workspace_settings_master(uuid)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.backbeat_workspace_settings_stamp()') IS NOT NULL THEN
    RAISE EXCEPTION 'WORKSPACE_SETTINGS_ALREADY_PRESENT';
  END IF;
END
$guard$;

-- ---------------------------------------------------------------------------------------------
-- Role helper for this table only (2a). Actor = auth.uid(); active membership with role master.
-- Who holds the master role, and how it changes, is decided by ARCH-20261219-workspace-invitations.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.backbeat_workspace_settings_master(target_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.workspace_members AS m
    WHERE m.workspace_id = target_workspace AND m.user_id = auth.uid()
      AND m.status = 'active' AND m.role = 'master');
$$;
REVOKE ALL ON FUNCTION public.backbeat_workspace_settings_master(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backbeat_workspace_settings_master(uuid) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- Workspace settings, one optional row per workspace (1b). NULL in a value column = not set.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.workspace_settings (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  time_zone text,
  date_format text,
  time_format text,
  default_currency text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT workspace_settings_time_zone_length
    CHECK (time_zone IS NULL OR pg_catalog.char_length(time_zone) BETWEEN 1 AND 64),
  CONSTRAINT workspace_settings_date_format_check
    CHECK (date_format IS NULL OR date_format IN ('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'D MMM YYYY')),
  CONSTRAINT workspace_settings_time_format_check
    CHECK (time_format IS NULL OR time_format IN ('24h', '12h')),
  CONSTRAINT workspace_settings_default_currency_check
    CHECK (default_currency IS NULL OR default_currency IN ('EUR', 'USD', 'GBP', 'JPY'))
);

-- Stamp who and when on every insert and update. Members hold no grant on these columns.
CREATE FUNCTION public.backbeat_workspace_settings_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := pg_catalog.now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_workspace_settings_stamp() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER workspace_settings_stamp BEFORE INSERT OR UPDATE ON public.workspace_settings
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_workspace_settings_stamp();

-- ---------------------------------------------------------------------------------------------
-- RLS and grants. Read: active member. Insert/update: active master. No DELETE grant or policy.
-- workspace_id is insertable but not updatable; created_at, updated_at, updated_by are neither.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.workspace_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.workspace_settings TO authenticated;
GRANT INSERT (workspace_id, time_zone, date_format, time_format, default_currency)
  ON public.workspace_settings TO authenticated;
GRANT UPDATE (time_zone, date_format, time_format, default_currency)
  ON public.workspace_settings TO authenticated;

CREATE POLICY workspace_settings_read ON public.workspace_settings FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));
CREATE POLICY workspace_settings_insert ON public.workspace_settings FOR INSERT TO authenticated
  WITH CHECK (public.backbeat_workspace_settings_master(workspace_id));
CREATE POLICY workspace_settings_update ON public.workspace_settings FOR UPDATE TO authenticated
  USING (public.backbeat_workspace_settings_master(workspace_id))
  WITH CHECK (public.backbeat_workspace_settings_master(workspace_id));

NOTIFY pgrst, 'reload schema';
COMMIT;
