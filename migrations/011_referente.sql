-- F24 referente (work owner) of artists and bookings. Alberto's decision on PR #50
-- (ARCH-20261202-referente r02, option A + append-only audit), recorded in
-- docs/agents/decisions/ARCH-20261202-REFERENTE-R02.md. Product behavior: Simone's PDR v0.1.
-- Additive: nullable artists.referente_user_id and bookings.referente_user_id (same-workspace
-- membership FK, ON DELETE SET NULL (referente_user_id)), assignment rules enforced by triggers,
-- membership-end reset, append-only public.referente_audit, and a narrow colleague-name read.
-- Visibility of artists and bookings is unchanged. No backfill: every existing row is "to assign".
-- SQLSTATE BB022-BB026 (006: BB001-BB003, 007: BB004-BB005, 010: BB006-BB007,
-- 008: BB008-BB011, 009: BB012-BB021).
-- NOT APPLIED ANYWHERE. RESERVED (AGENTS.md, r03 point 3): Alberto approves these exact bytes,
-- the staging target and the order (after 001-010, before the app version that reads it) first.
-- Prefix with an explicit target, in the same run:
--   SET backbeat.referente_target = 'development';                 -- synthetic local
--   SET backbeat.referente_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Rollback (non-destructive): ops/supabase/referente/rollback.sql (see docs/referente.md).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.referente_target', true);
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
  IF pg_catalog.to_regprocedure('public.backbeat_is_active_member(uuid)') IS NULL THEN
    RAISE EXCEPTION 'REFERENTE_011_SHAPE_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ('public.artists'), ('public.bookings'), ('public.workspace_members'),
      ('public.profiles')) AS t(name)
    WHERE pg_catalog.to_regclass(t.name) IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class
      WHERE oid = pg_catalog.to_regclass(t.name) AND relrowsecurity)
  ) THEN
    RAISE EXCEPTION 'REFERENTE_011_RLS_REQUIRED';
  END IF;
  -- The membership FK targets the (workspace_id, user_id) primary key.
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint AS con
    WHERE con.conrelid = 'public.workspace_members'::pg_catalog.regclass AND con.contype = 'p'
      AND (SELECT pg_catalog.array_agg(att.attname::text ORDER BY att.attname::text)
           FROM pg_catalog.unnest(con.conkey) AS k
           JOIN pg_catalog.pg_attribute AS att ON att.attrelid = con.conrelid AND att.attnum = k)
          = ARRAY['user_id', 'workspace_id']
  ) THEN
    RAISE EXCEPTION 'REFERENTE_011_MEMBERSHIP_KEY_MISMATCH';
  END IF;
  -- Role set read back by Alberto on staging (2026-12-04): master/admin/member.
  SELECT pg_catalog.pg_get_constraintdef(oid) INTO role_check FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.workspace_members'::pg_catalog.regclass
      AND conname = 'workspace_members_role_check' AND contype = 'c';
  IF role_check IS NULL OR role_check NOT LIKE '%''master''%' OR role_check NOT LIKE '%''admin''%'
     OR role_check NOT LIKE '%''member''%' THEN
    RAISE EXCEPTION 'REFERENTE_011_ROLE_SET_MISMATCH';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ('artists', 'bookings')
        AND column_name = 'referente_user_id')
     OR pg_catalog.to_regclass('public.referente_audit') IS NOT NULL THEN
    RAISE EXCEPTION 'REFERENTE_011_ALREADY_PRESENT';
  END IF;
END
$guard$;

-- At most one referente per artist and per booking; NULL = "to assign". The composite FK keeps
-- the referente a member of the row's own workspace; deleting the membership clears the slot.
ALTER TABLE public.artists
  ADD COLUMN referente_user_id uuid,
  ADD CONSTRAINT artists_referente_fkey FOREIGN KEY (workspace_id, referente_user_id)
    REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE SET NULL (referente_user_id);
ALTER TABLE public.bookings
  ADD COLUMN referente_user_id uuid,
  ADD CONSTRAINT bookings_referente_fkey FOREIGN KEY (workspace_id, referente_user_id)
    REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE SET NULL (referente_user_id);
CREATE INDEX artists_referente_idx ON public.artists (workspace_id, referente_user_id)
  WHERE referente_user_id IS NOT NULL;
CREATE INDEX artists_referente_unassigned_idx ON public.artists (workspace_id)
  WHERE referente_user_id IS NULL;
