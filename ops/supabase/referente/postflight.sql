-- Read-only postflight for migrations/011_referente.sql. One pure SELECT over the catalog.
-- Every row must say PASS; the last row is the summary (ALL PASS: n/n).
WITH checks(ord, item, ok, detail) AS (
  SELECT 1, 'artists/bookings: nullable uuid referente_user_id', count(*) = 2, count(*)::text || '/2'
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('artists', 'bookings')
    AND column_name = 'referente_user_id' AND data_type = 'uuid' AND is_nullable = 'YES'
  UNION ALL
  SELECT 2, 'membership FKs: same workspace, ON DELETE SET NULL (referente_user_id)',
         count(*) = 2 AND bool_and(confdeltype = 'n'
           AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (workspace_id, referente_user_id) REFERENCES %workspace_members(workspace_id, user_id) ON DELETE SET NULL (referente_user_id)'),
         coalesce(string_agg(conname::text, ','), 'absent')
  FROM pg_constraint WHERE contype = 'f' AND conname IN ('artists_referente_fkey', 'bookings_referente_fkey')
    AND confrelid = to_regclass('public.workspace_members')
  UNION ALL
  SELECT 3, 'filter indexes', count(*) = 4, count(*)::text || '/4'
  FROM pg_class WHERE relkind = 'i' AND relname IN ('artists_referente_idx', 'artists_referente_unassigned_idx',
    'bookings_referente_idx', 'bookings_referente_unassigned_idx')
  UNION ALL
  SELECT 4, 'referente_audit: RLS on, one SELECT policy, no FK',
         (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.referente_audit')) IS TRUE
           AND (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'referente_audit') = 1
           AND (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'referente_audit'
                AND policyname = 'referente_audit_read' AND cmd = 'SELECT' AND roles = '{authenticated}') = 1
           AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.referente_audit') AND contype = 'f'),
         'policies=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'referente_audit')::text
  UNION ALL
  SELECT 5, 'referente_audit grants: authenticated SELECT only; anon none',
         coalesce(bool_and(grantee = 'authenticated' AND privilege_type = 'SELECT'), true)
           AND count(*) FILTER (WHERE grantee = 'authenticated') = 1,
         coalesce(string_agg(grantee || ':' || privilege_type, ',' ORDER BY grantee, privilege_type), 'none')
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND table_name = 'referente_audit' AND grantee IN ('anon', 'authenticated', 'PUBLIC')
  UNION ALL
  SELECT 6, 'functions: SECURITY DEFINER with empty search_path (guard: invoker)',
         count(*) = 6 AND bool_and(prosecdef = (proname <> 'backbeat_referente_audit_guard')
           AND proconfig @> ARRAY['search_path=""']),
         count(*)::text || '/6'
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN (
    'backbeat_referente_is_active', 'backbeat_referente_enforce', 'backbeat_referente_audit_write',
    'backbeat_referente_membership_end', 'backbeat_referente_audit_guard', 'backbeat_workspace_member_names')
  UNION ALL
  SELECT 7, 'EXECUTE: only backbeat_workspace_member_names for authenticated; none for anon',
         NOT has_function_privilege('anon', 'public.backbeat_workspace_member_names(uuid)', 'EXECUTE')
           AND has_function_privilege('authenticated', 'public.backbeat_workspace_member_names(uuid)', 'EXECUTE')
           AND NOT has_function_privilege('authenticated', 'public.backbeat_referente_is_active(uuid, uuid)', 'EXECUTE')
           AND NOT has_function_privilege('anon', 'public.backbeat_referente_is_active(uuid, uuid)', 'EXECUTE'),
         'checked'
  UNION ALL
  SELECT 8, 'triggers enabled', count(*) = 9 AND bool_and(tgenabled = 'O'), count(*)::text || '/9'
  FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('artists_referente_enforce', 'bookings_referente_enforce',
    'artists_referente_audit_insert', 'artists_referente_audit_update', 'bookings_referente_audit_insert',
    'bookings_referente_audit_update', 'workspace_members_referente_end', 'referente_audit_append_only',
    'referente_audit_no_truncate')
  UNION ALL
  SELECT 9, 'artists/bookings/workspace_members/profiles policies unchanged by 011',
         NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
           AND tablename IN ('artists', 'bookings', 'workspace_members', 'profiles') AND policyname LIKE '%referente%'),
         'no referente policy on existing tables'
  UNION ALL
  -- Completed/cancelled bookings may keep a deactivated member as locked history.
  SELECT 10, 'artists and open bookings: no referente on a non-active membership', count(*) = 0, count(*)::text || ' rows'
  FROM (SELECT workspace_id, referente_user_id FROM public.artists WHERE referente_user_id IS NOT NULL
        UNION ALL SELECT workspace_id, referente_user_id FROM public.bookings WHERE referente_user_id IS NOT NULL
          AND status NOT IN ('completed', 'cancelled')) r
  WHERE NOT EXISTS (SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = r.workspace_id AND m.user_id = r.referente_user_id AND m.status = 'active')
)
SELECT ord, item, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, detail FROM checks
UNION ALL
SELECT 99, 'summary', CASE WHEN bool_and(ok) THEN 'ALL PASS' ELSE 'FAIL' END,
       count(*) FILTER (WHERE ok)::text || '/' || count(*)::text
FROM checks
ORDER BY 1;
