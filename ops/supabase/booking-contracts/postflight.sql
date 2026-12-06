-- Read-only postflight for migrations/013_booking_contracts.sql. Changes nothing.
-- Expect: six tables, all rls = true; members hold SELECT on five of them and nothing on
-- contract_counters, and no DELETE anywhere; twelve policies in total (legal 3, accounts 3,
-- log 1, template 3, contracts 3; counters 0); seven triggers; deal_columns = 2;
-- member_can_execute = true only for backbeat_contract_admin.
SELECT c.relname, c.relrowsecurity AS rls
FROM pg_catalog.pg_class AS c
WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relname IN ('workspace_legal_profiles',
  'artist_bank_accounts', 'artist_bank_account_changes', 'contract_templates', 'contract_counters', 'contracts')
ORDER BY c.relname;
SELECT table_name, pg_catalog.string_agg(DISTINCT privilege_type::text, ', ' ORDER BY privilege_type::text) AS member_table_privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public' AND grantee = 'authenticated' AND table_name IN ('workspace_legal_profiles',
  'artist_bank_accounts', 'artist_bank_account_changes', 'contract_templates', 'contract_counters', 'contracts')
GROUP BY table_name ORDER BY table_name;
SELECT table_name, privilege_type, pg_catalog.count(*) AS member_columns
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND grantee = 'authenticated' AND privilege_type IN ('INSERT', 'UPDATE')
  AND table_name IN ('workspace_legal_profiles', 'artist_bank_accounts', 'contract_templates', 'contracts')
GROUP BY table_name, privilege_type ORDER BY table_name, privilege_type;
SELECT tablename, pg_catalog.count(*) AS policies
FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename IN ('workspace_legal_profiles', 'artist_bank_accounts',
  'artist_bank_account_changes', 'contract_templates', 'contract_counters', 'contracts')
GROUP BY tablename ORDER BY tablename;
SELECT c.relname AS table_name, t.tgname
FROM pg_catalog.pg_trigger AS t JOIN pg_catalog.pg_class AS c ON c.oid = t.tgrelid
WHERE NOT t.tgisinternal AND c.relname IN ('workspace_legal_profiles', 'artist_bank_accounts',
  'artist_bank_account_changes', 'contract_templates', 'contracts')
ORDER BY c.relname, t.tgname;
SELECT pg_catalog.count(*) AS deal_columns FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name IN ('hotel_by', 'ground_transport_by');
SELECT p.proname, pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS member_can_execute
FROM pg_catalog.pg_proc AS p
WHERE p.pronamespace = 'public'::pg_catalog.regnamespace
  AND (p.proname LIKE 'backbeat\_contract\_%' OR p.proname LIKE 'backbeat\_bank\_%')
ORDER BY p.proname;
