-- Recoverable deletion ("trash") for promoters, bookings and standalone events. Issue #49.
-- PROPOSAL, phase B of the plan in #49: complete SQL for Alberto to verify (B09). It is not a
-- numbered migration yet: he assigns the name and order when he clears the bytes.
-- Decision: Alberto, Telegram 2026-12-05 point 5 (30 days per PDR for promoters, bookings and
-- standalone events; blocks stay on completed bookings, booking events and records with
-- payments; 90-day proposal dropped; travel documents keep their own 12 months).
-- Record: docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md
-- Spec, reader inventory and open points: docs/recoverable-deletion.md
--
-- What it does:
--  * the row stays in its own table with the same id and relations; retention state is separate
--    from the commercial status (no 'trashed' value in bookings.status or events.status);
--  * one database-verified transition per direction (move, restore), actor = auth.uid();
--  * ordinary clients can neither hard-delete these rows (DELETE is revoked) nor write a row in
--    the trash or its retention columns directly (BB031), nor attach new records to it (BB033);
--  * restore wins only strictly before the stored cutoff; purge wins only at or after it; both
--    take the same row lock, so exactly one of the two wins;
--  * an append-only log records actor, instant, action and id.
-- Access change (RESERVED): REVOKE DELETE on promoters, bookings and events from authenticated;
-- three SECURITY DEFINER member entry points (same shape as 009's archive / restore), each
-- checking active membership of the named workspace; the purge function is not executable by
-- any API role. RLS policies are unchanged: a row in the trash stays readable by the active
-- members of its workspace (the trash view needs it); operational readers exclude it in the app.
-- NOT APPLIED ANYWHERE. Requires 001-010. Prefix with an explicit target, in the same run:
--   SET backbeat.recoverable_deletion_target = 'development';                 -- synthetic local
--   SET backbeat.recoverable_deletion_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- If composing with booking contracts, install 013 first so its link guard is installed here.
-- Production has no marker table and is not an allowed target of this file.
-- Order: apply BEFORE the app version that calls the functions. Between the apply and that
-- deploy the old app's delete buttons answer "unable to delete" (privilege refused): nothing is
-- lost. Rollback (keeps columns, log and trashed rows): rollback.sql in this directory.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.recoverable_deletion_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'RECOVERABLE_DELETION_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_MARKER_MISMATCH';
  END IF;
  -- Needs the 007 payments, the 008 booking-event link and the 009 child tables.
  IF EXISTS (
    SELECT 1 FROM (VALUES ('public.promoters'), ('public.bookings'), ('public.events'),
      ('public.booking_payments'), ('public.booking_travel_legs'), ('public.booking_stays')) AS t(name)
    WHERE pg_catalog.to_regclass(t.name) IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class
      WHERE oid = pg_catalog.to_regclass(t.name) AND relrowsecurity)
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'booking_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'promoter_id'
  ) THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_PREREQUISITE_MISSING';
  END IF;
  -- Refuse a repeat or a partial earlier run.
  IF pg_catalog.to_regclass('public.recoverable_deletion_log') IS NOT NULL OR EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN ('promoters', 'bookings', 'events')
      AND column_name IN ('trashed_at', 'trashed_by', 'restore_until', 'trash_generation')
  ) THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_ALREADY_PRESENT';
  END IF;
END
$guard$;

-- ---------------------------------------------------------------------------------------------
-- Retention state. NULL trashed_at = operational row. One cutoff per episode, set once.
-- trashed_by has no foreign key on purpose: removing a user must neither fail nor erase who
-- moved a row (same choice as the 009 audit actor).
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.promoters
  ADD COLUMN trashed_at timestamptz,
  ADD COLUMN trashed_by uuid,
  ADD COLUMN restore_until timestamptz,
  ADD COLUMN trash_generation bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT promoters_trash_state CHECK (
    (trashed_at IS NULL AND trashed_by IS NULL AND restore_until IS NULL)
    OR (trashed_at IS NOT NULL AND restore_until IS NOT NULL AND restore_until > trashed_at));
ALTER TABLE public.bookings
  ADD COLUMN trashed_at timestamptz,
  ADD COLUMN trashed_by uuid,
  ADD COLUMN restore_until timestamptz,
  ADD COLUMN trash_generation bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT bookings_trash_state CHECK (
    (trashed_at IS NULL AND trashed_by IS NULL AND restore_until IS NULL)
    OR (trashed_at IS NOT NULL AND restore_until IS NOT NULL AND restore_until > trashed_at));
