-- SQL contract test for migration 017 (workspace invitations and member activation, F4 slice 1):
-- guard, preflight/postflight, both pg_cron branches, Master-only actions, hash-only token,
-- email binding and the uniform refusal, 5c/5e/OA6, workspace selection, deactivation and
-- reactivation, role change, team list visibility, no direct writes, append-only audit,
-- one reactivation refusal, 30-day purge, one active membership per person (index, bootstrap, three two-session races),
-- isolation between two workspaces, referente on deactivation/reactivation (011 unchanged) and
-- the rollback with a re-apply. Labels start with the rule they prove (see the rule map in
-- docs/team-invitations.md). QS14-1..3 are the three staging cases.
-- Run through tests/sql/run-local.sh workspace-invitations on a throwaway local cluster; never hosted.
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
\ir ../../ops/supabase/booking-finance/007-forward-payment-history.sql
SET backbeat.booking_payment_history_target = 'development';
\ir ../../migrations/010_booking_payment_history.sql
SET backbeat.booking_event_target = 'development';
\ir ../../migrations/008_booking_event.sql
SET backbeat.booking_travel_target = 'development';
\ir ../../migrations/009_booking_travel_stays.sql
SET backbeat.referente_target = 'development';
\ir ../../migrations/011_referente.sql

\set wa '''a0000000-0000-4000-8000-0000000000aa'''
\set wb '''b0000000-0000-4000-8000-0000000000bb'''
\set ma '''a0000000-0000-4000-8000-000000000001'''
\set ad '''a0000000-0000-4000-8000-000000000002'''
\set m1 '''a0000000-0000-4000-8000-000000000003'''
\set gone '''a0000000-0000-4000-8000-000000000004'''
\set mb '''b0000000-0000-4000-8000-000000000001'''
\set b2 '''b0000000-0000-4000-8000-000000000002'''
\set nv '''c0000000-0000-4000-8000-000000000001'''
\set nj '''c0000000-0000-4000-8000-000000000002'''
\set uc '''c0000000-0000-4000-8000-000000000003'''
\set stranger '''c0000000-0000-4000-8000-000000000004'''
\set q7 '''c0000000-0000-4000-8000-000000000005'''
\set r1 '''c0000000-0000-4000-8000-000000000006'''
\set s1 '''c0000000-0000-4000-8000-000000000007'''
\set t1 '''c0000000-0000-4000-8000-000000000008'''
\set oldmaster '''c0000000-0000-4000-8000-000000000009'''
\set pend '''c0000000-0000-4000-8000-00000000000a'''
\set art '''a0000000-0000-4000-8000-00000000a471'''
\set bk '''a0000000-0000-4000-8000-00000000b001'''

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  (:ma, 'master@example.test', now()), (:ad, 'admin@example.test', now()),
  (:m1, 'member1@example.test', now()), (:gone, 'gone@example.test', now()),
  (:mb, 'masterb@example.test', now()), (:b2, 'memberb@example.test', now()),
  (:nv, 'New.Invitee@Example.test', now()), (:nj, 'joiner@example.test', now()),
  (:uc, 'unconfirmed@example.test', NULL), (:stranger, 'stranger@example.test', now()),
  (:q7, 'q7@example.test', now()), (:r1, 'race@example.test', now()),
  (:s1, 'twice@example.test', now()), (:t1, 'third@example.test', now()),
  (:oldmaster, 'oldmaster@example.test', now()), (:pend, 'pending@example.test', now());
UPDATE public.profiles SET full_name = CASE id
  WHEN :ma THEN 'Mara Master' WHEN :ad THEN 'Ada Admin' WHEN :m1 THEN 'Mo Member'
  WHEN :gone THEN 'Gina Gone' WHEN :mb THEN 'Bea Master' WHEN :nv THEN 'Nia New' END;
INSERT INTO public.workspaces (id, name, created_by) VALUES
  (:wa, 'Workspace A', :ma), (:wb, 'Workspace B', :mb);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  (:wa, :ma, 'master', 'active'), (:wa, :ad, 'admin', 'active'), (:wa, :m1, 'member', 'active'),
  (:wa, :gone, 'admin', 'inactive'), (:wa, :oldmaster, 'master', 'inactive'), (:wa, :pend, 'member', 'pending'),
  (:wb, :mb, 'master', 'active'), (:wb, :b2, 'member', 'active'),
  (:wb, :q7, 'member', 'inactive'), (:wb, :s1, 'member', 'inactive'), (:wb, :t1, 'member', 'inactive'),
  (:wa, :s1, 'member', 'inactive');
UPDATE public.onboarding_status SET completed = true, workspace_id = :wa WHERE user_id IN (:ma, :ad, :m1, :gone);
UPDATE public.onboarding_status SET completed = true, workspace_id = :wb WHERE user_id IN (:mb, :b2, :q7);
INSERT INTO public.artists (id, workspace_id, name, referente_user_id) VALUES (:art, :wa, 'Artist 1', :m1);
INSERT INTO public.artists (id, workspace_id, name) VALUES ('b0000000-0000-4000-8000-00000000b471', :wb, 'Artist B');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES (:bk, :wa, :art, '2030-05-01', '21:00');

