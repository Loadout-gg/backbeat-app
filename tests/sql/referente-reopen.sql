-- Included only by the throwaway referente suite, after it opens the 'race' connection.
-- Both transactions must commit without a retry. The barrier witnesses a lock wait on
-- the first session, not merely two overlapping calls or an elapsed delay.
CREATE PROCEDURE bb_test.check_reopen_serialization(reopen_first boolean)
LANGUAGE plpgsql AS $$
DECLARE
  ws uuid := 'a0000000-0000-4000-8000-0000000000aa';
  member_id uuid := 'a0000000-0000-4000-8000-0000000000a4';
  admin_id uuid := 'a0000000-0000-4000-8000-0000000000a2';
  artist_id_fixture uuid := 'a0000000-0000-4000-8000-00000000a472';
  booking_id uuid;
  reopen text;
  deactivate text;
  outcome text;
  waiter integer;
  deadline timestamptz;
  label text := CASE WHEN reopen_first THEN 'reopen first' ELSE 'deactivate first' END;
BEGIN
  -- This fixture is not a hosted acceptance test. Require the corrected trigger and
  -- the local harness before changing any fixture state.
  IF inet_server_addr() IS NOT NULL OR current_setting('listen_addresses') <> '' OR
     (SELECT count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
       SELECT FROM public.runtime_environment WHERE id = 'backbeat-dev' AND environment = 'development' AND synthetic_only
     ) OR position('SELECT m.status INTO kept_member_status' IN pg_get_functiondef(
       'public.backbeat_referente_enforce()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'expected the isolated, corrected referente test fixture';
  END IF;
  UPDATE public.workspace_members SET status = 'active' WHERE workspace_id = ws AND user_id = member_id;
  INSERT INTO public.bookings (workspace_id, artist_id, date, start_time, referente_user_id)
    VALUES (ws, artist_id_fixture, '2030-07-12', '21:00', member_id) RETURNING id INTO booking_id;
  UPDATE public.bookings SET status = 'cancelled' WHERE id = booking_id;
  PERFORM bb_test.eq(label || ': cancelled history retains the active assignee',
    (SELECT count(*)::text FROM public.bookings b JOIN public.workspace_members m
       ON (m.workspace_id, m.user_id) = (b.workspace_id, b.referente_user_id)
     WHERE b.id = booking_id AND b.status = 'cancelled' AND m.user_id = member_id AND m.status = 'active'), '1');
  COMMIT;

  reopen := format('SELECT bb_test.run_as(%L, %L)', admin_id,
    format('UPDATE public.bookings SET status = ''in_progress'' WHERE id = %L', booking_id));
  deactivate := format('SELECT bb_test.run_operator(%L)',
    format('UPDATE public.workspace_members SET status = ''inactive'' WHERE workspace_id = %L AND user_id = %L', ws, member_id));
  SELECT pid INTO STRICT waiter FROM bb_test.dblink('race', 'SELECT pg_backend_pid()') AS r(pid integer);
  PERFORM bb_test.dblink_exec('race', 'BEGIN ISOLATION LEVEL READ COMMITTED');
  PERFORM bb_test.dblink_exec('race', 'SET LOCAL statement_timeout = ''10s''');
  EXECUTE (CASE WHEN reopen_first THEN reopen ELSE deactivate END) INTO STRICT outcome;
  PERFORM bb_test.eq(label || ': first operation', outcome, 'OK:1');
  PERFORM bb_test.eq(label || ': second operation dispatched', bb_test.dblink_send_query('race',
    CASE WHEN reopen_first THEN deactivate ELSE reopen END)::text, '1');
  deadline := clock_timestamp() + interval '5 seconds';
  WHILE NOT (pg_backend_pid() = ANY(pg_blocking_pids(waiter))) LOOP
    IF bb_test.dblink_is_busy('race') = 0 OR clock_timestamp() >= deadline THEN
      RAISE EXCEPTION '%: second session did not wait for the first; neither transaction may commit', label;
    END IF;
    PERFORM pg_sleep(0.01);
  END LOOP;
  COMMIT;
  SELECT result INTO STRICT outcome FROM bb_test.dblink_get_result('race') AS r(result text);
  PERFORM bb_test.eq(label || ': original waiting statement finished', outcome, 'OK:1');
  PERFORM bb_test.eq(label || ': no extra results',
    (SELECT count(*)::text FROM bb_test.dblink_get_result('race') AS r(result text)), '0');
  PERFORM bb_test.dblink_exec('race', 'COMMIT');

  PERFORM bb_test.eq(label || ': membership is inactive',
    (SELECT status FROM public.workspace_members WHERE workspace_id = ws AND user_id = member_id), 'inactive');
  PERFORM bb_test.eq(label || ': reopened booking is in To assign',
    (SELECT count(*)::text FROM public.bookings WHERE workspace_id = ws AND id = booking_id
      AND status = 'in_progress' AND referente_user_id IS NULL), '1');
  PERFORM bb_test.eq(label || ': exactly one clear, with the expected history and actor',
    (SELECT count(*)::text || ':' || (count(*) FILTER (WHERE reason = 'membership_end'
        AND from_user_id = member_id AND actor_id IS NOT DISTINCT FROM
          (CASE WHEN reopen_first THEN NULL::uuid ELSE admin_id END)))::text
     FROM public.referente_audit WHERE workspace_id = ws AND subject_kind = 'booking'
       AND subject_id = booking_id AND to_user_id IS NULL), '1:1');
END
$$;
CALL bb_test.check_reopen_serialization(true);
CALL bb_test.check_reopen_serialization(false);
