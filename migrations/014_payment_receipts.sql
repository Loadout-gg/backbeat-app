-- Payment receipts, phase 1 of the promoter portal request (ARCH-20261123-promoter-portal r01):
-- agency-side receipts. Options D2-A (private Storage, server-only, as the 009 scans) and D3-A
-- (derived "paid"). Alberto's decision of 2026-12-05 on Telegram, point 4: start from the
-- agency-side receipts; keep payment date and history; a payment without a valid receipt goes
-- back into what is due, and it must stay explicit that the date is recorded and the receipt
-- is missing. Record: docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md
-- Spec, retention and open points: docs/payment-receipts.md
--
-- What it does:
--  * booking_payment_receipts: one row per uploaded file (pending -> stored -> voided). The file
--    lives in the private bucket "payment-receipts" (provisioned separately, reserved); the row
--    holds key, name, observed type, size, hash and who did what. Nothing is ever deleted here.
--  * Gate (BB050): a FIRST paid date is refused unless the payment has a stored receipt.
--  * No existing row is rewritten. A legacy payment with a paid date and no receipt keeps its
--    date; the app counts it as due and says "paid date recorded, receipt missing" (D3-A). The
--    same happens when the last receipt of a paid payment is voided. 010's rule (a set paid date
--    is never changed or cleared) is untouched.
--  * A correction (010) takes the stored receipts of the payment it replaces with it, so a paid
--    payment stays paid when only its amount, note or dates are corrected.
-- Access (RESERVED): active members read receipt rows; no API role inserts, updates or deletes
-- them. Reserve and finalize are the trusted server path (EXECUTE service_role only, as 009):
-- the server verifies the session user, checks the stored bytes itself, then finalizes. Voiding
-- is a member entry point for an active master or admin only (Simone, 2026-12-05).
-- NOT APPLIED ANYWHERE. Alberto approves these exact bytes, the staging target and the order.
-- IMPORTANT ORDER: the gate changes how a payment is marked paid. Apply 014 together with the
-- app version that uploads receipts; with the previous app "mark as paid" answers an error and
-- nothing is lost. Requires 001-010. Independent of 011, 012 and 013. Explicit target:
--   SET backbeat.payment_receipts_target = 'development';                 -- synthetic local
--   SET backbeat.payment_receipts_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Rollback (keeps the table and every row; restores 010 behaviour):
--   ops/supabase/payment-receipts/rollback.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.payment_receipts_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_014_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_014_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_014_MARKER_MISMATCH';
  END IF;
  -- Needs the 010 history columns on booking_payments.
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'booking_payments' AND column_name = 'replaces_payment_id')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class
      WHERE oid = pg_catalog.to_regclass('public.booking_payments') AND relrowsecurity) THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_014_PREREQUISITE_MISSING';
  END IF;
  IF pg_catalog.to_regclass('public.booking_payment_receipts') IS NOT NULL THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_014_ALREADY_PRESENT';
  END IF;
END
$guard$;

-- A receipt names its payment and that payment's booking; this key lets the database hold them
-- consistent.
ALTER TABLE public.booking_payments
  ADD CONSTRAINT booking_payments_workspace_booking_id_key UNIQUE (workspace_id, booking_id, id);

CREATE TABLE public.booking_payment_receipts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  object_path text NOT NULL UNIQUE,
  original_name text NOT NULL,
  state text NOT NULL DEFAULT 'pending',
  mime text,
  size_bytes bigint,
  sha256 text,
  uploader_kind text NOT NULL DEFAULT 'agency',
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  stored_at timestamptz,
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  CONSTRAINT booking_payment_receipts_workspace_id_id_key UNIQUE (workspace_id, id),
  -- NO ACTION: a payment with receipts is never removed on its own (010 already forbids it);
  -- removing the whole workspace still cascades.
  CONSTRAINT booking_payment_receipts_payment_fkey FOREIGN KEY (workspace_id, booking_id, payment_id)
    REFERENCES public.booking_payments(workspace_id, booking_id, id) ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT booking_payment_receipts_state_check CHECK (state IN ('pending', 'stored', 'voided')),
  CONSTRAINT booking_payment_receipts_uploader_check CHECK (uploader_kind IN ('agency', 'promoter')),
  CONSTRAINT booking_payment_receipts_name_check CHECK (pg_catalog.char_length(original_name) BETWEEN 1 AND 200),
  -- Observed facts about the stored bytes: all present from 'stored' on, all absent while pending.
  CONSTRAINT booking_payment_receipts_facts_check CHECK (
    (state = 'pending' AND mime IS NULL AND size_bytes IS NULL AND sha256 IS NULL AND stored_at IS NULL)
    OR (state IN ('stored', 'voided') AND stored_at IS NOT NULL
        -- Explicit: a NULL fact would make the tests below unknown, which a CHECK accepts.
        AND mime IS NOT NULL AND size_bytes IS NOT NULL AND sha256 IS NOT NULL
        AND mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp')
        AND size_bytes BETWEEN 1 AND 10485760 AND sha256 ~ '^[0-9a-f]{64}$')),
  CONSTRAINT booking_payment_receipts_void_check CHECK (
    (state = 'voided') = (voided_at IS NOT NULL)
    AND (state <> 'voided' OR (voided_by IS NOT NULL AND void_reason IS NOT NULL
         AND pg_catalog.char_length(void_reason) BETWEEN 1 AND 500))
    AND (state = 'voided' OR (voided_by IS NULL AND void_reason IS NULL)))
);
CREATE INDEX booking_payment_receipts_payment_idx
  ON public.booking_payment_receipts (workspace_id, payment_id, state);