CREATE FUNCTION bb_test.tok(label text) RETURNS text LANGUAGE sql IMMUTABLE
AS $$ SELECT rpad(label, 43, '0') $$;
CREATE FUNCTION bb_test.h(token text) RETURNS text LANGUAGE sql IMMUTABLE
AS $$ SELECT encode(sha256(convert_to(token, 'UTF8')), 'hex') $$;
CREATE FUNCTION bb_test.invite(actor uuid, ws uuid, email text, label text) RETURNS text LANGUAGE sql
AS $$ SELECT bb_test.run_as(actor, format('SELECT public.backbeat_invite_create(%L, %L, %L)', ws, email, bb_test.h(bb_test.tok(label)))) $$;
CREATE FUNCTION bb_test.accept(actor uuid, label text) RETURNS text LANGUAGE sql
AS $$ SELECT bb_test.run_as(actor, format('SELECT public.backbeat_invite_accept(%L)', bb_test.tok(label))) $$;
CREATE FUNCTION bb_test.set_status(actor uuid, ws uuid, usr uuid, new_status text) RETURNS text LANGUAGE sql
AS $$ SELECT bb_test.run_as(actor, format('SELECT public.backbeat_member_set_status(%L, %L, %L)', ws, usr, new_status)) $$;
CREATE FUNCTION bb_test.set_role(actor uuid, ws uuid, usr uuid, new_role text) RETURNS text LANGUAGE sql
AS $$ SELECT bb_test.run_as(actor, format('SELECT public.backbeat_member_set_role(%L, %L, %L)', ws, usr, new_role)) $$;
CREATE FUNCTION bb_test.member(ws uuid, usr uuid) RETURNS text LANGUAGE sql
AS $$ SELECT coalesce((SELECT role || '/' || status FROM public.workspace_members WHERE workspace_id = ws AND user_id = usr), 'none') $$;
CREATE FUNCTION bb_test.selection(usr uuid) RETURNS text LANGUAGE sql
AS $$ SELECT coalesce((SELECT completed::text || ':' || coalesce(workspace_id::text, 'null') FROM public.onboarding_status WHERE user_id = usr), 'no row') $$;
-- The single column of a read as one signed-in user, as text ('|' between rows).
CREATE FUNCTION bb_test.read_as(actor uuid, query text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE result text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(actor::text, ''), true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE 'SELECT coalesce(string_agg(r.v::text, ''|''), ''none'') FROM (' || query || ') AS r(v)' INTO result;
    EXECUTE 'RESET ROLE';
    RETURN result;
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    RETURN SQLSTATE;
  END;
END
$$;
-- Operator session (no signed-in user): SQLSTATE or OK, like bb_test.run_as.
CREATE FUNCTION bb_test.run_operator(statement text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE affected bigint;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claim.role', '', true);
    EXECUTE statement;
    GET DIAGNOSTICS affected = ROW_COUNT;
    RETURN 'OK:' || affected;
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
  END;
END
$$;
-- One value read with a fresh snapshot: sees writes made earlier in the same test statement.
CREATE FUNCTION bb_test.q(query text) RETURNS text LANGUAGE plpgsql VOLATILE AS $$
DECLARE result text;
BEGIN
  EXECUTE query INTO result;
  RETURN coalesce(result, 'null');
END $$;
CREATE FUNCTION bb_test.audit_count() RETURNS bigint LANGUAGE sql
AS $$ SELECT CASE WHEN to_regclass('public.workspace_member_audit') IS NULL THEN 0
  ELSE (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM public.workspace_member_audit', false, true, '')))[1]::text::bigint END $$;

-- AC10 baseline: existing policies and the two existing access functions, before 017.
CREATE TABLE bb_test.before_access AS
  SELECT (SELECT md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ';' ORDER BY tablename, policyname))
          FROM pg_policies WHERE schemaname = 'public') AS policies,
         md5(pg_get_functiondef('public.backbeat_is_active_member(uuid)'::regprocedure)
           || pg_get_functiondef('public.backbeat_bootstrap_workspace(text)'::regprocedure)) AS functions,
         (SELECT md5(string_agg(table_name || grantee || privilege_type, ';' ORDER BY table_name, grantee, privilege_type))
          FROM information_schema.role_table_grants WHERE table_schema = 'public'
            AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')) AS grants,
         (SELECT md5(string_agg(pg_get_triggerdef(oid), ';' ORDER BY tgname)) FROM pg_trigger
          WHERE NOT tgisinternal AND tgrelid = 'public.workspace_members'::regclass) AS member_triggers;

-- Guard: no target, the production ref, and the staging target on a development marker are refused.
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/017_workspace_invitations.sql
SET backbeat.workspace_invitations_target = 'hosted:jttrznlbbjyufzyqmzzs';
\ir ../../migrations/017_workspace_invitations.sql
SET backbeat.workspace_invitations_target = 'hosted:hupkygptbvnzrihrlcxv';
\ir ../../migrations/017_workspace_invitations.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: no target, production ref and staging-on-development add nothing',
  (to_regclass('public.workspace_invitations') IS NULL AND to_regclass('public.workspace_members_one_active_per_user') IS NULL)::text, 'true');

-- Guard: an existing person with two active memberships is refused; nothing is rewritten.
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES (:wa, :b2, 'member', 'active');
SET backbeat.workspace_invitations_target = 'development';
\ir ../../ops/supabase/workspace-invitations/preflight.sql
\set preflight `sed -e 's/;[[:space:]]*$//' ../../ops/supabase/workspace-invitations/preflight.sql`
SELECT bb_test.eq('preflight: two active memberships reported and not ready',
  (SELECT string_agg(detail, ' | ' ORDER BY item) FROM (:preflight) AS p
   WHERE item IN ('users with more than one active membership', 'ready for 017')),
  'NOT_READY: a user has more than one active membership | 1');
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/017_workspace_invitations.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: two active memberships refused, both rows untouched',
  (to_regclass('public.workspace_invitations') IS NULL)::text || ':' || bb_test.member(:wa, :b2) || ':' || bb_test.member(:wb, :b2),
  'true:member/active:member/active');
DELETE FROM public.workspace_members WHERE workspace_id = :wa AND user_id = :b2;

-- Preflight: read-only; without pg_cron ready for development only; counts only.
SELECT bb_test.eq('preflight: nothing applied, development only without pg_cron',
  (SELECT string_agg(detail, ' | ' ORDER BY item) FROM (:preflight) AS p
   WHERE item IN ('017 objects present', 'ready for 017', 'runtime_environment marker class', 'pg_cron',
     '011 referente membership-end trigger')),
  'present | 0/15 | absent | READY_FOR_017 on development only: pg_cron is absent (a hosted target is refused) | development');
SELECT bb_test.eq('preflight: no user id, email or name in the output',
  (SELECT count(*)::text FROM (:preflight) AS p
   WHERE detail ~ '[0-9a-f]{8}-[0-9a-f]{4}-' OR detail LIKE '%@%' OR detail LIKE '%Mara%'), '0');

-- Apply 1: development without pg_cron. Applied, but the purge is not scheduled and the
-- postflight says so (row 12 fails). Then roll back and re-apply with a pg_cron stand-in.
\ir ../../migrations/017_workspace_invitations.sql
\set postflight `sed -e 's/;[[:space:]]*$//' ../../ops/supabase/workspace-invitations/postflight.sql`
SELECT bb_test.eq('OA2: without pg_cron the postflight fails only the schedule row',
  (SELECT string_agg(ord::text || ' ' || result || ' ' || detail, ' | ' ORDER BY ord) FROM (:postflight) AS p WHERE result <> 'PASS'),
  '12 FAIL pg_cron absent: NOT SCHEDULED | 99 FAIL 12/13');
\ir ../../ops/supabase/workspace-invitations/rollback.sql
SELECT bb_test.eq('rollback of an unused apply: tables kept as backups, functions and index gone',
  (to_regclass('public.workspace_invitations_rollback_backup') IS NOT NULL)::text || ':'
  || (to_regclass('public.workspace_member_audit_rollback_backup') IS NOT NULL)::text || ':'
  || (SELECT count(*)::text FROM pg_proc WHERE pronamespace = 'public'::regnamespace
      AND (proname LIKE 'backbeat_invite%' OR proname LIKE 'backbeat_member_set%' OR proname IN ('backbeat_workspace_team_list', 'backbeat_is_active_master')))
  || ':' || (to_regclass('public.workspace_members_one_active_per_user') IS NULL)::text,
  'true:true:0:true');
DROP TABLE public.workspace_invitations_rollback_backup, public.workspace_member_audit_rollback_backup;

-- Stand-in for pg_cron (only what 017 and its rollback call). NOT pg_cron: nothing runs on a schedule here.
CREATE SCHEMA cron;
CREATE TABLE cron.job (jobid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, schedule text NOT NULL,
  command text NOT NULL, jobname text UNIQUE, active boolean NOT NULL DEFAULT true);
CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE sql
AS $$ INSERT INTO cron.job (jobname, schedule, command) VALUES ($1, $2, $3)
  ON CONFLICT (jobname) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command RETURNING jobid $$;
CREATE FUNCTION cron.unschedule(job_id bigint) RETURNS boolean LANGUAGE sql
AS $$ DELETE FROM cron.job WHERE jobid = $1 RETURNING true $$;
SELECT bb_test.eq('preflight: ready with pg_cron',
  (SELECT detail FROM (:preflight) AS p WHERE item = 'ready for 017'), 'READY_FOR_017');

-- Apply 2 (the one under test).
\ir ../../migrations/017_workspace_invitations.sql
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/017_workspace_invitations.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: second run refused (ALREADY_PRESENT), one scheduled job',
  (SELECT count(*)::text || ' ' || min(schedule) || ' ' || min(command) FROM cron.job WHERE jobname = 'backbeat-invite-purge'),
  '1 17 3 * * * SELECT public.backbeat_invite_purge()');
SELECT bb_test.eq('preflight after apply: ALREADY_PRESENT, 15/15',
  (SELECT string_agg(detail, ' | ' ORDER BY item) FROM (:preflight) AS p WHERE item IN ('017 objects present', 'ready for 017')),
  '15/15 | ALREADY_PRESENT: 017 objects exist (see 017 objects present)');
\ir ../../ops/supabase/workspace-invitations/postflight.sql
SELECT bb_test.eq('postflight: every check passes',
  (SELECT result || ' ' || detail FROM (:postflight) AS p WHERE ord = 99), 'ALL PASS 13/13');
SELECT bb_test.eq('postflight: no failing row',
  (SELECT coalesce(string_agg(item, '; '), 'none') FROM (:postflight) AS p WHERE result <> 'PASS' AND ord <> 99), 'none');
-- POSTFLIGHT-NULL: a check that cannot be evaluated is a FAIL, never skipped. A function without
-- any SET has proconfig NULL, so "proconfig @> ..." is NULL (bool_and alone would ignore it).
ALTER FUNCTION public.backbeat_invite_purge() RESET ALL;
SELECT bb_test.eq('POSTFLIGHT-NULL: a function without search_path fails check 7 and the summary',
  (SELECT string_agg(ord::text || ' ' || result || ' ' || detail, ' | ' ORDER BY ord) FROM (:postflight) AS p WHERE result <> 'PASS'),
  '7 FAIL 12/12 | 99 FAIL 12/13');
