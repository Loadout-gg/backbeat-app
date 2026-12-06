"use server"

import { revalidatePath } from "next/cache"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/server"
import { getCurrentWorkspaceId } from "./workspace"
import { bookingIdSchema } from "@/lib/booking-validation"
import {
  BANK_ACCOUNT_FIELDS, BANK_CHANGE_ACTIONS, LEGAL_PROFILE_BANK_FIELDS, LEGAL_PROFILE_FIELDS, bankAccountSchema, changedBankFields,
  legalProfileSchema,
  type ArtistBankAccount, type BankAccountChange, type BankAccountInput, type BankChangeAction, type LegalProfile, type LegalProfileInput,
} from "@/lib/contract-settings"

// Agency legal profile and artist bank accounts (migration 013). Every call uses the session
// client: row-level security decides who reads (active members) and who writes (an active
// master or admin). Explicit columns; fixed error copy; only SQLSTATEs are logged. Bank values
// are never logged, and the change log is returned as "which fields changed", never as values.

const PROFILE_COLUMNS = [...LEGAL_PROFILE_FIELDS, ...LEGAL_PROFILE_BANK_FIELDS].map(field => field.key).join(",") + ",updated_at"
const ACCOUNT_COLUMNS = "id,currency," + BANK_ACCOUNT_FIELDS.map(field => field.key).join(",") + ",archived_at,updated_at"
const CHANGE_LIMIT = 50

const NOT_ALLOWED = "Only a workspace master or admin can change this."
const SAVE_FAILED = "Unable to save. Please try again."
const LOAD_FAILED = "Unable to load. Please try again."
const CHANGED_ELSEWHERE = "This was changed in the meantime. Reload the page and try again."

/** `available: false`: migration 013 is not on this database yet, so the feature does not exist here. */
export type LegalProfileState =
  | { available: false }
  | { available: true; canEdit: boolean; profile: LegalProfile | null }
export type ArtistBankAccountsState =
  | { available: false }
  | { available: true; canEdit: boolean; accounts: ArtistBankAccount[]; changes: BankAccountChange[] }
type Result = { success: boolean; error?: string }

type ProviderError = { code?: string | null } | null
/** PostgREST / PostgreSQL "no such table or function": 013 not applied. */
const missingObject = (error: ProviderError) => error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "PGRST202" || error?.code === "42883"

async function session(): Promise<{ supabase: SupabaseClient; workspaceId: string } | null> {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return null
  return { supabase, workspaceId: await getCurrentWorkspaceId() }
}

/** Asks the database whether the session user may write contract settings. Display only: RLS decides. */
async function canEdit(supabase: SupabaseClient, workspaceId: string): Promise<boolean | "missing"> {
  const { data, error } = await supabase.rpc("backbeat_contract_admin", { target_workspace: workspaceId })
  if (error) return missingObject(error) ? "missing" : false
  return data === true
}

export async function getLegalProfile(): Promise<LegalProfileState> {
  const scope = await session()
  if (!scope) throw new Error("Not authenticated")
  const { supabase, workspaceId } = scope
  const { data, error } = await supabase.from("workspace_legal_profiles").select(PROFILE_COLUMNS)
    .eq("workspace_id", workspaceId).maybeSingle()
  if (error) {
    if (missingObject(error)) return { available: false }
    console.error("Error loading legal profile:", { code: error.code ?? "unknown" })
    throw new Error(LOAD_FAILED)
  }
  const editor = await canEdit(supabase, workspaceId)
  if (editor === "missing") return { available: false }
  return { available: true, canEdit: editor, profile: data as unknown as LegalProfile | null }
}

/**
 * Creates or updates the one legal profile of the workspace. `expectedUpdatedAt` is the
 * `updated_at` the form was loaded with (null = no profile yet): a profile saved by someone
 * else in the meantime is not overwritten.
 */
export async function saveLegalProfile(input: LegalProfileInput, expectedUpdatedAt: string | null): Promise<Result> {
  const validation = legalProfileSchema.safeParse(input)
  if (!validation.success) return { success: false, error: validation.error.issues[0].message }
  const scope = await session()
  if (!scope) return { success: false, error: "Not authenticated" }
  const { supabase, workspaceId } = scope
  const values = validation.data as unknown as LegalProfileInput
  const write = expectedUpdatedAt === null
    ? supabase.from("workspace_legal_profiles").insert({ ...values, workspace_id: workspaceId }).select("workspace_id")
    : supabase.from("workspace_legal_profiles").update(values).eq("workspace_id", workspaceId).eq("updated_at", expectedUpdatedAt).select("workspace_id")
  const { data, error } = await write
  if (error) {
    console.error("Error saving legal profile:", { code: error.code ?? "unknown" })
    if (error.code === "42501") return { success: false, error: NOT_ALLOWED }
    if (error.code === "23505") return { success: false, error: CHANGED_ELSEWHERE }
    return { success: false, error: SAVE_FAILED }
  }
  if (!Array.isArray(data) || data.length !== 1) {
    // No row back: refused by row-level security, or changed since the form was loaded.
    const editor = await canEdit(supabase, workspaceId)
    return { success: false, error: editor === true ? CHANGED_ELSEWHERE : NOT_ALLOWED }
  }
  revalidatePath("/dashboard/settings")
  return { success: true }
}

