-- Read-only preflight for migration 018 (payment method and payee). One pure SELECT: catalog reads
-- and row counts only, no row content. Run it before applying 018; it changes nothing.
-- Expected before 018: marker class of the intended target, every check row PASS, and the last row
-- READY_FOR_018. Keep the "access fingerprint": 018-postflight.sql must print the same value.
-- It looks only at booking_payments, its triggers and the two 015 functions, like 018 itself.
WITH checks(ord, item, ok, detail) AS (
  SELECT 10, 'booking_payments: 015 column replaces_version present', count(*) = 1, count(*)::text || '/1'
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'booking_payments' AND column_name = 'replaces_version'
  UNION ALL
  SELECT 11, 'booking_payments: method and payee not present yet', count(*) = 0, count(*)::text || '/0'
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'booking_payments' AND column_name IN ('method', 'payee')
  UNION ALL
  SELECT 12, 'booking_payments: 010 triggers and 007 touch trigger enabled', count(*) = 4, count(*)::text || '/4'
  FROM pg_trigger WHERE tgrelid = to_regclass('public.booking_payments') AND NOT tgisinternal AND tgenabled = 'O'
    AND (tgname, tgfoid) IN (
      ('booking_payments_history_insert', to_regprocedure('public.backbeat_booking_payment_history_insert()')),
      ('booking_payments_history_mark_corrected', to_regprocedure('public.backbeat_booking_payment_mark_corrected()')),
      ('booking_payments_updated_at', to_regprocedure('public.backbeat_touch_updated_at()')),
      ('booking_payments_zz_guard_record', to_regprocedure('public.backbeat_guard_booking_payment_record()')))
  UNION ALL
  SELECT 13, 'insert function is exactly 015''s',
         coalesce((SELECT md5(prosrc) = '4ca5d382b144e2a2081dcc8ae6eb882a' FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_booking_payment_history_insert()')), false),
         coalesce((SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_booking_payment_history_insert()')), 'ABSENT')
  UNION ALL
  SELECT 14, 'update guard is exactly 015''s',
         coalesce((SELECT md5(prosrc) = '7f2e2fd67eabf3caf3751ac7571508b6' FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_guard_booking_payment_record()')), false),
         coalesce((SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_guard_booking_payment_record()')), 'ABSENT')
)
SELECT ord, item, result, detail FROM (
  SELECT 1 AS ord, 'server' AS item, 'INFO' AS result, current_setting('server_version') AS detail
  UNION ALL
  -- development | staging | invalid | absent. Production has no marker table: 018 refuses it.
  SELECT 2, 'runtime_environment marker class', 'INFO',
         CASE WHEN to_regclass('public.runtime_environment') IS NULL THEN 'absent'
              ELSE (xpath('/row/class/text()', query_to_xml(
                'SELECT CASE WHEN count(*) = 1 AND bool_and(id = ''backbeat-dev'' AND environment = ''development'' AND synthetic_only IS TRUE) THEN ''development'' WHEN count(*) = 1 AND bool_and(id = ''backbeat-staging'' AND environment = ''staging'' AND synthetic_only IS TRUE) THEN ''staging'' ELSE ''invalid'' END AS class FROM public.runtime_environment',
                false, true, '')))[1]::text END
  UNION ALL
  SELECT ord, item, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, detail FROM checks
  UNION ALL
  SELECT 20, 'all triggers on booking_payments', 'INFO', coalesce(string_agg(tgname, ', ' ORDER BY tgname), 'none')
  FROM pg_trigger WHERE tgrelid = to_regclass('public.booking_payments') AND NOT tgisinternal
  UNION ALL
  SELECT 21, 'payment rows (018 rewrites none)', 'INFO', CASE WHEN to_regclass('public.booking_payments') IS NULL THEN 'ABSENT'
    ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.booking_payments', false, true, '')))[1]::text END
  UNION ALL
  SELECT 30, 'access fingerprint (RLS, grants, policies, function ACL)', 'INFO',
         md5(concat_ws('|',
           (SELECT concat_ws(',', c.relrowsecurity, c.relforcerowsecurity, c.relacl::text) FROM pg_class c WHERE c.oid = to_regclass('public.booking_payments')),
           (SELECT string_agg(concat_ws(',', policyname, permissive, cmd, roles::text, qual, with_check), ';' ORDER BY policyname)
              FROM pg_policies WHERE schemaname = 'public' AND tablename = 'booking_payments'),
           (SELECT string_agg(concat_ws(',', p.proname, p.prosecdef, p.proconfig::text, p.proacl::text), ';' ORDER BY p.proname)
              FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                AND p.proname IN ('backbeat_booking_payment_history_insert', 'backbeat_guard_booking_payment_record'))))
  UNION ALL
  SELECT 99, 'SUMMARY', CASE WHEN bool_and(ok) THEN 'READY_FOR_018' ELSE 'NOT_READY' END,
         count(*) FILTER (WHERE ok)::text || '/' || count(*)::text FROM checks
) r ORDER BY ord;