ALTER TABLE public.booking_payment_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.booking_payment_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.booking_payment_receipts TO authenticated;
CREATE POLICY booking_payment_receipt_read ON public.booking_payment_receipts FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));

-- ---------------------------------------------------------------------------------------------
-- Gate and correction hand-over on booking_payments.
-- ---------------------------------------------------------------------------------------------

-- BB050: a first paid date needs a stored receipt. On INSERT only a correction can carry a paid
-- date, and only when the payment it replaces has a stored receipt (which then moves to it).
CREATE FUNCTION public.backbeat_payment_receipt_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  receipt_holder uuid;
BEGIN
  IF NEW.paid_on IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.paid_on IS NOT NULL THEN RETURN NEW; END IF;
    receipt_holder := NEW.id;
  ELSE
    receipt_holder := NEW.replaces_payment_id;
  END IF;
  IF receipt_holder IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.booking_payment_receipts AS r
    WHERE r.workspace_id = NEW.workspace_id AND r.payment_id = receipt_holder AND r.state = 'stored') THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPT_REQUIRED' USING ERRCODE = 'BB050';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_payment_receipt_gate() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER booking_payments_receipt_gate BEFORE INSERT OR UPDATE OF paid_on ON public.booking_payments
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_payment_receipt_gate();

-- A correction replaces a payment (010): its receipts follow the live payment. Named to run
-- after booking_payments_history_mark_corrected.
CREATE FUNCTION public.backbeat_payment_receipts_follow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.replaces_payment_id IS NOT NULL THEN
    UPDATE public.booking_payment_receipts SET payment_id = NEW.id
      WHERE workspace_id = NEW.workspace_id AND booking_id = NEW.booking_id
        AND payment_id = NEW.replaces_payment_id;
  END IF;
  RETURN NULL;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_payment_receipts_follow() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER booking_payments_receipts_follow AFTER INSERT ON public.booking_payments
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_payment_receipts_follow();

