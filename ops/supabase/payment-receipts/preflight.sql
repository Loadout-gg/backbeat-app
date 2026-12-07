-- Read-only preflight for migrations/014_payment_receipts.sql. Changes nothing.
-- Expect: marker row of the intended target; receipts_table_present = false; history_columns = 4
-- (010 applied). legacy_paid_without_receipt is the number of live payments that the app will
-- show as "paid date recorded, receipt missing" after 014 (counts only, no identities).
SELECT id, environment, synthetic_only FROM public.runtime_environment;
SELECT pg_catalog.to_regclass('public.booking_payment_receipts') IS NOT NULL AS receipts_table_present;
SELECT pg_catalog.count(*) AS history_columns FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'booking_payments'
  AND column_name IN ('voided_at', 'void_kind', 'void_reason', 'replaces_payment_id');
SELECT pg_catalog.count(*) FILTER (WHERE paid_on IS NOT NULL AND void_kind IS NULL) AS legacy_paid_without_receipt,
  pg_catalog.count(*) FILTER (WHERE void_kind IS NULL) AS live_payments
FROM public.booking_payments;
SELECT t.tgname FROM pg_catalog.pg_trigger AS t
WHERE t.tgrelid = 'public.booking_payments'::pg_catalog.regclass AND NOT t.tgisinternal ORDER BY t.tgname;