CREATE INDEX bookings_referente_idx ON public.bookings (workspace_id, referente_user_id)
  WHERE referente_user_id IS NOT NULL;
CREATE INDEX bookings_referente_unassigned_idx ON public.bookings (workspace_id)
  WHERE referente_user_id IS NULL AND status NOT IN ('completed', 'cancelled');

-- Append-only assignment history. No foreign keys: a row is never rewritten or removed by a
-- cascade and outlives its artist, booking, membership and workspace. Written only by
-- backbeat_referente_audit_write. actor_id NULL = operator maintenance (no signed-in user).
-- Retention: none selected; no purge path exists.
CREATE TABLE public.referente_audit (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  workspace_id uuid NOT NULL,
  subject_kind text NOT NULL,
  subject_id uuid NOT NULL,
  actor_id uuid,
  from_user_id uuid,
  to_user_id uuid,
  reason text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT referente_audit_subject_kind_check CHECK (subject_kind IN ('artist', 'booking')),
  CONSTRAINT referente_audit_reason_check CHECK (reason IN (
    'assign', 'reassign', 'clear', 'inherit', 'membership_end')),
  CONSTRAINT referente_audit_change_check CHECK (from_user_id IS DISTINCT FROM to_user_id)
);
CREATE INDEX referente_audit_subject_idx
  ON public.referente_audit (workspace_id, subject_kind, subject_id, seq);
ALTER TABLE public.referente_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.referente_audit FROM PUBLIC, anon, authenticated, service_role;
-- Proposed read scope: every active member of the workspace. No write grant or policy.
GRANT SELECT ON public.referente_audit TO authenticated;
CREATE POLICY referente_audit_read ON public.referente_audit FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));

-- SQLSTATE BB022 referente is not an active member of the workspace (pending/inactive/none),
--          BB023 slot already taken by another member (member self-assign),
--          BB024 actor may not make this change (member assigning or clearing someone else),
--          BB025 booking is completed or cancelled: its referente is locked,
--          BB026 referente_audit is append-only.
CREATE FUNCTION public.backbeat_referente_is_active(p_workspace uuid, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p_user IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.workspace_members AS m
    WHERE m.workspace_id = p_workspace AND m.user_id = p_user AND m.status = 'active');
$$;

