-- Read-only postflight for migrations/014_payment_receipts.sql. Changes nothing.
-- Expect: rls = true; member privileges on the table = SELECT only; one policy; the two new
-- triggers on booking_payments beside the 007 / 010 ones; member_can_execute = true only for
-- backbeat_receipt_void; server_can_execute = true for reserve, pending_path and finalize only;
-- receipts by state are counts.
SELECT c.relname, c.relrowsecurity AS rls FROM pg_catalog.pg_class AS c
WHERE c.oid = 'public.booking_payment_receipts'::pg_catalog.regclass;
SELECT grantee, pg_catalog.string_agg(privilege_type::text, ', ' ORDER BY privilege_type::text) AS table_privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND table_name = 'booking_payment_receipts'
  AND grantee IN ('anon', 'authenticated', 'service_role')
GROUP BY grantee ORDER BY grantee;
SELECT policyname, cmd FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename = 'booking_payment_receipts' ORDER BY policyname;
SELECT t.tgname FROM pg_catalog.pg_trigger AS t
WHERE t.tgrelid = 'public.booking_payments'::pg_catalog.regclass AND NOT t.tgisinternal ORDER BY t.tgname;
SELECT p.proname,
  pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS member_can_execute,
  pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS server_can_execute
FROM pg_catalog.pg_proc AS p
WHERE p.pronamespace = 'public'::pg_catalog.regnamespace
  AND (p.proname LIKE 'backbeat\_receipt\_%' OR p.proname LIKE 'backbeat\_payment\_receipt%')
ORDER BY p.proname;
SELECT state, pg_catalog.count(*) AS receipts FROM public.booking_payment_receipts GROUP BY state ORDER BY state;
