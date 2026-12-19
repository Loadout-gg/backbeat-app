-- CANDIDATE - NOT APPLIED - FOR OWNER REVIEW
-- Read-only preflight for candidate/workspace_settings.sql (ARCH-20261211-settings-area r02,
-- phase A). Changes nothing. Returns catalog facts, counts and digests only: no user id, name,
-- email or other row content.
-- Expect on the intended target: one marker row of that target; settings_objects_present = 0;
-- the role CHECK lists master, admin and member; workspaces_without_active_master as reported
-- (each such workspace could not edit its settings, REQUEST r02 Q10). Keep the four digests:
-- postflight and post-rollback must return the same values when no app writes happened between.
-- The booking_payments digest assumes 007 on the target (not verified by this package); if the
-- relation is absent the last statement fails and nothing has changed: drop that branch and rerun.
SELECT id, environment, synthetic_only FROM public.runtime_environment;
SELECT pg_catalog.count(*) FILTER (WHERE present) AS settings_objects_present
FROM (VALUES
  (pg_catalog.to_regclass('public.workspace_settings') IS NOT NULL),
  (pg_catalog.to_regprocedure('public.backbeat_workspace_settings_master(uuid)') IS NOT NULL),
  (pg_catalog.to_regprocedure('public.backbeat_workspace_settings_stamp()') IS NOT NULL)) AS t(present);
SELECT conname, pg_catalog.pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint
WHERE conrelid = 'public.workspace_members'::pg_catalog.regclass AND contype = 'c' ORDER BY conname;
SELECT role, status, pg_catalog.count(*) AS memberships
FROM public.workspace_members GROUP BY role, status ORDER BY role, status;
SELECT pg_catalog.count(*) AS workspaces_without_active_master
FROM public.workspaces AS w
WHERE NOT EXISTS (SELECT 1 FROM public.workspace_members AS m
  WHERE m.workspace_id = w.id AND m.role = 'master' AND m.status = 'active');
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
