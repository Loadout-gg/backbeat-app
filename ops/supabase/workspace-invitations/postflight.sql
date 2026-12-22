-- Read-only postflight for migrations/017_workspace_invitations.sql. One pure SELECT over the
-- catalog. Every row must say PASS; the last row is the summary (ALL PASS: n/n). Row 12 FAILS
-- on a development database without pg_cron: the automatic 30-day deletion is then not running.
-- A check that cannot be evaluated (NULL) is a FAIL: bool_and skips NULL inputs, so every
-- aggregated condition is wrapped in coalesce(..., false), and so is the summary.
WITH fns(name, app) AS (VALUES
  ('backbeat_member_audit_guard()', false), ('backbeat_is_active_master(uuid)', false),
  ('backbeat_invite_create(uuid, text, text)', true), ('backbeat_invite_revoke(uuid)', true),
  ('backbeat_invite_accept_core(uuid, text)', false), ('backbeat_invite_accept(text)', true),
  ('backbeat_invite_accept_pending(uuid)', true), ('backbeat_invite_pending_for_me()', true),
  ('backbeat_member_set_status(uuid, uuid, text)', true), ('backbeat_member_set_role(uuid, uuid, text)', true),
  ('backbeat_workspace_team_list(uuid)', true), ('backbeat_invite_purge()', false)
), checks(ord, item, ok, detail) AS (
  SELECT 1, 'tables: workspace_invitations and workspace_member_audit with RLS on',
         count(*) = 2 AND bool_and(coalesce(relrowsecurity, false)), count(*)::text || '/2'
  FROM pg_class WHERE oid IN (to_regclass('public.workspace_invitations'), to_regclass('public.workspace_member_audit'))
  UNION ALL
  SELECT 2, 'new tables: no policy and no grant for anon, authenticated, service_role or PUBLIC',
         (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
            AND tablename IN ('workspace_invitations', 'workspace_member_audit')) = 0
           AND (SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'public'
            AND table_name IN ('workspace_invitations', 'workspace_member_audit')
            AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')) = 0,
         'checked'
  UNION ALL
  SELECT 3, 'workspace_invitations: only the token hash is stored (no raw token column)',
         count(*) FILTER (WHERE column_name = 'token_hash') = 1
           AND count(*) FILTER (WHERE column_name LIKE '%token%' AND column_name <> 'token_hash') = 0,
         string_agg(column_name::text, ',' ORDER BY ordinal_position)
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workspace_invitations'
  UNION ALL
  SELECT 4, 'workspace_invitations: 7-day cap, single outcome, hash format, one open invite per email',
         (SELECT count(*) FROM pg_constraint WHERE conrelid = to_regclass('public.workspace_invitations')
            AND conname IN ('workspace_invitations_expiry_check', 'workspace_invitations_single_outcome_check',
              'workspace_invitations_token_hash_check', 'workspace_invitations_token_hash_key',
              'workspace_invitations_email_check')) = 5
           AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspace_invitations_expiry_check'
             AND pg_get_constraintdef(oid) LIKE '%7 days%')
           AND to_regclass('public.workspace_invitations_open_key') IS NOT NULL,
         'checked'
  UNION ALL
  SELECT 5, 'one active membership per person: partial unique index on workspace_members(user_id)',
         count(*) = 1 AND bool_and(coalesce(i.indisunique AND i.indisvalid
           AND pg_get_indexdef(i.indexrelid) LIKE '%(user_id) WHERE (status = ''active''::text)', false)),
         coalesce(max(pg_get_indexdef(i.indexrelid)), 'absent')
  FROM pg_index i WHERE i.indexrelid = to_regclass('public.workspace_members_one_active_per_user')
  UNION ALL
  SELECT 6, 'no user holds more than one active membership', count(*) = 0, count(*)::text || ' users'
  FROM (SELECT user_id FROM public.workspace_members WHERE status = 'active' GROUP BY user_id HAVING count(*) > 1) u
  UNION ALL
  SELECT 7, 'functions: SECURITY DEFINER with empty search_path (audit guard: invoker)',
         count(*) = 12 AND bool_and(coalesce(p.prosecdef = (p.proname <> 'backbeat_member_audit_guard')
           AND p.proconfig @> ARRAY['search_path=""'], false)),
         count(*)::text || '/12'
  FROM fns JOIN pg_proc p ON p.oid = to_regprocedure('public.' || fns.name)
  UNION ALL
  SELECT 8, 'EXECUTE: none for anon, PUBLIC or service_role on any function',
         bool_and(coalesce(NOT has_function_privilege('anon', to_regprocedure('public.' || name), 'EXECUTE')
           AND NOT has_function_privilege('service_role', to_regprocedure('public.' || name), 'EXECUTE')
           AND NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
             WHERE p.oid = to_regprocedure('public.' || name) AND a.grantee = 0 AND a.privilege_type = 'EXECUTE')
           AND (SELECT p.proacl IS NOT NULL FROM pg_proc p WHERE p.oid = to_regprocedure('public.' || name)), false)),
         'checked'
  FROM fns
  UNION ALL
  SELECT 9, 'EXECUTE for authenticated: the eight entry points only',
         bool_and(coalesce(has_function_privilege('authenticated', to_regprocedure('public.' || name), 'EXECUTE') = app, false)),
         count(*) FILTER (WHERE app)::text || ' entry points'
  FROM fns
  UNION ALL
  SELECT 10, 'audit append-only triggers enabled', count(*) = 2 AND bool_and(coalesce(tgenabled = 'O', false)), count(*)::text || '/2'
  FROM pg_trigger WHERE NOT tgisinternal AND tgrelid = to_regclass('public.workspace_member_audit')
    AND tgname IN ('workspace_member_audit_append_only', 'workspace_member_audit_no_truncate')
  UNION ALL
  SELECT 11, 'workspace_members: still no INSERT, UPDATE or DELETE grant for anon, authenticated or PUBLIC',
         count(*) = 0, coalesce(string_agg(grantee || ':' || privilege_type, ','), 'none')
  FROM (SELECT grantee, privilege_type FROM information_schema.role_table_grants
        WHERE table_schema = 'public' AND table_name = 'workspace_members'
          AND grantee IN ('anon', 'authenticated', 'PUBLIC') AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
        UNION ALL
        SELECT grantee, privilege_type FROM information_schema.role_column_grants
        WHERE table_schema = 'public' AND table_name = 'workspace_members'
          AND grantee IN ('anon', 'authenticated', 'PUBLIC') AND privilege_type IN ('INSERT', 'UPDATE')) g
  UNION ALL
  SELECT 12, 'automatic 30-day deletion: one active pg_cron job backbeat-invite-purge',
         CASE WHEN to_regclass('cron.job') IS NULL THEN false
              ELSE (xpath('/row/n/text()', query_to_xml(
                'SELECT count(*) AS n FROM cron.job WHERE jobname = ''backbeat-invite-purge'' AND active AND command = ''SELECT public.backbeat_invite_purge()''',
                false, true, '')))[1]::text = '1' END,
         CASE WHEN to_regclass('cron.job') IS NULL THEN 'pg_cron absent: NOT SCHEDULED' ELSE 'cron.job read' END
  UNION ALL
  SELECT 13, 'existing tables: no 017 policy; policy counts on workspaces/workspace_members/profiles/onboarding_status',
         NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
           AND tablename IN ('workspaces', 'workspace_members', 'profiles', 'onboarding_status')
           AND (policyname LIKE '%invit%' OR policyname LIKE '%team%')),
         (SELECT string_agg(tablename || '=' || n::text, ',' ORDER BY tablename) FROM (
            SELECT tablename, count(*) AS n FROM pg_policies WHERE schemaname = 'public'
              AND tablename IN ('workspaces', 'workspace_members', 'profiles', 'onboarding_status')
            GROUP BY tablename) p)
)
SELECT ord, item, CASE WHEN coalesce(ok, false) THEN 'PASS' ELSE 'FAIL' END AS result, detail FROM checks
UNION ALL
SELECT 99, 'summary', CASE WHEN count(*) = 13 AND bool_and(coalesce(ok, false)) THEN 'ALL PASS' ELSE 'FAIL' END,
       count(*) FILTER (WHERE coalesce(ok, false))::text || '/' || count(*)::text
FROM checks
ORDER BY 1;
