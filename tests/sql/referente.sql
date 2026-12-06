-- SQL contract test for migration 011 (referente): guard, preflight/postflight, role matrix,
-- inheritance, booking lock, membership end (status and delete), append-only audit and its read
-- scope, colleague-name read, a two-session self-assign race, and the non-destructive rollback.
-- Run through tests/sql/run-local.sh referente on a throwaway local cluster; never hosted.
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

-- Workspace A: master, admin, two members, one inactive, one pending. Workspace B: one master.
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('a0000000-0000-4000-8000-0000000000a1', 'master@example.test', now()),
  ('a0000000-0000-4000-8000-0000000000a2', 'admin@example.test', now()),
  ('a0000000-0000-4000-8000-0000000000a3', 'member1@example.test', now()),
  ('a0000000-0000-4000-8000-0000000000a4', 'member2@example.test', now()),
  ('a0000000-0000-4000-8000-0000000000a5', 'inactive@example.test', now()),
  ('a0000000-0000-4000-8000-0000000000a6', 'pending@example.test', now()),
  ('b0000000-0000-4000-8000-0000000000b1', 'other@example.test', now());
UPDATE public.profiles SET full_name = CASE id
  WHEN 'a0000000-0000-4000-8000-0000000000a1' THEN 'Mara Master'
  WHEN 'a0000000-0000-4000-8000-0000000000a2' THEN 'Ada Admin'
  WHEN 'a0000000-0000-4000-8000-0000000000a3' THEN 'Mo Member'
  WHEN 'a0000000-0000-4000-8000-0000000000a5' THEN 'Ina Inactive'
  WHEN 'a0000000-0000-4000-8000-0000000000a6' THEN 'Pia Pending'
  WHEN 'b0000000-0000-4000-8000-0000000000b1' THEN 'Otto Other' END;
INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('a0000000-0000-4000-8000-0000000000aa', 'Workspace A', 'a0000000-0000-4000-8000-0000000000a1'),
  ('b0000000-0000-4000-8000-0000000000bb', 'Workspace B', 'b0000000-0000-4000-8000-0000000000b1');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000000a1', 'master', 'active'),
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000000a2', 'admin', 'active'),
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000000a3', 'member', 'active'),
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000000a4', 'member', 'active'),
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000000a5', 'member', 'inactive'),
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000000a6', 'member', 'pending'),
  ('b0000000-0000-4000-8000-0000000000bb', 'b0000000-0000-4000-8000-0000000000b1', 'master', 'active');
