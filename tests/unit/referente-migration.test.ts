// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/referente.sql (manual, throwaway local cluster).
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import { REFERENTE_ADMIN_ROLES, REFERENTE_LOCKED_BOOKING_STATUSES, REFERENTE_SQLSTATE } from "@/lib/referente"

const read = (path: string) => readFileSync(path, "utf8")
const migration = read("migrations/011_referente.sql")
const rollback = read("ops/supabase/referente/rollback.sql")
const preflight = read("ops/supabase/referente/preflight.sql")
const postflight = read("ops/supabase/referente/postflight.sql")
const code = (sql: string) => sql.replace(/--.*$/gm, "")
const keywords = (sql: string) => code(sql).replace(/'(?:[^']|'')*'/g, "''")

it("STATIC: 011 and its rollback need an explicit development or staging target, never production", () => {
  for (const sql of [migration, rollback]) {
    expect(sql).toContain("current_setting('backbeat.referente_target', true)")
    expect(sql).toContain("IF target = 'development' THEN\n    expected_id := 'backbeat-dev'; expected_environment := 'development';")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH"]) expect(sql).toContain(`REFERENTE_011_${refusal}`)
    expect(sql).toContain("WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE")
    expect(sql).toContain("SET LOCAL lock_timeout")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true)
  }
  for (const sql of [migration, rollback, preflight, postflight]) {
    for (const forbidden of ["jttrznlbbjyufzyqmzzs", "ngwkmrfmivvgwtnpadmj", "xcastozqncxdauelquep"]) expect(sql).not.toContain(forbidden)
  }
})

it("STATIC: 011 leaves artist, booking, membership and profile access unchanged", () => {
  const sql = keywords(migration)
  // The only policy and grants are on the new audit table and the name function.
  expect(sql.match(/\bCREATE POLICY\b/g)).toHaveLength(1)
  expect(sql).toContain("CREATE POLICY referente_audit_read ON public.referente_audit FOR SELECT TO authenticated")
  expect(sql.match(/\bGRANT\b/g)).toHaveLength(2)
  expect(sql).toContain("GRANT SELECT ON public.referente_audit TO authenticated;")
  expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.backbeat_workspace_member_names(uuid) TO authenticated;")
  expect(sql).not.toMatch(/\bALTER POLICY\b|\bDROP POLICY\b|\bCREATE ROLE\b|DISABLE ROW LEVEL SECURITY/)
  expect(sql).not.toMatch(/ON public\.(?:artists|bookings|workspace_members|profiles) (?:FOR|TO)\b/)
  expect(sql).not.toMatch(/\bDROP (?:TABLE|COLUMN|CONSTRAINT|TRIGGER|FUNCTION)\b|\bTRUNCATE public\.|\bDELETE FROM\b/)
  // No backfill: every existing row starts as "to assign".
  expect(sql).toContain("ADD COLUMN referente_user_id uuid,")
  expect(sql).not.toMatch(/ADD COLUMN referente_user_id uuid (?:NOT NULL|DEFAULT)/)
  expect(sql.match(/ON DELETE SET NULL \(referente_user_id\)/g)).toHaveLength(2)
  expect(sql.match(/REFERENCES public\.workspace_members\(workspace_id, user_id\)/g)).toHaveLength(2)
})

it("STATIC: colleague names expose only user_id and the full name of active members", () => {
  const fn = migration.slice(migration.indexOf("CREATE FUNCTION public.backbeat_workspace_member_names"))
  const body = fn.slice(0, fn.indexOf("$$;", fn.indexOf("AS $$")))
  expect(body).toContain("RETURNS TABLE (user_id uuid, display_name text)")
  expect(body).toContain("SELECT m.user_id, p.full_name")
  expect(body).toContain("m.status = 'active'")
  expect(body).toContain("public.backbeat_is_active_member(p_workspace_id)")
  expect(body).not.toMatch(/email|first_name|last_name|avatar|role/)
})

it("STATIC: functions are SECURITY DEFINER with an empty search_path and no direct EXECUTE except the name read", () => {
  expect(migration.match(/SECURITY DEFINER SET search_path = ''/g)).toHaveLength(5)
  expect(migration).toContain("public.backbeat_workspace_member_names(uuid) FROM PUBLIC, anon, authenticated;")
  expect(migration).toContain("REVOKE ALL ON TABLE public.referente_audit FROM PUBLIC, anon, authenticated, service_role;")
})

