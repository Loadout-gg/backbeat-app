-- Payment method and payee (BACKLOG F51, slice 1: cash collection).
-- Request ARCH-20261221-booking-sale-fields r02 (D1, D2, D15). Alberto's decisions: r01 record
-- (Telegram, 2026-12-23, QA1/QA7) and r02 record (2026-12-30: QA10, rollback, independence from
-- 016). Simone started slice 1 on 2026-12-30.
--
-- Why: the agency agrees per deal how the promoter pays and who collects (the artist, the agency
-- or each its own share). Today that survives only in the free-text note.
--
-- What it changes:
--  * booking_payments.method text, nullable, CHECK bank_transfer | cash | other;
--  * booking_payments.payee text, nullable, CHECK artist | agency;
--  * backbeat_guard_booking_payment_record() (BEFORE UPDATE) is replaced by the 015 body plus the
--    write rule: a written method or payee never changes and is never cleared; an empty one can be
--    filled once on a current payment, paid or not; never on a voided or corrected payment, nor in
--    the statement that voids or corrects it (BB006). Filling moves updated_at (007 touch
--    trigger), so a correction already open on that payment is refused as changed (BB060, 015).
-- What it does not change: backbeat_booking_payment_history_insert() stays at the 015 body; a
-- correction is a new row and carries its own method and payee. No existing row is rewritten or
-- backfilled: NULL means "not recorded". No grant, role, policy or RLS change; CREATE OR REPLACE
-- keeps the function's ACL and its trigger. Promoter total, Paid and Outstanding are untouched.
-- The table holds only what the promoter pays: a share the agency forwards to the artist is not a
-- row here.
--
-- Preconditions (the guard refuses otherwise). It checks only what this file depends on:
--  * explicit target, single synthetic marker row (as 015);
--  * booking_payments with the 015 column, the three 010 triggers and the 007 touch trigger;
--  * both functions with exactly the 015 bodies (md5 of prosrc), checked under the table lock;
--  * method and payee not present yet.
-- Requires 001-010 and 015. It neither checks nor reads anything of 011-014, 016 and 017. Tested on
-- the staging shape (011, 012, 017 present; 013, 014 absent), with 016 absent and with 016 present
-- (016 changes only events and promoters).
-- NOT APPLIED ANYWHERE. RESERVED (AGENTS.md): Alberto approves these exact bytes, the staging
-- target and the order first. Order: this file BEFORE the app that reads the two columns; that
-- app without them shows "Payments could not be loaded". The previous app works with this file
-- applied: it never sends the two fields.
-- Explicit target:
--   SET backbeat.booking_payment_method_payee_target = 'development';                 -- synthetic local
--   SET backbeat.booking_payment_method_payee_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Checks: ops/supabase/booking-finance/018-preflight.sql and 018-postflight.sql (read-only).
-- Rollback: the app only; the columns and this guard stay. There is no SQL rollback file, on
-- purpose: see ops/supabase/booking-finance/018-rollback.md. 015-rollback.sql refuses while this
-- guard is installed.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.booking_payment_method_payee_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'PAYMENT_METHOD_PAYEE_018_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_METHOD_PAYEE_018_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'PAYMENT_METHOD_PAYEE_018_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.booking_payments') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_METHOD_PAYEE_018_REQUIRES_015';
  END IF;
END
$guard$;

-- Serialize with concurrent payment writes, and with 015-rollback.sql, which takes the same lock.
LOCK TABLE public.booking_payments IN SHARE ROW EXCLUSIVE MODE;

DO $installed$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'booking_payments' AND column_name IN ('method', 'payee')) THEN
    RAISE EXCEPTION 'PAYMENT_METHOD_PAYEE_018_ALREADY_PRESENT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = 'booking_payments' AND column_name = 'replaces_version')
    OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger
      WHERE tgrelid = 'public.booking_payments'::pg_catalog.regclass AND NOT tgisinternal AND tgenabled = 'O'
        AND (tgname, tgfoid) IN (
          ('booking_payments_history_insert', pg_catalog.to_regprocedure('public.backbeat_booking_payment_history_insert()')),
          ('booking_payments_history_mark_corrected', pg_catalog.to_regprocedure('public.backbeat_booking_payment_mark_corrected()')),
          ('booking_payments_updated_at', pg_catalog.to_regprocedure('public.backbeat_touch_updated_at()')),
          ('booking_payments_zz_guard_record', pg_catalog.to_regprocedure('public.backbeat_guard_booking_payment_record()')))) <> 4 THEN
    RAISE EXCEPTION 'PAYMENT_METHOD_PAYEE_018_REQUIRES_015';
  END IF;
  -- Replace only the guard this repository holds for 015, beside 015's own insert check.
  IF (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc
      WHERE oid = pg_catalog.to_regprocedure('public.backbeat_booking_payment_history_insert()'))
        IS DISTINCT FROM '4ca5d382b144e2a2081dcc8ae6eb882a'
    OR (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc
      WHERE oid = pg_catalog.to_regprocedure('public.backbeat_guard_booking_payment_record()'))
        IS DISTINCT FROM '7f2e2fd67eabf3caf3751ac7571508b6' THEN
    RAISE EXCEPTION 'PAYMENT_METHOD_PAYEE_018_FUNCTIONS_NOT_015';
  END IF;
END
$installed$;

ALTER TABLE public.booking_payments
  ADD COLUMN method text,
  ADD COLUMN payee text,
  ADD CONSTRAINT booking_payments_method_check CHECK (method IN ('bank_transfer', 'cash', 'other')),
  ADD CONSTRAINT booking_payments_payee_check CHECK (payee IN ('artist', 'agency'));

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
  -- A written method or payee never changes and is never cleared: a mistake is corrected (018).
  IF (OLD.method IS NOT NULL AND NEW.method IS DISTINCT FROM OLD.method)
     OR (OLD.payee IS NOT NULL AND NEW.payee IS DISTINCT FROM OLD.payee) THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
  END IF;
  IF OLD.void_kind IS NOT NULL THEN
    -- A voided or corrected row is final; an identical replay is a no-op.
    IF ROW(NEW.paid_on, NEW.void_kind, NEW.void_reason, NEW.voided_at, NEW.method, NEW.payee)
       IS DISTINCT FROM ROW(OLD.paid_on, OLD.void_kind, OLD.void_reason, OLD.voided_at, OLD.method, OLD.payee) THEN
      RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
    END IF;
    NEW.updated_at := OLD.updated_at;
    RETURN NEW;
  END IF;
  IF NEW.void_kind IS NOT NULL THEN
    -- Nothing is filled in the statement that voids or corrects.
    IF ROW(NEW.paid_on, NEW.method, NEW.payee) IS DISTINCT FROM ROW(OLD.paid_on, OLD.method, OLD.payee) THEN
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
  -- The only ordinary changes: a first paid date, a first method and a first payee. A paid date
  -- is never changed or cleared.
  IF OLD.paid_on IS NOT NULL AND NEW.paid_on IS DISTINCT FROM OLD.paid_on THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
  END IF;
  RETURN NEW;
END
$function$;

-- Grants, RLS and policies on booking_payments are unchanged; the function keeps its ACL.
NOTIFY pgrst, 'reload schema';
COMMIT;
