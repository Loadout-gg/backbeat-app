-- Read-only preflight for migrations/011_referente.sql. One pure SELECT over the catalog plus
-- membership counts per role/status (no user id, name or other row content). It changes nothing.
-- Expected on staging before 011: marker class "staging", role CHECK with master/admin/member,
-- "011 objects present" = 0/11, and the last row READY_FOR_011.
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
  SELECT 3, 'env', 'backbeat_is_active_member(uuid)',
         coalesce(to_regprocedure('public.backbeat_is_active_member(uuid)')::text, 'ABSENT')
  UNION ALL
  SELECT 10, 'table', t.name || ' rls enabled',
         coalesce((SELECT c.relrowsecurity::text FROM pg_class c WHERE c.oid = to_regclass('public.' || t.name)), 'ABSENT')
  FROM (VALUES ('artists'), ('bookings'), ('workspace_members'), ('profiles')) AS t(name)
  UNION ALL
  SELECT 11, 'membership', 'workspace_members role CHECK',
         coalesce((SELECT pg_get_constraintdef(oid) FROM pg_constraint
                   WHERE conrelid = to_regclass('public.workspace_members') AND conname = 'workspace_members_role_check'), 'ABSENT')
  UNION ALL
  SELECT 12, 'membership', 'workspace_members primary key',
         coalesce((SELECT pg_get_constraintdef(oid) FROM pg_constraint
                   WHERE conrelid = to_regclass('public.workspace_members') AND contype = 'p'), 'ABSENT')
  UNION ALL
  SELECT 13, 'migration', '011 objects present',
         ((SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
             AND table_name IN ('artists', 'bookings') AND column_name = 'referente_user_id')
          + (CASE WHEN to_regclass('public.referente_audit') IS NULL THEN 0 ELSE 1 END)
          + (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN (
               'backbeat_referente_is_active', 'backbeat_referente_enforce', 'backbeat_referente_audit_write',
               'backbeat_referente_membership_end', 'backbeat_referente_audit_guard',
               'backbeat_workspace_member_names'))
          + (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN (
               'artists_referente_enforce', 'bookings_referente_enforce')) )::text || '/11'
  UNION ALL
  SELECT 20, 'trigger', c.relname::text || '.' || t.tgname::text || ' enabled=' || t.tgenabled::text, pg_get_triggerdef(t.oid)
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
  WHERE NOT t.tgisinternal AND c.oid IN (to_regclass('public.artists'), to_regclass('public.bookings'), to_regclass('public.workspace_members'))
  UNION ALL
  SELECT 30, 'grant', g.table_name::text || ' -> ' || g.grantee::text,
         string_agg(g.privilege_type::text, ',' ORDER BY g.privilege_type::text)
  FROM information_schema.role_table_grants g
  WHERE g.table_schema = 'public' AND g.table_name IN ('artists', 'bookings', 'workspace_members', 'profiles')
    AND g.grantee IN ('anon', 'authenticated', 'PUBLIC')
  GROUP BY g.table_name, g.grantee
  UNION ALL
  -- Counts only: decides whether the multi-member acceptance plan can run on this target.
  SELECT 40, 'data', 'memberships role=' || m.role || ' status=' || m.status, count(*)::text
  FROM public.workspace_members m GROUP BY m.role, m.status
  UNION ALL
  SELECT 41, 'data', 'workspaces with more than one active member',
         (SELECT count(*)::text FROM (SELECT workspace_id FROM public.workspace_members WHERE status = 'active'
            GROUP BY workspace_id HAVING count(*) > 1) w)
  UNION ALL
  SELECT 99, 'summary', 'ready for 011',
         CASE WHEN to_regclass('public.runtime_environment') IS NULL
                OR to_regprocedure('public.backbeat_is_active_member(uuid)') IS NULL
              THEN 'NOT_READY: marker table or membership helper missing'
              WHEN (SELECT count(*) FROM pg_class c WHERE c.relrowsecurity AND c.oid IN (
                    to_regclass('public.artists'), to_regclass('public.bookings'),
                    to_regclass('public.workspace_members'), to_regclass('public.profiles'))) <> 4
              THEN 'NOT_READY: RLS is not enabled on artists, bookings, workspace_members and profiles'
              WHEN NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.workspace_members')
                    AND conname = 'workspace_members_role_check'
                    AND pg_get_constraintdef(oid) LIKE '%''master''%' AND pg_get_constraintdef(oid) LIKE '%''admin''%'
                    AND pg_get_constraintdef(oid) LIKE '%''member''%')
              THEN 'NOT_READY: role CHECK does not admit master/admin/member'
              WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                    AND table_name IN ('artists', 'bookings') AND column_name = 'referente_user_id')
                OR to_regclass('public.referente_audit') IS NOT NULL
              THEN 'ALREADY_PRESENT: 011 objects exist (see 011 objects present)'
              ELSE 'READY_FOR_011' END
) r
ORDER BY ord, item;