ALTER TABLE public.events
  ADD COLUMN trashed_at timestamptz,
  ADD COLUMN trashed_by uuid,
  ADD COLUMN restore_until timestamptz,
  ADD COLUMN trash_generation bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT events_trash_state CHECK (
    (trashed_at IS NULL AND trashed_by IS NULL AND restore_until IS NULL)
    OR (trashed_at IS NOT NULL AND restore_until IS NOT NULL AND restore_until > trashed_at));

-- The purge and the trash views read by cutoff.
CREATE INDEX promoters_trash_idx ON public.promoters (workspace_id, restore_until) WHERE trashed_at IS NOT NULL;
CREATE INDEX bookings_trash_idx ON public.bookings (workspace_id, restore_until) WHERE trashed_at IS NOT NULL;
CREATE INDEX events_trash_idx ON public.events (workspace_id, restore_until) WHERE trashed_at IS NOT NULL;

-- Append-only log: who moved what, when. No copy of the record's content.
CREATE TABLE public.recoverable_deletion_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('promoter', 'booking', 'event')),
  record_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('trashed', 'restored', 'purged')),
  actor_id uuid,
  generation bigint NOT NULL,
  restore_until timestamptz,
  at timestamptz NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX recoverable_deletion_log_record_idx
  ON public.recoverable_deletion_log (workspace_id, kind, record_id, id);
ALTER TABLE public.recoverable_deletion_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.recoverable_deletion_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.recoverable_deletion_log TO authenticated;
CREATE POLICY recoverable_deletion_log_read ON public.recoverable_deletion_log
  FOR SELECT TO authenticated USING (public.backbeat_is_active_member(workspace_id));

-- ---------------------------------------------------------------------------------------------
-- Guards. Plain (not SECURITY DEFINER) trigger functions: current_user is the API role for a
-- client statement and the function owner inside the entry points below.
-- ---------------------------------------------------------------------------------------------

-- BB031: a row in the trash is not written, and an API role never writes the retention columns.
-- Only the entry points (running as their owner) move rows in and out. A row that stays in the
-- trash is refused for every caller at trigger depth 1, so an existing SECURITY DEFINER path
-- (for example the booking status transition) cannot change it either. An artist FK update
-- must also keep a trashed event's link, unless the workspace itself is being removed.
CREATE FUNCTION public.backbeat_trash_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  api_role boolean := current_user IN ('authenticated', 'anon');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF api_role AND (NEW.trashed_at IS NOT NULL OR NEW.trashed_by IS NOT NULL
        OR NEW.restore_until IS NOT NULL OR NEW.trash_generation <> 0) THEN
      RAISE EXCEPTION 'RECORD_TRASH_STATE_IS_PROTECTED' USING ERRCODE = 'BB031';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.trashed_at IS NOT NULL AND NEW.trashed_at IS NOT NULL THEN
    IF pg_catalog.pg_trigger_depth() = 1 THEN
      RAISE EXCEPTION 'RECORD_TRASH_STATE_IS_PROTECTED' USING ERRCODE = 'BB031';
    ELSIF TG_RELID = 'public.events'::pg_catalog.regclass THEN
      IF NEW.artist_id IS DISTINCT FROM OLD.artist_id
         AND EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
        RAISE EXCEPTION 'RECORD_TRASH_STATE_IS_PROTECTED' USING ERRCODE = 'BB031';
      END IF;
    END IF;
  END IF;
  IF api_role AND (NEW.trashed_at IS DISTINCT FROM OLD.trashed_at
      OR NEW.trashed_by IS DISTINCT FROM OLD.trashed_by
      OR NEW.restore_until IS DISTINCT FROM OLD.restore_until
      OR NEW.trash_generation IS DISTINCT FROM OLD.trash_generation) THEN
    RAISE EXCEPTION 'RECORD_TRASH_STATE_IS_PROTECTED' USING ERRCODE = 'BB031';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_trash_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER promoters_trash_guard BEFORE INSERT OR UPDATE ON public.promoters
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_guard();
CREATE TRIGGER bookings_trash_guard BEFORE INSERT OR UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_guard();
CREATE TRIGGER events_trash_guard BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_guard();