ALTER FUNCTION public.backbeat_invite_purge() SET search_path = '';
SELECT bb_test.eq('POSTFLIGHT-NULL: with the search_path restored every check passes again',
  (SELECT result || ' ' || detail FROM (:postflight) AS p WHERE ord = 99), 'ALL PASS 13/13');
SELECT bb_test.eq('AC10: existing policies, grants, membership triggers, is_active_member and bootstrap are byte-identical',
  (SELECT (b.policies = (SELECT md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ';' ORDER BY tablename, policyname))
            FROM pg_policies WHERE schemaname = 'public'))::text
       || ':' || (b.functions = md5(pg_get_functiondef('public.backbeat_is_active_member(uuid)'::regprocedure)
            || pg_get_functiondef('public.backbeat_bootstrap_workspace(text)'::regprocedure)))::text
       || ':' || (b.grants = (SELECT md5(string_agg(table_name || grantee || privilege_type, ';' ORDER BY table_name, grantee, privilege_type))
            FROM information_schema.role_table_grants WHERE table_schema = 'public'
            AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')))::text
       || ':' || (b.member_triggers = (SELECT md5(string_agg(pg_get_triggerdef(oid), ';' ORDER BY tgname)) FROM pg_trigger
            WHERE NOT tgisinternal AND tgrelid = 'public.workspace_members'::regclass))::text
   FROM bb_test.before_access AS b), 'true:true:true:true');

-- NO-DIRECT-WRITE: memberships and invitations are written only through the functions.
SELECT bb_test.eq('NO-DIRECT-WRITE: client insert/update/delete on workspace_members refused',
  bb_test.run_as(:ma, format('INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES (%L, %L, ''member'', ''active'')', :wa::text, :nv::text))
  || ':' || bb_test.run_as(:ma, format('UPDATE public.workspace_members SET role = ''admin'' WHERE user_id = %L', :m1::text))
  || ':' || bb_test.run_as(:ma, format('DELETE FROM public.workspace_members WHERE user_id = %L', :m1::text)),
  '42501:42501:42501');
SELECT bb_test.eq('NO-DIRECT-WRITE: no client read or write on invitations and audit',
  bb_test.run_as(:ma, 'SELECT * FROM public.workspace_invitations') || ':' || bb_test.run_as(:ma, 'SELECT * FROM public.workspace_member_audit')
  || ':' || bb_test.run_as(:ma, 'DELETE FROM public.workspace_invitations'), '42501:42501:42501');
SELECT bb_test.eq('NO-DIRECT-WRITE: internal functions are not callable by a signed-in user',
  bb_test.run_as(:ma, 'SELECT public.backbeat_invite_purge()')
  || ':' || bb_test.run_as(:ma, format('SELECT public.backbeat_invite_accept_core(NULL, %L)', bb_test.h(bb_test.tok('x'))))
  || ':' || bb_test.run_as(:ma, format('SELECT public.backbeat_is_active_master(%L)', :wa::text)), '42501:42501:42501');
SELECT bb_test.eq('NO-ANON: anon and PUBLIC hold no EXECUTE on any 017 function',
  (SELECT count(*)::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
     AND (p.proname LIKE 'backbeat_invite%' OR p.proname LIKE 'backbeat_member_%' OR p.proname IN ('backbeat_workspace_team_list', 'backbeat_is_active_master'))
     AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR p.proacl IS NULL
       OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0))), '0');

-- MASTER-ONLY (D1-A, AC1): create.
SELECT bb_test.eq('MASTER-ONLY: admin, member, inactive member, other workspace master and stranger cannot invite',
  bb_test.invite(:ad, :wa, 'x@example.test', 'no1') || ':' || bb_test.invite(:m1, :wa, 'x@example.test', 'no2')
  || ':' || bb_test.invite(:gone, :wa, 'x@example.test', 'no3') || ':' || bb_test.invite(:mb, :wa, 'x@example.test', 'no4')
  || ':' || bb_test.invite(:stranger, :wa, 'x@example.test', 'no5') || ':' || bb_test.invite(:oldmaster, :wa, 'x@example.test', 'no6'),
  'BB072:BB072:BB072:BB072:BB072:BB072');
SELECT bb_test.eq('MASTER-ONLY: nothing was written by the refused calls',
  (SELECT count(*)::text FROM public.workspace_invitations) || ':' || bb_test.audit_count()::text, '0:0');

-- HASH-ONLY (D4.1, AC2), 7 DAYS (D4.2), input checks.
SELECT bb_test.eq('HASH-ONLY: the Master creates an invite (email trimmed and lowercased)',
  bb_test.invite(:ma, :wa, '  New.Invitee@EXAMPLE.test ', 'nv1'), 'OK:1');
SELECT bb_test.eq('HASH-ONLY: only the sha256 is stored; the raw token is in no column',
  (SELECT (token_hash = bb_test.h(bb_test.tok('nv1')))::text || ':' || (to_jsonb(i)::text NOT LIKE '%' || bb_test.tok('nv1') || '%')::text
     || ':' || email_normalized FROM public.workspace_invitations AS i), 'true:true:new.invitee@example.test');
SELECT bb_test.eq('HASH-ONLY: a raw token, a short hash or an invalid email is refused as input',
  bb_test.run_as(:ma, format('SELECT public.backbeat_invite_create(%L, %L, %L)', :wa::text, 'y@example.test', bb_test.tok('raw')))
  || ':' || bb_test.run_as(:ma, format('SELECT public.backbeat_invite_create(%L, %L, %L)', :wa::text, 'y@example.test', 'abc'))
  || ':' || bb_test.invite(:ma, :wa, 'not-an-email', 'bad1') || ':' || bb_test.invite(:ma, :wa, 'a b@example.test', 'bad2'),
  '22023:22023:22023:22023');
SELECT bb_test.eq('7-DAYS: expiry is exactly 7 days after creation',
  (SELECT (expires_at - created_at)::text FROM public.workspace_invitations WHERE token_hash = bb_test.h(bb_test.tok('nv1'))), '7 days');
SELECT bb_test.eq('7-DAYS: a longer validity is refused by the table itself',
  bb_test.run_operator(format(
    'INSERT INTO public.workspace_invitations (workspace_id, email_normalized, token_hash, created_by, expires_at) VALUES (%L, ''long@example.test'', %L, %L, now() + interval ''8 days'')',
    :wa::text, bb_test.h('long'), :ma::text)), '23514');

-- BINDING + UNIFORM REFUSAL (D4.5, D4.7, AC4): every failure is the same BB070 and writes nothing.
SELECT bb_test.invite(:ma, :wa, 'unconfirmed@example.test', 'uc1');
SELECT bb_test.eq('REFUSAL: wrong email, unconfirmed email, unknown token, malformed token: one code',
  bb_test.accept(:stranger, 'nv1') || ':' || bb_test.accept(:uc, 'uc1') || ':' || bb_test.accept(:nv, 'unknown')
  || ':' || bb_test.run_as(:nv, 'SELECT public.backbeat_invite_accept(''short'')')
  || ':' || bb_test.run_as(:nv, 'SELECT public.backbeat_invite_accept(NULL)'),
  'BB070:BB070:BB070:BB070:BB070');
SELECT bb_test.eq('REFUSAL: a signed-in person cannot accept through another person''s invitation id',
  bb_test.run_as(:stranger, format('SELECT public.backbeat_invite_accept_pending(%L)',
    (SELECT id::text FROM public.workspace_invitations WHERE token_hash = bb_test.h(bb_test.tok('nv1'))))), 'BB070');
SELECT bb_test.eq('REFUSAL: no membership, no selection and no consumed invite after the refusals',
  bb_test.member(:wa, :stranger) || ':' || bb_test.member(:wa, :uc) || ':' || bb_test.selection(:stranger)
  || ':' || (SELECT count(*)::text FROM public.workspace_invitations WHERE accepted_at IS NOT NULL), 'none:none:false:null:0');

