import { z } from "zod"

// Agency legal profile and artist bank accounts (migration 013, request ARCH-20261123-contracts-email
// phase 1, options A + E1). Pure definitions shared by the forms and the server actions. Every
// limit mirrors a CHECK in migrations/013_booking_contracts.sql; the database also decides who
// may write (an active master or admin). Blank optional text is stored as NULL.

type FieldKind = "text" | "multiline" | "email" | "code"
type FieldDef = { key: string; label: string; max: number; kind: FieldKind; required?: true; hint?: string }

export const LEGAL_PROFILE_FIELDS = [
  { key: "legal_name", label: "Legal name", max: 200, kind: "text", required: true },
  { key: "trading_name", label: "Trading name", max: 200, kind: "text" },
  { key: "address", label: "Registered address", max: 500, kind: "multiline" },
  { key: "vat_id", label: "VAT / tax ID", max: 50, kind: "text" },
  { key: "signatory_name", label: "Signatory name", max: 200, kind: "text" },
  { key: "signatory_role", label: "Signatory role", max: 200, kind: "text" },
  { key: "contact_email", label: "Contact email", max: 254, kind: "email" },
  { key: "governing_law", label: "Governing law", max: 200, kind: "text" },
  { key: "court_seat", label: "Court seat", max: 200, kind: "text" },
  { key: "contract_prefix", label: "Contract number prefix", max: 12, kind: "code", required: true, hint: "2 to 12 letters or digits. Contracts are numbered PREFIX-YEAR-001." },
] as const satisfies readonly FieldDef[]

export const LEGAL_PROFILE_BANK_FIELDS = [
  { key: "bank_holder", label: "Account holder", max: 200, kind: "text" },
  { key: "bank_name", label: "Bank name", max: 200, kind: "text" },
  { key: "bank_address", label: "Bank address", max: 500, kind: "multiline" },
  { key: "bank_iban", label: "IBAN", max: 34, kind: "code" },
  { key: "bank_account_number", label: "Account number", max: 34, kind: "code" },
  { key: "bank_routing_code", label: "Routing / sort code", max: 34, kind: "code" },
  { key: "bank_bic", label: "BIC / SWIFT", max: 11, kind: "code" },
] as const satisfies readonly FieldDef[]

export const BANK_ACCOUNT_CURRENCIES = ["EUR", "USD", "GBP"] as const
export type BankAccountCurrency = (typeof BANK_ACCOUNT_CURRENCIES)[number]

export const BANK_ACCOUNT_FIELDS = [
  { key: "label", label: "Label", max: 100, kind: "text", hint: "For example: Main EUR account" },
  { key: "holder", label: "Account holder", max: 200, kind: "text", required: true },
  { key: "bank_name", label: "Bank name", max: 200, kind: "text" },
  { key: "bank_address", label: "Bank address", max: 500, kind: "multiline" },
  { key: "iban", label: "IBAN", max: 34, kind: "code" },
  { key: "account_number", label: "Account number", max: 34, kind: "code" },
  { key: "routing_code", label: "Routing / sort code", max: 34, kind: "code" },
  { key: "bic", label: "BIC / SWIFT", max: 11, kind: "code" },
  { key: "notes", label: "Notes", max: 1000, kind: "multiline" },
] as const satisfies readonly FieldDef[]

type KeysOf<T extends readonly FieldDef[]> = T[number]["key"]
export type LegalProfileKey = KeysOf<typeof LEGAL_PROFILE_FIELDS> | KeysOf<typeof LEGAL_PROFILE_BANK_FIELDS>
export type BankAccountKey = KeysOf<typeof BANK_ACCOUNT_FIELDS>

export type LegalProfile = { legal_name: string; contract_prefix: string }
  & { [K in Exclude<LegalProfileKey, "legal_name" | "contract_prefix">]: string | null }
  & { updated_at: string }
export type LegalProfileDraft = Record<LegalProfileKey, string>

export type ArtistBankAccount = { id: string; currency: BankAccountCurrency; holder: string }
  & { [K in Exclude<BankAccountKey, "holder">]: string | null }
  & { archived_at: string | null; updated_at: string }
export type BankAccountDraft = Record<BankAccountKey, string> & { currency: string }

