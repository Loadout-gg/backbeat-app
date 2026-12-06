-- Read-only preflight for ops/supabase/recoverable-deletion/proposal.sql. Changes nothing.
-- Expect: marker row of the intended target; rls = true six times; retention_columns = 0;
-- log_table_present = false; members hold DELETE on the three tables; statuses are all known
-- (unknown_booking_statuses = 0).
-- If contracts_present, contracts_booking_fk must describe the validated 013 workspace/booking FK.
-- NO ACTION is checked by confdeltype and may be omitted from pg_get_constraintdef's output.
SELECT id, environment, synthetic_only FROM public.runtime_environment;
SELECT c.relname, c.relrowsecurity AS rls
FROM pg_catalog.pg_class AS c
WHERE c.oid IN ('public.promoters'::pg_catalog.regclass, 'public.bookings'::pg_catalog.regclass,
  'public.events'::pg_catalog.regclass, 'public.booking_payments'::pg_catalog.regclass,
  'public.booking_travel_legs'::pg_catalog.regclass, 'public.booking_stays'::pg_catalog.regclass)
ORDER BY c.relname;
SELECT pg_catalog.to_regclass('public.contracts') IS NOT NULL AS contracts_present,
  (SELECT pg_catalog.pg_get_constraintdef(oid) FROM pg_catalog.pg_constraint
   WHERE conrelid = pg_catalog.to_regclass('public.contracts')
     AND confrelid = 'public.bookings'::pg_catalog.regclass
     AND conname = 'contracts_booking_fkey' AND contype = 'f' AND confdeltype = 'a'
     AND convalidated) AS contracts_booking_fk;
SELECT pg_catalog.count(*) AS retention_columns
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name IN ('promoters', 'bookings', 'events')
  AND column_name IN ('trashed_at', 'trashed_by', 'restore_until', 'trash_generation');
SELECT pg_catalog.to_regclass('public.recoverable_deletion_log') IS NOT NULL AS log_table_present;
SELECT table_name, pg_catalog.string_agg(privilege_type::text, ', ' ORDER BY privilege_type::text) AS member_privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND table_name IN ('promoters', 'bookings', 'events') AND grantee = 'authenticated'
GROUP BY table_name ORDER BY table_name;
SELECT pg_catalog.count(*) AS unknown_booking_statuses FROM public.bookings
WHERE status NOT IN ('in_progress', 'hold', 'option', 'confirmed', 'cancelled', 'completed');
SELECT tablename, pg_catalog.count(*) AS policies
FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename IN ('promoters', 'bookings', 'events')
GROUP BY tablename ORDER BY tablename;
