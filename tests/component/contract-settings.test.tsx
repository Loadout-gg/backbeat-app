// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({
  saveLegalProfile: vi.fn(), createArtistBankAccount: vi.fn(), updateArtistBankAccount: vi.fn(), setArtistBankAccountArchived: vi.fn(), refresh: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock("@/lib/actions/contract-settings", () => ({
  saveLegalProfile: mocks.saveLegalProfile, createArtistBankAccount: mocks.createArtistBankAccount,
  updateArtistBankAccount: mocks.updateArtistBankAccount, setArtistBankAccountArchived: mocks.setArtistBankAccountArchived,
}))
import { LegalProfileSection } from "@/components/settings/legal-profile-section"
import { ArtistBankAccountsSection } from "@/components/dashboard/artist-bank-accounts-section"
import { legalProfileDraft, type ArtistBankAccount, type LegalProfile } from "@/lib/contract-settings"

const profile = {
  ...Object.fromEntries(Object.keys(legalProfileDraft(null)).map(key => [key, null])),
  legal_name: "Agency TEST S.L.", contract_prefix: "RADAR", bank_iban: "ES9121000418450200051332", updated_at: "t1",
} as unknown as LegalProfile
const account: ArtistBankAccount = {
  id: "acc-1", currency: "EUR", holder: "Tester One", label: "Main TEST", bank_name: "Bank TEST", bank_address: null,
  iban: "IT60X0542811101000000123456", account_number: null, routing_code: null, bic: null, notes: null, archived_at: null, updated_at: "t1",
}
const archived: ArtistBankAccount = { ...account, id: "acc-2", label: null, currency: "USD", iban: null, account_number: "12345678", archived_at: "2026-12-01T00:00:00Z" }
const click = async (name: string | RegExp, scope: Pick<typeof screen, "getByRole"> = screen) => { await act(async () => { fireEvent.click(scope.getByRole("button", { name })) }) }

beforeEach(() => { vi.clearAllMocks() })
afterEach(cleanup)

it("legal profile: unavailable, failed and read-only states offer no edit", () => {
  const { rerender } = render(<LegalProfileSection state={{ available: false }} />)
  expect(screen.getByText("Contracts are not enabled on this workspace yet.")).toBeTruthy()
  rerender(<LegalProfileSection state={null} />)
  expect(screen.getByRole("alert").textContent).toBe("The legal profile could not be loaded. Reload the page to try again.")
  rerender(<LegalProfileSection state={{ available: true, canEdit: false, profile: null }} />)
  expect(screen.getByText("No legal profile yet. Ask a workspace master or admin to set it up.")).toBeTruthy()
  rerender(<LegalProfileSection state={{ available: true, canEdit: false, profile }} />)
  expect(screen.getByText("Agency TEST S.L.")).toBeTruthy()
  expect(screen.getByText("ES91 2100 0418 4502 0005 1332")).toBeTruthy()
  expect(screen.queryByRole("button")).toBeNull()
})

it("legal profile: a master or admin sets it up, with the prefix upper-cased and blanks as null", async () => {
  mocks.saveLegalProfile.mockResolvedValueOnce({ success: false, error: "Only a workspace master or admin can change this." }).mockResolvedValueOnce({ success: true })
  render(<LegalProfileSection state={{ available: true, canEdit: true, profile: null }} />)
  await click("Set up legal profile")
  await click("Save legal profile")
  expect(screen.getByRole("alert").textContent).toBe("Legal name is required")
  expect(mocks.saveLegalProfile).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText("Legal name"), { target: { value: " Agency TEST S.L. " } })
  fireEvent.change(screen.getByLabelText("Contract number prefix"), { target: { value: "radar" } })
  fireEvent.change(screen.getByLabelText("IBAN (optional)"), { target: { value: "es91 2100 0418 4502 0005 1332" } })
  await click("Save legal profile")
  expect(await screen.findByText("Only a workspace master or admin can change this.")).toBeTruthy()
  await click("Save legal profile")
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
  expect(mocks.saveLegalProfile).toHaveBeenLastCalledWith(
    expect.objectContaining({ legal_name: "Agency TEST S.L.", contract_prefix: "RADAR", bank_iban: "ES9121000418450200051332", trading_name: null }), null)
  expect(screen.getByText("Legal profile saved.")).toBeTruthy()
})

it("legal profile: an update carries the loaded version", async () => {
  mocks.saveLegalProfile.mockResolvedValue({ success: true })
  render(<LegalProfileSection state={{ available: true, canEdit: true, profile }} />)
  await click("Edit legal profile")
  expect((screen.getByLabelText("Legal name") as HTMLInputElement).value).toBe("Agency TEST S.L.")
  fireEvent.change(screen.getByLabelText("Court seat (optional)"), { target: { value: "Ibiza" } })
  await click("Save legal profile")
  await waitFor(() => expect(mocks.saveLegalProfile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ court_seat: "Ibiza" }), "t1"))
})

