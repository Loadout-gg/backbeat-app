-- F4 slice 1: workspace invitations and member activation (ARCH-20261219-workspace-invitations
-- r02, D10-A; Simone's QS8-QS14; Alberto's additions relayed on 2026-12-21). See
-- docs/team-invitations.md. Additive:
--   * public.workspace_invitations (token stored only as sha256, bound to a normalized email,
--     7 days, single use, revocable) and append-only public.workspace_member_audit;
--   * one active membership per person, enforced by a partial unique index on
--     public.workspace_members (the only change to an existing table);
--   * SECURITY DEFINER functions (empty search_path, actor = auth.uid(), EXECUTE for
--     authenticated only): invite create / revoke / accept (by link or by confirmed email),
--     pending invites of the signed-in email, member status, member role, team list;
--   * automatic deletion of expired or revoked invitations, 30 days after the earlier of expiry
--     and revocation: operator-only backbeat_invite_purge(), scheduled daily through pg_cron
--     (OA2, accepted by Alberto on 2026-12-22). pg_cron must already be enabled on a hosted
--     target (this file does not create the extension; Alberto enables it on staging right
--     before the apply); a development target without pg_cron is left unscheduled.
-- No grant, policy or function on existing tables is changed; migration 011 and
-- backbeat_bootstrap_workspace are unchanged. No client write on workspace_members.
-- SQLSTATE BB070-BB075 (006: BB001-BB003, 007: BB004-BB005, 010: BB006-BB007, 008: BB008-BB011,
-- 009: BB012-BB021, 011: BB022-BB026, 012: BB030-BB033, 013: BB040-BB044, 014: BB050-BB053,
-- 015 candidate: BB060).
-- NOT APPLIED ANYWHERE. RESERVED (AGENTS.md, r03 point 3): Alberto approves these exact bytes,
-- the staging target and the order (after 001-014; before the app is switched on) first.
-- Prefix with an explicit target, in the same run:
--   SET backbeat.workspace_invitations_target = 'development';                 -- synthetic local
--   SET backbeat.workspace_invitations_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Rollback (accepted memberships stay active): ops/supabase/workspace-invitations/rollback.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.workspace_invitations_target', true);
  expected_id text;
  expected_environment text;
  role_check text;
BEGIN
  -- Each explicit target must match the synthetic marker of the database it names:
  --   development                  -> backbeat-dev / development (local, migration 001)
  --   hosted:hupkygptbvnzrihrlcxv  -> backbeat-staging / staging (Backbeat staging)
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
  IF pg_catalog.to_regprocedure('public.backbeat_is_active_member(uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.backbeat_bootstrap_workspace(text)') IS NULL THEN
    RAISE EXCEPTION 'INVITES_017_SHAPE_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ('public.workspaces'), ('public.workspace_members'), ('public.profiles'),
      ('public.onboarding_status')) AS t(name)
    WHERE pg_catalog.to_regclass(t.name) IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class
      WHERE oid = pg_catalog.to_regclass(t.name) AND relrowsecurity)
  ) THEN
    RAISE EXCEPTION 'INVITES_017_RLS_REQUIRED';
  END IF;
  SELECT pg_catalog.pg_get_constraintdef(oid) INTO role_check FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.workspace_members'::pg_catalog.regclass
      AND conname = 'workspace_members_role_check' AND contype = 'c';
  IF role_check IS NULL OR role_check NOT LIKE '%''master''%' OR role_check NOT LIKE '%''admin''%'
     OR role_check NOT LIKE '%''member''%' THEN
    RAISE EXCEPTION 'INVITES_017_ROLE_SET_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_invitations') IS NOT NULL
     OR pg_catalog.to_regclass('public.workspace_member_audit') IS NOT NULL
     OR pg_catalog.to_regclass('public.workspace_members_one_active_per_user') IS NOT NULL THEN
    RAISE EXCEPTION 'INVITES_017_ALREADY_PRESENT';
  END IF;
  -- The one-active-membership index cannot be built over existing violations; nothing is
  -- rewritten here. The preflight reports the count.
  IF EXISTS (SELECT 1 FROM public.workspace_members WHERE status = 'active'
      GROUP BY user_id HAVING pg_catalog.count(*) > 1) THEN
    RAISE EXCEPTION 'INVITES_017_MULTIPLE_ACTIVE_MEMBERSHIPS';
  END IF;
  -- Automatic 30-day deletion must not depend on anyone remembering it: a hosted target without
  -- pg_cron is refused. Local development may run unscheduled.
  IF pg_catalog.to_regprocedure('cron.schedule(text, text, text)') IS NULL AND target <> 'development' THEN
    RAISE EXCEPTION 'INVITES_017_PG_CRON_REQUIRED';
  END IF;
