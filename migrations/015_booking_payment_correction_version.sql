-- Atomic check and correction for payment corrections (BF01, fix handoff of 2026-12-07).
-- Request ARCH-20261211-payment-correction r01. Alberto's decision on Telegram, 2026-12-11 12:39:
-- 1A (version token checked by the insert trigger), 2a (the token is the database-maintained
-- updated_at), 3a (a correction without a token is refused), 6a (bounded implementation).
--
-- Defect: a correction opened before the original was marked as paid elsewhere replaced it with
-- an unpaid row, so Paid dropped (EUR 150 -> EUR 0) with no warning.
--
-- What it changes:
--  * booking_payments.replaces_version timestamptz, nullable, with a CHECK: only a correction
--    carries it. It records the original's updated_at as the editor read it.
--  * backbeat_booking_payment_history_insert() (BEFORE INSERT, 010) is replaced: under the lock
--    it already takes on the original (FOR UPDATE), it compares replaces_version with the
--    original's updated_at and raises SQLSTATE BB060 when they differ or the token is missing.
--    Nothing is written. BB007 (other booking, original already voided or corrected) is checked
--    first and is unchanged, so a replayed correction is still told apart from a conflict.
--  * backbeat_guard_booking_payment_record() (BEFORE UPDATE, 010) is replaced: replaces_version
--    joins the columns that are history and cannot be edited (BB006). Nothing else changes in it.
-- What it does not change: no existing row is rewritten or backfilled (earlier corrections keep
-- a null token). No grant, role, policy or RLS change; CREATE OR REPLACE keeps the functions'
-- ACL (no EXECUTE for PUBLIC, anon, authenticated) and their triggers. Totals, void, mark as
-- paid, new payments and the no-delete rule are untouched.
--
-- Preconditions (the guard refuses otherwise):
--  * explicit target, single synthetic marker row (as 010);
--  * the 010 shape: replaces_payment_id, the three 010 triggers, and both functions above with
--    exactly the 010 bodies (md5 of prosrc), so that this file replaces what the repository holds;
--  * booking_payments.updated_at timestamptz NOT NULL and its touch trigger (007);
--  * replaces_version not present yet.
-- Requires 001-010. Independent of 011, 012, 013 and 014: it applies with 011 present and
-- 013/014 absent (the staging shape), and does not read or touch the receipts table or triggers.
-- NOT APPLIED ANYWHERE. RESERVED (AGENTS.md, r03 point 3): Alberto approves these exact bytes,
-- the staging target and the order first. Order: either side may go first; until both are live a
-- correction is refused with a generic error and nothing is written (see the pull request).
-- Explicit target:
--   SET backbeat.booking_payment_correction_target = 'development';                 -- synthetic local
--   SET backbeat.booking_payment_correction_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Rollback: ops/supabase/booking-finance/015-rollback.sql (restores both 010 functions first,
-- then drops the CHECK and the column).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.booking_payment_correction_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.booking_payments') IS NULL OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'booking_payments' AND column_name = 'replaces_payment_id'
  ) OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger
      WHERE tgrelid = 'public.booking_payments'::pg_catalog.regclass AND NOT tgisinternal AND tgenabled = 'O'
        AND (tgname, tgfoid) IN (
          ('booking_payments_history_insert', pg_catalog.to_regprocedure('public.backbeat_booking_payment_history_insert()')),
          ('booking_payments_history_mark_corrected', pg_catalog.to_regprocedure('public.backbeat_booking_payment_mark_corrected()')),
          ('booking_payments_zz_guard_record', pg_catalog.to_regprocedure('public.backbeat_guard_booking_payment_record()')))) <> 3 THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_REQUIRES_010';
  END IF;
  -- The token is the 007 column, maintained by the 007 touch trigger on every update.
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'booking_payments' AND column_name = 'updated_at'
      AND data_type = 'timestamp with time zone' AND is_nullable = 'NO')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
      WHERE tgrelid = 'public.booking_payments'::pg_catalog.regclass AND NOT tgisinternal AND tgenabled = 'O'
        AND tgname = 'booking_payments_updated_at'
        AND tgfoid = pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()')) THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_VERSION_SOURCE_MISSING';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'booking_payments' AND column_name = 'replaces_version') THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_ALREADY_PRESENT';
  END IF;
  -- Replace only the functions this repository holds for 010 (their bodies, byte for byte).
  IF (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc
      WHERE oid = pg_catalog.to_regprocedure('public.backbeat_booking_payment_history_insert()'))
        IS DISTINCT FROM '1556338f0cc812efd0181cbfec33885d'
    OR (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc
      WHERE oid = pg_catalog.to_regprocedure('public.backbeat_guard_booking_payment_record()'))
        IS DISTINCT FROM 'ff4567f7049a745560ec00954dc76298' THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_FUNCTIONS_NOT_010';
  END IF;
