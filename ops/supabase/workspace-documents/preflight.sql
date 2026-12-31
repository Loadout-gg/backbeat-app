-- Read-only preflight for migration 019 (artist and booking documents). One pure SELECT over the
-- catalog and the marker row: no document, artist or booking content. It changes nothing.
-- Expected before 019: marker class of the intended target, every check PASS, SUMMARY READY_FOR_019.
-- Keep the "access fingerprint": postflight.sql must print the same value.
WITH checks(ord, item, ok, detail) AS (
  SELECT 10, 'artists and bookings: UNIQUE (workspace_id, id)', count(*) = 2, count(*)::text || '/2'
  FROM pg_constraint WHERE contype = 'u' AND pg_get_constraintdef(oid) = 'UNIQUE (workspace_id, id)'
    AND conrelid IN (to_regclass('public.artists'), to_regclass('public.bookings'))
  UNION ALL
  SELECT 11, 'active-member helper present', to_regprocedure('public.backbeat_is_active_member(uuid)') IS NOT NULL,
         coalesce(to_regprocedure('public.backbeat_is_active_member(uuid)')::text, 'ABSENT')
  UNION ALL
  SELECT 12, 'membership roles include master and admin', count(*) = 1, coalesce(min(pg_get_constraintdef(oid)), 'ABSENT')
  FROM pg_constraint WHERE conrelid = to_regclass('public.workspace_members') AND conname = 'workspace_members_role_check'
    AND pg_get_constraintdef(oid) LIKE '%''master''%' AND pg_get_constraintdef(oid) LIKE '%''admin''%'
  UNION ALL
  SELECT 13, 'RLS enabled on artists, bookings, workspaces and workspace_members', count(*) = 4, count(*)::text || '/4'
  FROM pg_class WHERE relrowsecurity AND oid IN (to_regclass('public.artists'), to_regclass('public.bookings'),
    to_regclass('public.workspaces'), to_regclass('public.workspace_members'))
  UNION ALL
  SELECT 14, '019 table and functions not present yet',
         to_regclass('public.workspace_documents') IS NULL AND count(*) = 0, count(*)::text || ' functions'
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'backbeat\_document\_%'
)
SELECT ord, item, result, detail FROM (
  SELECT 1 AS ord, 'server' AS item, 'INFO' AS result, current_setting('server_version') AS detail
  UNION ALL
  -- development | staging | invalid | absent. Production has no marker table: 019 refuses it.
  SELECT 2, 'runtime_environment marker class', 'INFO',
         CASE WHEN to_regclass('public.runtime_environment') IS NULL THEN 'absent'
              ELSE (xpath('/row/class/text()', query_to_xml(
                'SELECT CASE WHEN count(*) = 1 AND bool_and(id = ''backbeat-dev'' AND environment = ''development'' AND synthetic_only IS TRUE) THEN ''development'' WHEN count(*) = 1 AND bool_and(id = ''backbeat-staging'' AND environment = ''staging'' AND synthetic_only IS TRUE) THEN ''staging'' ELSE ''invalid'' END AS class FROM public.runtime_environment',
                false, true, '')))[1]::text END
  UNION ALL
  SELECT ord, item, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, detail FROM checks
  UNION ALL
  -- For the later file slices, not needed by 019: purge_finish must be able to read this catalog.
  SELECT 20, 'storage.objects readable without RLS filtering by this user', 'INFO',
         CASE WHEN to_regclass('storage.objects') IS NULL THEN 'absent'
              ELSE (NOT row_security_active(to_regclass('storage.objects'))
                AND has_table_privilege(to_regclass('storage.objects'), 'SELECT'))::text END
  UNION ALL
  SELECT 30 AS ord, 'access fingerprint (artists, bookings, workspaces: RLS, grants, policies)' AS item, 'INFO' AS result,
         md5(concat_ws('|',
           (SELECT string_agg(concat_ws(',', c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl::text), ';' ORDER BY c.relname)
              FROM pg_class c WHERE c.oid IN (to_regclass('public.artists'), to_regclass('public.bookings'), to_regclass('public.workspaces'))),
           (SELECT string_agg(concat_ws(',', a.attrelid::regclass::text, a.attname, a.attacl::text), ';' ORDER BY a.attrelid::regclass::text, a.attname)
              FROM pg_attribute a WHERE a.attacl IS NOT NULL
                AND a.attrelid IN (to_regclass('public.artists'), to_regclass('public.bookings'), to_regclass('public.workspaces'))),
           (SELECT string_agg(concat_ws(',', tablename, policyname, permissive, cmd, roles::text, qual, with_check), ';' ORDER BY tablename, policyname)
              FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('artists', 'bookings', 'workspaces')))) AS detail
  UNION ALL
  SELECT 99, 'SUMMARY', CASE WHEN bool_and(ok) THEN 'READY_FOR_019' ELSE 'NOT_READY' END,
         count(*) FILTER (WHERE ok)::text || '/' || count(*)::text FROM checks
) r ORDER BY ord;