-- BEFORE INSERT OR UPDATE on artists and bookings. The actor is auth.uid(); NULL means an
-- operator session (no signed-in user), which may assign any active member.
CREATE FUNCTION public.backbeat_referente_enforce()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  actor_role text;
  old_referente uuid;
  inherited uuid;
  kept_member_status text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_referente := OLD.referente_user_id;
  END IF;
  -- A new booking inherits the artist's current referente; later changes are independent.
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'bookings' THEN
    SELECT a.referente_user_id INTO inherited FROM public.artists AS a
      WHERE a.workspace_id = NEW.workspace_id AND a.id = NEW.artist_id;
    IF NEW.referente_user_id IS NULL THEN
      NEW.referente_user_id := inherited;
    END IF;
  END IF;
  -- Reopening a completed/cancelled booking whose kept referente is no longer an active member
  -- returns it to "to assign" (audited as membership_end). Nested: artists have no status
  -- column, and PL/pgSQL does not short-circuit AND.
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'bookings' THEN
    IF OLD.status IN ('completed', 'cancelled') AND NEW.status NOT IN ('completed', 'cancelled')
       AND NEW.referente_user_id IS NOT NULL AND NEW.referente_user_id IS NOT DISTINCT FROM old_referente THEN
      -- Decide from the locked row before the unchanged-assignment fast path below.
      SELECT m.status INTO kept_member_status FROM public.workspace_members AS m
        WHERE m.workspace_id = NEW.workspace_id AND m.user_id = NEW.referente_user_id
        FOR SHARE;
      IF kept_member_status IS DISTINCT FROM 'active' THEN
        NEW.referente_user_id := NULL;
        RETURN NEW;
      END IF;
    END IF;
  END IF;
  IF NEW.referente_user_id IS NOT DISTINCT FROM old_referente
     AND (TG_OP = 'INSERT' OR NEW.workspace_id IS NOT DISTINCT FROM OLD.workspace_id) THEN
    RETURN NEW;
  END IF;
  -- Membership end: clearing a slot whose referente is no longer an active member of the
  -- workspace (status change trigger below, or the FK's SET NULL after a membership delete).
  -- A completed/cancelled booking keeps an inactive referente as locked history: only the
  -- FK's SET NULL (membership row deleted) may clear it.
  IF TG_OP = 'UPDATE' AND NEW.referente_user_id IS NULL AND old_referente IS NOT NULL
     AND NOT public.backbeat_referente_is_active(OLD.workspace_id, old_referente) THEN
    IF TG_TABLE_NAME = 'artists' THEN
      RETURN NEW;
    END IF;
    IF OLD.status NOT IN ('completed', 'cancelled') OR NOT EXISTS (
      SELECT 1 FROM public.workspace_members AS m
      WHERE m.workspace_id = OLD.workspace_id AND m.user_id = old_referente) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'bookings' THEN
    IF OLD.status IN ('completed', 'cancelled') AND NEW.referente_user_id IS DISTINCT FROM old_referente THEN
      RAISE EXCEPTION 'REFERENTE_BOOKING_LOCKED' USING ERRCODE = 'BB025';
    END IF;
  END IF;
  -- FOR SHARE serializes with a concurrent status change of that membership: either the
  -- deactivation waits and then clears this slot, or this write waits and sees it inactive.
  IF NEW.referente_user_id IS NOT NULL THEN
    PERFORM 1 FROM public.workspace_members AS m
      WHERE m.workspace_id = NEW.workspace_id AND m.user_id = NEW.referente_user_id
        AND m.status = 'active'
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'REFERENTE_NOT_ASSIGNABLE' USING ERRCODE = 'BB022';
    END IF;
  END IF;
  IF NEW.referente_user_id IS NOT DISTINCT FROM old_referente OR actor IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT m.role INTO actor_role FROM public.workspace_members AS m
    WHERE m.workspace_id = NEW.workspace_id AND m.user_id = actor AND m.status = 'active';
  IF actor_role IN ('master', 'admin') THEN
    RETURN NEW;
  END IF;
  IF actor_role = 'member' THEN
    -- On a new booking the slot already holds the inherited referente.
    IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'bookings' THEN
      old_referente := inherited;
    END IF;
    -- Keep the inherited referente, self-assign into an empty slot, or remove oneself.
    IF NEW.referente_user_id IS NOT DISTINCT FROM old_referente THEN
      RETURN NEW;
    END IF;
    IF old_referente IS NULL AND NEW.referente_user_id = actor THEN
      RETURN NEW;
    END IF;
    IF old_referente = actor AND NEW.referente_user_id IS NULL THEN
      RETURN NEW;
    END IF;
    IF old_referente IS NOT NULL AND old_referente <> actor AND NEW.referente_user_id = actor THEN
      RAISE EXCEPTION 'REFERENTE_SLOT_TAKEN' USING ERRCODE = 'BB023';
    END IF;
  END IF;
  RAISE EXCEPTION 'REFERENTE_CHANGE_NOT_ALLOWED' USING ERRCODE = 'BB024';
END
$function$;

-- The only writer of referente_audit. Timestamp and sequence come from the database.
CREATE FUNCTION public.backbeat_referente_audit_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  old_referente uuid;
  reason text;
  artist_referente uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_referente := OLD.referente_user_id;
  END IF;
  IF NEW.referente_user_id IS NOT DISTINCT FROM old_referente THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'bookings' THEN
    SELECT a.referente_user_id INTO artist_referente FROM public.artists AS a
      WHERE a.workspace_id = NEW.workspace_id AND a.id = NEW.artist_id;
  END IF;
  reason := CASE
    WHEN TG_OP = 'INSERT' AND NEW.referente_user_id = artist_referente THEN 'inherit'
    WHEN old_referente IS NULL THEN 'assign'
    WHEN NEW.referente_user_id IS NOT NULL THEN 'reassign'
    WHEN NOT public.backbeat_referente_is_active(OLD.workspace_id, old_referente) THEN 'membership_end'
    ELSE 'clear'
  END;
  INSERT INTO public.referente_audit (workspace_id, subject_kind, subject_id, actor_id,
    from_user_id, to_user_id, reason)
  VALUES (NEW.workspace_id, CASE TG_TABLE_NAME WHEN 'artists' THEN 'artist' ELSE 'booking' END,
    NEW.id, auth.uid(), old_referente, NEW.referente_user_id, reason);
  RETURN NULL;
END
$function$;

-- Membership end (Simone, 2026-12-05): a member who leaves "active" no longer holds an artist
-- or an open booking of that workspace. Completed and cancelled bookings KEEP that member as
-- locked history (never "to assign"). An assignable referente is always an active member; a
-- stored one on a completed/cancelled booking may not be. The audit keeps every change.
CREATE FUNCTION public.backbeat_referente_membership_end()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  UPDATE public.artists SET referente_user_id = NULL
    WHERE workspace_id = NEW.workspace_id AND referente_user_id = NEW.user_id;
  UPDATE public.bookings SET referente_user_id = NULL
    WHERE workspace_id = NEW.workspace_id AND referente_user_id = NEW.user_id
      AND status NOT IN ('completed', 'cancelled');
  RETURN NULL;
END
$function$;

-- BB026: audit rows are append-only. UPDATE, DELETE and TRUNCATE are always refused.
CREATE FUNCTION public.backbeat_referente_audit_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'REFERENTE_AUDIT_IS_APPEND_ONLY' USING ERRCODE = 'BB026';
END
$function$;

-- Colleague names: only user_id and the profile's full name of ACTIVE members of a workspace
-- the caller is an active member of. No email, role or other profile field; profiles RLS
-- (own row only) is unchanged.
CREATE FUNCTION public.backbeat_workspace_member_names(p_workspace_id uuid)
RETURNS TABLE (user_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT m.user_id, p.full_name
  FROM public.workspace_members AS m
  LEFT JOIN public.profiles AS p ON p.id = m.user_id
  WHERE m.workspace_id = p_workspace_id AND m.status = 'active'
    AND public.backbeat_is_active_member(p_workspace_id)
  ORDER BY p.full_name NULLS LAST, m.user_id;
$$;

REVOKE ALL ON FUNCTION public.backbeat_referente_is_active(uuid, uuid),
  public.backbeat_referente_enforce(), public.backbeat_referente_audit_write(),
  public.backbeat_referente_membership_end(), public.backbeat_referente_audit_guard(),
  public.backbeat_workspace_member_names(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backbeat_workspace_member_names(uuid) TO authenticated;

CREATE TRIGGER artists_referente_enforce
  BEFORE INSERT OR UPDATE OF referente_user_id, workspace_id ON public.artists
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_referente_enforce();
CREATE TRIGGER bookings_referente_enforce
  BEFORE INSERT OR UPDATE OF referente_user_id, workspace_id, status ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_referente_enforce();
CREATE TRIGGER artists_referente_audit_insert AFTER INSERT ON public.artists
  FOR EACH ROW WHEN (NEW.referente_user_id IS NOT NULL)
  EXECUTE FUNCTION public.backbeat_referente_audit_write();
CREATE TRIGGER artists_referente_audit_update AFTER UPDATE OF referente_user_id ON public.artists
  FOR EACH ROW WHEN (OLD.referente_user_id IS DISTINCT FROM NEW.referente_user_id)
  EXECUTE FUNCTION public.backbeat_referente_audit_write();
CREATE TRIGGER bookings_referente_audit_insert AFTER INSERT ON public.bookings
  FOR EACH ROW WHEN (NEW.referente_user_id IS NOT NULL)
  EXECUTE FUNCTION public.backbeat_referente_audit_write();
CREATE TRIGGER bookings_referente_audit_update AFTER UPDATE OF referente_user_id, status ON public.bookings
  FOR EACH ROW WHEN (OLD.referente_user_id IS DISTINCT FROM NEW.referente_user_id)
  EXECUTE FUNCTION public.backbeat_referente_audit_write();
CREATE TRIGGER workspace_members_referente_end AFTER UPDATE OF status ON public.workspace_members
  FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status <> 'active')
  EXECUTE FUNCTION public.backbeat_referente_membership_end();
CREATE TRIGGER referente_audit_append_only BEFORE UPDATE OR DELETE ON public.referente_audit
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_referente_audit_guard();
CREATE TRIGGER referente_audit_no_truncate BEFORE TRUNCATE ON public.referente_audit
  FOR EACH STATEMENT EXECUTE FUNCTION public.backbeat_referente_audit_guard();

-- Grants, RLS and policies on artists, bookings, workspace_members and profiles are unchanged.
NOTIFY pgrst, 'reload schema';
COMMIT;
