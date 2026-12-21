// @vitest-environment jsdom
// Mocked server action boundary: the database rules are proven by tests/sql/workspace-invitations.sql.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const actions = vi.hoisted(() => ({ createInvite: vi.fn(), revokeInvite: vi.fn(), setMemberRole: vi.fn(), setMemberStatus: vi.fn(), refresh: vi.fn() }))
vi.mock("@/lib/actions/team", () => actions)
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: actions.refresh }) }))
import { TeamSection } from "@/components/settings/team-section"
import type { Team } from "@/lib/team"

const ME = "11111111-1111-4111-8111-111111111111"
const ADMIN = "22222222-2222-4222-8222-222222222222"
const MEMBER = "33333333-3333-4333-8333-333333333333"
const GONE = "44444444-4444-4444-8444-444444444444"
const TOKEN = "k".repeat(43)

function team(overrides: Partial<Team> = {}): Team {
  return {
    currentUserId: ME, isMaster: true, invitesEnabled: true,
    members: [
      { userId: ME, displayName: "Mara Master", role: "master", status: "active", email: "master@example.test" },
      { userId: ADMIN, displayName: "Ada Admin", role: "admin", status: "active", email: "admin@example.test" },
      { userId: MEMBER, displayName: "Mo Member", role: "member", status: "active", email: "member@example.test" },
      { userId: GONE, displayName: "Gina Gone", role: null, status: "inactive", email: null },
    ],
    invites: [{ id: "55555555-5555-4555-8555-555555555555", email: "new@example.test", status: "pending", expiresAt: "2027-01-08T10:00:00+00:00" }],
    ...overrides,
  }
}
const asMember = (): Team => team({
  currentUserId: MEMBER, isMaster: false, invites: [],
  members: team().members.map((member) => ({ ...member, email: null })),
})

beforeEach(() => {
  for (const mock of Object.values(actions)) mock.mockReset()
  actions.setMemberStatus.mockResolvedValue({ success: true })
  actions.setMemberRole.mockResolvedValue({ success: true })
  actions.revokeInvite.mockResolvedValue({ success: true })
  actions.createInvite.mockResolvedValue({ success: true, token: TOKEN })
})
afterEach(cleanup)

it("QS8: a member sees names, roles and statuses, and no email, invitation or action", () => {
  render(<TeamSection team={asMember()} />)
  const table = screen.getByRole("table", { name: "Team members" })
  expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Name", "Role", "Status"])
  expect(within(table).getByRole("row", { name: /Mara Master/ }).textContent).toBe("Mara MasterOwnerActive")
  expect(within(table).getByRole("row", { name: /Mo Member/ }).textContent).toBe("Mo Member (you)MemberActive")
  // An inactive member: name and status only.
  expect(within(table).getByRole("row", { name: /Gina Gone/ }).textContent).toBe("Gina Gone—Deactivated")
  expect(document.body.textContent).not.toContain("@")
  expect(screen.queryAllByRole("button")).toEqual([])
  expect(screen.queryAllByRole("combobox")).toEqual([])
  expect(screen.queryByText("Invitations")).toBeNull()
  expect(screen.getByText("Only the workspace owner can change the team.")).toBeTruthy()
})