export const BANK_CHANGE_ACTIONS = ["insert", "update", "archive", "unarchive"] as const
export type BankChangeAction = (typeof BANK_CHANGE_ACTIONS)[number]
export const BANK_CHANGE_LABELS: Record<BankChangeAction, string> = {
  insert: "Added", update: "Changed", archive: "Archived", unarchive: "Restored",
}
/** One row of the append-only change log as the artist page shows it: what changed, never the values. */
export type BankAccountChange = { id: string; account_id: string; action: BankChangeAction; at: string; fields: string[] }

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
const blankToNull = (value: string) => value === "" ? null : value
/** Bank codes are stored without spaces and upper-case, so the same number is one value. */
const compactCode = (value: string) => value.replace(/\s+/g, "").toUpperCase()

function fieldSchema(field: FieldDef) {
  const text = z.string(`${field.label} is required`)
    .transform(value => field.kind === "code" ? compactCode(value) : value.trim())
    .refine(value => !CONTROL.test(value), `${field.label} contains characters that cannot be saved`)
    .refine(value => value.length <= field.max, `${field.label} must be at most ${field.max} characters`)
  if (field.required) return text.refine(value => value.length > 0, `${field.label} is required`)
  const optional = field.kind === "email"
    ? text.refine(value => value === "" || z.string().email().safeParse(value).success, `Enter a valid ${field.label.toLowerCase()}`)
    : text
  return optional.nullable().optional().transform(value => blankToNull(value ?? ""))
}
const shape = (fields: readonly FieldDef[]) => Object.fromEntries(fields.map(field => [field.key, fieldSchema(field)]))

export const legalProfileSchema = z.object(shape([...LEGAL_PROFILE_FIELDS, ...LEGAL_PROFILE_BANK_FIELDS])).strict()
  .refine(profile => /^[A-Z0-9]{2,12}$/.test(String(profile.contract_prefix)), {
    path: ["contract_prefix"], message: "Contract number prefix must be 2 to 12 letters or digits",
  })

export const bankAccountSchema = z.object({
  ...shape(BANK_ACCOUNT_FIELDS),
  currency: z.enum(BANK_ACCOUNT_CURRENCIES, "Choose EUR, USD or GBP"),
}).strict().refine(account => {
  const values = account as Record<string, unknown>
  return values.iban != null || values.account_number != null
}, {
  path: ["iban"], message: "Enter an IBAN or an account number",
})

export type LegalProfileInput = { legal_name: string; contract_prefix: string } & { [K in Exclude<LegalProfileKey, "legal_name" | "contract_prefix">]: string | null }
export type BankAccountInput = { currency: BankAccountCurrency; holder: string } & { [K in Exclude<BankAccountKey, "holder">]: string | null }

export function legalProfileDraft(profile: LegalProfile | null): LegalProfileDraft {
  return Object.fromEntries([...LEGAL_PROFILE_FIELDS, ...LEGAL_PROFILE_BANK_FIELDS]
    .map(field => [field.key, profile?.[field.key] ?? ""])) as LegalProfileDraft
}
export function bankAccountDraft(account: ArtistBankAccount | null): BankAccountDraft {
  return {
    ...Object.fromEntries(BANK_ACCOUNT_FIELDS.map(field => [field.key, account?.[field.key] ?? ""])) as Record<BankAccountKey, string>,
    currency: account?.currency ?? "EUR",
  }
}

/** "IT60 X054 2811 1010 0000 0123 456": groups of four, display only. */
export function formatBankCode(value: string): string {
  return value.replace(/(.{4})(?=.)/g, "$1 ")
}

const BANK_FIELD_LABELS: Record<string, string> = {
  ...Object.fromEntries(BANK_ACCOUNT_FIELDS.map(field => [field.key, field.label])), currency: "Currency",
}
/** Labels of the account fields that differ between two log snapshots. Values are never returned. */
export function changedBankFields(before: unknown, after: unknown): string[] {
  const a = before && typeof before === "object" ? before as Record<string, unknown> : {}
  const b = after && typeof after === "object" ? after as Record<string, unknown> : {}
  return Object.keys(BANK_FIELD_LABELS).filter(key => (a[key] ?? null) !== (b[key] ?? null)).map(key => BANK_FIELD_LABELS[key])
}
