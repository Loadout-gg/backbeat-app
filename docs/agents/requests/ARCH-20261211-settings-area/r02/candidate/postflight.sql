-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Read-only postflight for candidate/workspace_settings.sql (ARCH-20261211-settings-area r02,
-- phase A). Changes nothing. Run after the forward file, and again after candidate/rollback.sql.
-- Expect after the forward file: rls = true; member_table_privileges = SELECT only; column
-- privileges INSERT = 5 and UPDATE = 4; anon_privileges = 0; three policies (read, insert,
-- update) and no DELETE policy; one trigger workspace_settings_stamp; member_can_execute = true for
-- backbeat_workspace_settings_master only; settings_rows = 0 before any app write; the four
-- digests equal to preflight.
-- Expect after the rollback: table, rows, policies and trigger still present; every member and
-- anon privilege count = 0; member_can_execute = false for both functions; settings_rows
-- unchanged; the four digests equal to preflight.
-- The booking_payments digest assumes 007 on the target (not verified by this package); if the
-- relation is absent the last statement fails and nothing has changed: drop that branch and rerun.
SELECT c.relname, c.relrowsecurity AS rls
FROM pg_catalog.pg_class AS c
WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relname = 'workspace_settings';
SELECT pg_catalog.string_agg(DISTINCT privilege_type::text, ', ' ORDER BY privilege_type::text) AS member_table_privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND table_name = 'workspace_settings' AND grantee = 'authenticated';
SELECT privilege_type, pg_catalog.count(*) AS member_columns
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name = 'workspace_settings' AND grantee = 'authenticated'
  AND privilege_type IN ('INSERT', 'UPDATE')
GROUP BY privilege_type ORDER BY privilege_type;
SELECT pg_catalog.count(*) AS anon_privileges
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name = 'workspace_settings' AND grantee IN ('anon', 'PUBLIC');
SELECT policyname, cmd, roles::text
FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename = 'workspace_settings' ORDER BY policyname;
SELECT t.tgname
FROM pg_catalog.pg_trigger AS t
WHERE NOT t.tgisinternal AND t.tgrelid = 'public.workspace_settings'::pg_catalog.regclass;
SELECT p.proname, pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS member_can_execute
FROM pg_catalog.pg_proc AS p
WHERE p.pronamespace = 'public'::pg_catalog.regnamespace AND p.proname LIKE 'backbeat\_workspace\_settings\_%'
ORDER BY p.proname;
SELECT pg_catalog.count(*) AS settings_rows FROM public.workspace_settings;
SELECT 'workspaces' AS relation, pg_catalog.md5(coalesce(pg_catalog.string_agg(t::text, '|' ORDER BY t.id), '')) AS digest
FROM public.workspaces AS t
UNION ALL
SELECT 'workspace_members', pg_catalog.md5(coalesce(pg_catalog.string_agg(t::text, '|' ORDER BY t.workspace_id, t.user_id), ''))
FROM public.workspace_members AS t
UNION ALL
SELECT 'bookings', pg_catalog.md5(coalesce(pg_catalog.string_agg(t::text, '|' ORDER BY t.id), ''))
FROM public.bookings AS t
UNION ALL
SELECT 'booking_payments', pg_catalog.md5(coalesce(pg_catalog.string_agg(t::text, '|' ORDER BY t.id), ''))
FROM public.booking_payments AS t;
