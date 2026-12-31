-- SQL contract test for migration 019 (artist and booking documents, ARCH-20261231-documents-storage
-- slice 1), its preflight, postflight, rollback and bucket file. Staging shape: 001-012 and 015-018,
-- without 013 and 014. Covers guards, access (roles, other workspace, deactivated member, visitor,
-- server role), kinds, links alone (no storage schema exists yet), files, delete and restore,
-- permanent deletion (claim, lease, retry, finish), parent deletes and two-session races.
-- Run through tests/sql/run-local.sh workspace-documents on a throwaway local cluster; never hosted.
\set ON_ERROR_STOP on
\ir local-stub.sql
\ir ../../migrations/001_development_schema.sql
\ir ../../migrations/002_booking_venue_primary_contact.sql
\ir ../../migrations/003_access_foundation.sql
SET backbeat.booking_fee_target = 'development';
\ir ../../migrations/004_booking_fee.sql
SET backbeat.booking_lifecycle_target = 'development';

-- What Supabase does by default: new tables and functions are open to the API roles until revoked.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

-- run <setting> <target> <file>: the first error message, or OK. report <file> <item>: result|detail.
\setenv SOCK :socket_dir
\setenv RUN 'run() { if out=$("$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres -d postgres -c "SET backbeat.$1 = ''$2''" -f "$3" 2>&1); then echo OK; else echo "$out" | sed -n "s/^.*ERROR:  *//p" | head -1; fi; }'
\setenv REPORT 'report() { "$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres -d postgres -f "$1" | grep "|$2" | cut -d"|" -f3-; }'

-- G: guards.
\set out `eval "$RUN"; run workspace_documents_target development ../../migrations/019_workspace_documents.sql`
SELECT bb_test.eq('G1 refused without 005', :'out', 'WORKSPACE_DOCUMENTS_019_PREREQUISITE_MISSING');
\set out `eval "$REPORT"; report ../../ops/supabase/workspace-documents/preflight.sql SUMMARY`
SELECT bb_test.eq('G2 preflight: not ready without 005', split_part(:'out', '|', 1), 'NOT_READY');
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
SET backbeat.referente_target = 'development';
\ir ../../migrations/011_referente.sql
SET backbeat.booking_show_details_target = 'development';
\ir ../../migrations/012_booking_show_details.sql
SET backbeat.booking_payment_correction_target = 'development';
\ir ../../migrations/015_booking_payment_correction_version.sql
SET backbeat.event_promoter_version_target = 'development';
\ir ../../migrations/016_event_promoter_version.sql
SET backbeat.workspace_invitations_target = 'development';
\ir ../../migrations/017_workspace_invitations.sql
SET backbeat.booking_payment_method_payee_target = 'development';
\ir ../../migrations/018_booking_payment_method_payee.sql

\set out `eval "$RUN"; run workspace_documents_target '' ../../migrations/019_workspace_documents.sql`
SELECT bb_test.eq('G3 refused without an explicit target', :'out', 'WORKSPACE_DOCUMENTS_019_TARGET_NOT_EXPLICIT');
\set out `eval "$RUN"; run workspace_documents_target hosted:hupkygptbvnzrihrlcxv ../../migrations/019_workspace_documents.sql`
SELECT bb_test.eq('G4 refused when the marker is not the target', :'out', 'WORKSPACE_DOCUMENTS_019_MARKER_MISMATCH');
SELECT bb_test.eq('G5 refused runs created nothing', (to_regclass('public.workspace_documents') IS NULL)::text, 'true');
\set out `eval "$REPORT"; report ../../ops/supabase/workspace-documents/preflight.sql SUMMARY`
SELECT bb_test.eq('G6 preflight: ready', split_part(:'out', '|', 1), 'READY_FOR_019');
\set before `eval "$REPORT"; report ../../ops/supabase/workspace-documents/preflight.sql 'access fingerprint'`
\set out `eval "$RUN"; run workspace_documents_target development ../../migrations/019_workspace_documents.sql`
SELECT bb_test.eq('G7 applied', :'out', 'OK');
\set out `eval "$REPORT"; report ../../ops/supabase/workspace-documents/postflight.sql SUMMARY`
SELECT bb_test.eq('G8 postflight: every check passes', split_part(:'out', '|', 1), 'ALL PASS');
\set after `eval "$REPORT"; report ../../ops/supabase/workspace-documents/postflight.sql 'access fingerprint'`
SELECT bb_test.eq('G9 artists, bookings and workspaces: access unchanged', :'after', :'before');
\set out `eval "$RUN"; run workspace_documents_target development ../../migrations/019_workspace_documents.sql`
SELECT bb_test.eq('G10 a second run is refused', :'out', 'WORKSPACE_DOCUMENTS_019_ALREADY_PRESENT');

\set master '''a0000000-0000-4000-8000-000000000001'''
\set admin  '''a0000000-0000-4000-8000-000000000002'''
\set member '''a0000000-0000-4000-8000-000000000003'''
\set gone   '''a0000000-0000-4000-8000-000000000004'''
\set peer   '''a0000000-0000-4000-8000-000000000005'''
\set wait   '''a0000000-0000-4000-8000-000000000006'''
\set other  '''b0000000-0000-4000-8000-000000000001'''
\set wa '''a0000000-0000-4000-8000-0000000000aa'''
\set wb '''b0000000-0000-4000-8000-0000000000bb'''
INSERT INTO auth.users (id, email, email_confirmed_at)
  SELECT u, 'u' || n || '@example.test', now() FROM unnest(ARRAY[:master, :admin, :member, :gone, :peer, :wait, :other]::uuid[]) WITH ORDINALITY AS t(u, n);
INSERT INTO public.workspaces (id, name, created_by) VALUES (:wa, 'Workspace A', :master), (:wb, 'Workspace B', :other);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  (:wa, :master, 'master', 'active'), (:wa, :admin, 'admin', 'active'), (:wa, :member, 'member', 'active'),
  (:wa, :gone, 'member', 'inactive'), (:wa, :peer, 'member', 'active'), (:wa, :wait, 'member', 'pending'), (:wb, :other, 'master', 'active');