it("the Master sees emails and acts on others only: never on the own row, never on an owner", () => {
  render(<TeamSection team={team()} />)
  const table = screen.getByRole("table", { name: "Team members" })
  expect(within(table).getByRole("row", { name: /Ada Admin/ }).textContent).toContain("admin@example.test")
  const own = within(table).getByRole("row", { name: /Mara Master/ })
  expect(within(own).queryAllByRole("button")).toEqual([])
  expect(within(own).queryAllByRole("combobox")).toEqual([])
  expect(screen.getByRole("button", { name: "Deactivate Ada Admin" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Deactivate Mo Member" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Reactivate Gina Gone" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Deactivate Gina Gone" })).toBeNull()
  // An inactive member has no role control and shows no email, for the Master too.
  expect(screen.queryByRole("combobox", { name: "Role of Gina Gone" })).toBeNull()
  expect(within(table).getByRole("row", { name: /Gina Gone/ }).textContent).toBe("Gina Gone——DeactivatedReactivate")
})

it("MASTER NEVER: the role control offers Admin and Member only", async () => {
  render(<TeamSection team={team()} />)
  const select = screen.getByRole("combobox", { name: "Role of Mo Member" }) as HTMLSelectElement
  expect([...select.options].map((option) => option.value)).toEqual(["admin", "member"])
  fireEvent.change(select, { target: { value: "admin" } })
  await waitFor(() => expect(actions.setMemberRole).toHaveBeenCalledExactlyOnceWith(MEMBER, "admin"))
  await waitFor(() => expect(actions.refresh).toHaveBeenCalledOnce())
})

it("deactivate and reactivate call the status action; a refused reactivation shows the neutral copy", async () => {
  render(<TeamSection team={team()} />)
  fireEvent.click(screen.getByRole("button", { name: "Deactivate Mo Member" }))
  await waitFor(() => expect(actions.setMemberStatus).toHaveBeenCalledExactlyOnceWith(MEMBER, "inactive"))
  await waitFor(() => expect(actions.refresh).toHaveBeenCalledOnce())
  actions.setMemberStatus.mockResolvedValueOnce({ success: false, error: "This person can't be reactivated." })
  fireEvent.click(screen.getByRole("button", { name: "Reactivate Gina Gone" }))
  expect((await screen.findByRole("alert")).textContent).toBe("This person can't be reactivated.")
  expect(actions.setMemberStatus).toHaveBeenLastCalledWith(GONE, "active")
  expect(document.body.textContent).not.toMatch(/another workspace|active elsewhere/i)
  expect(actions.refresh).toHaveBeenCalledOnce()
})

it("copy-link: the invite link is shown once after creation, for the confirmed email only", async () => {
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
  render(<TeamSection team={team()} />)
  expect(screen.queryByLabelText("Invite link")).toBeNull()
  fireEvent.change(screen.getByLabelText("Email of the person to invite"), { target: { value: " new@example.test " } })
  fireEvent.click(screen.getByRole("button", { name: "Create invite link" }))
  const field = await screen.findByLabelText("Invite link") as HTMLInputElement
  expect(actions.createInvite).toHaveBeenCalledExactlyOnceWith("new@example.test")
  expect(field.value).toBe(`${window.location.origin}/invite/${TOKEN}`)
  expect(screen.getByText("Copy this link now and send it to the person you invited. It is shown only once.")).toBeTruthy()
  expect(screen.getByText("The person joins as Member. The link works for 7 days, once, and only for an account with this email.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Copy link" }))
  await screen.findByRole("button", { name: "Copied" })
  expect(writeText).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/invite/${TOKEN}`)
  expect((screen.getByLabelText("Email of the person to invite") as HTMLInputElement).value).toBe("")
  // Pending invitations: email, status, expiry, revoke.
  const pending = screen.getByRole("table", { name: "Pending invitations" })
  expect(within(pending).getByRole("row", { name: /new@example.test/ }).textContent).toBe("new@example.testPending2027-01-08Revoke")
  fireEvent.click(screen.getByRole("button", { name: "Revoke invitation for new@example.test" }))
  await waitFor(() => expect(actions.revokeInvite).toHaveBeenCalledExactlyOnceWith("55555555-5555-4555-8555-555555555555"))
})

it("a failed invite keeps the typed email and shows the fixed error, with no link", async () => {
  actions.createInvite.mockResolvedValueOnce({ success: false, error: "Enter a valid email address." })
  render(<TeamSection team={team()} />)
  const input = screen.getByLabelText("Email of the person to invite") as HTMLInputElement
  fireEvent.change(input, { target: { value: "new@example.test" } })
  fireEvent.click(screen.getByRole("button", { name: "Create invite link" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Enter a valid email address.")
  expect(input.value).toBe("new@example.test")
  expect(screen.queryByLabelText("Invite link")).toBeNull()
})

it("FLAG OFF: no invite UI for the Master; deactivate, reactivate and role change remain", () => {
  render(<TeamSection team={team({ invitesEnabled: false, invites: [] })} />)
  expect(screen.queryByText("Invitations")).toBeNull()
  expect(screen.queryByLabelText("Email of the person to invite")).toBeNull()
  expect(screen.queryByRole("button", { name: "Create invite link" })).toBeNull()
  expect(screen.queryByRole("table", { name: "Pending invitations" })).toBeNull()
  expect(screen.getByRole("button", { name: "Deactivate Mo Member" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Reactivate Gina Gone" })).toBeTruthy()
  expect(screen.getByRole("combobox", { name: "Role of Mo Member" })).toBeTruthy()
})