-- BB031 also covers the one cascade that could remove a booking in the trash behind the
-- member's back: deleting its artist (001 bookings_artist_id_fkey ON DELETE CASCADE; members
-- hold DELETE on artists). The artist delete is refused while one of its bookings is in the
-- trash. Removing the whole workspace still cascades: by then the workspace row is gone. The
-- operator purge deletes at depth 1 and is not affected.
CREATE FUNCTION public.backbeat_trash_keep_booking()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF OLD.trashed_at IS NOT NULL AND pg_catalog.pg_trigger_depth() > 1
     AND EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
    RAISE EXCEPTION 'RECORD_TRASH_STATE_IS_PROTECTED' USING ERRCODE = 'BB031';
  END IF;
  RETURN OLD;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_trash_keep_booking() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bookings_trash_keep BEFORE DELETE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_keep_booking();

-- BB033: nothing is attached to, changed under or removed from a row in the trash. The KEY SHARE
-- lock on the parent serializes with "move to trash" (FOR UPDATE on the same row): either the
-- link is seen by the eligibility test, or the parent is already in the trash and the write is
-- refused. Nested referential actions (the purge removing a booking's own legs and stays) pass.
-- Contract link writes also check when nested: its booking FK is NO ACTION, not a cascading
-- write, and workspace removal deletes the contracts without invoking their link trigger.
-- TG_ARGV: parent table, child column holding the parent id.
CREATE FUNCTION public.backbeat_trash_block_link()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  child jsonb := pg_catalog.to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  parent_id uuid := (child ->> TG_ARGV[1])::uuid;
  parent_trashed timestamptz;
BEGIN
  IF parent_id IS NOT NULL AND (pg_catalog.pg_trigger_depth() = 1 OR TG_TABLE_NAME = 'contracts') THEN
    EXECUTE pg_catalog.format(
      'SELECT trashed_at FROM public.%I WHERE id = $1 AND workspace_id = $2 FOR KEY SHARE', TG_ARGV[0])
      INTO parent_trashed USING parent_id, (child ->> 'workspace_id')::uuid;
    IF parent_trashed IS NOT NULL THEN
      RAISE EXCEPTION 'PARENT_RECORD_IS_IN_TRASH' USING ERRCODE = 'BB033';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_trash_block_link() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bookings_promoter_not_trashed BEFORE INSERT OR UPDATE OF promoter_id ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_block_link('promoters', 'promoter_id');
CREATE TRIGGER events_promoter_not_trashed BEFORE INSERT OR UPDATE OF promoter_id ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_block_link('promoters', 'promoter_id');
CREATE TRIGGER events_booking_not_trashed BEFORE INSERT OR UPDATE OF booking_id ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_block_link('bookings', 'booking_id');
CREATE TRIGGER booking_payments_booking_not_trashed BEFORE INSERT OR UPDATE ON public.booking_payments
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_block_link('bookings', 'booking_id');
CREATE TRIGGER booking_travel_legs_booking_not_trashed BEFORE INSERT OR UPDATE OR DELETE ON public.booking_travel_legs
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_block_link('bookings', 'booking_id');
CREATE TRIGGER booking_stays_booking_not_trashed BEFORE INSERT OR UPDATE OR DELETE ON public.booking_stays
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_block_link('bookings', 'booking_id');
DO $contracts$
BEGIN
  IF pg_catalog.to_regclass('public.contracts') IS NOT NULL THEN
    CREATE TRIGGER contracts_booking_not_trashed BEFORE INSERT OR UPDATE OF workspace_id, booking_id ON public.contracts
      FOR EACH ROW EXECUTE FUNCTION public.backbeat_trash_block_link('bookings', 'booking_id');
  END IF;
END
$contracts$;

-- ---------------------------------------------------------------------------------------------
-- Member entry points (EXECUTE: authenticated). The actor is auth.uid(), never a parameter.
-- Unknown record, other workspace and non-member all answer BB030.
-- ---------------------------------------------------------------------------------------------

-- 30 periods of 24 hours from the database clock (plan #49, section 4). Stored once per episode.
CREATE FUNCTION public.backbeat_trash_cutoff(moved timestamptz)
RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT moved + INTERVAL '720 hours' $$;
REVOKE ALL ON FUNCTION public.backbeat_trash_cutoff(timestamptz) FROM PUBLIC, anon, authenticated;

-- Why a row cannot go to the trash; NULL when it can. The caller holds the row lock. VOLATILE
-- on purpose: it must see links committed while the caller waited for that lock.
CREATE FUNCTION public.backbeat_trash_blocker(p_kind text, p_workspace_id uuid, p_id uuid)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  booking_status text;
  event_booking uuid;
BEGIN
  IF p_kind = 'promoter' THEN
    -- Any link counts, whatever the status of the linked record, trashed ones included.
    IF EXISTS (SELECT 1 FROM public.bookings WHERE workspace_id = p_workspace_id AND promoter_id = p_id)
       OR EXISTS (SELECT 1 FROM public.events WHERE workspace_id = p_workspace_id AND promoter_id = p_id) THEN
      RETURN 'blocked_linked';
    END IF;
  ELSIF p_kind = 'booking' THEN
    SELECT status INTO booking_status FROM public.bookings WHERE workspace_id = p_workspace_id AND id = p_id;
    IF booking_status = 'completed' THEN RETURN 'blocked_completed'; END IF;
    IF booking_status NOT IN ('in_progress', 'hold', 'option', 'confirmed', 'cancelled') THEN
      RETURN 'blocked_status';
    END IF;
    IF EXISTS (SELECT 1 FROM public.events WHERE workspace_id = p_workspace_id AND booking_id = p_id) THEN
      RETURN 'blocked_event';
    END IF;
    -- Every recorded payment counts, voided and corrected ones included.
    IF EXISTS (SELECT 1 FROM public.booking_payments WHERE workspace_id = p_workspace_id AND booking_id = p_id) THEN
      RETURN 'blocked_payments';
    END IF;
    -- 013 is optional; do not plan the SELECT at all on a 001-010 schema. Every contract
    -- counts (including cancelled), matching the 013 NO ACTION FK and protecting purge.
    IF pg_catalog.to_regclass('public.contracts') IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM public.contracts
        WHERE workspace_id = p_workspace_id AND booking_id = p_id) THEN
        RETURN 'blocked_contracts';
      END IF;
      -- A link only locks the booking; a fixed transaction snapshot could still miss it
      -- after winning FOR UPDATE. Do not treat an absence in such a snapshot as eligible.
      IF pg_catalog.current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
        RAISE EXCEPTION 'RECOVERABLE_DELETION_CONTRACTS_REQUIRE_READ_COMMITTED' USING ERRCODE = '0A000';
      END IF;
    END IF;
  ELSE
    SELECT booking_id INTO event_booking FROM public.events WHERE workspace_id = p_workspace_id AND id = p_id;
    IF event_booking IS NOT NULL THEN RETURN 'blocked_from_booking'; END IF;
  END IF;
  RETURN NULL;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_trash_blocker(text, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Move to trash. Returns 'trashed', 'already_trashed' (same cutoff, nothing changes) or the
-- blocker. The record keeps its id, workspace and every relation.
CREATE FUNCTION public.backbeat_trash_move(p_workspace_id uuid, p_kind text, p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  target_table text;
  was_trashed timestamptz;
  generation bigint;
  blocker text;
  moved timestamptz;
  cutoff timestamptz;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('promoter', 'booking', 'event')
     OR auth.uid() IS NULL OR NOT public.backbeat_is_active_member(p_workspace_id) THEN
    RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'BB030';
  END IF;
  target_table := p_kind || 's';
  EXECUTE pg_catalog.format(
    'SELECT trashed_at, trash_generation FROM public.%I WHERE id = $1 AND workspace_id = $2 FOR UPDATE',
    target_table) INTO was_trashed, generation USING p_id, p_workspace_id;
  IF generation IS NULL THEN
    RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'BB030';
  END IF;
  IF was_trashed IS NOT NULL THEN RETURN 'already_trashed'; END IF;
  blocker := public.backbeat_trash_blocker(p_kind, p_workspace_id, p_id);
  IF blocker IS NOT NULL THEN RETURN blocker; END IF;
  -- Read after the row lock and the eligibility test: a move that waited, or runs in a long
  -- transaction, still gets its full window (now() would be the transaction start).
  moved := pg_catalog.clock_timestamp();
  cutoff := public.backbeat_trash_cutoff(moved);
  EXECUTE pg_catalog.format(
    'UPDATE public.%I SET trashed_at = $1, trashed_by = $2, restore_until = $3,
       trash_generation = trash_generation + 1 WHERE id = $4 AND workspace_id = $5', target_table)
    USING moved, auth.uid(), cutoff, p_id, p_workspace_id;
  INSERT INTO public.recoverable_deletion_log (workspace_id, kind, record_id, action, actor_id, generation, restore_until)
  VALUES (p_workspace_id, p_kind, p_id, 'trashed', auth.uid(), generation + 1, cutoff);
  RETURN 'trashed';
END
$function$;

-- Restore: the same row, strictly before its stored cutoff. Nothing commercial is re-run: no
-- status change, no notification, no conversion. A row already restored answers 'already_active'.
CREATE FUNCTION public.backbeat_trash_restore(p_workspace_id uuid, p_kind text, p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  target_table text;
  was_trashed timestamptz;
  cutoff timestamptz;
  generation bigint;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('promoter', 'booking', 'event')
     OR auth.uid() IS NULL OR NOT public.backbeat_is_active_member(p_workspace_id) THEN
    RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'BB030';
  END IF;
  target_table := p_kind || 's';
  EXECUTE pg_catalog.format(
    'SELECT trashed_at, restore_until, trash_generation FROM public.%I
       WHERE id = $1 AND workspace_id = $2 FOR UPDATE', target_table)
    INTO was_trashed, cutoff, generation USING p_id, p_workspace_id;
  IF generation IS NULL THEN
    RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'BB030';
  END IF;
  IF was_trashed IS NULL THEN RETURN 'already_active'; END IF;
  -- The clock is read after the row lock: a restore that waited past the cutoff, or runs in a
  -- long transaction, is refused (now() would still be the transaction start).
  IF NOT (pg_catalog.clock_timestamp() < cutoff) THEN
    RAISE EXCEPTION 'RECORD_RESTORE_WINDOW_CLOSED' USING ERRCODE = 'BB032';
  END IF;
  EXECUTE pg_catalog.format(
    'UPDATE public.%I SET trashed_at = NULL, trashed_by = NULL, restore_until = NULL,
       trash_generation = trash_generation + 1 WHERE id = $1 AND workspace_id = $2', target_table)
    USING p_id, p_workspace_id;
  INSERT INTO public.recoverable_deletion_log (workspace_id, kind, record_id, action, actor_id, generation)
  VALUES (p_workspace_id, p_kind, p_id, 'restored', auth.uid(), generation + 1);
  RETURN 'restored';
END
$function$;

-- ---------------------------------------------------------------------------------------------
-- Purge (operator only; EXECUTE revoked from every API role). HOW and WHEN it runs is not
-- decided here: plan #49 B10 reserves that choice to Alberto. No cron or runner is created.
-- Deletes rows whose cutoff has passed, at most p_limit per kind and call, re-checking the
-- blocker under the row lock. A row that became ineligible is left in place and counted as
-- skipped. A booking takes its own travel legs and stays with it (009 ON DELETE CASCADE:
-- children that exist only for that booking); no other reference is cascaded or nulled here.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.backbeat_trash_purge(p_limit integer DEFAULT 200)
RETURNS TABLE (kind text, purged integer, skipped integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  item record;
  current_kind text;
  done integer;
  left_in_place integer;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_PURGE_LIMIT_INVALID';
  END IF;
  -- Events before bookings before promoters: a purged row never leaves a newer blocker behind.
  FOREACH current_kind IN ARRAY ARRAY['event', 'booking', 'promoter'] LOOP
    done := 0; left_in_place := 0;
    FOR item IN EXECUTE pg_catalog.format(
      'SELECT id, workspace_id, trash_generation FROM public.%I
         WHERE trashed_at IS NOT NULL AND restore_until <= pg_catalog.now()
         ORDER BY restore_until, id LIMIT $1 FOR UPDATE SKIP LOCKED', current_kind || 's') USING p_limit
    LOOP
      IF public.backbeat_trash_blocker(current_kind, item.workspace_id, item.id) IS NOT NULL THEN
        left_in_place := left_in_place + 1;
        CONTINUE;
      END IF;
      INSERT INTO public.recoverable_deletion_log (workspace_id, kind, record_id, action, actor_id, generation)
      VALUES (item.workspace_id, current_kind, item.id, 'purged', NULL, item.trash_generation + 1);
      EXECUTE pg_catalog.format('DELETE FROM public.%I WHERE id = $1 AND workspace_id = $2', current_kind || 's')
        USING item.id, item.workspace_id;
      done := done + 1;
    END LOOP;
    kind := current_kind; purged := done; skipped := left_in_place;
    RETURN NEXT;
  END LOOP;
END
$function$;

REVOKE ALL ON FUNCTION public.backbeat_trash_move(uuid, text, uuid),
  public.backbeat_trash_restore(uuid, text, uuid),
  public.backbeat_trash_purge(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backbeat_trash_move(uuid, text, uuid),
  public.backbeat_trash_restore(uuid, text, uuid) TO authenticated;

-- Hard delete leaves the ordinary client. Workspace removal still cascades (referential action
-- of the workspace foreign keys, not a client DELETE on these tables).
REVOKE DELETE ON public.promoters, public.bookings, public.events FROM authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