INSERT INTO public.artists (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000a471', 'a0000000-0000-4000-8000-0000000000aa', 'Artist 1'),
  ('a0000000-0000-4000-8000-00000000a472', 'a0000000-0000-4000-8000-0000000000aa', 'Artist 2'),
  ('a0000000-0000-4000-8000-00000000a473', 'a0000000-0000-4000-8000-0000000000aa', 'Artist 3'),
  ('b0000000-0000-4000-8000-00000000b471', 'b0000000-0000-4000-8000-0000000000bb', 'Artist B');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES
  ('a0000000-0000-4000-8000-00000000b001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00'),
  ('a0000000-0000-4000-8000-00000000b002', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', '2030-05-02', '21:00');
CREATE TABLE bb_test.before_bookings AS SELECT id, to_jsonb(b) AS row FROM public.bookings AS b;

-- Guard: no target, the production ref, and the staging target on a development marker are refused.
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/011_referente.sql
SET backbeat.referente_target = 'hosted:jttrznlbbjyufzyqmzzs';
\ir ../../migrations/011_referente.sql
SET backbeat.referente_target = 'hosted:hupkygptbvnzrihrlcxv';
\ir ../../migrations/011_referente.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: refused targets add nothing',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND column_name = 'referente_user_id'), '0');

-- Guard: a role set without master is refused.
ALTER TABLE public.workspace_members DROP CONSTRAINT workspace_members_role_check;
ALTER TABLE public.workspace_members ADD CONSTRAINT workspace_members_role_check
  CHECK (role IN ('admin', 'member')) NOT VALID;
SET backbeat.referente_target = 'development';
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/011_referente.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: role set without master refused',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND column_name = 'referente_user_id'), '0');
ALTER TABLE public.workspace_members DROP CONSTRAINT workspace_members_role_check;
ALTER TABLE public.workspace_members ADD CONSTRAINT workspace_members_role_check
  CHECK (role IN ('master', 'admin', 'member'));

-- Preflight: read-only, READY on the development marker; counts only, no user ids or names.
\ir ../../ops/supabase/referente/preflight.sql
\set preflight `sed -e 's/;[[:space:]]*$//' ../../ops/supabase/referente/preflight.sql`
SELECT bb_test.eq('preflight: ready, nothing applied',
  (SELECT string_agg(detail, ' | ' ORDER BY item) FROM (:preflight) AS p
   WHERE item IN ('011 objects present', 'ready for 011', 'runtime_environment marker class')),
  '0/11 | READY_FOR_011 | development');
SELECT bb_test.eq('preflight: one workspace with several active members',
  (SELECT detail FROM (:preflight) AS p WHERE item = 'workspaces with more than one active member'), '1');
SELECT bb_test.eq('preflight: no user id, email or name in the output',
  (SELECT count(*)::text FROM (:preflight) AS p
   WHERE detail ~ '[0-9a-f]{8}-[0-9a-f]{4}-' OR detail LIKE '%@%' OR detail LIKE '%Mara%'), '0');

-- Apply.
SET backbeat.referente_target = 'development';
\ir ../../migrations/011_referente.sql
SELECT bb_test.eq('apply: existing bookings unchanged apart from the new null column',
  (SELECT count(*)::text FROM public.bookings AS b JOIN bb_test.before_bookings AS o ON o.id = b.id
   WHERE (to_jsonb(b) - 'referente_user_id') = o.row AND b.referente_user_id IS NULL), '2');
SELECT bb_test.eq('apply: every existing artist is "to assign"',
  (SELECT count(*)::text FROM public.artists WHERE referente_user_id IS NOT NULL), '0');
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/011_referente.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: second run refused (ALREADY_PRESENT), no duplicate objects',
  (SELECT count(*)::text FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE '%referente%'), '9');
SELECT bb_test.eq('preflight after apply: ALREADY_PRESENT, 11/11',
  (SELECT string_agg(detail, ' | ' ORDER BY item) FROM (:preflight) AS p
   WHERE item IN ('011 objects present', 'ready for 011')),
  '11/11 | ALREADY_PRESENT: 011 objects exist (see 011 objects present)');

-- Postflight: ALL PASS.
\ir ../../ops/supabase/referente/postflight.sql
\set postflight `sed -e 's/;[[:space:]]*$//' ../../ops/supabase/referente/postflight.sql`
SELECT bb_test.eq('postflight: every check passes',
  (SELECT result || ' ' || detail FROM (:postflight) AS p WHERE ord = 99), 'ALL PASS 10/10');
SELECT bb_test.eq('postflight: no failing row',
  (SELECT coalesce(string_agg(item, '; '), 'none') FROM (:postflight) AS p WHERE result <> 'PASS' AND ord <> 99), 'none');

-- Operator session (no signed-in user): SQLSTATE or OK, like bb_test.run_as.
CREATE FUNCTION bb_test.run_operator(statement text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE affected bigint;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    EXECUTE statement;
    GET DIAGNOSTICS affected = ROW_COUNT;
    RETURN 'OK:' || affected;
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
  END;
END
$$;
CREATE FUNCTION bb_test.ref(kind text, row_id uuid) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce((CASE kind WHEN 'artist' THEN (SELECT referente_user_id FROM public.artists WHERE id = row_id)
    ELSE (SELECT referente_user_id FROM public.bookings WHERE id = row_id) END)::text, 'NULL');
$$;

DO $$
DECLARE
  ws uuid := 'a0000000-0000-4000-8000-0000000000aa';
  um uuid := 'a0000000-0000-4000-8000-0000000000a1';
  ua uuid := 'a0000000-0000-4000-8000-0000000000a2';
  u1 uuid := 'a0000000-0000-4000-8000-0000000000a3';
  u2 uuid := 'a0000000-0000-4000-8000-0000000000a4';
  ui uuid := 'a0000000-0000-4000-8000-0000000000a5';
  up uuid := 'a0000000-0000-4000-8000-0000000000a6';
  ub uuid := 'b0000000-0000-4000-8000-0000000000b1';
  a1 uuid := 'a0000000-0000-4000-8000-00000000a471';
  a2 uuid := 'a0000000-0000-4000-8000-00000000a472';
  a3 uuid := 'a0000000-0000-4000-8000-00000000a473';
  ab uuid := 'b0000000-0000-4000-8000-00000000b471';
  b1 uuid := 'a0000000-0000-4000-8000-00000000b001';
  b2 uuid := 'a0000000-0000-4000-8000-00000000b002';
  set_artist text := 'UPDATE public.artists SET referente_user_id = %L WHERE id = %L';
  set_booking text := 'UPDATE public.bookings SET referente_user_id = %L WHERE id = %L';
  new_booking text := 'INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time%s) VALUES (%L, %L, %L, ''2030-07-01'', ''21:00''%s)';
  nb1 uuid := 'a0000000-0000-4000-8000-00000000b101';
  nb2 uuid := 'a0000000-0000-4000-8000-00000000b102';
  nb3 uuid := 'a0000000-0000-4000-8000-00000000b103';
  nb4 uuid := 'a0000000-0000-4000-8000-00000000b104';
  bc uuid;
  bx uuid;
  bz uuid;
BEGIN
  -- AC1: visibility unchanged; every active member reads and writes every artist and booking.
  PERFORM bb_test.eq('AC1: a member reads all artists and bookings of the workspace',
    bb_test.run_as(u2, 'SELECT 1 FROM public.artists') || ':' || bb_test.run_as(u2, 'SELECT 1 FROM public.bookings'),
    'OK:3:OK:2');
  PERFORM bb_test.eq('AC1: another workspace sees none of them',
    bb_test.run_as(ub, format('SELECT 1 FROM public.artists WHERE workspace_id = %L', ws)), 'OK:0');
  PERFORM bb_test.eq('AC1: inactive and pending members see nothing',
    bb_test.run_as(ui, 'SELECT 1 FROM public.artists') || ':' || bb_test.run_as(up, 'SELECT 1 FROM public.artists'), 'OK:0:OK:0');

  -- AC2: a member self-assigns only into an empty slot; never takes, sets or clears someone else's.
  PERFORM bb_test.eq('AC2: member 1 self-assigns an empty artist', bb_test.run_as(u1, format(set_artist, u1, a1)), 'OK:1');
  PERFORM bb_test.eq('AC2: member 2 cannot take it (slot taken)', bb_test.run_as(u2, format(set_artist, u2, a1)), 'BB023');
  PERFORM bb_test.eq('AC2: member 2 cannot clear it', bb_test.run_as(u2, format(set_artist, NULL, a1)), 'BB024');
  PERFORM bb_test.eq('AC2: member 1 cannot hand it to member 2', bb_test.run_as(u1, format(set_artist, u2, a1)), 'BB024');
  PERFORM bb_test.eq('AC2: member 2 cannot assign member 1 to an empty slot', bb_test.run_as(u2, format(set_artist, u1, a2)), 'BB024');
  PERFORM bb_test.eq('AC2: the refusals changed nothing', bb_test.ref('artist', a1) || ':' || bb_test.ref('artist', a2), u1 || ':NULL');
  PERFORM bb_test.eq('AC2: member 1 removes self', bb_test.run_as(u1, format(set_artist, NULL, a1)), 'OK:1');
  PERFORM bb_test.eq('AC2: compare-and-set on a slot taken meanwhile updates nothing',
    bb_test.run_as(u1, format(set_artist, u1, a1)) || ':'
    || bb_test.run_as(u2, format('UPDATE public.artists SET referente_user_id = %L WHERE id = %L AND referente_user_id IS NULL', u2, a1)),
    'OK:1:OK:0');
  PERFORM bb_test.eq('AC2: ordinary edits of an assigned artist still work for any member',
    bb_test.run_as(u2, format('UPDATE public.artists SET notes = %L WHERE id = %L', 'edited', a1)), 'OK:1');
  PERFORM bb_test.eq('AC2: member creates an artist assigned to self, not to someone else',
    bb_test.run_as(u2, format('INSERT INTO public.artists (id, workspace_id, name, referente_user_id) VALUES (%L, %L, ''New'', %L)',
      'a0000000-0000-4000-8000-00000000a479', ws, u2))
    || ':' || bb_test.run_as(u2, format('INSERT INTO public.artists (workspace_id, name, referente_user_id) VALUES (%L, ''New 2'', %L)', ws, u1)),
    'OK:1:BB024');

  -- AC3: admin and master assign, reassign and clear any active member; never pending/inactive.
  PERFORM bb_test.eq('AC3: admin reassigns member 1 -> member 2', bb_test.run_as(ua, format(set_artist, u2, a1)), 'OK:1');
  PERFORM bb_test.eq('AC3: master reassigns to admin', bb_test.run_as(um, format(set_artist, ua, a1)), 'OK:1');
  PERFORM bb_test.eq('AC3: admin clears', bb_test.run_as(ua, format(set_artist, NULL, a1)), 'OK:1');
  PERFORM bb_test.eq('AC3: master assigns member 1 to a booking', bb_test.run_as(um, format(set_booking, u1, b1)), 'OK:1');
  PERFORM bb_test.eq('AC3: inactive member not assignable', bb_test.run_as(ua, format(set_artist, ui, a2)), 'BB022');
  PERFORM bb_test.eq('AC3: pending member not assignable', bb_test.run_as(um, format(set_artist, up, a2)), 'BB022');
  PERFORM bb_test.eq('AC3: operator session cannot assign a pending member either',
    bb_test.run_operator(format(set_artist, up, a2)), 'BB022');
  PERFORM bb_test.eq('AC3: operator session may assign an active member',
    bb_test.run_operator(format(set_artist, u2, a3)), 'OK:1');

  -- AC7: another workspace's member, or a user with no membership, is refused.
  PERFORM bb_test.eq('AC7: other workspace member refused', bb_test.run_as(ua, format(set_artist, ub, a2)), 'BB022');
  PERFORM bb_test.eq('AC7: other workspace actor cannot reach the row', bb_test.run_as(ub, format(set_artist, ub, a2)), 'OK:0');
  PERFORM bb_test.eq('AC7: other workspace actor cannot assign own artist to a foreign member',
    bb_test.run_as(ub, format(set_artist, u1, ab)), 'BB022');
  PERFORM bb_test.eq('AC7: inactive member cannot write at all', bb_test.run_as(ui, format(set_artist, ui, a2)), 'OK:0');
  EXECUTE 'ALTER TABLE public.artists DISABLE TRIGGER artists_referente_enforce';
  PERFORM bb_test.eq('AC7: without the trigger the composite FK still refuses a foreign member',
    bb_test.run_operator(format(set_artist, ub, a2)), '23503');
  EXECUTE 'ALTER TABLE public.artists ENABLE TRIGGER artists_referente_enforce';

  -- AC6: a new booking inherits the artist's referente; later changes are independent.
  PERFORM bb_test.eq('AC6 setup: admin assigns member 2 to artist 1', bb_test.run_as(ua, format(set_artist, u2, a1)), 'OK:1');
  PERFORM bb_test.eq('AC6: member 1 creates a booking, it inherits member 2',
    bb_test.run_as(u1, format(new_booking, '', nb1, ws, a1, '')) || ':' || bb_test.ref('booking', nb1), 'OK:1:' || u2);
  PERFORM bb_test.eq('AC6: member 1 cannot override the inherited referente with self',
    bb_test.run_as(u1, format(new_booking, ', referente_user_id', nb2, ws, a1, format(', %L', u1))), 'BB023');
  PERFORM bb_test.eq('AC6: member 1 cannot put member 2 on an unassigned artist''s booking',
    bb_test.run_as(u1, format(new_booking, ', referente_user_id', nb2, ws, a2, format(', %L', u2))), 'BB024');
  PERFORM bb_test.eq('AC6: member 1 may take the slot of a new booking of an unassigned artist',
    bb_test.run_as(u1, format(new_booking, ', referente_user_id', nb2, ws, a2, format(', %L', u1))) || ':' || bb_test.ref('booking', nb2), 'OK:1:' || u1);
  PERFORM bb_test.eq('AC6: unassigned artist -> unassigned booking',
    bb_test.run_as(u2, format(new_booking, '', nb3, ws, a2, '')) || ':' || bb_test.ref('booking', nb3), 'OK:1:NULL');
  PERFORM bb_test.eq('AC6: changing the artist referente leaves existing bookings',
    bb_test.run_as(ua, format(set_artist, u1, a1)) || ':' || bb_test.ref('booking', nb1), 'OK:1:' || u2);
  PERFORM bb_test.eq('AC6: the next booking follows the new artist referente',
    bb_test.run_as(ua, format(new_booking, '', nb4, ws, a1, '')) || ':' || bb_test.ref('booking', nb4), 'OK:1:' || u1);
  PERFORM bb_test.eq('AC6: the booking slot is edited independently of the artist',
    bb_test.run_as(u2, format(set_booking, NULL, nb1)) || ':' || bb_test.ref('artist', a1), 'OK:1:' || u1);

  -- Locked bookings: completed and cancelled keep their referente; ordinary edits still pass.
  bc := bb_test.seed(ws, a2, 'completed', '2020-01-01');
  bx := bb_test.seed(ws, a2, 'cancelled', '2030-01-01');
  PERFORM bb_test.eq('lock: completed booking cannot be assigned', bb_test.run_as(ua, format(set_booking, u1, bc)), 'BB025');
  PERFORM bb_test.eq('lock: cancelled booking cannot be assigned', bb_test.run_as(um, format(set_booking, u1, bx)), 'BB025');
  PERFORM bb_test.eq('lock: notes on a completed booking still editable',
    bb_test.run_as(u1, format('UPDATE public.bookings SET notes = ''x'' WHERE id = %L', bc)), 'OK:1');
  EXECUTE 'SET LOCAL session_replication_role = replica';
  EXECUTE format('UPDATE public.bookings SET referente_user_id = %L WHERE id IN (%L, %L)', u1, bc, bx);
  EXECUTE 'SET LOCAL session_replication_role = origin';
  PERFORM bb_test.eq('lock: an assigned completed booking cannot be cleared by an admin',
    bb_test.run_as(ua, format(set_booking, NULL, bc)), 'BB025');
  PERFORM bb_test.eq('lock: reopening a cancelled booking with a referente change in one write is refused',
    bb_test.run_as(ua, format('UPDATE public.bookings SET status = ''in_progress'', referente_user_id = %L WHERE id = %L', u2, bx)), 'BB025');
  PERFORM bb_test.eq('lock: reopened booking becomes assignable again',
    bb_test.run_as(ua, format('UPDATE public.bookings SET status = ''in_progress'' WHERE id = %L', bx))
    || ':' || bb_test.run_as(ua, format(set_booking, u2, bx)), 'OK:1:OK:1');
  PERFORM bb_test.eq('lock: reset to cancelled for the membership-end checks',
    bb_test.run_as(ua, format('UPDATE public.bookings SET status = ''cancelled'' WHERE id = %L', bx)), 'OK:1');

  -- Audit: written by the database for every change, with fixed reason codes.
  PERFORM bb_test.eq('audit: artist 1 history',
    (SELECT string_agg(coalesce(from_user_id::text, '-') || '>' || coalesce(to_user_id::text, '-') || ':' || reason
       || ':' || coalesce(actor_id::text, 'operator'), ' ' ORDER BY seq)
     FROM public.referente_audit WHERE subject_kind = 'artist' AND subject_id = a1),
    format('->%1$s:assign:%1$s %1$s>-:clear:%1$s ->%1$s:assign:%1$s %1$s>%2$s:reassign:%3$s %2$s>%3$s:reassign:%4$s %3$s>-:clear:%3$s ->%2$s:assign:%3$s %2$s>%1$s:reassign:%3$s',
      u1, u2, ua, um));
  PERFORM bb_test.eq('audit: inherited booking', (SELECT reason || ':' || to_user_id::text FROM public.referente_audit
    WHERE subject_kind = 'booking' AND subject_id = nb1 ORDER BY seq LIMIT 1), 'inherit:' || u2);
  PERFORM bb_test.eq('audit: operator change has no actor', (SELECT coalesce(actor_id::text, 'operator') FROM public.referente_audit
    WHERE subject_id = a3), 'operator');
  PERFORM bb_test.eq('audit: refused writes left no row', (SELECT count(*)::text FROM public.referente_audit WHERE subject_id = a2), '0');
  PERFORM bb_test.eq('audit: replica-mode fixture writes are not audited (operator bypass is visible)',
    (SELECT count(*)::text FROM public.referente_audit WHERE subject_id = bc), '0');

  -- AC5: membership end (Simone, 2026-12-05). Status inactive clears the member's artists and
  -- open bookings; completed and cancelled bookings keep the member as locked history.
  bz := bb_test.seed(ws, a2, 'cancelled', '2030-02-01');
  EXECUTE 'SET LOCAL session_replication_role = replica';
  EXECUTE format('UPDATE public.bookings SET referente_user_id = %L WHERE id = %L', u1, bz);
  EXECUTE 'SET LOCAL session_replication_role = origin';
  PERFORM bb_test.eq('AC5 setup: member 1 holds artist 1, open bookings b1, nb2, nb4, completed bc, cancelled bz',
    (SELECT count(*)::text FROM (SELECT id FROM public.artists WHERE referente_user_id = u1
      UNION ALL SELECT id FROM public.bookings WHERE referente_user_id = u1) s), '6');
  UPDATE public.workspace_members SET status = 'inactive' WHERE workspace_id = ws AND user_id = u1;
  PERFORM bb_test.eq('AC5: inactive member keeps only the completed and cancelled bookings, rows kept',
    (SELECT string_agg(id::text, ',' ORDER BY id) FROM (SELECT id FROM public.artists WHERE referente_user_id = u1
      UNION ALL SELECT id FROM public.bookings WHERE referente_user_id = u1) s)
    || ':' || (SELECT count(*)::text FROM public.bookings WHERE id IN (b1, nb2, nb4, bc, bx, bz)),
    (SELECT string_agg(x::text, ',' ORDER BY x) FROM unnest(ARRAY[bc, bz]) AS x) || ':6');
  PERFORM bb_test.eq('AC5: one membership_end audit row per cleared slot (artist + 3 open bookings)',
    (SELECT count(*)::text FROM public.referente_audit WHERE reason = 'membership_end' AND from_user_id = u1), '4');
  PERFORM bb_test.eq('AC5: cleared open bookings are "to assign"; locked ones never are',
    (SELECT count(*)::text FROM public.bookings WHERE workspace_id = ws AND referente_user_id IS NULL
      AND status NOT IN ('completed', 'cancelled') AND id IN (b1, nb2, nb4, bc, bx, bz)), '3');
  PERFORM bb_test.eq('AC5: inactive member is no longer assignable', bb_test.run_as(ua, format(set_artist, u1, a1)), 'BB022');
  PERFORM bb_test.eq('AC5: the kept referente of a locked booking cannot be cleared (admin, member, operator)',
    bb_test.run_as(ua, format(set_booking, NULL, bc)) || ':' || bb_test.run_as(u2, format(set_booking, NULL, bc))
    || ':' || bb_test.run_operator(format(set_booking, NULL, bc)), 'BB025:BB025:BB025');
  PERFORM bb_test.eq('AC5: reopening a cancelled booking held by an inactive member returns it to "to assign"',
    bb_test.run_as(ua, format('UPDATE public.bookings SET status = ''in_progress'' WHERE id = %L', bz))
    || ':' || bb_test.ref('booking', bz), 'OK:1:NULL');
  PERFORM bb_test.eq('AC5: the reopen clear is audited as membership_end',
    (SELECT reason || ':' || from_user_id::text || ':' || coalesce(to_user_id::text, '-') FROM public.referente_audit
     WHERE subject_id = bz ORDER BY seq DESC LIMIT 1), 'membership_end:' || u1 || ':-');
  PERFORM bb_test.eq('AC5: a status change with an active referente keeps it',
    bb_test.run_as(ua, format(set_booking, ua, nb1))
    || ':' || bb_test.run_as(ua, format('UPDATE public.bookings SET status = ''confirmed'' WHERE id = %L', nb1))
    || ':' || bb_test.ref('booking', nb1), 'OK:1:OK:1:' || ua);
  PERFORM bb_test.eq('AC5 reset: admin clears nb1 again', bb_test.run_as(ua, format(set_booking, NULL, nb1)), 'OK:1');
  UPDATE public.workspace_members SET status = 'active' WHERE workspace_id = ws AND user_id = u1;
  PERFORM bb_test.eq('AC5: reactivation restores nothing automatically; locked history still names member 1',
    (SELECT count(*)::text FROM public.artists WHERE referente_user_id = u1) || ':' || bb_test.ref('booking', bc), '0:' || u1);
  -- Membership delete: the FK's SET NULL clears every slot, locked bookings included (the
  -- approved FK); the trigger writes membership_end.
  PERFORM bb_test.eq('AC5 setup: member 2 still holds nb1 and bx', bb_test.ref('booking', nb1) || ':' || bb_test.ref('booking', bx), 'NULL:' || u2);
  DELETE FROM public.workspace_members WHERE workspace_id = ws AND user_id = u2;
  PERFORM bb_test.eq('AC5: deleted membership holds no slot',
    (SELECT count(*)::text FROM (SELECT id FROM public.artists WHERE referente_user_id = u2
      UNION ALL SELECT id FROM public.bookings WHERE referente_user_id = u2) s), '0');
  PERFORM bb_test.eq('AC5: membership delete is audited, artists and bookings kept',
    (SELECT count(*)::text FROM public.referente_audit WHERE reason = 'membership_end' AND from_user_id = u2)
    || ':' || (SELECT count(*)::text FROM public.artists WHERE workspace_id = ws), '3:4');

  -- Audit is append-only for everyone; members read their own workspace's history only.
  PERFORM bb_test.eq('audit: owner UPDATE refused', bb_test.run_operator('UPDATE public.referente_audit SET reason = ''clear'''), 'BB026');
  PERFORM bb_test.eq('audit: owner DELETE refused', bb_test.run_operator('DELETE FROM public.referente_audit'), 'BB026');
  PERFORM bb_test.eq('audit: owner TRUNCATE refused', bb_test.run_operator('TRUNCATE public.referente_audit'), 'BB026');
  PERFORM bb_test.eq('audit: member write refused by grants',
    bb_test.run_as(ua, format('INSERT INTO public.referente_audit (workspace_id, subject_kind, subject_id, reason) VALUES (%L, ''artist'', %L, ''assign'')', ws, a1))
    || ':' || bb_test.run_as(ua, 'UPDATE public.referente_audit SET reason = ''clear''')
    || ':' || bb_test.run_as(ua, 'DELETE FROM public.referente_audit'), '42501:42501:42501');
  PERFORM bb_test.eq('audit: active member reads the workspace history',
    bb_test.run_as(u1, 'SELECT 1 FROM public.referente_audit'),
    'OK:' || (SELECT count(*)::text FROM public.referente_audit WHERE workspace_id = ws));
  PERFORM bb_test.eq('audit: other workspace, inactive and pending read nothing',
    bb_test.run_as(ub, 'SELECT 1 FROM public.referente_audit') || ':' || bb_test.run_as(ui, 'SELECT 1 FROM public.referente_audit')
    || ':' || bb_test.run_as(up, 'SELECT 1 FROM public.referente_audit'), 'OK:0:OK:0:OK:0');
END
$$;

-- Postflight with locked history on an inactive member: still ALL PASS (check 10 covers
-- artists and open bookings only).
UPDATE public.workspace_members SET status = 'inactive' WHERE user_id = 'a0000000-0000-4000-8000-0000000000a3';
SELECT bb_test.eq('postflight: locked history of an inactive member is not a failure',
  (SELECT result || ' ' || detail FROM (:postflight) AS p WHERE ord = 99), 'ALL PASS 10/10');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = 'a0000000-0000-4000-8000-0000000000a3';

-- Colleague names: active members of the caller's workspace, user_id + full name only.
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000a3', false);
SELECT bb_test.eq('names: active members only (no inactive, pending or deleted member)',
  (SELECT string_agg(coalesce(n.display_name, '(none)'), ', ' ORDER BY n.display_name)
   FROM public.backbeat_workspace_member_names('a0000000-0000-4000-8000-0000000000aa') AS n),
  'Ada Admin, Mara Master, Mo Member');
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT bb_test.eq('names: declared output is exactly user_id, display_name',
  (SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE proname = 'backbeat_workspace_member_names'),
  'p_workspace_id,user_id,display_name');
SELECT bb_test.eq('names: another workspace member gets nothing',
  bb_test.run_as('b0000000-0000-4000-8000-0000000000b1', 'SELECT 1 FROM public.backbeat_workspace_member_names(''a0000000-0000-4000-8000-0000000000aa'')'), 'OK:0');
SELECT bb_test.eq('names: inactive member gets nothing',
  bb_test.run_as('a0000000-0000-4000-8000-0000000000a5', 'SELECT 1 FROM public.backbeat_workspace_member_names(''a0000000-0000-4000-8000-0000000000aa'')'), 'OK:0');
SELECT bb_test.eq('names: authenticated member gets three rows',
  bb_test.run_as('a0000000-0000-4000-8000-0000000000a3', 'SELECT 1 FROM public.backbeat_workspace_member_names(''a0000000-0000-4000-8000-0000000000aa'')'), 'OK:3');
SELECT bb_test.eq('names: anon cannot execute',
  (SELECT has_function_privilege('anon', 'public.backbeat_workspace_member_names(uuid)', 'EXECUTE')::text), 'false');
SELECT bb_test.eq('names: profiles RLS unchanged, a member reads only own profile',
  bb_test.run_as('a0000000-0000-4000-8000-0000000000a3', 'SELECT 1 FROM public.profiles'), 'OK:1');
SELECT set_config('request.jwt.claim.sub', '', false);

-- AC4: two sessions self-assign the same empty slot; exactly one wins.
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA bb_test;
UPDATE public.artists SET referente_user_id = NULL WHERE id = 'a0000000-0000-4000-8000-00000000a473';
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000000a4', 'member', 'active');
SELECT bb_test.dblink_connect('race', format('host=%s port=%s dbname=%s user=%s',
  split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
SELECT bb_test.dblink_exec('race', 'BEGIN');
SELECT bb_test.dblink_exec('race', 'SET LOCAL request.jwt.claim.sub = ''a0000000-0000-4000-8000-0000000000a3''');
SELECT bb_test.dblink_exec('race', 'SET LOCAL request.jwt.claim.role = ''authenticated''');
SELECT bb_test.dblink_exec('race', 'SET LOCAL ROLE authenticated');
SELECT bb_test.dblink_exec('race', 'UPDATE public.artists SET referente_user_id = ''a0000000-0000-4000-8000-0000000000a3'' WHERE id = ''a0000000-0000-4000-8000-00000000a473''');
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '300ms', true);
  PERFORM bb_test.eq('AC4: the second self-assign waits for the first',
    bb_test.run_as('a0000000-0000-4000-8000-0000000000a4', 'UPDATE public.artists SET referente_user_id = ''a0000000-0000-4000-8000-0000000000a4'' WHERE id = ''a0000000-0000-4000-8000-00000000a473'''),
    '55P03');
END
$$;
SELECT bb_test.dblink_exec('race', 'COMMIT');
SELECT bb_test.eq('AC4: after the first commits, the second is refused as slot taken',
  bb_test.run_as('a0000000-0000-4000-8000-0000000000a4', 'UPDATE public.artists SET referente_user_id = ''a0000000-0000-4000-8000-0000000000a4'' WHERE id = ''a0000000-0000-4000-8000-00000000a473'''),
  'BB023');
SELECT bb_test.eq('AC4: compare-and-set loser updates nothing',
  bb_test.run_as('a0000000-0000-4000-8000-0000000000a4', 'UPDATE public.artists SET referente_user_id = ''a0000000-0000-4000-8000-0000000000a4'' WHERE id = ''a0000000-0000-4000-8000-00000000a473'' AND referente_user_id IS NULL'),
  'OK:0');
SELECT bb_test.eq('AC4: exactly one winner', (SELECT referente_user_id::text FROM public.artists
  WHERE id = 'a0000000-0000-4000-8000-00000000a473'), 'a0000000-0000-4000-8000-0000000000a3');
-- Assignment vs deactivation of the assignee: serialized, never a slot on an inactive member.
SELECT bb_test.dblink_exec('race', 'BEGIN');
SELECT bb_test.dblink_exec('race', 'UPDATE public.workspace_members SET status = ''inactive'' WHERE workspace_id = ''a0000000-0000-4000-8000-0000000000aa'' AND user_id = ''a0000000-0000-4000-8000-0000000000a4''');
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '300ms', true);
  PERFORM bb_test.eq('race: an assignment waits for an uncommitted deactivation of the assignee',
    bb_test.run_as('a0000000-0000-4000-8000-0000000000a1', 'UPDATE public.artists SET referente_user_id = ''a0000000-0000-4000-8000-0000000000a4'' WHERE id = ''a0000000-0000-4000-8000-00000000a472'''),
    '55P03');
END
$$;
SELECT bb_test.dblink_exec('race', 'COMMIT');
SELECT bb_test.eq('race: after the deactivation commits, the assignment is refused',
  bb_test.run_as('a0000000-0000-4000-8000-0000000000a1', 'UPDATE public.artists SET referente_user_id = ''a0000000-0000-4000-8000-0000000000a4'' WHERE id = ''a0000000-0000-4000-8000-00000000a472'''),
  'BB022');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = 'a0000000-0000-4000-8000-0000000000a4';
-- Reverse order: an uncommitted assignment makes the deactivation wait, which then clears it.
SELECT bb_test.dblink_exec('race', 'BEGIN');
SELECT bb_test.dblink_exec('race', 'SET LOCAL request.jwt.claim.sub = ''a0000000-0000-4000-8000-0000000000a1''');
SELECT bb_test.dblink_exec('race', 'SET LOCAL request.jwt.claim.role = ''authenticated''');
SELECT bb_test.dblink_exec('race', 'SET LOCAL ROLE authenticated');
SELECT bb_test.dblink_exec('race', 'UPDATE public.artists SET referente_user_id = ''a0000000-0000-4000-8000-0000000000a4'' WHERE id = ''a0000000-0000-4000-8000-00000000a472''');
DO $$
DECLARE outcome text;
BEGIN
  BEGIN
    SET LOCAL lock_timeout = '300ms';
    UPDATE public.workspace_members SET status = 'inactive' WHERE user_id = 'a0000000-0000-4000-8000-0000000000a4';
    outcome := 'not blocked';
  EXCEPTION WHEN OTHERS THEN outcome := SQLSTATE;
  END;
  PERFORM bb_test.eq('race: a deactivation waits for an uncommitted assignment of that member', outcome, '55P03');
END
$$;
SELECT bb_test.dblink_exec('race', 'COMMIT');
UPDATE public.workspace_members SET status = 'inactive' WHERE user_id = 'a0000000-0000-4000-8000-0000000000a4';
SELECT bb_test.eq('race: the committed assignment is then cleared by the deactivation',
  (SELECT coalesce(referente_user_id::text, 'NULL') FROM public.artists WHERE id = 'a0000000-0000-4000-8000-00000000a472'), 'NULL');
UPDATE public.workspace_members SET status = 'active' WHERE user_id = 'a0000000-0000-4000-8000-0000000000a4';
-- Reuse the same private session to check cancelled-booking reopening in both orders.
\ir referente-reopen.sql
SELECT bb_test.dblink_disconnect('race');

-- Workspace delete: the cascade removes rows and memberships together; audit rows outlive it.
SELECT bb_test.eq('workspace delete: assign in B, then delete B',
  bb_test.run_as('b0000000-0000-4000-8000-0000000000b1', 'UPDATE public.artists SET referente_user_id = ''b0000000-0000-4000-8000-0000000000b1'' WHERE id = ''b0000000-0000-4000-8000-00000000b471''')
  || ':' || bb_test.run_as('b0000000-0000-4000-8000-0000000000b1', 'DELETE FROM public.workspaces WHERE id = ''b0000000-0000-4000-8000-0000000000bb'''),
  'OK:1:OK:1');
SELECT bb_test.eq('workspace delete: B rows gone, its audit kept',
  (SELECT count(*)::text FROM public.artists WHERE workspace_id = 'b0000000-0000-4000-8000-0000000000bb')
  || ':' || (SELECT count(*)::text FROM public.referente_audit WHERE workspace_id = 'b0000000-0000-4000-8000-0000000000bb' AND reason = 'assign'),
  '0:1');

-- Rollback: non-destructive. Enforcement and access removed; columns, FKs and audit rows kept.
CREATE TABLE bb_test.audit_before AS SELECT * FROM public.referente_audit;
CREATE TABLE bb_test.refs_before AS
  SELECT id, referente_user_id FROM public.artists UNION ALL SELECT id, referente_user_id FROM public.bookings;
RESET backbeat.referente_target;
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../ops/supabase/referente/rollback.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('rollback: refused without a target',
  (SELECT count(*)::text FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE '%referente%'), '9');
SET backbeat.referente_target = 'development';
\ir ../../ops/supabase/referente/rollback.sql
SELECT bb_test.eq('rollback: only the audit guard triggers remain',
  (SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE '%referente%'),
  'referente_audit_append_only,referente_audit_no_truncate');
SELECT bb_test.eq('rollback: columns, FKs and indexes kept',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'referente_user_id')
  || ':' || (SELECT count(*)::text FROM pg_constraint WHERE conname IN ('artists_referente_fkey', 'bookings_referente_fkey'))
  || ':' || (SELECT count(*)::text FROM pg_class WHERE relkind = 'i' AND relname LIKE '%referente%idx'), '2:2:5');