it("STATIC: 011 mirrors the application role set, lock statuses and SQLSTATEs", () => {
  expect(migration).toContain(`IF actor_role IN (${REFERENTE_ADMIN_ROLES.map((role) => `'${role}'`).join(", ")}) THEN`)
  expect(migration).toContain(`OLD.status IN (${REFERENTE_LOCKED_BOOKING_STATUSES.map((status) => `'${status}'`).join(", ")})`)
  expect(migration).toContain(`WHERE referente_user_id IS NULL AND status NOT IN (${REFERENTE_LOCKED_BOOKING_STATUSES.map((status) => `'${status}'`).join(", ")})`)
  for (const [name, state] of [["REFERENTE_NOT_ASSIGNABLE", REFERENTE_SQLSTATE.notAssignable], ["REFERENTE_SLOT_TAKEN", REFERENTE_SQLSTATE.slotTaken],
    ["REFERENTE_CHANGE_NOT_ALLOWED", REFERENTE_SQLSTATE.notAllowed], ["REFERENTE_BOOKING_LOCKED", REFERENTE_SQLSTATE.bookingLocked]]) {
    expect(migration).toContain(`RAISE EXCEPTION '${name}' USING ERRCODE = '${state}'`)
  }
  expect(migration).toContain("RAISE EXCEPTION 'REFERENTE_AUDIT_IS_APPEND_ONLY' USING ERRCODE = 'BB026'")
  // No other migration uses BB022-BB026.
  for (const other of ["006_booking_lifecycle", "007_booking_finance", "008_booking_event", "009_booking_travel_stays", "010_booking_payment_history"]) {
    expect(read(`migrations/${other}.sql`)).not.toMatch(/BB02[2-6]/)
  }
})

it("STATIC: reopening checks the locked membership before keeping an unchanged referente", () => {
  const enforce = code(migration).split("CREATE FUNCTION public.backbeat_referente_enforce()")[1].split("$function$;")[0]
  const reopen = enforce.split("IF OLD.status IN ('completed', 'cancelled') AND NEW.status NOT IN ('completed', 'cancelled')")[1]
    .split("IF NEW.referente_user_id IS NOT DISTINCT FROM old_referente")[0]
  expect(reopen.replace(/\s+/g, " ").trim()).toMatch(
    /^AND NEW\.referente_user_id IS NOT NULL AND NEW\.referente_user_id IS NOT DISTINCT FROM old_referente THEN SELECT m\.status INTO (\w+) FROM public\.workspace_members AS m WHERE m\.workspace_id = NEW\.workspace_id AND m\.user_id = NEW\.referente_user_id FOR SHARE; IF \1 IS DISTINCT FROM 'active' THEN NEW\.referente_user_id := NULL; RETURN NEW; END IF; END IF; END IF;$/,
  )
})

it("STATIC: the audit is append-only with no purge path; retention none selected", () => {
  expect(migration).toContain("CREATE TRIGGER referente_audit_append_only BEFORE UPDATE OR DELETE ON public.referente_audit")
  expect(migration).toContain("CREATE TRIGGER referente_audit_no_truncate BEFORE TRUNCATE ON public.referente_audit")
  const guard = migration.slice(migration.indexOf("CREATE FUNCTION public.backbeat_referente_audit_guard"))
  expect(guard.slice(0, guard.indexOf("$function$;"))).not.toMatch(/current_setting|RETURN OLD/)
  expect(keywords(migration)).not.toMatch(/retention|purge/i)
})

it("STATIC: the rollback is non-destructive: no column, table, FK or audit row is dropped", () => {
  const sql = keywords(rollback)
  expect(sql).not.toMatch(/\bDROP (?:TABLE|COLUMN|CONSTRAINT|INDEX)\b|\bDELETE FROM\b|\bTRUNCATE\b|\bUPDATE public\./)
  expect(sql).not.toContain("backbeat_referente_audit_guard")
  for (const removed of ["DROP FUNCTION public.backbeat_workspace_member_names(uuid);", "DROP POLICY referente_audit_read ON public.referente_audit;",
    "REVOKE SELECT ON public.referente_audit FROM authenticated;", "DROP FUNCTION public.backbeat_referente_enforce();"]) {
    expect(rollback).toContain(removed)
  }
})

it("STATIC: preflight and postflight are a single read-only SELECT", () => {
  for (const sql of [preflight, postflight]) {
    const statements = keywords(sql).split(";").filter((part) => part.trim())
    expect(statements).toHaveLength(1)
    expect(statements[0]).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|TRUNCATE)\b/)
  }
})

it("STATIC: createBooking never sends a referente, so the database trigger applies the artist's (inheritance)", () => {
  const actions = read("lib/actions/bookings.ts")
  const create = actions.slice(actions.indexOf("export async function createBooking"), actions.indexOf("export async function updateBookingStatus"))
  expect(create).toContain(".insert({")
  expect(create).not.toContain("referente")
  // updateBooking's allowlist does not carry it either: the referente has its own action.
  expect(read("lib/booking-validation.ts")).not.toContain("referente")
})

it("STATIC: membership end clears artists and open bookings only; completed/cancelled keep the member (Simone, 2026-12-05)", () => {
  const fn = migration.slice(migration.indexOf("CREATE FUNCTION public.backbeat_referente_membership_end"))
  const body = fn.slice(0, fn.indexOf("$function$;", fn.indexOf("AS $function$") + 13))
  expect(body).toContain("UPDATE public.artists SET referente_user_id = NULL\n    WHERE workspace_id = NEW.workspace_id AND referente_user_id = NEW.user_id;")
  expect(body).toContain(`AND status NOT IN (${REFERENTE_LOCKED_BOOKING_STATUSES.map((status) => `'${status}'`).join(", ")});`)
  // Status changes reach the trigger, so reopening a booking held by a former member clears it.
  expect(migration).toContain("BEFORE INSERT OR UPDATE OF referente_user_id, workspace_id, status ON public.bookings")
  expect(migration).toContain("AFTER UPDATE OF referente_user_id, status ON public.bookings")
})