-- REVOCABLE (D4.4) and re-invite.
SELECT bb_test.eq('REVOCABLE: only the Master of that workspace revokes',
  bb_test.run_as(:ad, format('SELECT public.backbeat_invite_revoke(%L)', i.id::text))
  || ':' || bb_test.run_as(:mb, format('SELECT public.backbeat_invite_revoke(%L)', i.id::text))
  || ':' || bb_test.run_as(:ma, 'SELECT public.backbeat_invite_revoke(''00000000-0000-4000-8000-000000000000'')')
  || ':' || bb_test.run_as(:ma, format('SELECT public.backbeat_invite_revoke(%L)', i.id::text))
  || ':' || bb_test.run_as(:ma, format('SELECT public.backbeat_invite_revoke(%L)', i.id::text)),
  'BB072:BB072:BB072:OK:1:BB074')
FROM public.workspace_invitations AS i WHERE i.token_hash = bb_test.h(bb_test.tok('uc1'));
UPDATE auth.users SET email_confirmed_at = now() WHERE id = :uc;
SELECT bb_test.eq('REVOCABLE: a revoked invitation is refused with the uniform code', bb_test.accept(:uc, 'uc1'), 'BB070');
SELECT bb_test.eq('REVOCABLE: re-inviting the same email revokes the open invitation; one open row',
  bb_test.invite(:ma, :wa, 'NEW.invitee@example.test', 'nv2') || ':' || bb_test.accept(:nv, 'nv1')
  || ':' || bb_test.q('SELECT count(*) FILTER (WHERE revoked_at IS NULL) || ''/'' || count(*) FROM public.workspace_invitations WHERE email_normalized = ''new.invitee@example.test'' AND accepted_at IS NULL'),
  'OK:1:BB070:1/2');

-- EXPIRY: an expired invitation is refused; the Master sees it as expired.
SELECT bb_test.invite(:ma, :wa, 'joiner@example.test', 'old1');
UPDATE public.workspace_invitations SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
  WHERE token_hash = bb_test.h(bb_test.tok('old1'));
SELECT bb_test.eq('7-DAYS: an expired invitation is refused with the uniform code and not offered for joining',
  bb_test.accept(:nj, 'old1') || ':' || bb_test.read_as(:nj, 'SELECT workspace_name FROM public.backbeat_invite_pending_for_me()'), 'BB070:none');

-- ACCEPT (AC3, QS14-2): member role, selection set when there is none, single use, one audit row.
SELECT bb_test.eq('QS13: the invited, signed-in, confirmed email sees the workspace name; nobody else does',
  bb_test.read_as(:nv, 'SELECT workspace_name FROM public.backbeat_invite_pending_for_me()')
  || ':' || bb_test.read_as(:stranger, 'SELECT workspace_name FROM public.backbeat_invite_pending_for_me()')
  || ':' || bb_test.read_as(NULL, 'SELECT workspace_name FROM public.backbeat_invite_pending_for_me()'), 'Workspace A:none:none');
CREATE TABLE bb_test.mark AS SELECT bb_test.audit_count() AS n;
SELECT bb_test.eq('ACCEPT: matching confirmed email joins as member', bb_test.accept(:nv, 'nv2') || ':' || bb_test.member(:wa, :nv), 'OK:1:member/active');
SELECT bb_test.eq('QS14-2: acceptance sets the selection for someone with none', bb_test.selection(:nv), 'true:' || :wa::text);
SELECT bb_test.eq('AUDIT: acceptance writes exactly one audit row, without email or token',
  (SELECT (bb_test.audit_count() - n)::text FROM bb_test.mark) || ':' || (SELECT action || ':' || coalesce(from_status, 'none') || '>' || to_status || ':' || to_role
     FROM public.workspace_member_audit ORDER BY seq DESC LIMIT 1)
  || ':' || (SELECT count(*)::text FROM public.workspace_member_audit AS a WHERE to_jsonb(a)::text LIKE '%@%' OR to_jsonb(a)::text LIKE '%' || bb_test.tok('nv2') || '%'),
  '1:accepted:none>active:member:0');
SELECT bb_test.eq('SINGLE-USE: a used invitation is refused with the uniform code', bb_test.accept(:nv, 'nv2'), 'BB070');
SELECT bb_test.eq('ACCEPT: the new member reads the workspace business rows', bb_test.read_as(:nv, 'SELECT name FROM public.artists'), 'Artist 1');

-- QS13 join without the link (Alberto, 2026-12-21): same checks, by invitation id.
SELECT bb_test.invite(:ma, :wa, 'joiner@example.test', 'nj1');
SELECT bb_test.eq('QS13: Join accepts by invitation id for the bound email only',
  bb_test.run_as(:nv, format('SELECT public.backbeat_invite_accept_pending(%L)', i.id::text))
  || ':' || bb_test.run_as(:nj, format('SELECT public.backbeat_invite_accept_pending(%L)', i.id::text))
  || ':' || bb_test.member(:wa, :nj) || ':' || bb_test.selection(:nj)
  || ':' || bb_test.run_as(:nj, format('SELECT public.backbeat_invite_accept_pending(%L)', i.id::text)),
  'BB070:OK:1:member/active:true:' || :wa::text || ':BB070')
FROM public.workspace_invitations AS i WHERE i.token_hash = bb_test.h(bb_test.tok('nj1'));

-- 5c / 5f (QS14-1): active in another workspace is refused; nothing is created or consumed.
SELECT bb_test.invite(:ma, :wa, 'memberb@example.test', 'b2a');
SELECT bb_test.invite(:ma, :wa, 'masterb@example.test', 'mba');
SELECT bb_test.eq('QS14-1: an invitee active in another workspace (member or its Master) is refused',
  bb_test.accept(:b2, 'b2a') || ':' || bb_test.accept(:mb, 'mba') || ':' || bb_test.member(:wa, :b2) || ':' || bb_test.member(:wa, :mb)
  || ':' || bb_test.selection(:b2) || ':' || (SELECT count(*)::text FROM public.workspace_invitations
     WHERE token_hash IN (bb_test.h(bb_test.tok('b2a')), bb_test.h(bb_test.tok('mba'))) AND accepted_at IS NULL AND revoked_at IS NULL),
  'BB071:BB071:none:none:true:' || :wb::text || ':2');

-- 5e: already active here: invite consumed, membership, role and selection unchanged.
SELECT bb_test.invite(:ma, :wa, 'admin@example.test', 'ad1');
SELECT bb_test.eq('5e: an active member accepting is a no-op success that consumes the invite',
  bb_test.accept(:ad, 'ad1') || ':' || bb_test.member(:wa, :ad) || ':' || bb_test.selection(:ad) || ':' || bb_test.accept(:ad, 'ad1'),
  'OK:1:admin/active:true:' || :wa::text || ':BB070');

-- OA6 = B: an inactive member of this workspace is reactivated by acceptance, as member.
SELECT bb_test.invite(:ma, :wa, 'gone@example.test', 'gone1');
SELECT bb_test.eq('OA6-B: acceptance reactivates the inactive membership with role member, once',
  bb_test.member(:wa, :gone) || ':' || bb_test.accept(:gone, 'gone1') || ':' || bb_test.member(:wa, :gone) || ':' || bb_test.accept(:gone, 'gone1'),
  'admin/inactive:OK:1:member/active:BB070');
SELECT bb_test.eq('OA6-B: audited as accepted from inactive, role admin to member',
  (SELECT action || ':' || from_status || '>' || to_status || ':' || from_role || '>' || to_role FROM public.workspace_member_audit ORDER BY seq DESC LIMIT 1),
  'accepted:inactive>active:admin>member');
-- s1 is inactive in A and in B. Active in B first, then invited back to A: refused.
SELECT bb_test.set_status(:mb, :wb, :s1, 'active');
SELECT bb_test.invite(:ma, :wa, 'twice@example.test', 's1a');
SELECT bb_test.eq('OA6-B: reactivation by acceptance is refused when the person is active elsewhere',
  bb_test.accept(:s1, 's1a') || ':' || bb_test.member(:wa, :s1), 'BB071:member/inactive');
