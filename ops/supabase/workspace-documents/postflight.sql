-- Read-only postflight for migration 019 (artist and booking documents). One pure SELECT over the
-- catalog, plus one row count. Every check must say PASS and SUMMARY must say ALL PASS. The "access
-- fingerprint" must equal the one preflight.sql printed. Run it right after 019, before the app uses
-- the table: later the "no rows" check fails by design.
WITH fn AS (
  SELECT p.oid, p.proname, p.prosecdef, p.proconfig, p.proowner, md5(p.prosrc) AS body,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS member,
         has_function_privilege('service_role', p.oid, 'EXECUTE') AS server
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'backbeat\_document\_%'
), checks(ord, item, ok, detail) AS (
  SELECT 1, 'table present with RLS', count(*) = 1 AND bool_and(relrowsecurity), count(*)::text
  FROM pg_class WHERE oid = to_regclass('public.workspace_documents')
  UNION ALL
  SELECT 2, 'constraints present and validated', count(*) = 15 AND bool_and(convalidated), count(*)::text || '/15'
  FROM pg_constraint WHERE conrelid = to_regclass('public.workspace_documents') AND contype IN ('p', 'u', 'f', 'c')
  UNION ALL
  SELECT 3, 'both parents: same-workspace foreign key, NO ACTION', count(*) = 2, coalesce(string_agg(conname, ', ' ORDER BY conname), 'none')
  FROM pg_constraint WHERE conrelid = to_regclass('public.workspace_documents') AND contype = 'f' AND confdeltype = 'a'
    AND (conname, pg_get_constraintdef(oid)) IN (
      ('workspace_documents_artist_fkey', 'FOREIGN KEY (workspace_id, live_artist_id) REFERENCES artists(workspace_id, id)'),
      ('workspace_documents_booking_fkey', 'FOREIGN KEY (workspace_id, live_booking_id) REFERENCES bookings(workspace_id, id)'))
  UNION ALL
  SELECT 4, 'one read policy, authenticated only', count(*) = 1 AND bool_and(policyname = 'workspace_document_read' AND cmd = 'SELECT'
           AND roles = '{authenticated}' AND qual LIKE '%backbeat_is_active_member(workspace_id)%'), coalesce(string_agg(policyname || ':' || cmd, ', '), 'none')
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'workspace_documents'
  UNION ALL
  SELECT 5, 'no table-level privilege for PUBLIC, anon, authenticated or service_role', count(*) = 0, coalesce(string_agg(grantee || ':' || privilege_type, ', '), 'none')
  FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'workspace_documents'
    AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  UNION ALL
  SELECT 6, 'column privileges: member SELECT on 21 columns, never key, digest or purge columns',
         count(*) = 21 AND bool_and(grantee = 'authenticated' AND privilege_type = 'SELECT' AND column_name NOT IN ('object_path', 'sha256',
           'purge_started_at', 'purge_claim', 'purge_lease_until', 'purge_attempts', 'purge_error', 'purged_at')), count(*)::text || '/21'
  FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = 'workspace_documents'
    AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  UNION ALL
  SELECT 7, 'functions: SECURITY DEFINER, empty search_path', count(*) = 15 AND bool_and(prosecdef AND proconfig::text = '{"search_path=\"\""}'), count(*)::text || '/15'
  FROM fn
  UNION ALL
  SELECT 8, 'functions are exactly those of 019', md5(string_agg(proname || ':' || body, ',' ORDER BY proname COLLATE "C")) = '66651770936b997c9d5d2b891dfb860c',
         coalesce(md5(string_agg(proname || ':' || body, ',' ORDER BY proname COLLATE "C")), 'none') FROM fn
  UNION ALL
  SELECT 9, 'members call exactly add_link, can_restore, delete, restore',
         string_agg(replace(proname, 'backbeat_document_', ''), ',' ORDER BY proname COLLATE "C") = 'add_link,can_restore,delete,restore',
         coalesce(string_agg(replace(proname, 'backbeat_document_', ''), ',' ORDER BY proname COLLATE "C"), 'none') FROM fn WHERE member
  UNION ALL
  SELECT 10, 'server calls exactly the file and purge steps',
         string_agg(replace(proname, 'backbeat_document_', ''), ',' ORDER BY proname COLLATE "C")
           = 'authorize_download,finalize,pending_path,purge_claim,purge_fail,purge_finish,purge_links,purge_status,reserve',
         coalesce(string_agg(replace(proname, 'backbeat_document_', ''), ',' ORDER BY proname COLLATE "C"), 'none') FROM fn WHERE server
  UNION ALL
  SELECT 11, 'a visitor calls none', count(*) = 0, count(*)::text FROM fn WHERE anon
  UNION ALL
  SELECT 12, 'no rows yet', n = '0', n || ' rows'
  FROM (SELECT coalesce((xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.workspace_documents', false, true, '')))[1]::text, 'unknown') AS n) AS r
)
SELECT ord, item, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, detail FROM checks
UNION ALL
SELECT * FROM (
  SELECT 30 AS ord, 'access fingerprint (artists, bookings, workspaces: RLS, grants, policies)' AS item, 'INFO' AS result,
         md5(concat_ws('|',
           (SELECT string_agg(concat_ws(',', c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl::text), ';' ORDER BY c.relname)
              FROM pg_class c WHERE c.oid IN (to_regclass('public.artists'), to_regclass('public.bookings'), to_regclass('public.workspaces'))),
           (SELECT string_agg(concat_ws(',', a.attrelid::regclass::text, a.attname, a.attacl::text), ';' ORDER BY a.attrelid::regclass::text, a.attname)
              FROM pg_attribute a WHERE a.attacl IS NOT NULL
                AND a.attrelid IN (to_regclass('public.artists'), to_regclass('public.bookings'), to_regclass('public.workspaces'))),
           (SELECT string_agg(concat_ws(',', tablename, policyname, permissive, cmd, roles::text, qual, with_check), ';' ORDER BY tablename, policyname)
              FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('artists', 'bookings', 'workspaces')))) AS detail
) AS f
UNION ALL
-- A check that cannot be evaluated (NULL) counts as failed.
SELECT 99, 'SUMMARY', CASE WHEN bool_and(coalesce(ok, false)) THEN 'ALL PASS' ELSE 'FAILED' END,
       count(*) FILTER (WHERE ok)::text || '/' || count(*)::text FROM checks
ORDER BY ord;
