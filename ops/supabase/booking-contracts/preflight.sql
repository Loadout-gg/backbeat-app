-- Read-only preflight for migrations/013_booking_contracts.sql. Changes nothing.
-- Expect: marker row of the intended target; contract_objects_present = 0; deal_columns = 0;
-- transport_column = 1; the role CHECK lists master, admin and member; role_counts shows how
-- many active members hold each role (a workspace with only members could not set up contracts).
SELECT id, environment, synthetic_only FROM public.runtime_environment;
SELECT pg_catalog.count(*) AS contract_objects_present
FROM (VALUES ('public.workspace_legal_profiles'), ('public.artist_bank_accounts'),
  ('public.artist_bank_account_changes'), ('public.contract_templates'), ('public.contract_counters'),
  ('public.contracts')) AS t(name)
WHERE pg_catalog.to_regclass(t.name) IS NOT NULL;
SELECT pg_catalog.count(*) FILTER (WHERE column_name IN ('hotel_by', 'ground_transport_by')) AS deal_columns,
  pg_catalog.count(*) FILTER (WHERE column_name = 'transport_to_city') AS transport_column
FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bookings';
SELECT conname, pg_catalog.pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint
WHERE conrelid = 'public.workspace_members'::pg_catalog.regclass AND contype = 'c' ORDER BY conname;
SELECT role, status, pg_catalog.count(*) AS role_counts
FROM public.workspace_members GROUP BY role, status ORDER BY role, status;