it("a refresh that brings a newer version does not make an open draft look current", async () => {
  mocks.saveLegalProfile.mockResolvedValue({ success: false, error: "This was changed in the meantime. Reload the page and try again." })
  mocks.updateArtistBankAccount.mockResolvedValue({ success: false, error: "This was changed in the meantime. Reload the page and try again." })
  const legal = render(<LegalProfileSection state={{ available: true, canEdit: true, profile }} />)
  await click("Edit legal profile")
  legal.rerender(<LegalProfileSection state={{ available: true, canEdit: true, profile: { ...profile, legal_name: "Changed by another admin", updated_at: "t2" } }} />)
  expect((screen.getByLabelText("Legal name") as HTMLInputElement).value).toBe("Agency TEST S.L.")
  await click("Save legal profile")
  expect(mocks.saveLegalProfile).toHaveBeenCalledExactlyOnceWith(expect.anything(), "t1")
  expect(await screen.findByText("This was changed in the meantime. Reload the page and try again.")).toBeTruthy()
  legal.unmount()

  const state = { available: true as const, canEdit: true, accounts: [account], changes: [] }
  const bank = render(<ArtistBankAccountsSection artistId="artist-a" state={state} />)
  await click("Edit Main TEST")
  bank.rerender(<ArtistBankAccountsSection artistId="artist-a" state={{ ...state, accounts: [{ ...account, iban: "IT00NEWERVALUE", updated_at: "t2" }] }} />)
  await click("Save bank account")
  expect(mocks.updateArtistBankAccount).toHaveBeenCalledExactlyOnceWith("artist-a", "acc-1", expect.objectContaining({ iban: "IT60X0542811101000000123456" }), "t1")
})

it("bank accounts: members read everything and get no write control", () => {
  const { rerender } = render(<ArtistBankAccountsSection artistId="artist-a" state={{ available: false }} />)
  expect(screen.getByText("Contracts are not enabled on this workspace yet.")).toBeTruthy()
  rerender(<ArtistBankAccountsSection artistId="artist-a" state={null} />)
  expect(screen.getByRole("alert").textContent).toBe("Bank accounts could not be loaded. Reload the page to try again.")
  rerender(<ArtistBankAccountsSection artistId="artist-a" state={{ available: true, canEdit: false, accounts: [account, archived], changes: [
    { id: "2", account_id: "acc-1", action: "update", at: "2026-12-06T10:00:00Z", fields: ["IBAN", "Bank name"] },
    { id: "1", account_id: "acc-1", action: "insert", at: "2026-12-05T10:00:00Z", fields: [] },
  ] }} />)
  const [first, second] = within(screen.getByRole("list", { name: "Bank accounts" })).getAllByRole("listitem")
  expect(within(first).getByText("Main TEST")).toBeTruthy()
  expect(within(first).getByText("IT60 X054 2811 1010 0000 0123 456")).toBeTruthy()
  expect(within(second).getByText("USD account of Tester One")).toBeTruthy()
  expect(within(second).getByText("Archived")).toBeTruthy()
  expect(screen.queryByRole("button")).toBeNull()
  const history = within(screen.getByRole("list", { name: "Bank account change history" })).getAllByRole("listitem").map(item => item.textContent)
  expect(history).toEqual(["2026-12-06 · Changed · Main TEST · IBAN, Bank name", "2026-12-05 · Added · Main TEST"])
})

it("bank accounts: add, edit with the loaded version, archive and restore; no delete", async () => {
  mocks.createArtistBankAccount.mockResolvedValue({ success: true })
  mocks.updateArtistBankAccount.mockResolvedValue({ success: true })
  mocks.setArtistBankAccountArchived.mockResolvedValue({ success: true })
  render(<ArtistBankAccountsSection artistId="artist-a" state={{ available: true, canEdit: true, accounts: [account, archived], changes: [] }} />)
  expect(screen.queryByRole("button", { name: /delete/i })).toBeNull()
  await click("Add bank account")
  const form = within(screen.getByRole("form", { name: "New bank account" }))
  fireEvent.change(form.getByLabelText("Account holder"), { target: { value: "Tester Two" } })
  await click("Add bank account", form)
  expect(screen.getByRole("alert").textContent).toBe("Enter an IBAN or an account number")
  fireEvent.change(form.getByLabelText("Currency"), { target: { value: "GBP" } })
  fireEvent.change(form.getByLabelText("Account number (optional)"), { target: { value: "1234 5678" } })
  await click("Add bank account", form)
  await waitFor(() => expect(mocks.createArtistBankAccount).toHaveBeenCalledExactlyOnceWith("artist-a",
    expect.objectContaining({ holder: "Tester Two", currency: "GBP", account_number: "12345678", iban: null })))
  expect(screen.getByText("Bank account added.")).toBeTruthy()

  await click("Edit Main TEST")
  const edit = within(screen.getByRole("form", { name: "Edit bank account" }))
  fireEvent.change(edit.getByLabelText("BIC / SWIFT (optional)"), { target: { value: "abcdit22" } })
  await click("Save bank account", edit)
  await waitFor(() => expect(mocks.updateArtistBankAccount).toHaveBeenCalledExactlyOnceWith("artist-a", "acc-1",
    expect.objectContaining({ bic: "ABCDIT22", iban: "IT60X0542811101000000123456" }), "t1"))

  await click("Archive Main TEST")
  expect(mocks.setArtistBankAccountArchived).toHaveBeenLastCalledWith("artist-a", "acc-1", true)
  await click("Restore USD account of Tester One")
  expect(mocks.setArtistBankAccountArchived).toHaveBeenLastCalledWith("artist-a", "acc-2", false)
  // An archived account is restored before it is edited.
  expect(screen.queryByRole("button", { name: "Edit USD account of Tester One" })).toBeNull()
})