INSERT INTO public.artists (id, workspace_id, name, documents) VALUES
  ('a0000000-0000-4000-8000-00000000a471', :wa, 'Artist A', '[{"name":"Old rider","url":"https://example.test/r"}]'),
  ('a0000000-0000-4000-8000-00000000a472', :wa, 'Artist without documents', '[]'),
  ('a0000000-0000-4000-8000-00000000a473', :wa, 'Artist with a documented booking', '[]'),
  ('b0000000-0000-4000-8000-00000000b471', :wb, 'Artist B', '[]');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES
  ('a0000000-0000-4000-8000-0000000b0001', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00'),
  ('a0000000-0000-4000-8000-0000000b0002', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-02', '21:00'),
  ('a0000000-0000-4000-8000-0000000b0003', :wa, 'a0000000-0000-4000-8000-00000000a473', '2030-05-03', '21:00'),
  ('a0000000-0000-4000-8000-0000000b0004', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-04', '21:00'),
  ('b0000000-0000-4000-8000-0000000b00b1', :wb, 'b0000000-0000-4000-8000-00000000b471', '2030-05-01', '21:00');

-- One query as an API role: first column of the first row, NULL as 'NULL', or the SQLSTATE.
CREATE FUNCTION bb_test.q(api_role text, actor uuid, query text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE result text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(actor::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', api_role);
  EXECUTE query INTO result;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RETURN coalesce(result, 'NULL');
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END
$$;
CREATE FUNCTION bb_test.mem(actor uuid, query text) RETURNS text LANGUAGE sql AS $$ SELECT bb_test.q('authenticated', actor, query) $$;
CREATE FUNCTION bb_test.svc(query text) RETURNS text LANGUAGE sql AS $$ SELECT bb_test.q('service_role', NULL, query) $$;
-- Named documents. art/bkg: the parent (last four digits), 'b471' and '00b1' belong to workspace B.
CREATE TABLE bb_test.d (k text PRIMARY KEY, id uuid);
CREATE FUNCTION bb_test.doc(name text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM bb_test.d WHERE k = name $$;
CREATE FUNCTION bb_test.art(n text) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN n IS NULL THEN 'NULL::uuid' ELSE quote_literal(CASE WHEN n LIKE 'b%' THEN 'b' ELSE 'a' END || '0000000-0000-4000-8000-00000000' || n) || '::uuid' END $$;
CREATE FUNCTION bb_test.bkg(n text) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN n IS NULL THEN 'NULL::uuid' ELSE quote_literal(CASE WHEN n = '00b1' THEN 'b' ELSE 'a' END || '0000000-0000-4000-8000-0000000b' || n) || '::uuid' END $$;
CREATE FUNCTION bb_test.link_sql(artist text, booking text, kind text, url text, title text DEFAULT 'Rider 2030') RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.backbeat_document_add_link(''a0000000-0000-4000-8000-0000000000aa'', %s, %s, %L, %L, %L)', bb_test.art(artist), bb_test.bkg(booking), kind, url, title) $$;
CREATE FUNCTION bb_test.add_link(name text, actor uuid, artist text, booking text, kind text DEFAULT 'technical_rider', url text DEFAULT 'https://drive.google.com/file/d/abc/view') RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text := bb_test.mem(actor, bb_test.link_sql(artist, booking, kind, url));
BEGIN
  IF length(r) <> 36 THEN RETURN r; END IF;
  INSERT INTO bb_test.d VALUES (name, r::uuid);
  RETURN 'ok';
END $$;
CREATE FUNCTION bb_test.act_sql(verb text, name text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.backbeat_document_%s(''a0000000-0000-4000-8000-0000000000aa'', %L)', verb, bb_test.doc(name)) $$;
CREATE FUNCTION bb_test.act(verb text, actor uuid, name text) RETURNS text LANGUAGE sql AS $$ SELECT bb_test.mem(actor, bb_test.act_sql(verb, name)) $$;
CREATE FUNCTION bb_test.state(name text) RETURNS text LANGUAGE sql AS $$ SELECT state FROM public.workspace_documents WHERE id = bb_test.doc(name) $$;
CREATE FUNCTION bb_test.sees(actor uuid, name text) RETURNS text LANGUAGE sql AS $$
  SELECT bb_test.mem(actor, format('SELECT count(*) FROM public.workspace_documents WHERE id = %L', bb_test.doc(name))) $$;
-- Reads what earlier calls in the same statement wrote (an inline subquery would not see it).
CREATE FUNCTION bb_test.val(query text) RETURNS text LANGUAGE plpgsql AS $$ DECLARE r text; BEGIN EXECUTE query INTO r; RETURN r; END $$;
-- The controlled clock: moves one document's deadline (and its delete instant) by an interval.
CREATE FUNCTION bb_test.shift(name text, by interval) RETURNS void LANGUAGE sql AS $$
  UPDATE public.workspace_documents SET deleted_at = deleted_at + by, purge_after = purge_after + by WHERE id = bb_test.doc(name) $$;

-- L: links with this migration alone. No storage schema, bucket or server credential exists here.
SELECT bb_test.eq('L0 there is no storage schema', (to_regnamespace('storage') IS NULL)::text, 'true');
SELECT bb_test.eq('L1 a member adds a rider link to an artist', bb_test.add_link('l1', :member, 'a471', NULL), 'ok');
SELECT bb_test.eq('L2 Google Docs, Dropbox with and without www, on a booking',
  bb_test.add_link('l2', :member, NULL, '0001', 'hospitality_rider', 'https://docs.google.com/document/d/x/edit?usp=sharing') || '/' ||
  bb_test.add_link('l3', :member, NULL, '0001', 'press_kit', 'https://www.dropbox.com/scl/fo/x?rlkey=1&dl=0') || '/' ||
  bb_test.add_link('l4', :admin, NULL, '0001', 'press_kit', 'https://dropbox.com/s/x'), 'ok/ok/ok');
SELECT bb_test.eq('L3 refused address: ' || url, bb_test.mem(:member, bb_test.link_sql('a471', NULL, 'press_kit', url)), 'BB084')
  FROM unnest(ARRAY['http://drive.google.com/x', 'https://drive.google.com', 'https://drive.google.com/', 'https://example.test/x',
    'https://drive.google.com.example.test/x', 'https://drive.google.com@example.test/x', 'https://user@drive.google.com/x',
    'https://drive.google.com:8443/x', 'https://evil-dropbox.com/x', 'https://photos.google.com/x', 'https://dl.dropboxusercontent.com/x',
    'javascript:alert(1)', ' https://drive.google.com/x y', E'https://drive.google.com/x\nhttps://example.test', 'https://drive.google.com/"><script>',
    E'https://drive.google.com\\@example.test/x', 'https://drive.google.com/' || repeat('a', 2048), '', NULL]) AS t(url);
SELECT bb_test.eq('L4 no link for kind ' || kind, bb_test.mem(:member, bb_test.link_sql(NULL, '0001', kind, 'https://drive.google.com/x')), 'BB084')
  FROM unnest(ARRAY['signed_contract', 'photo', 'other', 'invoice', NULL]) AS t(kind);
SELECT bb_test.eq('L5 a title is required, 200 characters at most',
  bb_test.mem(:member, bb_test.link_sql('a471', NULL, 'press_kit', 'https://drive.google.com/x', '  ')) || '/' ||
  bb_test.mem(:member, bb_test.link_sql('a471', NULL, 'press_kit', 'https://drive.google.com/x', repeat('a', 201))), 'BB084/BB084');
SELECT bb_test.eq('L6 exactly one parent',
  bb_test.mem(:member, bb_test.link_sql('a471', '0001', 'press_kit', 'https://drive.google.com/x')) || '/' ||
  bb_test.mem(:member, bb_test.link_sql(NULL, NULL, 'press_kit', 'https://drive.google.com/x')), 'BB084/BB084');
SELECT bb_test.eq('L7 a parent of another workspace is not found',
  bb_test.mem(:member, bb_test.link_sql('b471', NULL, 'press_kit', 'https://drive.google.com/x')) || '/' ||
  bb_test.mem(:member, bb_test.link_sql(NULL, '00b1', 'press_kit', 'https://drive.google.com/x')), 'BB081/BB081');
SELECT bb_test.eq('L8 deactivated, pending, other workspace: refused',
  bb_test.mem(:gone, bb_test.link_sql('a471', NULL, 'press_kit', 'https://drive.google.com/x')) || '/' ||
  bb_test.mem(:wait, bb_test.link_sql('a471', NULL, 'press_kit', 'https://drive.google.com/x')) || '/' ||
  bb_test.mem(:other, bb_test.link_sql('a471', NULL, 'press_kit', 'https://drive.google.com/x')), 'BB080/BB080/BB080');
SELECT bb_test.eq('L9 a visitor cannot call it, nor a session without a user',
  bb_test.q('anon', NULL, bb_test.link_sql('a471', NULL, 'press_kit', 'https://drive.google.com/x')) || '/' ||
  bb_test.mem(NULL, bb_test.link_sql('a471', NULL, 'press_kit', 'https://drive.google.com/x')), '42501/BB080');

-- A: reading and direct writes.
SELECT bb_test.eq('A1 master, admin, member, peer read the four; the others nothing; a visitor is refused',
  (SELECT string_agg(bb_test.mem(u, 'SELECT count(*) FROM public.workspace_documents'), '/' ORDER BY n)
    FROM unnest(ARRAY[:master, :admin, :member, :peer, :gone, :wait, :other]::uuid[]) WITH ORDINALITY AS t(u, n))
  || '/' || bb_test.q('anon', NULL, 'SELECT count(*) FROM public.workspace_documents'), '4/4/4/4/0/0/0/42501');
SELECT bb_test.eq('A2 not readable by a member: ' || c, bb_test.mem(:master, format('SELECT %I::text FROM public.workspace_documents LIMIT 1', c)), '42501')
  FROM unnest(ARRAY['object_path', 'sha256', 'purge_claim', 'purge_lease_until', 'purge_attempts', 'purge_error', 'purge_started_at']) AS t(c);
SELECT bb_test.eq('A3 the list columns are readable', bb_test.mem(:peer, $$SELECT count(*) FROM (SELECT id, workspace_id, artist_id, booking_id, kind, label, source, state, original_name, mime, size_bytes, link_url, link_title, uploaded_by, created_at, stored_at, deleted_at, deleted_by, purge_after FROM public.workspace_documents) AS t$$), '4');
SELECT bb_test.eq('A4 no direct write: ' || r || ' ' || left(s, 6), bb_test.q(r, CASE r WHEN 'authenticated' THEN :master::uuid END, s), '42501')
  FROM unnest(ARRAY['authenticated', 'service_role', 'anon']) AS t(r), unnest(ARRAY[
    $$INSERT INTO public.workspace_documents (workspace_id, artist_id, kind, source, state, link_url, link_title, stored_at) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', 'press_kit', 'link', 'stored', 'https://drive.google.com/x', 'x', now()) RETURNING 'ok'$$,
    $$UPDATE public.workspace_documents SET state = 'stored' RETURNING 'ok'$$, $$DELETE FROM public.workspace_documents RETURNING 'ok'$$]) AS v(s);
SELECT bb_test.eq('A5 the server role cannot read the table', bb_test.svc('SELECT count(*) FROM public.workspace_documents'), '42501');
SELECT bb_test.eq('A6 a member cannot call the server steps: ' || f, bb_test.mem(:master, 'SELECT ' || f), '42501')
  FROM unnest(ARRAY[
    $$public.backbeat_document_reserve('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', NULL, 'a0000000-0000-4000-8000-0000000b0001', 'photo', NULL, 'x.png')$$,
    $$public.backbeat_document_pending_path('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', gen_random_uuid())$$,
    $$public.backbeat_document_finalize('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', gen_random_uuid(), 'image/png', 1, repeat('a', 64))$$,
    $$public.backbeat_document_authorize_download('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', gen_random_uuid())$$,
    'public.backbeat_document_purge_links()', 'public.backbeat_document_purge_claim()', 'public.backbeat_document_purge_status()',
    'public.backbeat_document_purge_finish(gen_random_uuid(), gen_random_uuid())', $$public.backbeat_document_purge_fail(gen_random_uuid(), gen_random_uuid(), 'x')$$,
    $$public.backbeat_document_actor_role('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa')$$]) AS t(f);
SELECT bb_test.eq('A7 the server role cannot act as a member', bb_test.svc(bb_test.act_sql('delete', 'l1')), '42501');

-- D: delete and restore.
SELECT bb_test.eq('D1 a colleague, a deactivated member and another workspace cannot delete',
  bb_test.act('delete', :peer, 'l1') || '/' || bb_test.act('delete', :gone, 'l1') || '/' || bb_test.act('delete', :other, 'l1'), 'BB080/BB080/BB080');
SELECT bb_test.eq('D2 a wrong workspace does not reveal the document',
  bb_test.mem(:other, format($$SELECT public.backbeat_document_delete('b0000000-0000-4000-8000-0000000000bb', %L)$$, bb_test.doc('l1'))), 'BB081');
SELECT bb_test.eq('D3 the uploader deletes; a repeat changes nothing', bb_test.act('delete', :member, 'l1') || '/' || bb_test.act('delete', :admin, 'l1'), 'deleted/already_deleted');
SELECT bb_test.eq('D4 who, and exactly 30 days', (SELECT deleted_by || '|' || (purge_after - deleted_at = interval '720 hours') FROM public.workspace_documents WHERE id = bb_test.doc('l1')), 'a0000000-0000-4000-8000-000000000003|true');
SELECT bb_test.eq('D5 hidden at once from a colleague; still listed for who may restore it',
  bb_test.sees(:peer, 'l1') || '/' || bb_test.sees(:member, 'l1') || '/' || bb_test.sees(:admin, 'l1') || '/' || bb_test.sees(:master, 'l1'), '0/1/1/1');
SELECT bb_test.eq('D6 a colleague cannot restore, the uploader can, a repeat changes nothing',
  bb_test.act('restore', :peer, 'l1') || '/' || bb_test.act('restore', :member, 'l1') || '/' || bb_test.act('restore', :member, 'l1'), 'BB080/restored/already_stored');
SELECT bb_test.eq('D7 restored clean', (SELECT concat_ws('|', state, deleted_at, deleted_by, purge_after, link_url) FROM public.workspace_documents WHERE id = bb_test.doc('l1')), 'stored|https://drive.google.com/file/d/abc/view');
SELECT bb_test.eq('D8 an uploader cannot undo a deletion by an admin, nor see it; a master can',
  bb_test.act('delete', :admin, 'l1') || '/' || bb_test.sees(:member, 'l1') || '/' || bb_test.act('restore', :member, 'l1') || '/' || bb_test.act('restore', :master, 'l1'), 'deleted/0/BB080/restored');
SELECT bb_test.eq('D9 a member cannot delete what an admin uploaded', bb_test.act('delete', :member, 'l4'), 'BB080');
SELECT bb_test.act('delete', :member, 'l1');
UPDATE public.workspace_members SET status = 'inactive' WHERE user_id = :member;
SELECT bb_test.eq('D10 a deactivated uploader neither sees nor restores own deletion', bb_test.sees(:member, 'l1') || '/' || bb_test.act('restore', :member, 'l1'), '0/BB080');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = :member;
SELECT bb_test.eq('D11 active again, the uploader restores it', bb_test.act('restore', :member, 'l1'), 'restored');
SELECT bb_test.act('delete', :admin, 'l3');
UPDATE public.workspace_members SET role = 'member' WHERE user_id = :admin;
SELECT bb_test.eq('D12 an ex-admin who is not the uploader can no longer restore', bb_test.act('restore', :admin, 'l3'), 'BB080');
UPDATE public.workspace_members SET role = 'admin' WHERE user_id = :admin;
SELECT bb_test.eq('D13 an unknown document', bb_test.mem(:master, $$SELECT public.backbeat_document_delete('a0000000-0000-4000-8000-0000000000aa', gen_random_uuid())$$), 'BB081');

-- PL: permanent deletion of links needs nothing but this migration.
SELECT bb_test.act('delete', :member, 'l1');
SELECT bb_test.shift('l1', interval '-719 hours');
SELECT bb_test.eq('PL1 nothing is cleared inside the 30 days', bb_test.svc('SELECT public.backbeat_document_purge_links()') || '/' || bb_test.state('l1'), '0/deleted');
SELECT bb_test.shift('l1', interval '-1 hour');
SELECT bb_test.eq('PL2 past the deadline nobody restores or lists it, even before the clearing', bb_test.act('restore', :master, 'l1') || '/' || bb_test.sees(:master, 'l1'), 'BB083/0');
SELECT bb_test.eq('PL3 cleared; the file claim never returns a link', bb_test.svc('SELECT count(*) FROM public.backbeat_document_purge_claim()') || '/' || bb_test.svc('SELECT public.backbeat_document_purge_links()') || '/' || bb_test.state('l1'), '0/1/purged');
SELECT bb_test.eq('PL4 only ids and times stay', (SELECT concat_ws('|', artist_id, kind, link_url, link_title, label, live_artist_id, purge_after) || '|' || (purged_at IS NOT NULL AND deleted_at IS NOT NULL) FROM public.workspace_documents WHERE id = bb_test.doc('l1')), 'a0000000-0000-4000-8000-00000000a471|technical_rider|true');
SELECT bb_test.eq('PL5 a cleared entry is gone for members', bb_test.act('restore', :master, 'l1') || '/' || bb_test.act('delete', :master, 'l1') || '/' || bb_test.sees(:master, 'l1'), 'BB081/BB081/0');

-- F: files. The server verified the person; the database checks again.
CREATE FUNCTION bb_test.reserve(name text, actor uuid, artist text, booking text, kind text DEFAULT 'photo', label text DEFAULT NULL, file text DEFAULT '  Live Milano.jpg ') RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text := bb_test.svc(format('SELECT document_id FROM public.backbeat_document_reserve(%L, ''a0000000-0000-4000-8000-0000000000aa'', %s, %s, %L, %L, %L)', actor, bb_test.art(artist), bb_test.bkg(booking), kind, label, file));
BEGIN
  IF length(r) <> 36 THEN RETURN r; END IF;
  INSERT INTO bb_test.d VALUES (name, r::uuid);
  RETURN 'ok';
END $$;
CREATE FUNCTION bb_test.fin(name text, actor uuid, mime text DEFAULT 'image/jpeg', size bigint DEFAULT 1000, digest text DEFAULT repeat('a', 64)) RETURNS text LANGUAGE sql AS $$
  SELECT bb_test.svc(format('SELECT public.backbeat_document_finalize(%L, ''a0000000-0000-4000-8000-0000000000aa'', %L, %L, %L, %L)::text', actor, bb_test.doc(name), mime, size, digest)) $$;
CREATE FUNCTION bb_test.dl(name text, actor uuid) RETURNS text LANGUAGE sql AS $$
  SELECT bb_test.svc(format('SELECT mime FROM public.backbeat_document_authorize_download(%L, ''a0000000-0000-4000-8000-0000000000aa'', %L)', actor, bb_test.doc(name))) $$;
SELECT bb_test.eq('F1 every kind on a booking', string_agg(bb_test.reserve('k_' || k, :member, NULL, '0001', k, CASE k WHEN 'other' THEN 'Insurance' END), '/'), 'ok/ok/ok/ok/ok/ok')
  FROM unnest(ARRAY['signed_contract', 'technical_rider', 'hospitality_rider', 'press_kit', 'photo', 'other']) AS t(k);
SELECT bb_test.eq('F2 a signed contract never on an artist', bb_test.reserve('x', :member, 'a471', NULL, 'signed_contract'), 'BB084');
SELECT bb_test.eq('F3 other needs a label of 1-80; other kinds take none',
  bb_test.reserve('x', :member, 'a471', NULL, 'other') || '/' || bb_test.reserve('x', :member, 'a471', NULL, 'other', '  ') || '/' ||
  bb_test.reserve('x', :member, 'a471', NULL, 'other', repeat('a', 81)) || '/' || bb_test.reserve('x', :member, 'a471', NULL, 'photo', 'x'), 'BB084/BB084/BB084/BB084');
SELECT bb_test.eq('F4 no file name, unknown kind, two parents, foreign parent',
  bb_test.reserve('x', :member, 'a471', NULL, 'photo', NULL, ' ') || '/' || bb_test.reserve('x', :member, 'a471', NULL, 'zip') || '/' ||
  bb_test.reserve('x', :member, 'a471', '0001') || '/' || bb_test.reserve('x', :member, 'b471', NULL), 'BB084/BB084/BB084/BB081');
SELECT bb_test.eq('F5 the actor is re-checked: deactivated, other workspace, none', bb_test.reserve('x', :gone, 'a471', NULL) || '/' || bb_test.reserve('x', :other, 'a471', NULL) || '/' || bb_test.reserve('x', NULL, 'a471', NULL), 'BB080/BB080/BB080');
SELECT bb_test.eq('F6 the key holds ids only; the name is trimmed; pending 48 hours', (SELECT (object_path ~ ('^' || workspace_id || '/' || booking_id || '/' || id || '/[0-9a-f-]{36}$')) || '|' || original_name || '|' || state || '|' || (purge_after - created_at = interval '48 hours') FROM public.workspace_documents WHERE id = bb_test.doc('k_photo')), 'true|Live Milano.jpg|pending|true');
SELECT bb_test.eq('F7 a pending file is invisible and cannot be deleted, restored or downloaded', bb_test.sees(:member, 'k_photo') || '/' || bb_test.act('delete', :master, 'k_photo') || '/' || bb_test.act('restore', :master, 'k_photo') || '/' || bb_test.dl('k_photo', :member), '0/BB081/BB081/BB082');
SELECT bb_test.eq('F8 refused type: ' || coalesce(m, 'NULL'), bb_test.fin('k_photo', :member, m), 'BB084')
  FROM unnest(ARRAY['application/zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'text/html', 'image/svg+xml', NULL]) AS t(m);
SELECT bb_test.eq('F9 refused size or digest: over 25 MB, empty, missing',
  bb_test.fin('k_photo', :member, 'image/png', 26214401) || '/' || bb_test.fin('k_photo', :member, 'image/png', 0) || '/' ||
  bb_test.fin('k_photo', :member, 'image/png', NULL) || '/' || bb_test.fin('k_photo', :member, 'image/png', 5, NULL) || '/' || bb_test.fin('k_photo', :member, 'image/png', 5, 'zz'), 'BB084/BB084/BB084/BB084/BB084');
SELECT bb_test.eq('F10 only the person who reserved it finishes it', bb_test.fin('k_photo', :admin), 'BB082');
SELECT bb_test.eq('F11 the server reads the key of a pending file only for a member', bb_test.svc(format($$SELECT length(public.backbeat_document_pending_path('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', %L))$$, bb_test.doc('k_photo'))) || '/' ||
  bb_test.svc(format($$SELECT public.backbeat_document_pending_path('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-0000000000aa', %L)$$, bb_test.doc('k_photo'))), '147/BB080');
UPDATE public.workspace_members SET status = 'inactive' WHERE user_id = :member;
SELECT bb_test.eq('F12 deactivated between reserve and finish: never visible', bb_test.fin('k_photo', :member) || '/' || bb_test.state('k_photo'), 'BB080/pending');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = :member;
SELECT bb_test.eq('F13 25 MB exactly is stored, once', bb_test.fin('k_photo', :member, 'image/heic', 26214400) || '/' || bb_test.state('k_photo') || '/' || bb_test.fin('k_photo', :member), '/stored/BB082');
SELECT bb_test.eq('F14 the other four types', string_agg(bb_test.fin(k, :member, m) || bb_test.state(k), '/'), 'stored/stored/stored/stored')
  FROM (VALUES ('k_signed_contract', 'application/pdf'), ('k_technical_rider', 'image/png'), ('k_press_kit', 'image/webp'), ('k_hospitality_rider', 'image/jpeg')) AS t(k, m);
SELECT bb_test.eq('F15 download: every active member; not deactivated, other workspace; not a link', bb_test.dl('k_photo', :peer) || '/' || bb_test.dl('k_photo', :gone) || '/' || bb_test.dl('k_photo', :other) || '/' || bb_test.dl('l2', :peer), 'image/heic/BB080/BB080/BB082');
SELECT bb_test.eq('F16 a deleted file is not downloadable; restored it is', bb_test.act('delete', :member, 'k_photo') || '/' || bb_test.dl('k_photo', :member) || '/' || bb_test.act('restore', :member, 'k_photo') || '/' || bb_test.dl('k_photo', :member), 'deleted/BB082/restored/image/heic');
SELECT bb_test.shift('k_other', interval '-48 hours');
SELECT bb_test.eq('F17 an upload past its 48 hours cannot be finished', bb_test.fin('k_other', :member), 'BB082');

-- P: permanent deletion of files. Without a readable Storage catalog nothing is ever confirmed.
CREATE TABLE bb_test.claims (n serial, id uuid, path text, token uuid);
CREATE FUNCTION bb_test.claim(lim integer DEFAULT 20) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r record; names text := '';
BEGIN
  SET LOCAL ROLE service_role;
  FOR r IN SELECT * FROM public.backbeat_document_purge_claim(lim) LOOP
    RESET ROLE;
    INSERT INTO bb_test.claims (id, path, token) VALUES (r.document_id, r.object_path, r.claim);
    names := names || (SELECT k FROM bb_test.d WHERE id = r.document_id) || ' ';
    SET LOCAL ROLE service_role;
  END LOOP;
  RESET ROLE;
  RETURN names;
END $$;
CREATE FUNCTION bb_test.token(name text, back integer DEFAULT 0) RETURNS uuid LANGUAGE sql AS $$ SELECT token FROM bb_test.claims WHERE id = bb_test.doc(name) ORDER BY n DESC OFFSET back LIMIT 1 $$;
CREATE FUNCTION bb_test.finish(name text, token uuid) RETURNS text LANGUAGE sql AS $$ SELECT bb_test.svc(format('SELECT public.backbeat_document_purge_finish(%L, %L)::text', bb_test.doc(name), token)) $$;
CREATE FUNCTION bb_test.fail(name text, token uuid, why text DEFAULT 'storage_unavailable') RETURNS text LANGUAGE sql AS $$ SELECT bb_test.svc(format('SELECT public.backbeat_document_purge_fail(%L, %L, %L)::text', bb_test.doc(name), token, why)) $$;
SELECT bb_test.act('delete', :member, 'k_photo');
SELECT bb_test.eq('P1 the unfinished upload is due, the fresh deletion is not', bb_test.claim(), 'k_other ');
SELECT bb_test.eq('P2 leased: a second worker gets nothing', bb_test.claim(), '');
SELECT bb_test.eq('P3 no Storage catalog: not confirmed', bb_test.finish('k_other', bb_test.token('k_other')) || '/' || bb_test.state('k_other'), 'BB085/pending');
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (bucket_id text NOT NULL, name text NOT NULL, PRIMARY KEY (bucket_id, name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
INSERT INTO storage.objects SELECT 'workspace-documents', object_path FROM public.workspace_documents WHERE id IN (bb_test.doc('k_other'), bb_test.doc('k_photo'));
SELECT bb_test.eq('P4 still listed in Storage: not confirmed', bb_test.finish('k_other', bb_test.token('k_other')) || '/' || bb_test.state('k_other'), 'BB085/pending');
SELECT bb_test.eq('P5 a reported failure keeps the key and waits before the retry', bb_test.fail('k_other', bb_test.token('k_other')) || '/' || bb_test.claim() || '/' ||
  bb_test.val($$SELECT purge_attempts || '|' || purge_error || '|' || (object_path IS NOT NULL) || '|' || (purge_lease_until > now() + interval '14 minutes') FROM public.workspace_documents WHERE id = bb_test.doc('k_other')$$), '//1|storage_unavailable|true|true');
-- One run a day, started at any minute of its hour: two runs can be 23 hours apart. However often a
-- file has failed, the next day's run must find it free. Rolled back: the steps below go on from P5.
BEGIN;
UPDATE public.workspace_documents SET purge_attempts = 40 WHERE id = bb_test.doc('k_other');
SELECT bb_test.eq('P5b after many failures it is still retried at the next daily run', bb_test.fail('k_other', bb_test.token('k_other')) || '/' ||
  bb_test.val($$SELECT (purge_lease_until > now() + interval '11 hours') || '|' || (purge_lease_until < now() + interval '23 hours') FROM public.workspace_documents WHERE id = bb_test.doc('k_other')$$), '/true|true');
ROLLBACK;
UPDATE public.workspace_documents SET purge_lease_until = now() - interval '1 second' WHERE id = bb_test.doc('k_other');
SELECT bb_test.eq('P6 after the wait it is claimed again', bb_test.claim(), 'k_other ');
SELECT bb_test.eq('P7 the first worker''s token is no longer valid', bb_test.finish('k_other', bb_test.token('k_other', 1)) || '/' || bb_test.fail('k_other', bb_test.token('k_other', 1)) || '/' || bb_test.finish('k_other', NULL), 'BB082/BB082/BB082');
DELETE FROM storage.objects WHERE name = (SELECT object_path FROM public.workspace_documents WHERE id = bb_test.doc('k_other'));
SELECT bb_test.eq('P8 finished once the object is gone', bb_test.finish('k_other', bb_test.token('k_other')) || '/' || bb_test.state('k_other') || '/' || bb_test.finish('k_other', bb_test.token('k_other')), '/purged/BB082');
SELECT bb_test.eq('P9 only ids and times stay', (SELECT concat_ws('|', kind, label, original_name, object_path, mime, size_bytes, sha256, purge_claim, purge_after) || '|' || (purged_at IS NOT NULL) FROM public.workspace_documents WHERE id = bb_test.doc('k_other')), 'other|true');
SELECT bb_test.shift('k_photo', interval '-720 hours');
SELECT bb_test.eq('P10 a deletion past 30 days is claimed and can never be restored again', bb_test.claim() || bb_test.act('restore', :master, 'k_photo'), 'k_photo BB083');
SELECT bb_test.shift('k_photo', interval '48 hours');
SELECT bb_test.eq('P11 not even if the clock went back', bb_test.act('restore', :master, 'k_photo') || '/' || bb_test.sees(:master, 'k_photo'), 'BB083/0');
SELECT bb_test.shift('k_photo', interval '-48 hours');
SELECT bb_test.eq('P12 status: counts only', bb_test.svc('SELECT concat_ws(''|'', due_links, due_files, claimed_files, failing_files) FROM public.backbeat_document_purge_status()'), '0|1|1|0');
SELECT bb_test.eq('P13 limits', bb_test.svc('SELECT count(*) FROM public.backbeat_document_purge_claim(0)') || '/' || bb_test.svc('SELECT count(*) FROM public.backbeat_document_purge_claim(101)') || '/' || bb_test.svc('SELECT public.backbeat_document_purge_links(0)'), 'BB084/BB084/BB084');
SELECT bb_test.eq('P14 an error text is a short code, never free text', bb_test.fail('k_photo', bb_test.token('k_photo'), 'File a/b not found') || '/' || bb_test.fail('k_photo', bb_test.token('k_photo'), NULL), 'BB084/BB084');
SELECT bb_test.eq('P15 the database never removes a Storage object', (SELECT count(*)::text FROM storage.objects), '1');
-- An owner that row-level security would blind must not mistake "hidden" for "removed".
CREATE ROLE blind NOLOGIN; GRANT USAGE ON SCHEMA storage, public TO blind; GRANT SELECT ON storage.objects TO blind; GRANT SELECT, UPDATE ON public.workspace_documents TO blind;
GRANT CREATE ON SCHEMA public TO blind; ALTER TABLE public.workspace_documents DISABLE ROW LEVEL SECURITY;
ALTER FUNCTION public.backbeat_document_purge_finish(uuid, uuid) OWNER TO blind;
SELECT bb_test.eq('P16 a catalog filtered by row-level security confirms nothing', bb_test.finish('k_photo', bb_test.token('k_photo')) || '/' || bb_test.state('k_photo'), 'BB085/deleted');
ALTER FUNCTION public.backbeat_document_purge_finish(uuid, uuid) OWNER TO postgres; ALTER TABLE public.workspace_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_documents FROM blind; REVOKE CREATE ON SCHEMA public FROM blind;

-- H: hard delete of a parent, as the app does it (member session).
CREATE FUNCTION bb_test.del(tbl text, id text) RETURNS text LANGUAGE sql AS $$ SELECT bb_test.mem('a0000000-0000-4000-8000-000000000003', format('DELETE FROM public.%I WHERE id = %s RETURNING ''gone''', tbl, id)) $$;
SELECT bb_test.eq('H1 a booking with documents is kept', bb_test.del('bookings', bb_test.bkg('0001')), '23503');
SELECT bb_test.eq('H2 a booking and an artist without documents go as before', bb_test.del('bookings', bb_test.bkg('0002')) || '/' || bb_test.del('artists', bb_test.art('a472')), 'gone/gone');
SELECT bb_test.add_link('h1', :member, NULL, '0003');
SELECT bb_test.eq('H3 the artist is kept when one of its bookings has documents, and so is the booking', bb_test.del('artists', bb_test.art('a473')) || '/' || bb_test.val($$SELECT count(*) FROM public.bookings WHERE artist_id = 'a0000000-0000-4000-8000-00000000a473'$$), '23503/1');
SELECT bb_test.act('delete', :member, 'h1');
SELECT bb_test.eq('H4 a deleted document still counts for its 30 days', bb_test.del('bookings', bb_test.bkg('0003')), '23503');
SELECT bb_test.shift('h1', interval '-720 hours');
SELECT bb_test.eq('H5 past the deadline it still counts until it is cleared', bb_test.del('bookings', bb_test.bkg('0003')), '23503');
SELECT bb_test.svc('SELECT public.backbeat_document_purge_links()');
SELECT bb_test.eq('H6 once cleared the artist and its booking can go; the empty entry stays', bb_test.del('artists', bb_test.art('a473')) || '/' || bb_test.state('h1') || '/' || bb_test.val($$SELECT count(*) FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0003'$$), 'gone/purged/0');
SELECT bb_test.eq('H7 the older links of the artist are untouched', (SELECT documents::text FROM public.artists WHERE id = 'a0000000-0000-4000-8000-00000000a471'), '[{"url": "https://example.test/r", "name": "Old rider"}]');

-- R: two sessions. a runs first and stays open; b is sent; a commits after `hold`. Returns a, b and whether b waited.
CREATE EXTENSION dblink SCHEMA bb_test;
SELECT bb_test.dblink_connect(c, format('host=%s dbname=postgres user=postgres', :'socket_dir')) FROM unnest(ARRAY['a', 'b']) AS t(c);
CREATE FUNCTION bb_test.race(first text, second text, hold interval DEFAULT '0') RETURNS text LANGUAGE plpgsql AS $$
DECLARE a_pid integer; b_pid integer; one text; two text; waited boolean := false; until timestamptz;
BEGIN
  SELECT p INTO a_pid FROM bb_test.dblink('a', 'SELECT pg_backend_pid()') AS t(p integer);
  SELECT p INTO b_pid FROM bb_test.dblink('b', 'SELECT pg_backend_pid()') AS t(p integer);
  PERFORM bb_test.dblink_exec('a', 'BEGIN');
  SELECT r INTO one FROM bb_test.dblink('a', first) AS t(r text);
  PERFORM bb_test.dblink_send_query('b', second);
  until := clock_timestamp() + interval '3 seconds';
  WHILE bb_test.dblink_is_busy('b') = 1 AND NOT waited AND clock_timestamp() < until LOOP
    waited := a_pid = ANY (pg_blocking_pids(b_pid));
    PERFORM pg_sleep(0.01);
  END LOOP;
  PERFORM pg_sleep(extract(epoch FROM hold));
  PERFORM bb_test.dblink_exec('a', 'COMMIT');
  SELECT r INTO two FROM bb_test.dblink_get_result('b') AS t(r text);
  PERFORM * FROM bb_test.dblink_get_result('b') AS t(r text);
  RETURN one || '/' || two || CASE WHEN waited THEN '/waited' ELSE '/free' END;
END $$;
CREATE FUNCTION bb_test.as_member(actor text, query text) RETURNS text LANGUAGE sql AS $$ SELECT format('SELECT bb_test.mem(%L, %L)', 'a0000000-0000-4000-8000-00000000000' || actor, query) $$;
CREATE FUNCTION bb_test.expire_in(name text, left_over interval) RETURNS void LANGUAGE sql AS $$
  UPDATE public.workspace_documents SET deleted_at = clock_timestamp() + left_over - interval '720 hours', purge_after = clock_timestamp() + left_over WHERE id = bb_test.doc(name) $$;
\set claim_count '''SELECT bb_test.svc(''''SELECT count(*) FROM public.backbeat_document_purge_claim()'''')'''
SELECT bb_test.eq('R1 two deletes: one wins, the other changes nothing', bb_test.race(bb_test.as_member('3', bb_test.act_sql('delete', 'k_press_kit')), bb_test.as_member('2', bb_test.act_sql('delete', 'k_press_kit'))) || '/' ||
  bb_test.val($$SELECT right(deleted_by::text, 1) FROM public.workspace_documents WHERE id = bb_test.doc('k_press_kit')$$), 'deleted/already_deleted/waited/3');
SELECT bb_test.expire_in('k_press_kit', '700 milliseconds');
SELECT bb_test.eq('R2 a restore under way when the deadline passes wins; the purge takes nothing', bb_test.race(bb_test.as_member('3', bb_test.act_sql('restore', 'k_press_kit')), 'SELECT pg_sleep(0.9)::text || ' || substr(:claim_count, 8), '1 second'), 'restored/0/free');
SELECT bb_test.eq('R3 and nothing after it', bb_test.svc('SELECT count(*) FROM public.backbeat_document_purge_claim()') || '/' || bb_test.state('k_press_kit'), '0/stored');
SELECT bb_test.act('delete', :member, 'k_press_kit');
SELECT bb_test.expire_in('k_press_kit', '-1 second');
SELECT bb_test.eq('R4 claimed first: the restore waits and is refused', bb_test.race(:claim_count, bb_test.as_member('1', bb_test.act_sql('restore', 'k_press_kit'))), '1/BB083/waited');
SELECT bb_test.act('delete', :member, 'k_technical_rider');
SELECT bb_test.expire_in('k_technical_rider', '500 milliseconds');
SELECT bb_test.eq('R5 a restore that waits past the deadline is refused', bb_test.race(format('SELECT state FROM public.workspace_documents WHERE id = %L FOR UPDATE', bb_test.doc('k_technical_rider')), bb_test.as_member('1', bb_test.act_sql('restore', 'k_technical_rider')), '1 second'), 'deleted/BB083/waited');
SELECT bb_test.eq('R6 two purges at once: each file goes to one', bb_test.race(:claim_count, :claim_count), '1/0/free');
SELECT bb_test.eq('R7 a link being added: the booking delete waits and is refused', bb_test.race(bb_test.as_member('3', bb_test.link_sql(NULL, '0004', 'press_kit', 'https://drive.google.com/x')), bb_test.as_member('3', $$DELETE FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0004' RETURNING 'gone'$$)) ~ '^[0-9a-f-]{36}/23503/waited$' || '', 'true');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES ('a0000000-0000-4000-8000-0000000b0005', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-05', '21:00');
SELECT bb_test.eq('R8 a booking being deleted: the link waits and finds no booking', bb_test.race(bb_test.as_member('3', $$DELETE FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0005' RETURNING 'gone'$$), bb_test.as_member('3', bb_test.link_sql(NULL, '0005', 'press_kit', 'https://drive.google.com/x'))), 'gone/BB081/waited');
SELECT bb_test.reserve('late', :member, 'a471', NULL);
UPDATE public.workspace_documents SET purge_after = clock_timestamp() + interval '500 milliseconds' WHERE id = bb_test.doc('late');
SELECT bb_test.eq('R9 an upload finished in time is not purged', bb_test.race(format('SELECT bb_test.fin(''late'', %L)', :member), 'SELECT pg_sleep(0.7)::text || ' || substr(:claim_count, 8), '900 milliseconds') || '/' || bb_test.state('late'), '/0/free/stored');
SELECT bb_test.eq('R10 deactivated while waiting: the delete is refused', bb_test.race(format('WITH off AS (UPDATE public.workspace_members SET status = ''inactive'' WHERE user_id = %L RETURNING status) SELECT d.state FROM off, public.workspace_documents AS d WHERE d.id = %L FOR UPDATE OF d', :member, bb_test.doc('late')),
  bb_test.as_member('3', bb_test.act_sql('delete', 'late'))) || '/' || bb_test.state('late'), 'stored/BB080/waited/stored');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = :member;
-- The same while add_link and reserve wait for the row of their booking or artist.
CREATE FUNCTION bb_test.lock_and_deactivate(parent text, parent_id text) RETURNS text LANGUAGE sql AS $$
  SELECT format('WITH off AS (UPDATE public.workspace_members SET status = ''inactive'' WHERE user_id = ''a0000000-0000-4000-8000-000000000003'' RETURNING status) SELECT off.status FROM off, public.%I AS p WHERE p.id = %s FOR UPDATE OF p', parent, parent_id) $$;
SELECT count(*) AS documents FROM public.workspace_documents \gset
SELECT bb_test.eq('R11 deactivated while waiting for the booking: no link is added', bb_test.race(bb_test.lock_and_deactivate('bookings', bb_test.bkg('0004')),
  bb_test.as_member('3', bb_test.link_sql(NULL, '0004', 'press_kit', 'https://drive.google.com/x'))) || '/' || bb_test.val('SELECT count(*) FROM public.workspace_documents'), 'inactive/BB080/waited/' || :'documents');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = :member;
SELECT bb_test.eq('R12 deactivated while waiting for the artist: no upload is reserved', bb_test.race(bb_test.lock_and_deactivate('artists', bb_test.art('a471')),
  format('SELECT bb_test.svc(%L)', format('SELECT count(*) FROM public.backbeat_document_reserve(%L, %L, %s, NULL, ''photo'', NULL, ''a.jpg'')', :member, :wa, bb_test.art('a471')))) || '/' || bb_test.val('SELECT count(*) FROM public.workspace_documents'), 'inactive/BB080/waited/' || :'documents');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = :member;
SELECT bb_test.dblink_disconnect(c) FROM unnest(ARRAY['a', 'b']) AS t(c);

-- S: bucket provisioning against the stand-in catalog.
\set out `eval "$RUN"; run workspace_documents_storage_target '' ../../ops/supabase/workspace-documents/storage-provision.sql`
SELECT bb_test.eq('S1 refused without an explicit target', :'out', 'WORKSPACE_DOCUMENTS_STORAGE_TARGET_NOT_EXPLICIT');
\set out `eval "$RUN"; run workspace_documents_storage_target development ../../ops/supabase/workspace-documents/storage-provision.sql; run workspace_documents_storage_target development ../../ops/supabase/workspace-documents/storage-provision.sql`
SELECT bb_test.eq('S2 applied twice without change', replace(:'out', E'\n', ' '), 'OK OK');
SELECT bb_test.eq('S3 one private bucket, 25 MB, five types', (SELECT concat_ws('|', count(*), bool_and(NOT public), max(file_size_limit), max(array_length(allowed_mime_types, 1))) FROM storage.buckets WHERE id = 'workspace-documents'), '1|t|26214400|5');
GRANT USAGE ON SCHEMA storage TO anon, authenticated; GRANT ALL ON storage.objects TO anon, authenticated;
CREATE POLICY someone_elses_open_policy ON storage.objects FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
INSERT INTO storage.objects VALUES ('another-bucket', 'x');
SELECT bb_test.eq('S4 no browser session reaches the bucket, even beside an open policy; other buckets are unaffected',
  bb_test.mem(:master, 'SELECT count(*) FROM storage.objects') || '/' || bb_test.q('anon', NULL, 'SELECT count(*) FROM storage.objects') || '/' ||
  bb_test.mem(:master, $$INSERT INTO storage.objects VALUES ('workspace-documents', 'x') RETURNING 'ok'$$) || '/' ||
  bb_test.mem(:master, $$DELETE FROM storage.objects WHERE bucket_id = 'workspace-documents' RETURNING 'ok'$$), '1/1/42501/NULL');

-- W: removing a whole workspace.
SELECT bb_test.eq('W1 workspace removal is accepted and takes the rows, not the files', bb_test.q('postgres', NULL, $$DELETE FROM public.workspaces WHERE id = 'a0000000-0000-4000-8000-0000000000aa' RETURNING 'ok'$$) || '/' ||
  bb_test.val('SELECT count(*) FROM public.workspace_documents') || '/' || bb_test.val($$SELECT count(*) FROM storage.objects WHERE bucket_id = 'workspace-documents'$$), 'ok/0/1');

-- B: rollback.
SELECT bb_test.eq('B0 a document exists', left(bb_test.mem(:other, $$SELECT public.backbeat_document_add_link('b0000000-0000-4000-8000-0000000000bb', NULL, 'b0000000-0000-4000-8000-0000000b00b1', 'press_kit', 'https://dropbox.com/s/x', 'Kit')$$), 0), '');
\set out `eval "$RUN"; run workspace_documents_target '' ../../ops/supabase/workspace-documents/rollback.sql; run workspace_documents_target development ../../ops/supabase/workspace-documents/rollback.sql`
SELECT bb_test.eq('B1 explicit target needed, then applied', replace(:'out', E'\n', ' '), 'WORKSPACE_DOCUMENTS_019_TARGET_NOT_EXPLICIT OK');
SELECT bb_test.eq('B2 members and server are out; the row and its protection stay',
  bb_test.mem(:other, 'SELECT count(*) FROM public.workspace_documents') || '/' || bb_test.mem(:other, $$SELECT public.backbeat_document_add_link('b0000000-0000-4000-8000-0000000000bb', NULL, 'b0000000-0000-4000-8000-0000000b00b1', 'press_kit', 'https://dropbox.com/s/x', 'Kit')$$) || '/' ||
  bb_test.svc('SELECT public.backbeat_document_purge_links()') || '/' || (SELECT count(*)::text FROM public.workspace_documents) || '/' ||
  bb_test.mem(:other, $$DELETE FROM public.bookings WHERE id = 'b0000000-0000-4000-8000-0000000b00b1' RETURNING 'gone'$$), '42501/42501/42501/1/23503');
SELECT bb_test.eq('B3 no function of 019 is callable by an API role', (SELECT count(*)::text FROM pg_proc AS p, unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r WHERE p.proname LIKE 'backbeat\_document\_%' AND has_function_privilege(r, p.oid, 'EXECUTE')), '0');
\echo WORKSPACE_DOCUMENTS_SQL_PASS
