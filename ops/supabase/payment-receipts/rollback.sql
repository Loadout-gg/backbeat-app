-- Non-destructive rollback of migrations/014_payment_receipts.sql. Redeploy the app version
-- without receipts first. Restores the 010 behaviour: drops the paid gate and the correction
-- hand-over triggers, and closes the entry points (EXECUTE revoked) and the member read.
-- KEEPS booking_payment_receipts with every row, its functions, and the new unique key on
-- booking_payments. Storage objects are never touched by SQL: the bucket stays private.
-- After this, a payment is "paid" by its date alone again (the app version without receipts).
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
-- Same explicit target as 014: SET backbeat.payment_receipts_target = '...';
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
  IF pg_catalog.to_regclass('public.booking_payment_receipts') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_014_NOT_PRESENT';
  END IF;
END
$guard$;

DROP TRIGGER IF EXISTS booking_payments_receipt_gate ON public.booking_payments;
DROP TRIGGER IF EXISTS booking_payments_receipts_follow ON public.booking_payments;
REVOKE ALL ON FUNCTION public.backbeat_receipt_reserve(uuid, uuid, uuid, text),
  public.backbeat_receipt_pending_path(uuid, uuid, uuid),
  public.backbeat_receipt_finalize(uuid, uuid, uuid, text, bigint, text),
  public.backbeat_receipt_void(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.booking_payment_receipts FROM PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