END
$guard$;

-- Serialize with concurrent payment writes while the shape and the functions change.
LOCK TABLE public.booking_payments IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.booking_payments
  ADD COLUMN replaces_version timestamptz,
  ADD CONSTRAINT booking_payments_replaces_version_check
    CHECK (replaces_version IS NULL OR replaces_payment_id IS NOT NULL);

-- SQLSTATE BB060: the original changed after the correction was opened, or no token was sent.
CREATE OR REPLACE FUNCTION public.backbeat_booking_payment_history_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $function$
DECLARE
  original_booking uuid;
  original_void text;
  original_version timestamptz;
BEGIN
  IF NEW.voided_at IS NOT NULL OR NEW.void_kind IS NOT NULL OR NEW.void_reason IS NOT NULL THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_VOID_ON_INSERT' USING ERRCODE = 'BB007';
  END IF;
  IF NEW.replaces_payment_id IS NOT NULL THEN
    -- FOR UPDATE serializes two corrections of the same original, and a correction with any
    -- other change of the original: a concurrent writer has committed before this row is read.
    SELECT p.booking_id, p.void_kind, p.updated_at
      INTO original_booking, original_void, original_version
      FROM public.booking_payments AS p
      WHERE p.workspace_id = NEW.workspace_id AND p.id = NEW.replaces_payment_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN NEW; -- left to the foreign key (23503) and to RLS
    END IF;
    IF original_booking IS DISTINCT FROM NEW.booking_id OR original_void IS NOT NULL THEN
      RAISE EXCEPTION 'BOOKING_PAYMENT_CORRECTION_INVALID' USING ERRCODE = 'BB007';
    END IF;
    -- Same statement, same lock: the correction is written only against the version it was
    -- opened at. A missing token is refused (fail closed).
    IF NEW.replaces_version IS NULL OR NEW.replaces_version <> original_version THEN
      RAISE EXCEPTION 'BOOKING_PAYMENT_CORRECTION_CONFLICT' USING ERRCODE = 'BB060';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.backbeat_guard_booking_payment_record()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $function$
BEGIN
  -- Identity, parent, amounts, dates other than a first paid date, the note and the version a
  -- correction was opened at are history.
  IF ROW(NEW.id, NEW.workspace_id, NEW.booking_id, NEW.created_at, NEW.kind, NEW.amount_minor,
         NEW.currency, NEW.due_on, NEW.note, NEW.replaces_payment_id, NEW.replaces_version)
     IS DISTINCT FROM ROW(OLD.id, OLD.workspace_id, OLD.booking_id, OLD.created_at, OLD.kind,
         OLD.amount_minor, OLD.currency, OLD.due_on, OLD.note, OLD.replaces_payment_id, OLD.replaces_version) THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
  END IF;
  IF OLD.void_kind IS NOT NULL THEN
    -- A voided or corrected row is final; an identical replay is a no-op.
    IF ROW(NEW.paid_on, NEW.void_kind, NEW.void_reason, NEW.voided_at)
       IS DISTINCT FROM ROW(OLD.paid_on, OLD.void_kind, OLD.void_reason, OLD.voided_at) THEN
      RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
    END IF;
    NEW.updated_at := OLD.updated_at;
    RETURN NEW;
  END IF;
  IF NEW.void_kind IS NOT NULL THEN
    IF NEW.paid_on IS DISTINCT FROM OLD.paid_on THEN
      RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
    END IF;
    -- 'corrected' only together with its replacement (see the AFTER INSERT trigger).
    IF NEW.void_kind = 'corrected' AND NOT EXISTS (
      SELECT 1 FROM public.booking_payments AS p
      WHERE p.workspace_id = OLD.workspace_id AND p.replaces_payment_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'BOOKING_PAYMENT_CORRECTION_INVALID' USING ERRCODE = 'BB007';
    END IF;
    NEW.voided_at := pg_catalog.now();
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
  END IF;
  IF NEW.void_reason IS NOT NULL OR NEW.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
  END IF;
  -- The only ordinary change: a first paid date. A paid date is never changed or cleared.
  IF OLD.paid_on IS NOT NULL AND NEW.paid_on IS DISTINCT FROM OLD.paid_on THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
  END IF;
  RETURN NEW;
END
$function$;

-- Grants, RLS and policies on booking_payments are unchanged; the functions keep their ACL.
NOTIFY pgrst, 'reload schema';
COMMIT;