SELECT bb_test.set_status(:mb, :wb, :s1, 'inactive');
SELECT bb_test.run_as(:ma, format('SELECT public.backbeat_invite_revoke(%L)', (SELECT id::text FROM public.workspace_invitations WHERE token_hash = bb_test.h(bb_test.tok('s1a')))));
-- MASTER-NEVER: an inactive Master row is never turned into a member; pending rows fail closed.
SELECT bb_test.invite(:ma, :wa, 'oldmaster@example.test', 'om1');
SELECT bb_test.invite(:ma, :wa, 'pending@example.test', 'pe1');
SELECT bb_test.eq('MASTER-NEVER: an invite never removes the master role; a pending row fails closed',
  bb_test.accept(:oldmaster, 'om1') || ':' || bb_test.member(:wa, :oldmaster) || ':' || bb_test.accept(:pend, 'pe1') || ':' || bb_test.member(:wa, :pend),
  'BB070:master/inactive:BB070:member/pending');

-- Q7 (interpretation of QS14-2, for Alberto): a selection pointing to a workspace without an
-- active membership counts as none.
SELECT bb_test.invite(:ma, :wa, 'q7@example.test', 'q71');
SELECT bb_test.eq('Q7: a selection without an active membership is replaced by the accepted workspace',
  bb_test.selection(:q7) || ':' || bb_test.accept(:q7, 'q71') || ':' || bb_test.selection(:q7) || ':' || bb_test.member(:wb, :q7),
  'true:' || :wb::text || ':OK:1:true:' || :wa::text || ':member/inactive');

-- STATUS (D8-A, AC6, AC7): Master only, never self, never a Master row, status only.
SELECT bb_test.eq('STATUS: admin, member, other workspace master cannot deactivate; nobody changes their own status; a Master row is never a target',
  bb_test.set_status(:ad, :wa, :m1, 'inactive') || ':' || bb_test.set_status(:m1, :wa, :ad, 'inactive')
  || ':' || bb_test.set_status(:mb, :wa, :m1, 'inactive') || ':' || bb_test.set_status(:ma, :wa, :ma, 'inactive')
  || ':' || bb_test.set_status(:ad, :wa, :ad, 'inactive') || ':' || bb_test.set_status(:ma, :wa, :oldmaster, 'active')
  || ':' || bb_test.set_status(:ad, :wa, :ma, 'inactive') || ':' || bb_test.set_status(:ma, :wa, :m1, 'pending')
  || ':' || bb_test.set_status(:ma, :wa, :pend, 'active'),
  'BB072:BB072:BB072:BB072:BB072:BB073:BB072:22023:BB073');
SELECT bb_test.set_role(:ma, :wa, :m1, 'admin');
CREATE TABLE bb_test.before_m1 AS SELECT (SELECT count(*) FROM public.workspace_members) AS members,
  (SELECT count(*) FROM auth.users) AS users, (SELECT count(*) FROM public.artists) AS artists;
SELECT bb_test.eq('REFERENTE: before deactivation the member holds the artist and its open booking',
  (SELECT (referente_user_id = :m1)::text FROM public.artists WHERE id = :art) || ':' || (SELECT (referente_user_id = :m1)::text FROM public.bookings WHERE id = :bk), 'true:true');
SELECT bb_test.eq('STATUS: deactivation changes the status only (role kept, nothing deleted)',
  bb_test.set_status(:ma, :wa, :m1, 'inactive') || ':' || bb_test.member(:wa, :m1) || ':' || bb_test.selection(:m1)
  || ':' || bb_test.q('SELECT ((SELECT count(*) FROM public.workspace_members) = members AND (SELECT count(*) FROM auth.users) = users AND (SELECT count(*) FROM public.artists) = artists) FROM bb_test.before_m1'),
  'OK:1:admin/inactive:true:' || :wa::text || ':true');
SELECT bb_test.eq('STATUS: the deactivated member reads no business rows and no team list at the next request',
  bb_test.read_as(:m1, 'SELECT name FROM public.artists') || ':' || bb_test.read_as(:m1, 'SELECT id FROM public.bookings')
  || ':' || bb_test.read_as(:m1, format('SELECT kind FROM public.backbeat_workspace_team_list(%L)', :wa::text))
  || ':' || bb_test.read_as(:m1, 'SELECT user_id FROM public.workspace_members'), 'none:none:none:none');
SELECT bb_test.eq('REFERENTE: 011 unchanged: deactivation returns the artist and the open booking to "to assign"',
  (SELECT coalesce(referente_user_id::text, 'null') FROM public.artists WHERE id = :art) || ':' || (SELECT coalesce(referente_user_id::text, 'null') FROM public.bookings WHERE id = :bk)
  || ':' || (SELECT count(*)::text FROM public.referente_audit WHERE reason = 'membership_end' AND from_user_id = :m1), 'null:null:2');
-- PREVIOUSLY (r02 K1, Simone): the "Previously: <name>" label of an open booking needs no new
-- object. An active member who is not the Master reads the person from the 011 audit (newest row
-- that emptied the slot) and the name from the 017 team list: name and status only, no role, no
-- email. The deactivated member reads neither.
CREATE FUNCTION bb_test.previously(actor uuid, workspace uuid, booking uuid) RETURNS text
LANGUAGE sql AS $$
  SELECT bb_test.read_as(actor, format($q$
    SELECT a.reason || '/' || t.user_id::text || '/' || coalesce(t.display_name, '-') || '/' || coalesce(t.role, '-')
      || '/' || t.status || '/' || coalesce(t.email, '-')
    FROM (SELECT r.from_user_id, r.reason FROM public.referente_audit AS r
          WHERE r.workspace_id = %L AND r.subject_kind = 'booking' AND r.subject_id = %L AND r.to_user_id IS NULL
          ORDER BY r.seq DESC LIMIT 1) AS a
    JOIN public.backbeat_workspace_team_list(%L) AS t ON t.user_id = a.from_user_id$q$,
    workspace::text, booking::text, workspace::text));
$$;
SELECT bb_test.eq('PREVIOUSLY: an active non-Master member reads the former referente of the open booking, name only',
  bb_test.previously(:ad, :wa, :bk) || ' # ' || bb_test.previously(:m1, :wa, :bk) || ' # ' || bb_test.previously(:mb, :wa, :bk),
  'membership_end/' || :m1::text || '/Mo Member/-/inactive/- # none # none');
SELECT bb_test.eq('STATUS: a stale second deactivation is refused', bb_test.set_status(:ma, :wa, :m1, 'inactive'), 'BB074');
SELECT bb_test.eq('STATUS: only the Master reactivates (refused like every other reactivation)', bb_test.set_status(:ad, :wa, :m1, 'active'), 'BB073');
SELECT bb_test.eq('QS14-3: a successful reactivation returns the person as member',
  bb_test.set_status(:ma, :wa, :m1, 'active') || ':' || bb_test.member(:wa, :m1), 'OK:1:member/active');
SELECT bb_test.eq('REFERENTE: reactivation does not restore referente slots; the member can self-assign again',
  (SELECT coalesce(referente_user_id::text, 'null') FROM public.artists WHERE id = :art)
  || ':' || bb_test.run_as(:m1, format('UPDATE public.artists SET referente_user_id = %L WHERE id = %L', :m1::text, :art::text)), 'null:OK:1');
SELECT bb_test.eq('REFERENTE: a new booking inherits the artist referente for every role (permissions unchanged)',
  bb_test.run_as(:nv, format('INSERT INTO public.bookings (workspace_id, artist_id, date, start_time) VALUES (%L, %L, ''2030-06-01'', ''21:00'')', :wa::text, :art::text))
  || ':' || bb_test.q(format('SELECT referente_user_id = %L FROM public.bookings WHERE date = ''2030-06-01''', :m1::text)), 'OK:1:true');
-- QS14-3: t1 is inactive in B and becomes active in A; B's Master cannot reactivate it and is not told why.
SELECT bb_test.invite(:ma, :wa, 'third@example.test', 't1a');
SELECT bb_test.accept(:t1, 't1a');
SELECT bb_test.eq('QS14-3: reactivation fails when the person is active elsewhere; neutral code; row stays inactive',
  bb_test.member(:wa, :t1) || ':' || bb_test.set_status(:mb, :wb, :t1, 'active') || ':' || bb_test.member(:wb, :t1), 'member/active:BB073:member/inactive');
