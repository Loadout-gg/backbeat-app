-- Read-only postflight for migration 018 (payment method and payee). One pure SELECT over the
-- catalog, plus one count of filled rows. Every check must say PASS; the last row is the summary.
-- The "access fingerprint" must equal the one 018-preflight.sql printed: RLS, grants, policies and
-- function ACL did not change. Run it right after 018, before the app uses the columns: later the
-- filled-rows check fails by design.
WITH checks(ord, item, ok, detail) AS (
  SELECT 1, 'booking_payments: method and payee are nullable text without a default',
         count(*) = 2 AND bool_and(data_type = 'text' AND is_nullable = 'YES' AND column_default IS NULL), count(*)::text || '/2'
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'booking_payments' AND column_name IN ('method', 'payee')
  UNION ALL
  SELECT 2, 'booking_payments: validated CHECKs with the approved values',
         count(*) = 2 AND bool_and(convalidated), coalesce(string_agg(pg_get_constraintdef(oid), ' ' ORDER BY conname), 'none')
  FROM pg_constraint WHERE conrelid = to_regclass('public.booking_payments') AND contype = 'c' AND (conname, pg_get_constraintdef(oid)) IN (
    ('booking_payments_method_check', 'CHECK ((method = ANY (ARRAY[''bank_transfer''::text, ''cash''::text, ''other''::text])))'),
    ('booking_payments_payee_check', 'CHECK ((payee = ANY (ARRAY[''artist''::text, ''agency''::text])))'))
  UNION ALL
  SELECT 3, 'update guard is exactly 018''s',
         coalesce((SELECT md5(prosrc) = '1adba7b75fbc5e643e2c216f4597d913' FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_guard_booking_payment_record()')), false),
         coalesce((SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_guard_booking_payment_record()')), 'ABSENT')
  UNION ALL
  SELECT 4, 'insert function is still exactly 015''s',
         coalesce((SELECT md5(prosrc) = '4ca5d382b144e2a2081dcc8ae6eb882a' FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_booking_payment_history_insert()')), false),
         coalesce((SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_booking_payment_history_insert()')), 'ABSENT')
  UNION ALL
  SELECT 5, 'booking_payments: 010 triggers and 007 touch trigger enabled', count(*) = 4, count(*)::text || '/4'
  FROM pg_trigger WHERE tgrelid = to_regclass('public.booking_payments') AND NOT tgisinternal AND tgenabled = 'O'
    AND (tgname, tgfoid) IN (
      ('booking_payments_history_insert', to_regprocedure('public.backbeat_booking_payment_history_insert()')),
      ('booking_payments_history_mark_corrected', to_regprocedure('public.backbeat_booking_payment_mark_corrected()')),
      ('booking_payments_updated_at', to_regprocedure('public.backbeat_touch_updated_at()')),
      ('booking_payments_zz_guard_record', to_regprocedure('public.backbeat_guard_booking_payment_record()')))
  UNION ALL
  SELECT 6, 'both functions: SECURITY INVOKER, not executable by anon or authenticated',
         count(*) = 2 AND bool_and(NOT prosecdef AND NOT has_function_privilege('anon', oid, 'EXECUTE')
           AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')), count(*)::text || '/2'
  FROM pg_proc WHERE oid IN (to_regprocedure('public.backbeat_booking_payment_history_insert()'), to_regprocedure('public.backbeat_guard_booking_payment_record()'))
  UNION ALL
  SELECT 7, 'booking_payments: RLS enabled, one active-member policy for authenticated',
         count(*) = 1 AND bool_and(cmd = 'ALL' AND roles = '{authenticated}'
           AND qual LIKE '%backbeat_is_active_member(workspace_id)' AND with_check LIKE '%backbeat_is_active_member(workspace_id)')
           AND (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.booking_payments')),
         coalesce(string_agg(policyname || ':' || cmd, ', '), 'none')
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'booking_payments'
  UNION ALL
  SELECT 8, 'booking_payments: authenticated SELECT, INSERT, UPDATE only; nothing for anon or PUBLIC',
         coalesce(string_agg(grantee || ':' || privilege_type, ',' ORDER BY grantee, privilege_type), '')
           = 'authenticated:INSERT,authenticated:SELECT,authenticated:UPDATE',
         coalesce(string_agg(grantee || ':' || privilege_type, ',' ORDER BY grantee, privilege_type), 'none')
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND table_name = 'booking_payments' AND grantee IN ('authenticated', 'anon', 'PUBLIC')
  UNION ALL
  SELECT 9, 'booking_payments: no column-level grant on method or payee', count(*) = 0, count(*)::text || ' grants'
  FROM pg_attribute WHERE attrelid = to_regclass('public.booking_payments') AND attname IN ('method', 'payee') AND attacl IS NOT NULL
  UNION ALL
  SELECT 10, 'existing payments: method and payee empty (no backfill)', n = '0', n || ' filled'
  FROM (SELECT coalesce((xpath('/row/n/text()', query_to_xml(
    'SELECT count(*) AS n FROM public.booking_payments AS p WHERE to_jsonb(p) ->> ''method'' IS NOT NULL OR to_jsonb(p) ->> ''payee'' IS NOT NULL',
    false, true, '')))[1]::text, 'unknown') AS n) AS filled
)
SELECT ord, item, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, detail FROM checks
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
SELECT 99, 'SUMMARY', CASE WHEN bool_and(ok) THEN 'ALL PASS' ELSE 'FAILED' END,
       count(*) FILTER (WHERE ok)::text || '/' || count(*)::text FROM checks
ORDER BY ord;