export async function getArtistBankAccounts(artistId: string): Promise<ArtistBankAccountsState> {
  if (!bookingIdSchema.safeParse(artistId).success) throw new Error("Invalid artist ID")
  const scope = await session()
  if (!scope) throw new Error("Not authenticated")
  const { supabase, workspaceId } = scope
  const [accounts, changes] = await Promise.all([
    supabase.from("artist_bank_accounts").select(ACCOUNT_COLUMNS)
      .eq("workspace_id", workspaceId).eq("artist_id", artistId)
      .order("archived_at", { ascending: true, nullsFirst: true }).order("created_at", { ascending: true }).order("id", { ascending: true }),
    supabase.from("artist_bank_account_changes").select("id,account_id,action,at,before,after")
      .eq("workspace_id", workspaceId).eq("artist_id", artistId)
      .order("id", { ascending: false }).limit(CHANGE_LIMIT),
  ])
  if (missingObject(accounts.error) || missingObject(changes.error)) return { available: false }
  if (accounts.error || changes.error) {
    console.error("Error loading artist bank accounts:", { code: accounts.error?.code ?? changes.error?.code ?? "unknown" })
    throw new Error(LOAD_FAILED)
  }
  const editor = await canEdit(supabase, workspaceId)
  if (editor === "missing") return { available: false }
  type LogRow = { id: number | string; account_id: string; action: string; at: string; before: unknown; after: unknown }
  return {
    available: true,
    canEdit: editor,
    accounts: (accounts.data ?? []) as unknown as ArtistBankAccount[],
    changes: ((changes.data ?? []) as unknown as LogRow[])
      .filter(row => (BANK_CHANGE_ACTIONS as readonly string[]).includes(row.action))
      .map(row => ({
        id: String(row.id), account_id: row.account_id, action: row.action as BankChangeAction, at: row.at,
        fields: row.action === "update" ? changedBankFields(row.before, row.after) : [],
      })),
  }
}

function accountFailure(error: ProviderError): Result {
  console.error("Error saving artist bank account:", { code: error?.code ?? "unknown" })
  if (error?.code === "42501") return { success: false, error: NOT_ALLOWED }
  if (error?.code === "23503") return { success: false, error: "Artist not found" }
  return { success: false, error: SAVE_FAILED }
}

async function oneRow(supabase: SupabaseClient, workspaceId: string, data: unknown): Promise<Result> {
  if (Array.isArray(data) && data.length === 1) return { success: true }
  const editor = await canEdit(supabase, workspaceId)
  return { success: false, error: editor === true ? CHANGED_ELSEWHERE : NOT_ALLOWED }
}

export async function createArtistBankAccount(artistId: string, input: BankAccountInput): Promise<Result> {
  if (!bookingIdSchema.safeParse(artistId).success) return { success: false, error: "Artist not found" }
  const validation = bankAccountSchema.safeParse(input)
  if (!validation.success) return { success: false, error: validation.error.issues[0].message }
  const scope = await session()
  if (!scope) return { success: false, error: "Not authenticated" }
  const { supabase, workspaceId } = scope
  const { data, error } = await supabase.from("artist_bank_accounts")
    .insert({ ...(validation.data as unknown as BankAccountInput), workspace_id: workspaceId, artist_id: artistId }).select("id")
  if (error) return accountFailure(error)
  const result = await oneRow(supabase, workspaceId, data)
  if (result.success) revalidatePath(`/dashboard/artists/${artistId}`)
  return result
}

/** Full replacement of one account's details. `expectedUpdatedAt` guards against a concurrent change. */
export async function updateArtistBankAccount(artistId: string, accountId: string, input: BankAccountInput, expectedUpdatedAt: string): Promise<Result> {
  if (!bookingIdSchema.safeParse(artistId).success || !bookingIdSchema.safeParse(accountId).success) return { success: false, error: "Bank account not found" }
  const validation = bankAccountSchema.safeParse(input)
  if (!validation.success) return { success: false, error: validation.error.issues[0].message }
  const scope = await session()
  if (!scope) return { success: false, error: "Not authenticated" }
  const { supabase, workspaceId } = scope
  const { data, error } = await supabase.from("artist_bank_accounts").update(validation.data as unknown as BankAccountInput)
    .eq("workspace_id", workspaceId).eq("artist_id", artistId).eq("id", accountId).eq("updated_at", expectedUpdatedAt).select("id")
  if (error) return accountFailure(error)
  const result = await oneRow(supabase, workspaceId, data)
  if (result.success) revalidatePath(`/dashboard/artists/${artistId}`)
  return result
}

/** Archives or restores an account. Accounts are never deleted; an archived one cannot be put on a new contract. */
export async function setArtistBankAccountArchived(artistId: string, accountId: string, archived: boolean): Promise<Result> {
  if (!bookingIdSchema.safeParse(artistId).success || !bookingIdSchema.safeParse(accountId).success) return { success: false, error: "Bank account not found" }
  if (typeof archived !== "boolean") return { success: false, error: SAVE_FAILED }
  const scope = await session()
  if (!scope) return { success: false, error: "Not authenticated" }
  const { supabase, workspaceId } = scope
  let query = supabase.from("artist_bank_accounts").update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("workspace_id", workspaceId).eq("artist_id", artistId).eq("id", accountId)
  // Only the state change the member asked for: archiving an archived account writes nothing.
  query = archived ? query.is("archived_at", null) : query.not("archived_at", "is", null)
  const { data, error } = await query.select("id")
  if (error) return accountFailure(error)
  const result = await oneRow(supabase, workspaceId, data)
  if (result.success) revalidatePath(`/dashboard/artists/${artistId}`)
  return result
}
