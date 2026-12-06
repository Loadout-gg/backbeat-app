"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  createArtistBankAccount, setArtistBankAccountArchived, updateArtistBankAccount, type ArtistBankAccountsState,
} from "@/lib/actions/contract-settings"
import {
  BANK_ACCOUNT_CURRENCIES, BANK_ACCOUNT_FIELDS, BANK_CHANGE_LABELS, bankAccountDraft, bankAccountSchema, formatBankCode,
  type ArtistBankAccount, type BankAccountDraft, type BankAccountInput,
} from "@/lib/contract-settings"

const labelClass = "mb-1.5 block text-xs font-medium text-foreground"
const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
const accountName = (account: ArtistBankAccount) => account.label || `${account.currency} account of ${account.holder}`

/**
 * Bank accounts of an artist, used on contracts (migration 013). Every active member reads
 * them; the database lets only a master or admin add, change, archive or restore one, and
 * keeps an append-only log. Accounts are never deleted. `state === null`: the read failed.
 */
export function ArtistBankAccountsSection({ artistId, state }: { artistId: string; state: ArtistBankAccountsState | null }) {
  const router = useRouter()
  /** "new", an account id, or null when no form is open. */
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<BankAccountDraft>(() => bankAccountDraft(null))
  // Version of the account the draft was filled from. Kept for the whole edit: a page refresh
  // that brings a newer account must not make this stale draft look current.
  const [draftVersion, setDraftVersion] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const inFlight = useRef(false)

  const heading = <h2 id="artist-bank-accounts-heading" className="text-lg font-medium text-foreground">Bank accounts</h2>
  if (state === null || !state.available) {
    return (
      <section aria-labelledby="artist-bank-accounts-heading" className="space-y-2">
        {heading}
        {state === null
          ? <p role="alert" className="text-sm text-destructive">Bank accounts could not be loaded. Reload the page to try again.</p>
          : <p className="text-sm text-muted-foreground">Contracts are not enabled on this workspace yet.</p>}
      </section>
    )
  }
  const { accounts, changes, canEdit } = state

  const open = (account: ArtistBankAccount | null) => {
    if (inFlight.current) return
    setDraft(bankAccountDraft(account))
    setDraftVersion(account?.updated_at ?? null)
    setError(null)
    setNotice("")
    setEditing(account?.id ?? "new")
  }

  const run = async (key: string, action: () => Promise<{ success: boolean; error?: string }>, done: string) => {
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(key)
    setError(null)
    setNotice("")
    try {
      const result = await action()
      if (!result.success) {
        setError(result.error || "Unable to save. Please try again.")
        return false
      }
      setNotice(done)
      router.refresh()
      return true
    } catch {
      setError("Unable to confirm the change. Reload the page before retrying.")
      return false
    } finally {
      inFlight.current = false
      setBusy(null)
    }
  }

  const save = async () => {
    const parsed = bankAccountSchema.safeParse(draft)
    if (!parsed.success) {
      setError(parsed.error.issues[0].message)
      return
    }
    const input = parsed.data as unknown as BankAccountInput
    const accountId = editing
    const saved = accountId !== null && accountId !== "new" && draftVersion !== null
      ? await run("form", () => updateArtistBankAccount(artistId, accountId, input, draftVersion), "Bank account saved.")
      : await run("form", () => createArtistBankAccount(artistId, input), "Bank account added.")
    if (saved) setEditing(null)
  }

  const locked = busy !== null
  return (
    <section aria-labelledby="artist-bank-accounts-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {heading}
        {canEdit && editing === null && <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => open(null)}>Add bank account</Button>}
      </div>
      <p className="text-sm text-muted-foreground">
        Used on this artist&apos;s contracts. All members can read them; only a workspace master or admin can change them.
        Accounts are never deleted: archive one that is no longer used. Every change is recorded.
      </p>
      <p role="status" aria-live="polite" className="text-sm text-foreground">{notice}</p>
      {accounts.length === 0 && editing === null && <p className="text-sm text-muted-foreground">No bank accounts recorded.</p>}
      {accounts.length > 0 && (
        <ul aria-label="Bank accounts" className="divide-y divide-border rounded-lg border border-border">
          {accounts.map(account => {
            const archived = account.archived_at !== null
            const name = accountName(account)
            return (
              <li key={account.id} className="flex min-w-0 flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className={`min-w-0 space-y-2 ${archived ? "text-muted-foreground" : "text-foreground"}`}>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <span className="break-words">{name}</span>
                    <Badge variant="secondary">{account.currency}</Badge>
                    {archived && <Badge variant="outline">Archived</Badge>}
                  </p>
                  <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                    {BANK_ACCOUNT_FIELDS.filter(field => field.key !== "label" && account[field.key]).map(field => (
                      <div key={field.key} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{field.label}</dt>
                        <dd className="whitespace-pre-line break-words">{field.kind === "code" ? formatBankCode(account[field.key]!) : account[field.key]}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                {canEdit && editing === null && (
                  <div className="flex flex-wrap gap-2">
                    {!archived && <Button type="button" size="sm" variant="outline" disabled={locked} aria-label={`Edit ${name}`} onClick={() => open(account)}>Edit</Button>}
                    <Button type="button" size="sm" variant="outline" disabled={locked} aria-label={`${archived ? "Restore" : "Archive"} ${name}`}
                      onClick={() => run(account.id, () => setArtistBankAccountArchived(artistId, account.id, !archived), archived ? "Bank account restored." : "Bank account archived.")}>
                      {busy === account.id ? "Saving..." : archived ? "Restore" : "Archive"}
                    </Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {editing !== null && (
        <form aria-label={editing === "new" ? "New bank account" : "Edit bank account"} noValidate className="space-y-4 rounded-lg border border-border p-4"
          onSubmit={event => { event.preventDefault(); void save() }}>
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="bank-account-currency" className={labelClass}>Currency</label>
              <select id="bank-account-currency" value={draft.currency} disabled={locked} className={selectClass}
                onChange={event => setDraft(current => ({ ...current, currency: event.target.value }))}>
                {BANK_ACCOUNT_CURRENCIES.map(currency => <option key={currency} value={currency}>{currency}</option>)}
              </select>
            </div>
            {BANK_ACCOUNT_FIELDS.map(field => {
              const id = `bank-account-${field.key.replaceAll("_", "-")}`
              const common = {
                id, value: draft[field.key], disabled: locked, maxLength: field.kind === "code" ? undefined : field.max,
                "aria-describedby": "hint" in field ? `${id}-hint` : undefined,
                onChange: (event: { target: { value: string } }) => setDraft(current => ({ ...current, [field.key]: event.target.value })),
              }
              return (
                <div key={field.key} className={`min-w-0 ${field.kind === "multiline" ? "sm:col-span-2" : ""}`}>
                  <label htmlFor={id} className={labelClass}>{field.label}{"required" in field ? "" : " (optional)"}</label>
                  {field.kind === "multiline"
                    ? <Textarea {...common} className="min-h-[72px] min-w-0 text-sm" />
                    : <Input {...common} type="text" autoComplete="off" spellCheck={false} className="h-9 min-w-0 text-sm" />}
                  {"hint" in field && <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{field.hint}</p>}
                </div>
              )
            })}
          </div>
          <p className="text-xs text-muted-foreground">Enter an IBAN or an account number. Spaces are removed when saving.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={locked}>{busy === "form" ? "Saving..." : editing === "new" ? "Add bank account" : "Save bank account"}</Button>
            <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => { setEditing(null); setError(null) }}>Cancel</Button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {changes.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-foreground">Change history ({changes.length === 50 ? "latest 50" : changes.length})</summary>
          <ul aria-label="Bank account change history" className="mt-2 space-y-1 text-muted-foreground">
            {changes.map(change => {
              const account = accounts.find(item => item.id === change.account_id)
              return (
                <li key={change.id}>
                  {change.at.slice(0, 10)} · {BANK_CHANGE_LABELS[change.action]} · {account ? accountName(account) : "Account"}
                  {change.fields.length > 0 ? ` · ${change.fields.join(", ")}` : ""}
                </li>
              )
            })}
          </ul>
        </details>
      )}
    </section>
  )
}
