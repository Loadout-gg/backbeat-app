-- Read-only postflight for ops/supabase/recoverable-deletion/proposal.sql. Changes nothing.
-- Expect: retention_columns = 12; members hold INSERT, SELECT, UPDATE (no DELETE) on the three
-- tables; ten triggers; member_can_execute = true for move and restore, false for purge,
-- blocker and cutoff; log policy count 1; policies on the three tables unchanged from the
-- preflight; in_trash and due_for_purge are counts, not identities.
SELECT pg_catalog.count(*) AS retention_columns
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name IN ('promoters', 'bookings', 'events')
  AND column_name IN ('trashed_at', 'trashed_by', 'restore_until', 'trash_generation');
SELECT table_name, pg_catalog.string_agg(privilege_type::text, ', ' ORDER BY privilege_type::text) AS member_privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND table_name IN ('promoters', 'bookings', 'events', 'recoverable_deletion_log')
  AND grantee = 'authenticated'
GROUP BY table_name ORDER BY table_name;
SELECT c.relname AS table_name, t.tgname
FROM pg_catalog.pg_trigger AS t JOIN pg_catalog.pg_class AS c ON c.oid = t.tgrelid
WHERE NOT t.tgisinternal AND (t.tgname LIKE '%\_trash\_guard' OR t.tgname LIKE '%\_not\_trashed' OR t.tgname = 'bookings_trash_keep')
ORDER BY c.relname, t.tgname;
SELECT p.proname, pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS member_can_execute
FROM pg_catalog.pg_proc AS p
WHERE p.pronamespace = 'public'::pg_catalog.regnamespace AND p.proname LIKE 'backbeat\_trash\_%'
ORDER BY p.proname;
SELECT tablename, pg_catalog.count(*) AS policies
FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename IN ('promoters', 'bookings', 'events', 'recoverable_deletion_log')
GROUP BY tablename ORDER BY tablename;
SELECT 'promoters' AS table_name, pg_catalog.count(*) FILTER (WHERE trashed_at IS NOT NULL) AS in_trash,
  pg_catalog.count(*) FILTER (WHERE restore_until <= pg_catalog.now()) AS due_for_purge FROM public.promoters
UNION ALL SELECT 'bookings', pg_catalog.count(*) FILTER (WHERE trashed_at IS NOT NULL),
  pg_catalog.count(*) FILTER (WHERE restore_until <= pg_catalog.now()) FROM public.bookings
UNION ALL SELECT 'events', pg_catalog.count(*) FILTER (WHERE trashed_at IS NOT NULL),
  pg_catalog.count(*) FILTER (WHERE restore_until <= pg_catalog.now()) FROM public.events;
