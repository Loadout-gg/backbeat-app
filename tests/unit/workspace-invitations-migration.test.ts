// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/workspace-invitations.sql (manual, throwaway local cluster).
import { readFileSync, readdirSync } from "node:fs"
import { expect, it } from "vitest"
import { INVITE_TOKEN_PATTERN, TEAM_ASSIGNABLE_ROLES, TEAM_SQLSTATE } from "@/lib/team"

const read = (path: string) => readFileSync(path, "utf8")
const migration = read("migrations/017_workspace_invitations.sql")
const rollback = read("ops/supabase/workspace-invitations/rollback.sql")
const preflight = read("ops/supabase/workspace-invitations/preflight.sql")
const postflight = read("ops/supabase/workspace-invitations/postflight.sql")
const code = (sql: string) => sql.replace(/--.*$/gm, "")
const keywords = (sql: string) => code(sql).replace(/'(?:[^']|'')*'/g, "''")

const ENTRY_POINTS = [
  "backbeat_invite_create(uuid, text, text)", "backbeat_invite_revoke(uuid)", "backbeat_invite_accept(text)",
  "backbeat_invite_accept_pending(uuid)", "backbeat_invite_pending_for_me()",
  "backbeat_member_set_status(uuid, uuid, text)", "backbeat_member_set_role(uuid, uuid, text)",
  "backbeat_workspace_team_list(uuid)",
]
const INTERNAL = ["backbeat_member_audit_guard()", "backbeat_is_active_master(uuid)", "backbeat_invite_accept_core(uuid, text)", "backbeat_invite_purge()"]

it("STATIC: 017 keeps its fixed number and its rollback needs an explicit development or staging target, never production", () => {
  // Numbers fixed by Alberto (2026-12-23): 016 for EVENT-01/PROMOTER-01, 017 for F4, whatever the
  // apply order. 017 was applied on staging first and is immutable. 018 and 019 followed in order.
  expect(readdirSync("migrations").filter((name) => /^01[5-9]|^0[2-9]/.test(name))).toEqual(["015_booking_payment_correction_version.sql", "016_event_promoter_version.sql", "017_workspace_invitations.sql", "018_booking_payment_method_payee.sql", "019_workspace_documents.sql"])
  for (const sql of [migration, rollback]) {
    expect(sql).toContain("current_setting('backbeat.workspace_invitations_target', true)")
    expect(sql).toContain("IF target = 'development' THEN\n    expected_id := 'backbeat-dev'; expected_environment := 'development';")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH"]) expect(sql).toContain(`INVITES_017_${refusal}`)
    expect(sql).toContain("WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE")
    expect(sql).toContain("SET LOCAL lock_timeout")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true)
    expect(sql).toContain("NOT APPLIED ANYWHERE")
  }
  for (const sql of [migration, rollback, preflight, postflight]) {
    for (const forbidden of ["jttrznlbbjyufzyqmzzs", "ngwkmrfmivvgwtnpadmj", "xcastozqncxdauelquep"]) expect(sql).not.toContain(forbidden)
  }
  // Preflight and postflight only read.
  for (const sql of [preflight, postflight]) {
    expect(keywords(sql)).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|GRANT|REVOKE|TRUNCATE)\b/)
  }
})

it("STATIC: every function is SECURITY DEFINER with an empty search_path; EXECUTE only for authenticated on the eight entry points", () => {
  expect(migration.match(/SECURITY DEFINER SET search_path = ''/g)).toHaveLength(11)
  // The append-only guard is the only invoker function, also with an empty search_path.
  expect(migration.match(/LANGUAGE plpgsql SET search_path = ''/g)).toHaveLength(1)
  expect(code(migration).match(/\bCREATE (?:OR REPLACE )?FUNCTION\b/g)).toHaveLength(12)
  const revoke = migration.slice(migration.indexOf("REVOKE ALL ON FUNCTION"), migration.indexOf("GRANT EXECUTE ON FUNCTION"))
  for (const fn of [...ENTRY_POINTS, ...INTERNAL]) expect(revoke).toContain(`public.${fn}`)
  expect(revoke).toContain("FROM PUBLIC, anon, authenticated, service_role;")
  const grant = migration.slice(migration.indexOf("GRANT EXECUTE ON FUNCTION"), migration.indexOf("-- Daily purge"))
  for (const fn of ENTRY_POINTS) expect(grant).toContain(`public.${fn}`)
  for (const fn of INTERNAL) expect(grant).not.toContain(fn)
  expect(grant.trimEnd().endsWith("TO authenticated;")).toBe(true)
  // The only GRANT in the file is that one; anon and PUBLIC are never granted anything.
  expect(keywords(migration).match(/\bGRANT\b/g)).toHaveLength(1)
  expect(keywords(migration)).not.toMatch(/\bTO (?:anon|PUBLIC)\b/)
  // The actor is always auth.uid(): no function takes an actor argument.
  expect(migration).not.toMatch(/p_actor|actor_id uuid\)/)
})