-- ONE-REFUSAL (Alberto's review of 017 at d6a05a1): a refused reactivation is the same SQLSTATE,
-- message, detail and hint whatever the cause, so the API tells the Master nothing more than
-- "refused". Causes: active in another workspace; actor is an admin, a member, the Master of
-- another workspace, a stranger, or signed out; own row; unknown person; a member of another
-- workspace only; an inactive Master row; a pending row; an already active member; NULL arguments.
CREATE FUNCTION bb_test.refusal(actor uuid, statement text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE message text; detail text; hint text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(actor::text, ''), true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE statement;
    EXECUTE 'RESET ROLE';
    RETURN 'OK';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS message = MESSAGE_TEXT, detail = PG_EXCEPTION_DETAIL, hint = PG_EXCEPTION_HINT;
    EXECUTE 'RESET ROLE';
    RETURN SQLSTATE || '/' || message || '/' || detail || '/' || hint;
  END;
END
$$;
CREATE FUNCTION bb_test.reactivate(actor uuid, ws uuid, usr uuid) RETURNS text LANGUAGE sql
AS $$ SELECT bb_test.refusal(actor, format('SELECT public.backbeat_member_set_status(%L, %L, ''active'')', ws, usr)) $$;
DROP TABLE bb_test.mark;
CREATE TABLE bb_test.mark AS SELECT bb_test.audit_count() AS n,
  (SELECT md5(string_agg(workspace_id::text || user_id::text || role || status, ';' ORDER BY workspace_id, user_id)) FROM public.workspace_members) AS members;
SELECT bb_test.eq('ONE-REFUSAL: every cause of a refused reactivation gives one code and one message',
  (SELECT count(*)::text || ' causes -> ' || string_agg(DISTINCT r.answer, ' <> ') FROM (VALUES
    ('active elsewhere', bb_test.reactivate(:mb, :wb, :t1)),
    ('actor is an admin', bb_test.reactivate(:ad, :wa, :s1)),
    ('actor is a member', bb_test.reactivate(:b2, :wb, :s1)),
    ('actor is the Master of another workspace', bb_test.reactivate(:mb, :wa, :s1)),
    ('actor has no membership', bb_test.reactivate(:stranger, :wa, :s1)),
    ('actor is an inactive Master', bb_test.reactivate(:oldmaster, :wa, :s1)),
    ('not signed in', bb_test.reactivate(NULL, :wa, :s1)),
    ('own row', bb_test.reactivate(:ma, :wa, :ma)),
    ('unknown person', bb_test.reactivate(:ma, :wa, :stranger)),
    ('member of another workspace only', bb_test.reactivate(:ma, :wa, :b2)),
    ('inactive Master row', bb_test.reactivate(:ma, :wa, :oldmaster)),
    ('pending row', bb_test.reactivate(:ma, :wa, :pend)),
    ('already active', bb_test.reactivate(:ma, :wa, :ad)),
    ('NULL workspace', bb_test.refusal(:ma, format('SELECT public.backbeat_member_set_status(NULL, %L, ''active'')', :s1::text))),
    ('NULL person', bb_test.refusal(:ma, format('SELECT public.backbeat_member_set_status(%L, NULL, ''active'')', :wa::text)))
  ) AS r(cause, answer)),
  '15 causes -> BB073/MEMBER_NOT_REACTIVATABLE//');
SELECT bb_test.eq('ONE-REFUSAL: the refused reactivations wrote nothing (memberships and audit unchanged)',
  (SELECT (bb_test.audit_count() = n)::text || ':' || (members = (SELECT md5(string_agg(workspace_id::text || user_id::text || role || status, ';' ORDER BY workspace_id, user_id)) FROM public.workspace_members))::text
   FROM bb_test.mark), 'true:true');
SELECT bb_test.eq('ONE-REFUSAL: deactivation keeps its own answers (not allowed, changed meanwhile)',
  bb_test.set_status(:ad, :wa, :m1, 'inactive') || ':' || bb_test.set_status(:ma, :wa, :s1, 'inactive') || ':' || bb_test.set_status(:ma, :wa, :stranger, 'inactive'),
  'BB072:BB074:BB074');

-- ROLE (D2, AC7): Master changes member <-> admin; master never assigned or removed; no self change.
SELECT bb_test.eq('ROLE: the Master changes member to admin and back',
  bb_test.set_role(:ma, :wa, :m1, 'admin') || ':' || bb_test.member(:wa, :m1) || ':' || bb_test.set_role(:ma, :wa, :m1, 'member') || ':' || bb_test.member(:wa, :m1),
  'OK:1:admin/active:OK:1:member/active');
SELECT bb_test.eq('MASTER-NEVER: master is never assigned or removed by a role change; nobody changes their own role; only the Master changes roles',
  bb_test.set_role(:ma, :wa, :m1, 'master') || ':' || bb_test.set_role(:ma, :wa, :ma, 'admin') || ':' || bb_test.set_role(:ma, :wa, :ma, 'master')
  || ':' || bb_test.set_role(:ma, :wa, :oldmaster, 'member') || ':' || bb_test.set_role(:ad, :wa, :m1, 'admin') || ':' || bb_test.set_role(:ad, :wa, :ad, 'member')
  || ':' || bb_test.set_role(:m1, :wa, :m1, 'admin') || ':' || bb_test.set_role(:mb, :wa, :m1, 'admin') || ':' || bb_test.set_role(:ad, :wa, :ma, 'member')
  || ':' || bb_test.member(:wa, :ma) || ':' || bb_test.member(:wa, :oldmaster),
  'BB072:BB072:BB072:BB072:BB072:BB072:BB072:BB072:BB072:master/active:master/inactive');
SELECT bb_test.eq('ROLE: unknown role, unchanged role, inactive target and unknown member are refused',
  bb_test.set_role(:ma, :wa, :m1, 'owner') || ':' || bb_test.set_role(:ma, :wa, :m1, 'member') || ':' || bb_test.set_role(:ma, :wa, :s1, 'admin')
  || ':' || bb_test.set_role(:ma, :wa, :stranger, 'admin'), '22023:BB074:BB074:BB074');

-- ISOLATION between two workspaces.
SELECT bb_test.eq('ISOLATION: a Master cannot act on the other workspace or reach its members through its own',
  bb_test.set_status(:ma, :wb, :b2, 'inactive') || ':' || bb_test.set_status(:ma, :wa, :b2, 'inactive') || ':' || bb_test.set_role(:ma, :wb, :b2, 'admin')
  || ':' || bb_test.invite(:ma, :wb, 'x@example.test', 'iso1') || ':' || bb_test.member(:wb, :b2), 'BB072:BB074:BB072:BB072:member/active');
SELECT bb_test.eq('ISOLATION: team list and business rows of the other workspace are not visible',
  bb_test.read_as(:ma, format('SELECT kind FROM public.backbeat_workspace_team_list(%L)', :wb::text))
  || ':' || bb_test.read_as(:nv, 'SELECT name FROM public.artists ORDER BY name') || ':' || bb_test.read_as(:mb, 'SELECT name FROM public.artists ORDER BY name'),
  'none:Artist 1:Artist B');

-- TEAM LIST (QS8, D9): names, roles, statuses to every active member; emails and invites Master only;
-- a member who is not active shows name and status only, to the Master too.
SELECT bb_test.set_status(:ma, :wa, :nj, 'inactive');
UPDATE public.workspace_invitations SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
  WHERE token_hash = bb_test.h(bb_test.tok('om1'));
SELECT bb_test.eq('TEAM-LIST: a member sees names, roles and statuses, never an email or an invitation',
  bb_test.read_as(:m1, format('SELECT kind || ''/'' || coalesce(display_name, ''-'') || ''/'' || coalesce(role, ''-'') || ''/'' || status || ''/'' || coalesce(email, ''-'') FROM public.backbeat_workspace_team_list(%L) WHERE user_id IN (%L, %L, %L, %L)',
    :wa::text, :ma::text, :ad::text, :gone::text, :nj::text))
  || ' # ' || bb_test.read_as(:m1, format('SELECT count(*) FROM public.backbeat_workspace_team_list(%L) WHERE kind = ''invite'' OR email IS NOT NULL', :wa::text)),
  'member/Ada Admin/admin/active/-|member/Gina Gone/member/active/-|member/Mara Master/master/active/-|member/-/-/inactive/- # 0');
SELECT bb_test.eq('TEAM-LIST: the Master also sees emails of active members and open invitations; inactive members stay name and status only',
  bb_test.read_as(:ma, format('SELECT coalesce(display_name, ''-'') || ''/'' || coalesce(role, ''-'') || ''/'' || status || ''/'' || coalesce(email, ''-'') FROM public.backbeat_workspace_team_list(%L) WHERE user_id IN (%L, %L, %L)',
    :wa::text, :ad::text, :nj::text, :oldmaster::text))
  || ' # ' || bb_test.read_as(:ma, format('SELECT status || ''/'' || email || ''/'' || (expires_at IS NOT NULL)::text FROM public.backbeat_workspace_team_list(%L) WHERE kind = ''invite'' ORDER BY email', :wa::text)),
  'Ada Admin/admin/active/admin@example.test|-/-/inactive/-|-/-/inactive/- # pending/masterb@example.test/true|pending/memberb@example.test/true|expired/oldmaster@example.test/true|pending/pending@example.test/true');
SELECT bb_test.eq('TEAM-LIST: the admin is not the Master: no email, no invitation',
  bb_test.read_as(:ad, format('SELECT count(*) FROM public.backbeat_workspace_team_list(%L) WHERE kind = ''invite'' OR email IS NOT NULL', :wa::text)), '0');
SELECT bb_test.eq('TEAM-LIST: the existing workspace_members read is unchanged (active members still read role and status rows)',
  bb_test.read_as(:m1, format('SELECT count(*) FROM public.workspace_members WHERE workspace_id = %L AND status = ''inactive''', :wa::text)), '3');

-- AUDIT (AC9): one row per action, append-only.
DROP TABLE bb_test.mark;
CREATE TABLE bb_test.mark AS SELECT bb_test.audit_count() AS n;
SELECT bb_test.invite(:ma, :wa, 'audit@example.test', 'au1');
SELECT bb_test.run_as(:ma, format('SELECT public.backbeat_invite_revoke(%L)', (SELECT id::text FROM public.workspace_invitations WHERE token_hash = bb_test.h(bb_test.tok('au1')))));
SELECT bb_test.set_status(:ma, :wa, :nv, 'inactive');
SELECT bb_test.set_status(:ma, :wa, :nv, 'active');
SELECT bb_test.set_role(:ma, :wa, :nv, 'admin');
SELECT bb_test.set_role(:ad, :wa, :nv, 'member');
SELECT bb_test.eq('AUDIT: invite, revoke, deactivate, reactivate, role change: one row each; a refused action none',
  (SELECT string_agg(action, ',' ORDER BY seq) FROM (SELECT action, seq FROM public.workspace_member_audit ORDER BY seq DESC LIMIT (SELECT bb_test.audit_count() - n FROM bb_test.mark)) AS a),
  'invited,invite_revoked,deactivated,reactivated,role_changed');
SELECT bb_test.eq('AUDIT: append-only for every role, operator included',
  bb_test.run_operator('UPDATE public.workspace_member_audit SET action = ''invited''') || ':' || bb_test.run_operator('DELETE FROM public.workspace_member_audit')
  || ':' || bb_test.run_operator('TRUNCATE public.workspace_member_audit'), 'BB075:BB075:BB075');

-- PURGE (D9, OA2): deleted 30 days after the EARLIER of expiry and revocation; younger and
-- accepted rows are kept. p4 expired 34 days ago and was revoked 29 days ago: revoking an
-- already expired invitation does not restart the 30 days. p6 was revoked (29 days ago) before
-- its expiry (27 days ago): kept, the earlier date is not 30 days old yet.
INSERT INTO public.workspace_invitations (workspace_id, email_normalized, token_hash, created_by, created_at, expires_at, revoked_at, revoked_by, accepted_at, accepted_by) VALUES
  (:wa, 'p1@example.test', bb_test.h('p1'), :ma, now() - interval '40 days', now() - interval '33 days', NULL, NULL, NULL, NULL),
  (:wa, 'p2@example.test', bb_test.h('p2'), :ma, now() - interval '36 days', now() - interval '29 days', NULL, NULL, NULL, NULL),
  (:wa, 'p3@example.test', bb_test.h('p3'), :ma, now() - interval '40 days', now() - interval '34 days', now() - interval '31 days', :ma, NULL, NULL),
  (:wa, 'p4@example.test', bb_test.h('p4'), :ma, now() - interval '40 days', now() - interval '34 days', now() - interval '29 days', :ma, NULL, NULL),
  (:wa, 'p5@example.test', bb_test.h('p5'), :ma, now() - interval '90 days', now() - interval '84 days', NULL, NULL, now() - interval '89 days', :nv),
  (:wa, 'p6@example.test', bb_test.h('p6'), :ma, now() - interval '34 days', now() - interval '27 days', now() - interval '29 days', :ma, NULL, NULL);
SELECT bb_test.eq('PURGE: the scheduled command deletes exactly the rows whose earlier of expiry and revocation is 30 days old',
  (SELECT command FROM cron.job WHERE jobname = 'backbeat-invite-purge') || ' -> ' || bb_test.q('SELECT public.backbeat_invite_purge()')
  || ':' || bb_test.q('SELECT string_agg(email_normalized, '','' ORDER BY email_normalized) FROM public.workspace_invitations WHERE email_normalized LIKE ''p_@example.test''')
  || ':' || bb_test.q('SELECT public.backbeat_invite_purge()'),
  'SELECT public.backbeat_invite_purge() -> 3:p2@example.test,p5@example.test,p6@example.test:0');

-- ONE-ACTIVE (f): one active membership per person on every path.
SELECT bb_test.eq('ONE-ACTIVE: a second active row is refused by the database for any writer',
  bb_test.run_operator(format('INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES (%L, %L, ''member'', ''active'')', :wb::text, :nv::text))
  || ':' || bb_test.run_operator(format('UPDATE public.workspace_members SET status = ''active'' WHERE workspace_id = %L AND user_id = %L', :wb::text, :t1::text)), '23505:23505');
SELECT bb_test.eq('ONE-ACTIVE: workspace creation by an accepted member opens the joined workspace, never a second one',
  bb_test.read_as(:nv, 'SELECT public.backbeat_bootstrap_workspace(''Second'')') || ':' || bb_test.q('SELECT count(*) FROM public.workspaces'), :wa::text || ':2');
SELECT bb_test.eq('OA1: a person with only inactive memberships still cannot create a workspace (003 unchanged)',
  bb_test.run_as(:s1, 'SELECT public.backbeat_bootstrap_workspace(''Own agency'')') || ':' || bb_test.q('SELECT count(*) FROM public.workspaces'), '42501:2');

-- Two-session races. r1 has no membership and holds valid invitations to A and to B.
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA bb_test;
SELECT bb_test.invite(:ma, :wa, 'race@example.test', 'r1a');
SELECT bb_test.invite(:mb, :wb, 'race@example.test', 'r1b');
SELECT bb_test.dblink_connect('race', format('host=%s port=%s dbname=%s user=%s',
  split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
CREATE FUNCTION bb_test.race_begin(actor uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM bb_test.dblink_exec('race', 'BEGIN');
  PERFORM bb_test.dblink_exec('race', format('SET LOCAL request.jwt.claim.sub = %L', actor::text));
  PERFORM bb_test.dblink_exec('race', 'SET LOCAL request.jwt.claim.role = ''authenticated''');
  PERFORM bb_test.dblink_exec('race', 'SET LOCAL ROLE authenticated');
END $$;
CREATE FUNCTION bb_test.race_call(statement text) RETURNS text LANGUAGE sql
AS $$ SELECT x FROM bb_test.dblink('race', statement) AS t(x text) $$;
-- Returns the SQLSTATE of a statement that must wait behind the other session (55P03 = it waited).
CREATE FUNCTION bb_test.blocked(actor uuid, statement text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('lock_timeout', '300ms', true);
  RETURN bb_test.run_as(actor, statement);
END $$;

-- Race 1: accept (A) in flight; a second accept (B) and a workspace creation by the same person wait.
SELECT bb_test.race_begin(:r1);
SELECT bb_test.race_call(format('SELECT public.backbeat_invite_accept(%L)::text', bb_test.tok('r1a')));
SELECT bb_test.eq('RACE accept/accept/create: the concurrent accept and the concurrent workspace creation wait',
  bb_test.blocked(:r1, format('SELECT public.backbeat_invite_accept(%L)', bb_test.tok('r1b')))
  || ':' || bb_test.blocked(:r1, 'SELECT public.backbeat_bootstrap_workspace(''Race agency'')'), '55P03:55P03');
SELECT bb_test.dblink_exec('race', 'COMMIT');
SELECT bb_test.eq('RACE accept/accept/create: after the first commits, the second accept is refused and creation opens the joined workspace',
  bb_test.accept(:r1, 'r1b') || ':' || bb_test.read_as(:r1, 'SELECT public.backbeat_bootstrap_workspace(''Race agency'')')
  || ':' || bb_test.q(format('SELECT count(*) FROM public.workspace_members WHERE user_id = %L AND status = ''active''', :r1::text))
  || ':' || bb_test.q('SELECT count(*) FROM public.workspaces'), 'BB071:' || :wa::text || ':1:2');

-- Race 2: two Masters reactivate the same person (s1, inactive in A and in B) at the same time.
SELECT bb_test.race_begin(:ma);
SELECT bb_test.race_call(format('SELECT public.backbeat_member_set_status(%L, %L, ''active'')::text', :wa::text, :s1::text));
SELECT bb_test.eq('RACE reactivate/reactivate: the second reactivation waits',
  bb_test.blocked(:mb, format('SELECT public.backbeat_member_set_status(%L, %L, ''active'')', :wb::text, :s1::text)), '55P03');
SELECT bb_test.dblink_exec('race', 'COMMIT');
SELECT bb_test.eq('RACE reactivate/reactivate: exactly one wins; the loser gets the neutral refusal',
  bb_test.set_status(:mb, :wb, :s1, 'active') || ':' || bb_test.member(:wa, :s1) || ':' || bb_test.member(:wb, :s1)
  || ':' || bb_test.q(format('SELECT count(*) FROM public.workspace_members WHERE user_id = %L AND status = ''active''', :s1::text)), 'BB073:member/active:member/inactive:1');

-- Race 3: an acceptance (B) in flight while A's Master reactivates the same person (q7 inactive in B,
-- active in A is first deactivated so both paths are open).
SELECT bb_test.set_status(:ma, :wa, :q7, 'inactive');
SELECT bb_test.invite(:mb, :wb, 'q7@example.test', 'q7b');
SELECT bb_test.race_begin(:q7);
SELECT bb_test.race_call(format('SELECT public.backbeat_invite_accept(%L)::text', bb_test.tok('q7b')));
SELECT bb_test.eq('RACE accept/reactivate: the reactivation waits for the acceptance',
  bb_test.blocked(:ma, format('SELECT public.backbeat_member_set_status(%L, %L, ''active'')', :wa::text, :q7::text)), '55P03');
SELECT bb_test.dblink_exec('race', 'COMMIT');
SELECT bb_test.eq('RACE accept/reactivate: one active membership; reactivation refused; selection follows the acceptance',
  bb_test.set_status(:ma, :wa, :q7, 'active') || ':' || bb_test.member(:wb, :q7) || ':' || bb_test.member(:wa, :q7)
  || ':' || bb_test.selection(:q7), 'BB073:member/active:member/inactive:true:' || :wb::text);
SELECT bb_test.dblink_disconnect('race');
SELECT bb_test.eq('ONE-ACTIVE: after every path and race, nobody holds two active memberships',
  (SELECT count(*)::text FROM (SELECT user_id FROM public.workspace_members WHERE status = 'active' GROUP BY user_id HAVING count(*) > 1) AS u), '0');
SELECT bb_test.eq('postflight after the whole suite: still ALL PASS',
  (SELECT result || ' ' || detail FROM (:postflight) AS p WHERE ord = 99), 'ALL PASS 13/13');

-- ROLLBACK (D10): accepted memberships stay active; data kept; entry points and schedule gone.
CREATE TABLE bb_test.before_rollback AS SELECT
  (SELECT md5(string_agg(workspace_id::text || user_id::text || role || status, ';' ORDER BY workspace_id, user_id)) FROM public.workspace_members) AS members,
  (SELECT md5(string_agg(user_id::text || completed::text || coalesce(workspace_id::text, ''), ';' ORDER BY user_id)) FROM public.onboarding_status) AS selections,
  (SELECT count(*) FROM public.workspace_invitations) AS invitations, bb_test.audit_count() AS audit;
\ir ../../ops/supabase/workspace-invitations/rollback.sql
SELECT bb_test.eq('ROLLBACK: memberships (accepted ones active) and selections are untouched',
  (SELECT (b.members = (SELECT md5(string_agg(workspace_id::text || user_id::text || role || status, ';' ORDER BY workspace_id, user_id)) FROM public.workspace_members))::text
     || ':' || (b.selections = (SELECT md5(string_agg(user_id::text || completed::text || coalesce(workspace_id::text, ''), ';' ORDER BY user_id)) FROM public.onboarding_status))::text
   FROM bb_test.before_rollback AS b) || ':' || bb_test.member(:wa, :nv) || ':' || bb_test.read_as(:nv, 'SELECT count(*) FROM public.artists'),
  'true:true:admin/active:1');
SELECT bb_test.eq('ROLLBACK: every invitation and audit row is kept in the backups, readable by no app role, audit still append-only',
  (SELECT ((SELECT count(*) FROM public.workspace_invitations_rollback_backup) = invitations
      AND (SELECT count(*) FROM public.workspace_member_audit_rollback_backup) = audit)::text FROM bb_test.before_rollback)
  || ':' || bb_test.run_as(:ma, 'SELECT * FROM public.workspace_invitations_rollback_backup')
  || ':' || bb_test.run_operator('DELETE FROM public.workspace_member_audit_rollback_backup'), 'true:42501:BB075');
SELECT bb_test.eq('ROLLBACK: functions, index and scheduled job are gone; the app call fails closed',
  (SELECT count(*)::text FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND (proname LIKE 'backbeat_invite%' OR proname LIKE 'backbeat_member_set%' OR proname IN ('backbeat_workspace_team_list', 'backbeat_is_active_master')))
  || ':' || (to_regclass('public.workspace_members_one_active_per_user') IS NULL)::text || ':' || (SELECT count(*)::text FROM cron.job)
  || ':' || bb_test.run_as(:ma, format('SELECT * FROM public.backbeat_workspace_team_list(%L)', :wa::text)), '0:true:0:42883');
SELECT bb_test.eq('ROLLBACK: existing policies, grants and access functions are as before 017',
  (SELECT (b.policies = (SELECT md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ';' ORDER BY tablename, policyname))
            FROM pg_policies WHERE schemaname = 'public'))::text
       || ':' || (b.functions = md5(pg_get_functiondef('public.backbeat_is_active_member(uuid)'::regprocedure)
            || pg_get_functiondef('public.backbeat_bootstrap_workspace(text)'::regprocedure)))::text
       || ':' || (b.grants = (SELECT md5(string_agg(table_name || grantee || privilege_type, ';' ORDER BY table_name, grantee, privilege_type))
            FROM information_schema.role_table_grants WHERE table_schema = 'public'
            AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')))::text
   FROM bb_test.before_access AS b), 'true:true:true');
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../ops/supabase/workspace-invitations/rollback.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('ROLLBACK: a second rollback is refused (NOT_PRESENT)',
  (to_regclass('public.workspace_invitations_rollback_backup') IS NOT NULL)::text, 'true');
\echo workspace-invitations: all checks passed