END
$guard$;

-- One active membership per person, on every write path (this file's functions, the bootstrap
-- of 003 and any operator statement). Inactive and pending rows are not limited.
CREATE UNIQUE INDEX workspace_members_one_active_per_user
  ON public.workspace_members (user_id) WHERE status = 'active';

-- Invitations. The raw token never reaches this table: only its sha256 (hex). No grant and no
-- policy for any application role: every read and write goes through the functions below.
-- Accepted rows are kept; expired or revoked rows are deleted 30 days after the earlier of expiry
-- and revocation (backbeat_invite_purge).
CREATE TABLE public.workspace_invitations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  email_normalized text NOT NULL,
  token_hash text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  CONSTRAINT workspace_invitations_token_hash_key UNIQUE (token_hash),
  CONSTRAINT workspace_invitations_token_hash_check CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT workspace_invitations_email_check CHECK (
    email_normalized = pg_catalog.lower(pg_catalog.btrim(email_normalized))
    AND pg_catalog.char_length(email_normalized) BETWEEN 3 AND 254
    AND email_normalized ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
  -- Owner cap (D4): never valid for more than 7 days.
  CONSTRAINT workspace_invitations_expiry_check CHECK (
    expires_at > created_at AND expires_at <= created_at + interval '7 days'),
  CONSTRAINT workspace_invitations_accepted_check CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
  CONSTRAINT workspace_invitations_revoked_check CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CONSTRAINT workspace_invitations_single_outcome_check CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);
-- At most one open invitation per workspace and email (D4.6).
CREATE UNIQUE INDEX workspace_invitations_open_key
  ON public.workspace_invitations (workspace_id, email_normalized)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX workspace_invitations_email_idx ON public.workspace_invitations (email_normalized)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
ALTER TABLE public.workspace_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_invitations FROM PUBLIC, anon, authenticated, service_role;

-- Append-only membership history. No foreign keys, no email, no token. Written only by the
-- functions below. No application role reads it in this slice. Retention: none selected.
CREATE TABLE public.workspace_member_audit (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  workspace_id uuid NOT NULL,
  action text NOT NULL,
  actor_id uuid NOT NULL,
  subject_user_id uuid,
  invitation_id uuid,
  from_status text,
  to_status text,
  from_role text,
  to_role text,
  occurred_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT workspace_member_audit_action_check CHECK (action IN (
    'invited', 'invite_revoked', 'accepted', 'deactivated', 'reactivated', 'role_changed'))
);
CREATE INDEX workspace_member_audit_workspace_idx ON public.workspace_member_audit (workspace_id, seq);
ALTER TABLE public.workspace_member_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_member_audit FROM PUBLIC, anon, authenticated, service_role;

-- SQLSTATE BB070 invitation not valid (one code for unknown, expired, used, revoked, wrong or
--                unconfirmed email, not signed in),
--          BB071 the signed-in person is active in another workspace (told to that person only),
--          BB072 actor may not do this (not the active Master, own row, or a Master target);
--                never raised for a reactivation,
--          BB073 reactivation refused: the ONE code and message of every refused reactivation,
--                whatever the cause (the cause is never returned),
--          BB074 the invitation or member is not in the expected state (changed meanwhile);
--                never raised for a reactivation,
--          BB075 workspace_member_audit is append-only.
-- OR REPLACE: the rollback keeps this guard on the renamed audit table, so a re-apply meets it.
CREATE OR REPLACE FUNCTION public.backbeat_member_audit_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'MEMBER_AUDIT_IS_APPEND_ONLY' USING ERRCODE = 'BB075';
END
$function$;
CREATE TRIGGER workspace_member_audit_append_only BEFORE UPDATE OR DELETE ON public.workspace_member_audit
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_member_audit_guard();
CREATE TRIGGER workspace_member_audit_no_truncate BEFORE TRUNCATE ON public.workspace_member_audit
  FOR EACH STATEMENT EXECUTE FUNCTION public.backbeat_member_audit_guard();

