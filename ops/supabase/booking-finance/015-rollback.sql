-- Rollback of migrations/015_booking_payment_correction_version.sql. Same explicit target as 015.
-- ORDER INSIDE THIS FILE MATTERS: both 010 functions are restored FIRST, and only then the CHECK
-- and the column are dropped. The 015 guard function names replaces_version; dropping the column
-- under it would make every payment UPDATE fail, including "Mark as paid today".
-- Effect: the 010 behaviour returns, including defect BF01 (a correction is no longer checked
-- against the original's version). Payments, history and corrections written with a token stay
-- valid rows; only the recorded tokens (replaces_version) are discarded with the column.
-- App order: either side may go first. With this file applied and the 015 app still live, a
-- correction is refused with a generic error and nothing is written; redeploy the previous app
-- version to correct payments again.
-- Refused over a later change: under the table lock, both installed functions must be exactly
-- 015's (md5 of prosrc). A later migration may replace them to protect more columns (payment
-- method and payee, ARCH-20261221-booking-sale-fields slice 1); putting the 010 bodies back over
-- it would silently remove that protection. Nothing is changed when it refuses.
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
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
      AND table_name = 'booking_payments' AND column_name = 'replaces_version') THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_NOT_PRESENT';
  END IF;
END
$guard$;

LOCK TABLE public.booking_payments IN SHARE ROW EXCLUSIVE MODE;

-- Replace only 015's own functions (their bodies, byte for byte), checked under the lock.
DO $installed$
BEGIN
  IF (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc
      WHERE oid = pg_catalog.to_regprocedure('public.backbeat_booking_payment_history_insert()'))
        IS DISTINCT FROM '4ca5d382b144e2a2081dcc8ae6eb882a'
    OR (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc
      WHERE oid = pg_catalog.to_regprocedure('public.backbeat_guard_booking_payment_record()'))
        IS DISTINCT FROM '7f2e2fd67eabf3caf3751ac7571508b6' THEN
    RAISE EXCEPTION 'PAYMENT_CORRECTION_015_FUNCTIONS_NOT_015';
  END IF;
END
$installed$;

-- 1. The 010 functions, byte for byte as in migrations/010_booking_payment_history.sql.
CREATE OR REPLACE FUNCTION public.backbeat_booking_payment_history_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $function$
DECLARE
  original_booking uuid;
  original_void text;
BEGIN
  IF NEW.voided_at IS NOT NULL OR NEW.void_kind IS NOT NULL OR NEW.void_reason IS NOT NULL THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_VOID_ON_INSERT' USING ERRCODE = 'BB007';
  END IF;
  IF NEW.replaces_payment_id IS NOT NULL THEN
    -- FOR UPDATE serializes two corrections of the same original.
    SELECT p.booking_id, p.void_kind INTO original_booking, original_void
      FROM public.booking_payments AS p
      WHERE p.workspace_id = NEW.workspace_id AND p.id = NEW.replaces_payment_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN NEW; -- left to the foreign key (23503) and to RLS
    END IF;
    IF original_booking IS DISTINCT FROM NEW.booking_id OR original_void IS NOT NULL THEN
      RAISE EXCEPTION 'BOOKING_PAYMENT_CORRECTION_INVALID' USING ERRCODE = 'BB007';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.backbeat_guard_booking_payment_record()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $function$
BEGIN
  -- Identity, parent, amounts, dates other than a first paid date, and the note are history.
  IF ROW(NEW.id, NEW.workspace_id, NEW.booking_id, NEW.created_at, NEW.kind, NEW.amount_minor,
         NEW.currency, NEW.due_on, NEW.note, NEW.replaces_payment_id)
     IS DISTINCT FROM ROW(OLD.id, OLD.workspace_id, OLD.booking_id, OLD.created_at, OLD.kind,
         OLD.amount_minor, OLD.currency, OLD.due_on, OLD.note, OLD.replaces_payment_id) THEN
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

-- 2. Only now the shape: no function reads the column any more.
ALTER TABLE public.booking_payments
  DROP CONSTRAINT booking_payments_replaces_version_check,
  DROP COLUMN replaces_version;

NOTIFY pgrst, 'reload schema';
COMMIT;
