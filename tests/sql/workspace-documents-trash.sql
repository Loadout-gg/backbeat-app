-- Migration 019 beside the F30 trash candidate (ops/supabase/recoverable-deletion/proposal.sql, not
-- applied anywhere), with 013 and 014 present. It records what the UNCHANGED candidate does with a
-- booking that has documents. T2, T3 and T4 are gaps the candidate must close before it is applied
-- (docs/workspace-documents.md, "Effect on deleting artists and bookings"), not wanted behaviour.
-- Run through tests/sql/run-local.sh workspace-documents-trash on a throwaway local cluster.
\set ON_ERROR_STOP on
\ir local-stub.sql
\ir ../../migrations/001_development_schema.sql
\ir ../../migrations/002_booking_venue_primary_contact.sql
\ir ../../migrations/003_access_foundation.sql
SET backbeat.booking_fee_target = 'development';
\ir ../../migrations/004_booking_fee.sql
SET backbeat.booking_lifecycle_target = 'development';
\ir ../../migrations/005_booking_workspace_key.sql
\ir ../../migrations/006_booking_lifecycle.sql
SET backbeat.booking_finance_target = 'development';
\ir ../../migrations/007_booking_finance.sql
SET backbeat.booking_payment_history_target = 'development';
\ir ../../migrations/010_booking_payment_history.sql
SET backbeat.booking_event_target = 'development';
\ir ../../migrations/008_booking_event.sql
SET backbeat.booking_travel_target = 'development';
\ir ../../migrations/009_booking_travel_stays.sql
SET backbeat.booking_contracts_target = 'development';
\ir ../../migrations/013_booking_contracts.sql
SET backbeat.payment_receipts_target = 'development';
\ir ../../migrations/014_payment_receipts.sql
SET backbeat.workspace_documents_target = 'development';
\ir ../../migrations/019_workspace_documents.sql
SET backbeat.recoverable_deletion_target = 'development';
\ir ../../ops/supabase/recoverable-deletion/proposal.sql

\set me '''a0000000-0000-4000-8000-000000000001'''
\set ws '''a0000000-0000-4000-8000-0000000000aa'''
\set documented '''a0000000-0000-4000-8000-0000000b0001'''
\set plain '''a0000000-0000-4000-8000-0000000b0002'''
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES (:me, 'me@example.test', now());
INSERT INTO public.workspaces (id, name, created_by) VALUES (:ws, 'Workspace A', :me);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES (:ws, :me, 'master', 'active');
INSERT INTO public.artists (id, workspace_id, name) VALUES ('a0000000-0000-4000-8000-00000000a471', :ws, 'Artist A');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES
  (:documented, :ws, 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00'), (:plain, :ws, 'a0000000-0000-4000-8000-00000000a471', '2030-05-02', '21:00');
-- run_as rolls nothing back on success, so the calls below really happen.
CREATE FUNCTION bb_test.link(title text) RETURNS text LANGUAGE sql AS $$
  SELECT bb_test.run_as('a0000000-0000-4000-8000-000000000001', format('SELECT public.backbeat_document_add_link(%L, NULL, %L, ''press_kit'', ''https://dropbox.com/s/x'', %L)', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', title)) $$;
CREATE FUNCTION bb_test.purge() RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  SELECT purged || ' purged, ' || skipped || ' skipped' INTO r FROM public.backbeat_trash_purge() WHERE kind = 'booking';
  RETURN r;
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
END $$;

SELECT bb_test.eq('T1 a document is on the booking', bb_test.link('Kit'), 'OK:1');
SELECT set_config('request.jwt.claim.sub', :me, false) \gset ignored_
SELECT bb_test.eq('T2 GAP: the booking goes to the trash; the block list does not know documents', public.backbeat_trash_move(:ws, 'booking', :documented) || '/' || public.backbeat_trash_move(:ws, 'booking', :plain), 'trashed/trashed');
SELECT bb_test.eq('T3 GAP: a new document can still be attached to the trashed booking', bb_test.link('Late kit'), 'OK:1');
SET session_replication_role = replica;
UPDATE public.bookings SET trashed_at = now() - interval '31 days', restore_until = now() - interval '1 day';
SET session_replication_role = origin;
SELECT bb_test.eq('T4 GAP: one booking with documents stops the whole trash purge', bb_test.purge(), '23503');
SELECT bb_test.eq('T5 nothing was lost', (SELECT count(*)::text FROM public.bookings) || '/' || (SELECT count(*)::text FROM public.workspace_documents WHERE state = 'stored'), '2/2');
SELECT count(public.backbeat_document_delete(:ws, id)) AS deleted FROM public.workspace_documents \gset
UPDATE public.workspace_documents SET deleted_at = deleted_at - interval '720 hours', purge_after = purge_after - interval '720 hours';
SELECT public.backbeat_document_purge_links() AS cleared \gset
SELECT bb_test.eq('T6 once its documents are permanently deleted the purge works', :'cleared' || '/' || bb_test.purge(), '2/2 purged, 0 skipped');
\echo WORKSPACE_DOCUMENTS_TRASH_SQL_PASS