-- D1-A: only the active Master manages the team. Internal helper, no EXECUTE for app roles.
CREATE FUNCTION public.backbeat_is_active_master(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND auth.role() = 'authenticated' AND EXISTS (
    SELECT 1 FROM public.workspace_members AS m
    WHERE m.workspace_id = p_workspace_id AND m.user_id = auth.uid()
      AND m.role = 'master' AND m.status = 'active');
$$;

-- Create an invitation. The application generates the token and sends only its sha256; the link
-- is shown once to the Master. A new invitation for the same email revokes the open one (D4.4).
-- Nothing is looked up about the invited person: no answer depends on whether the email has an
-- account or a workspace.
CREATE FUNCTION public.backbeat_invite_create(p_workspace_id uuid, p_email text, p_token_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  normalized text := pg_catalog.lower(pg_catalog.btrim(p_email));
  previous uuid;
  new_id uuid;
BEGIN
  IF p_workspace_id IS NULL OR NOT public.backbeat_is_active_master(p_workspace_id) THEN
    RAISE EXCEPTION 'TEAM_NOT_ALLOWED' USING ERRCODE = 'BB072';
  END IF;
  IF normalized IS NULL OR pg_catalog.char_length(normalized) NOT BETWEEN 3 AND 254
     OR normalized !~ '^[^[:space:]@]+@[^[:space:]@]+$' OR p_email ~ '[[:cntrl:]]'
     OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'INVITE_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_workspace_id::text || ':' || normalized, 271828));
  FOR previous IN
    UPDATE public.workspace_invitations AS i SET revoked_at = pg_catalog.now(), revoked_by = actor
    WHERE i.workspace_id = p_workspace_id AND i.email_normalized = normalized
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    RETURNING i.id
  LOOP
    INSERT INTO public.workspace_member_audit (workspace_id, action, actor_id, invitation_id)
      VALUES (p_workspace_id, 'invite_revoked', actor, previous);
  END LOOP;
  INSERT INTO public.workspace_invitations (workspace_id, email_normalized, token_hash, created_by, expires_at)
    VALUES (p_workspace_id, normalized, p_token_hash, actor, pg_catalog.now() + interval '7 days')
    RETURNING id INTO new_id;
  INSERT INTO public.workspace_member_audit (workspace_id, action, actor_id, invitation_id)
    VALUES (p_workspace_id, 'invited', actor, new_id);
  RETURN new_id;
END
$function$;

-- Revoke an open invitation (also an expired one). An unknown id and another workspace's
-- invitation give the same BB072.
CREATE FUNCTION public.backbeat_invite_revoke(p_invitation_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  invite public.workspace_invitations%ROWTYPE;
BEGIN
  SELECT * INTO invite FROM public.workspace_invitations AS i WHERE i.id = p_invitation_id FOR UPDATE;
  IF NOT FOUND OR NOT public.backbeat_is_active_master(invite.workspace_id) THEN
    RAISE EXCEPTION 'TEAM_NOT_ALLOWED' USING ERRCODE = 'BB072';
  END IF;
  IF invite.accepted_at IS NOT NULL OR invite.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'TEAM_STATE_CHANGED' USING ERRCODE = 'BB074';
  END IF;
  UPDATE public.workspace_invitations SET revoked_at = pg_catalog.now(), revoked_by = actor
    WHERE id = invite.id;
  INSERT INTO public.workspace_member_audit (workspace_id, action, actor_id, invitation_id)
    VALUES (invite.workspace_id, 'invite_revoked', actor, invite.id);
END
$function$;

-- Acceptance, shared by the link path (token hash) and the onboarding path (invitation id).
-- Internal: no EXECUTE for app roles. Exactly one of the two keys is given by the wrappers.
--   * Binding (D4): the signed-in user's CONFIRMED email must equal the invitation email.
--   * Single use; unknown, expired, used, revoked, wrong email: the same BB070.
--   * 5e: already an active member here: the invitation is consumed, nothing else changes.
--   * 5c/5f: active in another workspace: BB071, nothing written.
--   * OA6 = B: an inactive membership here is reactivated with the reactivation rules
--     (refused if active elsewhere, role reset to member). A Master row is never touched.
--   * Selection (5b; Q7 reading of QS14-2, accepted by Alberto on 2026-12-22): set when the
--     person has no selection, or when the selection points to a workspace where they are not
--     active. A selection backed by an active membership is never changed.
-- The per-person advisory lock is the one backbeat_bootstrap_workspace takes, so accept,
-- workspace creation and reactivation of the same person run one at a time.
CREATE FUNCTION public.backbeat_invite_accept_core(p_invitation_id uuid, p_token_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  actor_email text;
  invite public.workspace_invitations%ROWTYPE;
  member_status text;
  member_role text;
  selected uuid;
BEGIN
  IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
     OR (p_invitation_id IS NULL) = (p_token_hash IS NULL) THEN
    RAISE EXCEPTION 'INVITE_NOT_VALID' USING ERRCODE = 'BB070';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 314159));
  SELECT pg_catalog.lower(pg_catalog.btrim(u.email)) INTO actor_email FROM auth.users AS u
    WHERE u.id = actor AND u.email_confirmed_at IS NOT NULL;
  IF p_invitation_id IS NOT NULL THEN
    SELECT * INTO invite FROM public.workspace_invitations AS i WHERE i.id = p_invitation_id FOR UPDATE;
  ELSE
    SELECT * INTO invite FROM public.workspace_invitations AS i WHERE i.token_hash = p_token_hash FOR UPDATE;
  END IF;
  IF NOT FOUND OR actor_email IS NULL OR invite.email_normalized <> actor_email
     OR invite.accepted_at IS NOT NULL OR invite.revoked_at IS NOT NULL
     OR invite.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'INVITE_NOT_VALID' USING ERRCODE = 'BB070';
  END IF;

  SELECT m.status, m.role INTO member_status, member_role FROM public.workspace_members AS m
    WHERE m.workspace_id = invite.workspace_id AND m.user_id = actor FOR UPDATE;
  IF member_status = 'active' THEN
    NULL;
  ELSIF member_status = 'pending' OR member_role = 'master' THEN
    -- Not covered by any decision: fail closed with the uniform refusal.
    RAISE EXCEPTION 'INVITE_NOT_VALID' USING ERRCODE = 'BB070';
  ELSE
    IF EXISTS (SELECT 1 FROM public.workspace_members AS m
        WHERE m.user_id = actor AND m.status = 'active') THEN
      RAISE EXCEPTION 'INVITE_OTHER_WORKSPACE' USING ERRCODE = 'BB071';
    END IF;
    BEGIN
      IF member_status = 'inactive' THEN
        UPDATE public.workspace_members SET status = 'active', role = 'member'
          WHERE workspace_id = invite.workspace_id AND user_id = actor;
      ELSE
        INSERT INTO public.workspace_members (workspace_id, user_id, role, status)
          VALUES (invite.workspace_id, actor, 'member', 'active');
      END IF;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'INVITE_OTHER_WORKSPACE' USING ERRCODE = 'BB071';
    END;
  END IF;

  UPDATE public.workspace_invitations SET accepted_at = pg_catalog.now(), accepted_by = actor
    WHERE id = invite.id;
  INSERT INTO public.workspace_member_audit (workspace_id, action, actor_id, subject_user_id,
    invitation_id, from_status, to_status, from_role, to_role)
  VALUES (invite.workspace_id, 'accepted', actor, actor, invite.id, member_status, 'active',
    member_role, CASE WHEN member_status = 'active' THEN member_role ELSE 'member' END);

  SELECT o.workspace_id INTO selected FROM public.onboarding_status AS o WHERE o.user_id = actor;
  IF selected IS NULL OR NOT EXISTS (SELECT 1 FROM public.workspace_members AS m
      WHERE m.user_id = actor AND m.workspace_id = selected AND m.status = 'active') THEN
    INSERT INTO public.onboarding_status (user_id, completed, workspace_id)
      VALUES (actor, true, invite.workspace_id)
      ON CONFLICT (user_id) DO UPDATE SET completed = true, workspace_id = EXCLUDED.workspace_id;
  END IF;
  RETURN invite.workspace_id;
END
$function$;

-- Link path: the raw token is hashed here and never stored. A malformed token is the same BB070.
CREATE FUNCTION public.backbeat_invite_accept(p_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'INVITE_NOT_VALID' USING ERRCODE = 'BB070';
  END IF;
  RETURN public.backbeat_invite_accept_core(NULL,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex'));
END
$function$;

-- Onboarding path (QS13; confirmed by Alberto on 2026-12-21): "Join" accepts without the link,
-- because the invitation is bound to the confirmed email checked in the core.
CREATE FUNCTION public.backbeat_invite_accept_pending(p_invitation_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'INVITE_NOT_VALID' USING ERRCODE = 'BB070';
  END IF;
  RETURN public.backbeat_invite_accept_core(p_invitation_id, NULL);
END
$function$;

-- Valid invitations for the signed-in user's confirmed email: id and workspace name only. The
-- workspace name is visible to nobody else through this function.
CREATE FUNCTION public.backbeat_invite_pending_for_me()
RETURNS TABLE (invitation_id uuid, workspace_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT i.id, w.name
  FROM public.workspace_invitations AS i
  JOIN public.workspaces AS w ON w.id = i.workspace_id
  JOIN auth.users AS u ON u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
    AND pg_catalog.lower(pg_catalog.btrim(u.email)) = i.email_normalized
  WHERE auth.uid() IS NOT NULL AND auth.role() = 'authenticated'
    AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > pg_catalog.now()
  ORDER BY i.created_at, i.id;
$$;

-- Deactivate or reactivate a member (D8-A: status only, nothing deleted, no session touched).
-- Nobody changes their own status; a Master row is never a target. Reactivation returns the
-- person as member (R-B).
-- ONE REFUSAL FOR A REACTIVATION (Alberto's review at d6a05a1): every refused reactivation raises
-- the same BB073 with the same message and no detail or hint, whatever the cause: the caller is
-- not the active Master, own row, unknown person, a Master row, a row that is not inactive, the
-- person is active in another workspace, a concurrent activation. Through this function the
-- caller learns "refused" and nothing else. (That a refusal of an inactive member hints at a
-- membership elsewhere is a residual inference accepted by Simone for now; the domain rule is
-- out of scope.) Deactivation keeps BB072 and BB074.
CREATE FUNCTION public.backbeat_member_set_status(p_workspace_id uuid, p_user_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  member_status text;
  member_role text;
BEGIN
  IF p_status = 'active' THEN
    IF p_workspace_id IS NULL OR p_user_id IS NULL OR actor IS NULL OR p_user_id = actor
       OR NOT public.backbeat_is_active_master(p_workspace_id) THEN
      RAISE EXCEPTION 'MEMBER_NOT_REACTIVATABLE' USING ERRCODE = 'BB073';
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 314159));
    SELECT m.status, m.role INTO member_status, member_role FROM public.workspace_members AS m
      WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id FOR UPDATE;
    IF NOT FOUND OR (member_role IS DISTINCT FROM 'member' AND member_role IS DISTINCT FROM 'admin')
       OR member_status IS DISTINCT FROM 'inactive'
       OR EXISTS (SELECT 1 FROM public.workspace_members AS m
         WHERE m.user_id = p_user_id AND m.status = 'active') THEN
      RAISE EXCEPTION 'MEMBER_NOT_REACTIVATABLE' USING ERRCODE = 'BB073';
    END IF;
    BEGIN
      UPDATE public.workspace_members SET status = 'active', role = 'member'
        WHERE workspace_id = p_workspace_id AND user_id = p_user_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'MEMBER_NOT_REACTIVATABLE' USING ERRCODE = 'BB073';
    END;
    INSERT INTO public.workspace_member_audit (workspace_id, action, actor_id, subject_user_id,
      from_status, to_status, from_role, to_role)
    VALUES (p_workspace_id, 'reactivated', actor, p_user_id, 'inactive', 'active', member_role, 'member');
    RETURN;
  END IF;

  IF p_workspace_id IS NULL OR NOT public.backbeat_is_active_master(p_workspace_id)
     OR p_user_id IS NULL OR p_user_id = actor THEN
    RAISE EXCEPTION 'TEAM_NOT_ALLOWED' USING ERRCODE = 'BB072';
  END IF;
  IF p_status IS DISTINCT FROM 'inactive' THEN
    RAISE EXCEPTION 'TEAM_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 314159));
  SELECT m.status, m.role INTO member_status, member_role FROM public.workspace_members AS m
    WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TEAM_STATE_CHANGED' USING ERRCODE = 'BB074';
  END IF;
  IF member_role = 'master' THEN
    RAISE EXCEPTION 'TEAM_NOT_ALLOWED' USING ERRCODE = 'BB072';
  END IF;
  IF member_status <> 'active' THEN
    RAISE EXCEPTION 'TEAM_STATE_CHANGED' USING ERRCODE = 'BB074';
  END IF;
  UPDATE public.workspace_members SET status = 'inactive'
    WHERE workspace_id = p_workspace_id AND user_id = p_user_id;
  INSERT INTO public.workspace_member_audit (workspace_id, action, actor_id, subject_user_id,
    from_status, to_status, from_role, to_role)
  VALUES (p_workspace_id, 'deactivated', actor, p_user_id, 'active', 'inactive', member_role, member_role);
END
$function$;

-- Role change member <-> admin of an active member (D2). master is never assigned and never
-- removed here; nobody changes their own role.
CREATE FUNCTION public.backbeat_member_set_role(p_workspace_id uuid, p_user_id uuid, p_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  member_status text;
  member_role text;
BEGIN
  IF p_workspace_id IS NULL OR NOT public.backbeat_is_active_master(p_workspace_id)
     OR p_user_id IS NULL OR p_user_id = actor OR p_role = 'master' THEN
    RAISE EXCEPTION 'TEAM_NOT_ALLOWED' USING ERRCODE = 'BB072';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('admin', 'member') THEN
    RAISE EXCEPTION 'TEAM_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT m.status, m.role INTO member_status, member_role FROM public.workspace_members AS m
    WHERE m.workspace_id = p_workspace_id AND m.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TEAM_STATE_CHANGED' USING ERRCODE = 'BB074';
  END IF;
  IF member_role = 'master' THEN
    RAISE EXCEPTION 'TEAM_NOT_ALLOWED' USING ERRCODE = 'BB072';
  END IF;
  IF member_status <> 'active' OR member_role = p_role THEN
    RAISE EXCEPTION 'TEAM_STATE_CHANGED' USING ERRCODE = 'BB074';
  END IF;
  UPDATE public.workspace_members SET role = p_role
    WHERE workspace_id = p_workspace_id AND user_id = p_user_id;
  INSERT INTO public.workspace_member_audit (workspace_id, action, actor_id, subject_user_id,
    from_status, to_status, from_role, to_role)
  VALUES (p_workspace_id, 'role_changed', actor, p_user_id, 'active', 'active', member_role, p_role);
END
$function$;

-- Team list (QS8). Caller must be an active member, otherwise no row.
--   members, every active member sees: name, role and status of active members; name and status
--     only of members who are not active (D9: role and email are NULL for them, for the Master
--     too). This applies to this list only; the existing workspace_members read is unchanged.
--   email of active members and open invitations (email, expiry; status pending or expired):
--     the active Master only.
CREATE FUNCTION public.backbeat_workspace_team_list(p_workspace_id uuid)
RETURNS TABLE (kind text, user_id uuid, invitation_id uuid, display_name text, role text,
  status text, email text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT t.kind, t.user_id, t.invitation_id, t.display_name, t.role, t.status, t.email, t.expires_at
  FROM (
    SELECT 'member'::text AS kind, m.user_id, NULL::uuid AS invitation_id, p.full_name AS display_name,
      CASE WHEN m.status = 'active' THEN m.role END AS role, m.status,
      CASE WHEN m.status = 'active' AND public.backbeat_is_active_master(p_workspace_id)
        THEN u.email::text END AS email,
      NULL::timestamptz AS expires_at, 0 AS ord, NULL::timestamptz AS created_at
    FROM public.workspace_members AS m
    LEFT JOIN public.profiles AS p ON p.id = m.user_id
    LEFT JOIN auth.users AS u ON u.id = m.user_id
    WHERE m.workspace_id = p_workspace_id
    UNION ALL
    SELECT 'invite', NULL, i.id, NULL, NULL,
      CASE WHEN i.expires_at > pg_catalog.now() THEN 'pending' ELSE 'expired' END,
      i.email_normalized, i.expires_at, 1, i.created_at
    FROM public.workspace_invitations AS i
    WHERE i.workspace_id = p_workspace_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL
      AND public.backbeat_is_active_master(p_workspace_id)
  ) AS t
  WHERE public.backbeat_is_active_member(p_workspace_id)
  ORDER BY t.ord, (t.status <> 'active'), t.display_name NULLS LAST, t.created_at, t.user_id, t.invitation_id;
$$;

-- Retention (D9): an invitation that was not accepted is deleted 30 days after the EARLIER of its
-- expiry and its revocation, so revoking an already expired invitation does not restart the 30
-- days (LEAST skips a NULL revoked_at). Accepted invitations are kept. Operator-only: run by the
-- scheduled job below, never by the app.
CREATE FUNCTION public.backbeat_invite_purge()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  removed bigint;
BEGIN
  DELETE FROM public.workspace_invitations AS i
  WHERE i.accepted_at IS NULL
    AND LEAST(i.expires_at, i.revoked_at) < pg_catalog.now() - interval '30 days';
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$function$;

REVOKE ALL ON FUNCTION public.backbeat_member_audit_guard(), public.backbeat_is_active_master(uuid),
  public.backbeat_invite_create(uuid, text, text), public.backbeat_invite_revoke(uuid),
  public.backbeat_invite_accept_core(uuid, text), public.backbeat_invite_accept(text),
  public.backbeat_invite_accept_pending(uuid), public.backbeat_invite_pending_for_me(),
  public.backbeat_member_set_status(uuid, uuid, text), public.backbeat_member_set_role(uuid, uuid, text),
  public.backbeat_workspace_team_list(uuid), public.backbeat_invite_purge()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.backbeat_invite_create(uuid, text, text),
  public.backbeat_invite_revoke(uuid), public.backbeat_invite_accept(text),
  public.backbeat_invite_accept_pending(uuid), public.backbeat_invite_pending_for_me(),
  public.backbeat_member_set_status(uuid, uuid, text), public.backbeat_member_set_role(uuid, uuid, text),
  public.backbeat_workspace_team_list(uuid) TO authenticated;

-- Daily purge at 03:17 UTC, as the role applying this migration. One job, named, replaced if it
-- already exists (pg_cron upserts by name). See the guard: required on a hosted target.
DO $schedule$
BEGIN
  IF pg_catalog.to_regprocedure('cron.schedule(text, text, text)') IS NOT NULL THEN
    PERFORM cron.schedule('backbeat-invite-purge', '17 3 * * *', 'SELECT public.backbeat_invite_purge()');
  ELSE
    RAISE NOTICE 'INVITES_017_PURGE_NOT_SCHEDULED: pg_cron is absent on this development database';
  END IF;
END
$schedule$;

-- Grants, RLS and policies on workspaces, workspace_members, profiles and onboarding_status are
-- unchanged. backbeat_is_active_member and backbeat_bootstrap_workspace are unchanged.
NOTIFY pgrst, 'reload schema';
COMMIT;