SELECT bb_test.eq('rollback: every assignment and audit row kept',
  (SELECT count(*)::text FROM (SELECT * FROM public.referente_audit EXCEPT SELECT * FROM bb_test.audit_before) d)
  || ':' || (SELECT count(*)::text FROM public.referente_audit) || '=' || (SELECT count(*)::text FROM bb_test.audit_before)
  || ':' || (SELECT count(*)::text FROM (SELECT id, referente_user_id FROM public.artists UNION ALL
      SELECT id, referente_user_id FROM public.bookings EXCEPT SELECT * FROM bb_test.refs_before) c),
  '0:' || (SELECT count(*)::text FROM bb_test.audit_before) || '=' || (SELECT count(*)::text FROM bb_test.audit_before) || ':0');
SELECT bb_test.eq('rollback: audit still append-only', bb_test.run_operator('DELETE FROM public.referente_audit'), 'BB026');
SELECT bb_test.eq('rollback: audit and names no longer readable by members',
  bb_test.run_as('a0000000-0000-4000-8000-0000000000a3', 'SELECT 1 FROM public.referente_audit')
  || ':' || (SELECT count(*)::text FROM pg_proc WHERE proname = 'backbeat_workspace_member_names'), '42501:0');
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/011_referente.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('rollback: 011 cannot be re-run over the kept columns (ALREADY_PRESENT)',
  (SELECT count(*)::text FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE '%referente%'), '2');
\echo 'referente: ALL PASS'