it("STATIC: no client write path on workspace_members and nothing existing is changed", () => {
  const sql = keywords(migration)
  expect(sql).not.toMatch(/\bCREATE POLICY\b|\bALTER POLICY\b|\bDROP POLICY\b|\bCREATE ROLE\b|DISABLE ROW LEVEL SECURITY/)
  expect(sql).not.toMatch(/\bGRANT (?:INSERT|UPDATE|DELETE|ALL|SELECT)\b/)
  expect(sql).not.toMatch(/\bALTER TABLE public\.(?:workspace_members|workspaces|profiles|onboarding_status)\b/)
  expect(sql).not.toMatch(/\bDROP (?:TABLE|COLUMN|CONSTRAINT|TRIGGER|FUNCTION|INDEX)\b|\bTRUNCATE public\./)
  // Existing access functions and migration 011 objects are not redefined.
  expect(sql).not.toMatch(/FUNCTION public\.backbeat_(?:is_active_member|bootstrap_workspace|is_workspace_creator|handle_new_user|referente_|workspace_member_names)/)
  expect(sql).not.toMatch(/referente/i)
  // The only statement on an existing table is the one-active-membership index.
  expect(migration).toContain("CREATE UNIQUE INDEX workspace_members_one_active_per_user\n  ON public.workspace_members (user_id) WHERE status = 'active';")
  expect(sql.match(/\bON public\.workspace_members\b/g)).toHaveLength(1)
  // New tables: RLS on, every app role revoked, no grant.
  for (const table of ["workspace_invitations", "workspace_member_audit"]) {
    expect(migration).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`)
    expect(migration).toContain(`REVOKE ALL ON TABLE public.${table} FROM PUBLIC, anon, authenticated, service_role;`)
  }
})

it("STATIC: the token is stored only as a hash, bound to the confirmed email, single use, at most 7 days", () => {
  const table = migration.slice(migration.indexOf("CREATE TABLE public.workspace_invitations"), migration.indexOf("CREATE UNIQUE INDEX workspace_invitations_open_key"))
  expect(table).toContain("token_hash text NOT NULL,")
  expect(code(table).match(/token/g)!.every((word) => word === "token")).toBe(true)
  expect(code(table).replace(/token_hash/g, "")).not.toMatch(/token/)
  expect(table).toContain("CHECK (token_hash ~ '^[0-9a-f]{64}$')")
  expect(table).toContain("expires_at > created_at AND expires_at <= created_at + interval '7 days'")
  expect(table).toContain("CHECK (accepted_at IS NULL OR revoked_at IS NULL)")
  expect(migration).toContain("pg_catalog.now() + interval '7 days'")
  // The raw token is hashed inside the accept function and its pattern mirrors the application.
  expect(migration).toContain(`p_token !~ '${INVITE_TOKEN_PATTERN.source}'`)
  expect(migration).toContain("pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex')")
  const core = migration.slice(migration.indexOf("CREATE FUNCTION public.backbeat_invite_accept_core"), migration.indexOf("CREATE FUNCTION public.backbeat_invite_accept(p_token text)"))
  expect(core).toContain("u.id = actor AND u.email_confirmed_at IS NOT NULL")
  expect(core).toContain("invite.email_normalized <> actor_email")
  expect(core).toContain("invite.expires_at <= pg_catalog.now()")
  // The per-person lock is the bootstrap's own key.
  expect(read("migrations/003_access_foundation.sql")).toContain("pg_catalog.hashtextextended(actor::text, 314159)")
  expect(core).toContain("pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 314159))")
  expect(migration).toContain("pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 314159))")
})

it("STATIC: master is never written by an invitation or a role change", () => {
  // The only role values this file writes are member and the validated p_role (admin/member).
  // Every UPDATE of workspace_members: status only, or role member, or the validated p_role.
  const updates = (code(migration).match(/UPDATE public\.workspace_members SET [^;]*/g) ?? []).map((update) => update.replace(/\s+WHERE[\s\S]*$/, "").replace(/^.*? SET /, ""))
  expect(updates).toEqual(["status = 'active', role = 'member'", "status = 'active', role = 'member'", "status = 'inactive'", "role = p_role"])
  expect(code(migration).match(/VALUES \([^)]*'(?:master|admin)'[^)]*\)/g)).toBeNull()
  expect(migration).toContain("VALUES (invite.workspace_id, actor, 'member', 'active');")
  expect(migration).toContain(`p_role NOT IN (${TEAM_ASSIGNABLE_ROLES.map((role) => `'${role}'`).join(", ")})`)
  expect(migration).toContain("p_user_id = actor OR p_role = 'master'")
  expect(migration.match(/IF member_role = 'master' THEN\n    RAISE EXCEPTION 'TEAM_NOT_ALLOWED' USING ERRCODE = 'BB072';/g)).toHaveLength(2)
  // Reactivation: only an inactive member or admin row is ever activated.
  expect(migration).toContain("(member_role IS DISTINCT FROM 'member' AND member_role IS DISTINCT FROM 'admin')")
  expect(migration).toContain("ELSIF member_status = 'pending' OR member_role = 'master' THEN")
})

it("STATIC: 017 mirrors the application SQLSTATEs and uses codes no other migration uses", () => {
  for (const [name, state] of [["INVITE_NOT_VALID", TEAM_SQLSTATE.inviteNotValid], ["INVITE_OTHER_WORKSPACE", TEAM_SQLSTATE.otherWorkspace],
    ["TEAM_NOT_ALLOWED", TEAM_SQLSTATE.notAllowed], ["MEMBER_NOT_REACTIVATABLE", TEAM_SQLSTATE.notReactivatable],
    ["TEAM_STATE_CHANGED", TEAM_SQLSTATE.stateChanged]]) {
    expect(migration).toContain(`RAISE EXCEPTION '${name}' USING ERRCODE = '${state}'`)
  }
  expect(migration).toContain("RAISE EXCEPTION 'MEMBER_AUDIT_IS_APPEND_ONLY' USING ERRCODE = 'BB075'")
  for (const other of readdirSync("migrations").filter((name) => !name.startsWith("017"))) {
    expect(read(`migrations/${other}`), other).not.toMatch(/BB07[0-9]/)
  }
})

it("STATIC: a refused reactivation has one SQLSTATE and one message, with no detail or hint", () => {
  const fn = migration.slice(migration.indexOf("CREATE FUNCTION public.backbeat_member_set_status"), migration.indexOf("CREATE FUNCTION public.backbeat_member_set_role"))
  const start = fn.indexOf("IF p_status = 'active' THEN")
  const branch = fn.slice(start, fn.indexOf("    RETURN;\n  END IF;"))
  expect(start).toBeGreaterThan(-1)
  // The reactivation branch comes before every other check and leaves through RETURN.
  expect(code(fn).slice(0, start).match(/RAISE/g)).toBeNull()
  const raises = code(branch).match(/RAISE[^;]*;/g) ?? []
  expect(raises.length).toBeGreaterThanOrEqual(3)
  expect(new Set(raises)).toStrictEqual(new Set(["RAISE EXCEPTION 'MEMBER_NOT_REACTIVATABLE' USING ERRCODE = 'BB073';"]))
  // BB073 is raised nowhere else, and the other paths never raise it.
  expect(migration.match(/ERRCODE = 'BB073'/g)).toHaveLength(raises.length)
  expect(code(migration)).not.toMatch(/\b(?:DETAIL|HINT)\s*=/)
})

it("STATIC: the postflight counts a check that cannot be evaluated (NULL) as FAIL", () => {
  const aggregates = postflight.match(/bool_and\(/g) ?? []
  expect(aggregates.length).toBeGreaterThanOrEqual(7)
  expect(postflight.match(/bool_and\(coalesce\(/g)).toHaveLength(aggregates.length)
  expect(postflight).toContain("CASE WHEN coalesce(ok, false) THEN 'PASS' ELSE 'FAIL' END AS result")
  expect(postflight).toContain("CASE WHEN count(*) = 13 AND bool_and(coalesce(ok, false)) THEN 'ALL PASS' ELSE 'FAIL' END")
})

it("STATIC: the 30-day deletion is scheduled by the migration and required on a hosted target", () => {
  expect(migration).toContain("PERFORM cron.schedule('backbeat-invite-purge', '17 3 * * *', 'SELECT public.backbeat_invite_purge()');")
  expect(migration).toContain("IF pg_catalog.to_regprocedure('cron.schedule(text, text, text)') IS NULL AND target <> 'development' THEN\n    RAISE EXCEPTION 'INVITES_017_PG_CRON_REQUIRED';")
  expect(keywords(migration)).not.toMatch(/CREATE EXTENSION/)
  const purge = migration.slice(migration.indexOf("CREATE FUNCTION public.backbeat_invite_purge"), migration.indexOf("REVOKE ALL ON FUNCTION"))
  expect(purge).toContain("WHERE i.accepted_at IS NULL")
  // Counted from the earlier of expiry and revocation: revoking an expired invitation does not restart it.
  expect(purge).toContain("AND LEAST(i.expires_at, i.revoked_at) < pg_catalog.now() - interval '30 days';")
  expect(code(purge).match(/interval '30 days'/g)).toHaveLength(1)
  // The only DELETE in the file is that purge.
  expect(keywords(migration).match(/\bDELETE FROM\b/g)).toHaveLength(1)
})

it("STATIC: the rollback keeps memberships and data, and drops only 017 objects", () => {
  const sql = keywords(rollback)
  expect(sql).not.toMatch(/\b(?:UPDATE|DELETE FROM|INSERT INTO|TRUNCATE)\b/)
  expect(sql).not.toMatch(/\bDROP TABLE\b/)
  expect(rollback).toContain("MEMBERSHIPS CREATED OR REACTIVATED BY ACCEPTANCE STAY ACTIVE")
  expect(rollback).toContain("DROP INDEX public.workspace_members_one_active_per_user;")
  expect(code(rollback).match(/DROP FUNCTION public\.backbeat_[a-z_]+\(/g)).toHaveLength(11)
  expect(code(rollback)).not.toMatch(/DROP FUNCTION public\.backbeat_(?:is_active_member|bootstrap_workspace|member_audit_guard|referente)/)
})
