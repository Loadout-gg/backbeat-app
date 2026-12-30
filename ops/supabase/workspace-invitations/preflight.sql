-- Read-only preflight for migrations/017_workspace_invitations.sql. One pure SELECT over the
-- catalog plus counts (no user id, email, name or other row content). It changes nothing.
-- Expected on staging before 017: marker class "staging", role CHECK with master/admin/member,
-- "users with more than one active membership" = 0, "pg_cron" = installed, "017 objects present"
-- = 0/15 and the last row READY_FOR_017. "011 referente membership-end trigger" tells whether
-- deactivation will clear referente slots on this target (011 is unchanged by 017).
SELECT section, item, detail FROM (
  SELECT 1 AS ord, 'env' AS section, 'server' AS item,
         current_setting('server_version') || ' | current_date=' || current_date::text AS detail
  UNION ALL
  SELECT 2, 'env', 'runtime_environment marker class',
         CASE WHEN to_regclass('public.runtime_environment') IS NULL THEN 'absent'
              ELSE (xpath('/row/class/text()', query_to_xml(
                'SELECT CASE WHEN count(*) = 1 AND bool_and(id = ''backbeat-dev'' AND environment = ''development'' AND synthetic_only IS TRUE) THEN ''development'' WHEN count(*) = 1 AND bool_and(id = ''backbeat-staging'' AND environment = ''staging'' AND synthetic_only IS TRUE) THEN ''staging'' ELSE ''invalid'' END AS class FROM public.runtime_environment',
                false, true, '')))[1]::text END
  UNION ALL
  SELECT 3, 'env', 'required functions (active member, bootstrap)',
         ((to_regprocedure('public.backbeat_is_active_member(uuid)') IS NOT NULL)::int
          + (to_regprocedure('public.backbeat_bootstrap_workspace(text)') IS NOT NULL)::int)::text || '/2'
  UNION ALL
  SELECT 4, 'env', 'pg_cron',
         CASE WHEN to_regprocedure('cron.schedule(text, text, text)') IS NULL THEN 'absent' ELSE 'installed' END
  UNION ALL
  SELECT 5, 'env', '011 referente membership-end trigger',
         CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal
           AND tgrelid = to_regclass('public.workspace_members') AND tgname = 'workspace_members_referente_end')
           THEN 'present' ELSE 'absent' END
  UNION ALL
  SELECT 10, 'table', t.name || ' rls enabled',
         coalesce((SELECT c.relrowsecurity::text FROM pg_class c WHERE c.oid = to_regclass('public.' || t.name)), 'ABSENT')
  FROM (VALUES ('workspaces'), ('workspace_members'), ('profiles'), ('onboarding_status')) AS t(name)
  UNION ALL
  SELECT 11, 'membership', 'workspace_members role CHECK',
         coalesce((SELECT pg_get_constraintdef(oid) FROM pg_constraint
                   WHERE conrelid = to_regclass('public.workspace_members') AND conname = 'workspace_members_role_check'), 'ABSENT')
  UNION ALL
  SELECT 12, 'migration', '017 objects present',
         ((to_regclass('public.workspace_invitations') IS NOT NULL)::int
          + (to_regclass('public.workspace_member_audit') IS NOT NULL)::int
          + (to_regclass('public.workspace_members_one_active_per_user') IS NOT NULL)::int
          + (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN (
               'backbeat_member_audit_guard', 'backbeat_is_active_master', 'backbeat_invite_create',
               'backbeat_invite_revoke', 'backbeat_invite_accept_core', 'backbeat_invite_accept',
               'backbeat_invite_accept_pending', 'backbeat_invite_pending_for_me',
               'backbeat_member_set_status', 'backbeat_member_set_role',
               'backbeat_workspace_team_list', 'backbeat_invite_purge')))::text || '/15'
  UNION ALL
  SELECT 20, 'grant', g.table_name::text || ' -> ' || g.grantee::text,
         string_agg(g.privilege_type::text, ',' ORDER BY g.privilege_type::text)
  FROM information_schema.role_table_grants g
  WHERE g.table_schema = 'public' AND g.table_name IN ('workspace_members', 'onboarding_status')
    AND g.grantee IN ('anon', 'authenticated', 'PUBLIC')
  GROUP BY g.table_name, g.grantee
  UNION ALL
  -- Counts only.
  SELECT 40, 'data', 'memberships role=' || m.role || ' status=' || m.status, count(*)::text
  FROM public.workspace_members m GROUP BY m.role, m.status
  UNION ALL
  SELECT 41, 'data', 'users with more than one active membership',
         (SELECT count(*)::text FROM (SELECT user_id FROM public.workspace_members WHERE status = 'active'
            GROUP BY user_id HAVING count(*) > 1) u)
  UNION ALL
  SELECT 42, 'data', 'workspaces without exactly one active master',
         (SELECT count(*)::text FROM public.workspaces w WHERE (SELECT count(*) FROM public.workspace_members m
            WHERE m.workspace_id = w.id AND m.role = 'master' AND m.status = 'active') <> 1)
  UNION ALL
  SELECT 99, 'summary', 'ready for 017',
         CASE WHEN to_regclass('public.runtime_environment') IS NULL
                OR to_regprocedure('public.backbeat_is_active_member(uuid)') IS NULL
                OR to_regprocedure('public.backbeat_bootstrap_workspace(text)') IS NULL
              THEN 'NOT_READY: marker table, membership helper or bootstrap missing'
              WHEN (SELECT count(*) FROM pg_class c WHERE c.relrowsecurity AND c.oid IN (
                    to_regclass('public.workspaces'), to_regclass('public.workspace_members'),
                    to_regclass('public.profiles'), to_regclass('public.onboarding_status'))) <> 4
              THEN 'NOT_READY: RLS is not enabled on workspaces, workspace_members, profiles and onboarding_status'
              WHEN NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.workspace_members')
                    AND conname = 'workspace_members_role_check'
                    AND pg_get_constraintdef(oid) LIKE '%''master''%' AND pg_get_constraintdef(oid) LIKE '%''admin''%'
                    AND pg_get_constraintdef(oid) LIKE '%''member''%')
              THEN 'NOT_READY: role CHECK does not admit master/admin/member'
              WHEN to_regclass('public.workspace_invitations') IS NOT NULL
                OR to_regclass('public.workspace_member_audit') IS NOT NULL
                OR to_regclass('public.workspace_members_one_active_per_user') IS NOT NULL
              THEN 'ALREADY_PRESENT: 017 objects exist (see 017 objects present)'
              WHEN EXISTS (SELECT 1 FROM public.workspace_members WHERE status = 'active'
                    GROUP BY user_id HAVING count(*) > 1)
              THEN 'NOT_READY: a user has more than one active membership'
              WHEN to_regprocedure('cron.schedule(text, text, text)') IS NULL
              THEN 'READY_FOR_017 on development only: pg_cron is absent (a hosted target is refused)'
              ELSE 'READY_FOR_017' END
) r
ORDER BY ord, item;