-- ---------------------------------------------------------------------------------------------
-- Trusted server path (EXECUTE: service_role only; not callable from a browser session).
-- p_actor is the user the server verified from the session; membership is re-read here.
-- BB051 = actor is not an active member (or not master/admin where required).
-- BB052 = payment or receipt not found in that workspace. BB053 = state does not allow it.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.backbeat_receipt_actor_role(p_actor uuid, p_workspace_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT m.role FROM public.workspace_members AS m
  WHERE p_actor IS NOT NULL AND m.workspace_id = p_workspace_id AND m.user_id = p_actor
    AND m.status = 'active';
$$;
REVOKE ALL ON FUNCTION public.backbeat_receipt_actor_role(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Reserve a private key for a pending, unservable receipt of a live payment. The key holds only
-- ids and a random part: never the file name.
CREATE FUNCTION public.backbeat_receipt_reserve(
  p_actor uuid, p_workspace_id uuid, p_payment_id uuid, p_original_name text)
RETURNS TABLE (receipt_id uuid, object_path text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  payment_booking uuid;
  payment_void text;
  new_id uuid := pg_catalog.gen_random_uuid();
  new_path text;
BEGIN
  IF public.backbeat_receipt_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'RECEIPT_ACTOR_NOT_ALLOWED' USING ERRCODE = 'BB051';
  END IF;
  SELECT p.booking_id, p.void_kind INTO payment_booking, payment_void FROM public.booking_payments AS p
    WHERE p.workspace_id = p_workspace_id AND p.id = p_payment_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECEIPT_NOT_FOUND' USING ERRCODE = 'BB052';
  END IF;
  IF payment_void IS NOT NULL THEN
    RAISE EXCEPTION 'RECEIPT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB053';
  END IF;
  new_path := p_workspace_id::text || '/' || payment_booking::text || '/' || p_payment_id::text || '/'
    || new_id::text || '/' || pg_catalog.gen_random_uuid()::text;
  INSERT INTO public.booking_payment_receipts (id, workspace_id, booking_id, payment_id, object_path,
      original_name, uploaded_by)
    VALUES (new_id, p_workspace_id, payment_booking, p_payment_id, new_path,
      pg_catalog.left(pg_catalog.btrim(coalesce(p_original_name, '')), 200), p_actor);
  RETURN QUERY SELECT new_id, new_path;
END
$function$;

-- Key of a pending reservation, for the server-side byte check that precedes finalize.
CREATE FUNCTION public.backbeat_receipt_pending_path(p_actor uuid, p_workspace_id uuid, p_receipt_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  found_state text;
  found_path text;
BEGIN
  IF public.backbeat_receipt_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'RECEIPT_ACTOR_NOT_ALLOWED' USING ERRCODE = 'BB051';
  END IF;
  SELECT r.state, r.object_path INTO found_state, found_path FROM public.booking_payment_receipts AS r
    WHERE r.workspace_id = p_workspace_id AND r.id = p_receipt_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECEIPT_NOT_FOUND' USING ERRCODE = 'BB052';
  END IF;
  IF found_state <> 'pending' THEN
    RAISE EXCEPTION 'RECEIPT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB053';
  END IF;
  RETURN found_path;
END
$function$;

-- Publish a receipt whose bytes the server has read: type observed from content, size, hash.
-- Only the reservation's own actor finalizes it; the CHECK refuses any type or size out of range.
CREATE FUNCTION public.backbeat_receipt_finalize(
  p_actor uuid, p_workspace_id uuid, p_receipt_id uuid, p_mime text, p_size_bytes bigint, p_sha256 text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  found_state text;
  found_actor uuid;
BEGIN
  IF public.backbeat_receipt_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'RECEIPT_ACTOR_NOT_ALLOWED' USING ERRCODE = 'BB051';
  END IF;
  SELECT r.state, r.uploaded_by INTO found_state, found_actor FROM public.booking_payment_receipts AS r
    WHERE r.workspace_id = p_workspace_id AND r.id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECEIPT_NOT_FOUND' USING ERRCODE = 'BB052';
  END IF;
  IF found_state <> 'pending' OR found_actor IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'RECEIPT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB053';
  END IF;
  UPDATE public.booking_payment_receipts
    SET state = 'stored', mime = p_mime, size_bytes = p_size_bytes, sha256 = p_sha256,
        stored_at = pg_catalog.clock_timestamp()
    WHERE workspace_id = p_workspace_id AND id = p_receipt_id;
END
$function$;

REVOKE ALL ON FUNCTION public.backbeat_receipt_reserve(uuid, uuid, uuid, text),
  public.backbeat_receipt_pending_path(uuid, uuid, uuid),
  public.backbeat_receipt_finalize(uuid, uuid, uuid, text, bigint, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.backbeat_receipt_reserve(uuid, uuid, uuid, text),
  public.backbeat_receipt_pending_path(uuid, uuid, uuid),
  public.backbeat_receipt_finalize(uuid, uuid, uuid, text, bigint, text) TO service_role;

-- ---------------------------------------------------------------------------------------------
-- Member entry point: void a wrong receipt. Active master or admin only, reason required. The
-- row and the file stay; the payment may go back to due (derived by the app).
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.backbeat_receipt_void(p_workspace_id uuid, p_receipt_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  found_state text;
  reason text := pg_catalog.btrim(coalesce(p_reason, ''));
BEGIN
  IF coalesce(public.backbeat_receipt_actor_role(auth.uid(), p_workspace_id), '') NOT IN ('master', 'admin') THEN
    RAISE EXCEPTION 'RECEIPT_ACTOR_NOT_ALLOWED' USING ERRCODE = 'BB051';
  END IF;
  SELECT r.state INTO found_state FROM public.booking_payment_receipts AS r
    WHERE r.workspace_id = p_workspace_id AND r.id = p_receipt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECEIPT_NOT_FOUND' USING ERRCODE = 'BB052';
  END IF;
  IF found_state <> 'stored' OR pg_catalog.char_length(reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'RECEIPT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB053';
  END IF;
  UPDATE public.booking_payment_receipts
    SET state = 'voided', voided_at = pg_catalog.clock_timestamp(), voided_by = auth.uid(), void_reason = reason
    WHERE workspace_id = p_workspace_id AND id = p_receipt_id;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_receipt_void(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.backbeat_receipt_void(uuid, uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
