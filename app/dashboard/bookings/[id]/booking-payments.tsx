"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RetryButton } from "@/components/retry-button";
import { OPERATIONAL_DATE_RANGE, dateRangeIssue, incompleteDateTimeField, incompleteDateTimeMessage } from "@/lib/calendar-date";
import { createBookingPayment, fillBookingPaymentDetail, markBookingPaymentPaidToday, voidBookingPayment } from "@/lib/actions/booking-payments";
import type { BookingPaymentReceipts } from "@/lib/actions/booking-payment-receipts";
import { ReceiptDownloadButton, ReceiptUploadButton, ReceiptVoidControl } from "@/components/dashboard/payment-receipt-controls";
import {
  RECEIPT_MEDIA_TYPE_LABELS, RECEIPT_MISSING_LABEL, RECEIPT_REQUIRED_MESSAGE, formatReceiptSize, receiptedPaymentIds,
} from "@/lib/payment-receipt-file";
import { BOOKING_FEE_CURRENCIES, formatBookingFeeInput, type BookingFeeCurrency } from "@/lib/booking-fee";
import { createClient } from "@/lib/supabase/client";
import { WORKSPACE_UNAVAILABLE_MESSAGE, WORKSPACE_UNAVAILABLE_NOTHING_SAVED_MESSAGE } from "@/lib/workspace-unavailable";
import { clearPaymentDrafts, readPaymentDraft, subscribePaymentDraftLogout, subscribePaymentDrafts, writePaymentDraft } from "@/lib/payment-draft-storage";
import {
  COMMISSION_MODE_LABELS, MAX_PAYMENT_NOTE_LENGTH, MAX_PAYMENT_VOID_REASON_LENGTH, PAYMENT_ALREADY_CLOSED_MESSAGE, PAYMENT_CURRENCY_PENDING_MESSAGE, PAYMENT_KINDS, PAYMENT_KIND_LABELS, PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_NEEDS_FEE_MESSAGE, PAYMENT_PAYEES, PAYMENT_PAYEE_LABELS,
  bookingFinanceTotals, bookingPayeeTotals, formatCommissionValue, formatMinorAmount, parseMoneyAmount, paymentCountsAsPaid,
  type BookingCommission, type BookingPayment, type PaymentDetail, type PaymentKind, type PaymentMethod, type PaymentPayee,
} from "@/lib/booking-finance";

interface BookingPaymentsProps {
  bookingId: string;
  /** Saved fee and commission (server copy). Totals never use unsaved drafts. */
  feeMinor: number | null;
  feeCurrency: BookingFeeCurrency | null;
  commission: BookingCommission | null;
  /** Null when the payments read failed: shown as an error, never as "no payments". */
  payments: readonly BookingPayment[] | null;
  /**
   * Receipts (migration 014). Omitted or `{ enabled: false }`: the feature is off and a paid date
   * alone means paid. Null: the receipts read failed, so no payment is shown as paid and no totals.
   */
  receipts?: BookingPaymentReceipts | null;
  /** Server "today" (configured calendar zone); without it there is no overdue flag or quick "paid today". */
  today?: string;
  /** Editor state owned by the booking editor, so it survives this panel unmounting on a tab change. */
  state: BookingPaymentsState;
  /**
   * The fee currency draft differs from the saved currency. A new payment would be recorded in
   * the saved currency and then lock the fee currency at the unsaved draft, so none is recorded.
   */
  currencyChangePending?: boolean;
}

/**
 * A new payment, or a correction that replaces `replaces`. `operationId` is the id the payment
 * will have and the server's idempotency key; it is created once per draft and never changes.
 */
type DraftFields = {
  kind: PaymentKind; amount: string; dueOn: string; paidOn: string; note: string;
  /** Migration 018. Empty = not recorded. */
  method: PaymentMethod | ""; payee: PaymentPayee | "";
};
type Draft = DraftFields & {
  currency: BookingFeeCurrency; operationId: string; replaces: string | null;
  /**
   * Correction only (BF01, migration 015): `updated_at` of the payment being corrected, exactly
   * as the server returned it when the draft was opened or last loaded. Sent back untouched.
   */
  replacesVersion: string | null;
  /** Correction only: that payment's fields at the same moment, to tell which ones the user changed. */
  base: DraftFields | null;
  /**
   * The fields of every distinct request actually sent with `operationId`, oldest first. If a
   * response is lost but the payment was recorded, the attempt it holds is found among these and
   * only fields edited after it are local edits: the recorded payment may have changed elsewhere
   * since (for example, paid by a colleague), and a retry with other fields may have been refused.
   */
  sent: DraftFields[] | null;
};
const EMPTY_DRAFT = { kind: "deposit", amount: "", dueOn: "", paidOn: "", note: "", method: "", payee: "", replaces: null, replacesVersion: null, base: null, sent: null } as const;
const DRAFT_FIELDS = ["kind", "amount", "dueOn", "paidOn", "note", "method", "payee"] as const;
/** Fields that may be empty when recorded and filled later by someone else, without a correction. */
const FILLABLE_FIELDS = ["paidOn", "method", "payee"] as const;
/** A recorded payment as the editor fields show it. */
function paymentFields(payment: BookingPayment): DraftFields {
  return {
    kind: payment.kind, amount: formatBookingFeeInput(payment.amount_minor, payment.currency),
    dueOn: payment.due_on ?? "", paidOn: payment.paid_on ?? "", note: payment.note ?? "",
    method: payment.method ?? "", payee: payment.payee ?? "",
  };
}
/**
 * Puts a correction draft on the payment as it is now. A field the user changed keeps the
 * user's value; a field left as it was opened takes the current value, so a paid date recorded
 * elsewhere is not dropped by a note-only correction. A draft stored before versions existed has
 * no baseline: its paid date, method and payee follow the payment and the other fields keep what
 * was typed.
 */
function rebaseDraft(draft: Draft, current: BookingPayment): Draft {
  const now = paymentFields(current);
  const next = { ...draft, replacesVersion: current.updated_at, base: now };
  for (const field of DRAFT_FIELDS) {
    const changed = draft.base ? draft[field] !== draft.base[field] : !FILLABLE_FIELDS.some((fillable) => fillable === field);
    if (!changed) Object.assign(next, { [field]: now[field] });
  }
  return next;
}
/** The editor fields of a draft. */
function draftFields(draft: Draft): DraftFields {
  return { kind: draft.kind, amount: draft.amount, dueOn: draft.dueOn, paidOn: draft.paidOn, note: draft.note, method: draft.method, payee: draft.payee };
}
/**
 * Fields other than the paid date in which editor values differ from a recorded payment,
 * normalized as the server does. The paid date is left out: a difference there cannot be told
 * apart from a payment made elsewhere. A method or payee left empty is compatible with a recorded
 * one, which may have been filled since; a value that was entered never changes on the payment.
 */
function differsFromRecorded(fields: DraftFields, currency: BookingFeeCurrency, recorded: BookingPayment): (keyof DraftFields)[] {
  const amount = parseMoneyAmount(fields.amount, currency, "payment amount", true);
  const differs: Record<Exclude<keyof DraftFields, "paidOn">, boolean> = {
    kind: fields.kind !== recorded.kind,
    amount: !amount.success || amount.data !== recorded.amount_minor,
    dueOn: (fields.dueOn || null) !== recorded.due_on,
    note: (fields.note.trim() || null) !== recorded.note,
    method: fields.method !== "" && fields.method !== recorded.method,
    payee: fields.payee !== "" && fields.payee !== recorded.payee,
  };
  return DRAFT_FIELDS.filter((field) => field !== "paidOn" && differs[field]);
}
/**
 * The fields edited in this page after the request the recorded payment holds, for a draft
 * whose payment is already recorded (lost response). That request is the sent attempt matching
 * the payment (the fields that can be filled later aside; the one matching most of them first);
 * a field is edited when
 * the draft differs from it, whatever the payment holds now. A retry refused because its fields
 * differ from the recorded ones therefore never counts as saved. Without a matching attempt
 * (a draft stored before `sent` existed) the draft itself is compared with the payment.
 */
function editsAfterSend(draft: Draft, recorded: BookingPayment): (keyof DraftFields)[] {
  const matching = (draft.sent ?? []).filter((attempt) => differsFromRecorded(attempt, draft.currency, recorded).length === 0);
  const now = paymentFields(recorded);
  const exact = (attempt: DraftFields) => FILLABLE_FIELDS.filter((field) => attempt[field] === now[field]).length;
  const held = matching.reduce<DraftFields | undefined>((best, attempt) => best && exact(best) >= exact(attempt) ? best : attempt, undefined);
  if (held) return DRAFT_FIELDS.filter((field) => draft[field] !== held[field]);
  return differsFromRecorded(draftFields(draft), draft.currency, recorded);
}
type VoidDraft = { paymentId: string; reason: string };
/** An empty method or payee being filled on a recorded payment. */
type FillDraft = { paymentId: string; field: PaymentDetail["field"]; value: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Legacy records omit this exact owner/workspace/booking tuple and cannot be adopted.
function parseStoredDraft(raw: string | null, scope: string | null): Draft | null {
  if (!raw || !scope) return null;
  try {
    const value = JSON.parse(raw) as Partial<Draft & { scope: string }> | null;
    const text = (field: unknown) => typeof field === "string" ? field : null;
    if (!value || value.scope !== scope || !UUID.test(text(value.operationId) ?? "") || !PAYMENT_KINDS.includes(value.kind as PaymentKind)) return null;
    const currency = BOOKING_FEE_CURRENCIES.find((code) => code === value.currency);
    if (!currency) return null;
    const replaces = value.replaces == null ? null : text(value.replaces);
    if (value.replaces != null && (replaces === null || !UUID.test(replaces))) return null;
    const fields = [value.amount, value.dueOn, value.paidOn, value.note].map(text);
    if (fields.some((field) => field === null)) return null;
    const [amount, dueOn, paidOn, note] = fields as string[];
    // Absent in a draft stored before 018: nothing was entered. Any other value is not ours.
    const details = (raw: { method?: unknown; payee?: unknown }): Pick<DraftFields, "method" | "payee"> | null => {
      const method = raw.method === undefined || raw.method === "" ? "" : PAYMENT_METHODS.find((option) => option === raw.method);
      const payee = raw.payee === undefined || raw.payee === "" ? "" : PAYMENT_PAYEES.find((option) => option === raw.payee);
      return method === undefined || payee === undefined ? null : { method, payee };
    };
    const own = details(value);
    if (!own) return null;
    // A correction stored before 015 has neither: it is kept, and Save asks to load the payment first.
    // Nor does one stored before 018 count as checked: it never showed the payment's method and
    // payee, so saving it as is could drop them.
    const replacesVersion = replaces === null || value.method === undefined || value.payee === undefined ? null : text(value.replacesVersion);
    const fieldsOf = (raw: unknown): DraftFields | null => {
      const object = raw as Partial<DraftFields> | null | undefined;
      const filled = object && typeof object === "object" ? details(object) : null;
      return object && filled && PAYMENT_KINDS.includes(object.kind as PaymentKind)
        && [object.amount, object.dueOn, object.paidOn, object.note].every((field) => typeof field === "string")
        ? { kind: object.kind!, amount: object.amount!, dueOn: object.dueOn!, paidOn: object.paidOn!, note: object.note!, ...filled } : null;
    };
    const base = replaces === null ? null : fieldsOf(value.base);
    // A draft stored before `sent` existed has none: it is reconciled with the recorded payment.
    const attempts = Array.isArray(value.sent) ? value.sent.map(fieldsOf) : [fieldsOf(value.sent)];
    const sent = attempts.length > 0 && attempts.every((attempt) => attempt !== null) ? attempts as DraftFields[] : null;
    return { kind: value.kind as PaymentKind, amount, currency, dueOn, paidOn, note, ...own, operationId: value.operationId!, replaces, replacesVersion, base, sent };
  } catch {
    return null;
  }
}
const PAYMENT_SAVED_DIFFERENTLY_MESSAGE =
  "This payment was already saved with other details. Your changes are kept below as a correction of it: save to replace it, or cancel to keep it as saved.";
const PAYMENT_CORRECTION_UNVERSIONED_MESSAGE =
  "This correction was opened before an update and cannot be checked against the current payment. Nothing was saved and your draft is kept. Load the current payment, check it, then save again.";
// Without the payments list an earlier lost save of this draft cannot be ruled out (F47).
const PAYMENT_CORRECTION_UNVERSIONED_UNLISTED_MESSAGE =
  "This correction was opened before an update and cannot be checked, because payments could not be loaded. Nothing was saved in this attempt and your draft is kept; an earlier attempt may already have been saved. Load the current payment, check it, then save again.";
const PAYMENT_CURRENT_LOADED_NOTICE =
  "Current payment loaded. Fields you had not changed now show its current values (for example, the paid date). Check the correction, then save it.";
const PAYMENT_DRAFT_CURRENCY_CHANGED_MESSAGE =
  "The booking’s saved currency changed. Cancel this draft before starting a new payment. The amount has not been converted.";
const PAYMENT_PAID_DATE_NOT_CARRIED =
  " The paid date shows the saved payment's: a paid date changed after the lost save is not carried over. To change it, set it again in this correction.";
const PAYMENT_PAID_DATE_NOT_SAVED =
  " A paid date changed after that save was not saved. To change it, correct the payment.";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fieldClass = "h-9 min-w-0 text-sm";
const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const labelClass = "mb-1.5 block text-xs font-medium text-foreground";
type DraftGeneration = { scope: string | null };
type DraftLease = { scope: string; generation: DraftGeneration };

/**
 * Draft, in-flight and feedback state of the payments panel. The booking editor calls this
 * hook and hands the result down: the Financial tab panel unmounts when another tab is
 * selected, and neither an unsaved payment draft nor a pending request may be lost with it.
 */
export function useBookingPaymentsState(ownerId: string | null | undefined, workspaceId: string, bookingId: string, payments?: readonly BookingPayment[] | null) {
  const router = useRouter();
  const scope = ownerId && workspaceId && bookingId ? JSON.stringify([ownerId, workspaceId, bookingId]) : null;
  // A scope that disappears and then returns must be confirmed again. A tuple alone
  // cannot identify which visit its auth snapshot belongs to.
  const [generation, setGeneration] = useState<DraftGeneration>({ scope });
  if (generation.scope !== scope) setGeneration({ scope });
  const [lease, setLease] = useState<DraftLease | null>(null);
  const activeLease = useRef<DraftLease | null>(null);
  // The browser snapshot can confirm or invalidate the verified request owner; it cannot
  // choose who owns a draft. Never read sensitive storage before the two agree.
  useLayoutEffect(() => {
    if (!scope || generation.scope !== scope) return;
    let live = true;
    let loggingOut = false;
    let previousOwner: string | null | undefined;
    const publish = (next: DraftLease | null) => {
      activeLease.current = next;
      setLease(next);
    };
    const stopLogout = subscribePaymentDraftLogout(() => {
      loggingOut = true;
      publish(null);
    });
    let unsubscribe: (() => void) | undefined;
    try {
      const { data: { subscription } } = createClient().auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
        if (!live || loggingOut) return;
        const signedOut = event === "SIGNED_OUT";
        const browserOwner = signedOut ? null : session?.user?.id ?? null;
        if (browserOwner !== ownerId) publish(null);
        // The SDK registers this subscriber before initialization finishes. A real event
        // can arrive before INITIAL_SESSION; use the verified page owner as its starting point.
        const identityChanged = previousOwner === undefined
          ? event !== "INITIAL_SESSION" && browserOwner !== ownerId
          : previousOwner !== browserOwner;
        if (signedOut || identityChanged) clearPaymentDrafts();
        previousOwner = browserOwner;
        // Synchronous: the SDK may be holding its auth lock during this callback.
        if (browserOwner === ownerId && activeLease.current === null) publish({ scope, generation });
      });
      unsubscribe = () => subscription.unsubscribe();
    } catch {
      // A missing/failed browser client leaves recovery and edits closed.
    }
    return () => {
      live = false;
      activeLease.current = null;
      stopLogout();
      unsubscribe?.();
    };
  }, [ownerId, scope, generation]);

  const currentLease = generation.scope === scope && lease?.generation === generation ? lease : null;
  const scopeIsCurrent = () => currentLease !== null && activeLease.current === currentLease;
  // undefined: nothing chosen in this page yet, so the draft stored before a reload applies.
  const [localDraft, setLocalDraft] = useState<Draft | null | undefined>();
  const storedRaw = useSyncExternalStore(subscribePaymentDrafts, () => currentLease ? readPaymentDraft(bookingId) : null, () => null);
  const stored = useMemo(() => parseStoredDraft(storedRaw, scope), [storedRaw, scope]);
  const [voidDraft, setLocalVoidDraft] = useState<VoidDraft | null>(null);
  const [fillDraft, setLocalFillDraft] = useState<FillDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [noticeState, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // The confirmation is shown only once the refreshed payments and totals are rendered.
  const [refreshing, startRefresh] = useTransition();

  const inFlight = useRef<DraftLease | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  // Keys (operationId) of the correction draft that met a conflict, and of the one waiting for
  // the reloaded payment. Keyed, so neither can leak onto another draft.
  const [conflictKey, setConflictKey] = useState<string | null>(null);
  const [rebaseKey, setRebaseKey] = useState<string | null>(null);
  const [editorLease, setEditorLease] = useState<DraftLease | null>(null);
  if (editorLease !== currentLease) {
    setEditorLease(currentLease);
    setLocalDraft(undefined);
    setLocalVoidDraft(null);
    setLocalFillDraft(null);
    setFormError(null);
    setRowError(null);
    setNotice("");
    setBusy(null);
    setSavedKey(null);
    setConflictKey(null);
    setRebaseKey(null);
  }
  const candidate = !currentLease || editorLease !== currentLease ? null : localDraft !== undefined ? localDraft : stored;
  // The lost response did commit: a payment with the draft's key is in the booking.
  const recorded = candidate && busy === null
    ? payments?.find((payment) => payment.id === candidate.operationId.toLowerCase() && payment.currency === candidate.currency) ?? null : null;
  // BF01: what the draft sent is recorded. Only edits made after that send are local; a field
  // changed elsewhere since (a paid date) is the payment's, never the draft's. A paid date
  // edited after the send is not carried: changing it needs a fresh, intentional correction.
  const edits = candidate && recorded ? editsAfterSend(candidate, recorded) : [];
  const paidDateEdited = edits.includes("paidOn");
  const carried = edits.filter((field) => field !== "paidOn");
  const sameParent = !!candidate && !!recorded && (candidate.replaces?.toLowerCase() ?? null) === (recorded.replaces_payment_id ?? null);
  // Done when no other field was edited after the send: acknowledged, nothing is written again.
  const committed = !!candidate && !!recorded && sameParent && carried.length === 0;
  if (candidate && recorded && !committed) {
    // Adjusted during render: keep the edits as a correction of the recorded payment as it is
    // now (new key, its current version); every field not edited takes the recorded value.
    const now = paymentFields(recorded);
    const kept = Object.fromEntries(carried.map((field) => [field, candidate[field]])) as Partial<DraftFields>;
    setLocalDraft({ ...candidate, ...now, ...kept, operationId: crypto.randomUUID(), replaces: recorded.id, replacesVersion: recorded.updated_at, base: now, sent: null });
    setNotice("");
    setFormError(PAYMENT_SAVED_DIFFERENTLY_MESSAGE + (paidDateEdited ? PAYMENT_PAID_DATE_NOT_CARRIED : ""));
  }
  if (committed) {
    // Adjusted during render (no effect): close the draft and report it as saved.
    setLocalDraft(null);
    setSavedKey(candidate.operationId);
    setFormError(null);
    setNotice((candidate.replaces ? "Payment corrected." : "Payment added.") + (paidDateEdited ? PAYMENT_PAID_DATE_NOT_SAVED : ""));
  }
  const draft = committed ? null : candidate;
  // "Load current payment": once the refreshed payments are rendered, put the draft on the
  // payment as it is now (adjusted during render). Until they differ from what the draft was
  // opened at, the request stays pending and the conflict stays shown.
  const corrected = draft?.replaces && rebaseKey === draft.operationId && !refreshing && busy === null
    ? payments?.find((payment) => payment.id === draft.replaces!.toLowerCase()) ?? null : null;
  if (draft && corrected && corrected.updated_at !== draft.replacesVersion) {
    setRebaseKey(null);
    setConflictKey(null);
    if (corrected.void_kind != null) {
      setFormError(PAYMENT_ALREADY_CLOSED_MESSAGE);
    } else {
      setLocalDraft(rebaseDraft(draft, corrected));
      setFormError(null);
      setNotice(PAYMENT_CURRENT_LOADED_NOTICE);
    }
  }
  const conflict = draft !== null && conflictKey === draft.operationId;
  const notice = refreshing && noticeState ? "Updating payments and totals..." : noticeState;
  /** A draft came back after a reload, so the editor can show the Financial tab. */
  const restored = localDraft === undefined && stored !== null;
  // Storage is the external system. Keep it equal to the draft in this page, including a draft
  // rebuilt during render (a reconciled correction gets a new key that must survive a reload).
  useEffect(() => {
    if (!currentLease || activeLease.current !== currentLease || !localDraft) return;
    const raw = JSON.stringify({ ...localDraft, scope: currentLease.scope });
    if (raw !== readPaymentDraft(bookingId)) writePaymentDraft(bookingId, raw);
  }, [bookingId, currentLease, localDraft]);
  // Drop the saved draft, unless a newer one replaced it.
  useEffect(() => {
    if (!currentLease || activeLease.current !== currentLease || !savedKey) return;
    if (parseStoredDraft(readPaymentDraft(bookingId), currentLease.scope)?.operationId === savedKey) writePaymentDraft(bookingId, null);
  }, [bookingId, currentLease, savedKey]);
  const setDraft = (next: Draft | null) => {
    if (!scopeIsCurrent() || !currentLease) return;
    setLocalDraft(next);
    writePaymentDraft(bookingId, next ? JSON.stringify({ ...next, scope: currentLease.scope }) : null);
  };
  const setVoidDraft = (next: VoidDraft | null) => { if (scopeIsCurrent()) setLocalVoidDraft(next); };
  const setFillDraft = (next: FillDraft | null) => { if (scopeIsCurrent()) setLocalFillDraft(next); };

  // One mutation at a time; a thrown action is reported as unconfirmed, never as success.
  // Even a successful late response may not affect a different or invalidated editor.
  const run = async (key: string, action: () => Promise<{ success: boolean; error?: string; conflict?: true }>, done: string, onError: (message: string, conflict: boolean) => void, retrySameDraft = false) => {
    if (!scopeIsCurrent() || inFlight.current === currentLease || refreshing) return false;
    inFlight.current = currentLease;
    setBusy(key);
    setFormError(null);
    setRowError(null);
    setNotice("");
    try {
      const result = await action();
      if (!scopeIsCurrent()) return false;
      if (!result.success) {
        onError(result.error === WORKSPACE_UNAVAILABLE_MESSAGE ? WORKSPACE_UNAVAILABLE_NOTHING_SAVED_MESSAGE
          : result.error || "Unable to save the payment. Please try again.", result.conflict === true);
        return false;
      }
      setNotice(done);
      startRefresh(() => router.refresh());
      return true;
    } catch {
      if (!scopeIsCurrent()) return false;
      onError(retrySameDraft
        ? "Unable to confirm the change. Retry this draft or check the booking before starting another payment."
        : "Unable to confirm the change. Reload the booking before retrying.", false);
      return false;
    } finally {
      if (inFlight.current === currentLease) inFlight.current = null;
      if (scopeIsCurrent()) setBusy(null);
    }
  };
  /** Runs an editor change only when no request is pending. */
  const unlessBusy = (change: () => void) => { if (scopeIsCurrent() && inFlight.current !== currentLease && !refreshing) change(); };
  /** The correction draft with this key was refused as a conflict; nothing was written. */
  const markConflict = (key: string) => { if (scopeIsCurrent()) setConflictKey(key); };
  /** Reads the booking's payments again; the draft with this key is then put on the current payment. */
  const loadCurrentPayment = (key: string) => unlessBusy(() => {
    setRebaseKey(key);
    startRefresh(() => router.refresh());
  });

  /** Someone else changed a payment first: read the booking's payments again. */
  const reloadPayments = () => { if (scopeIsCurrent()) startRefresh(() => router.refresh()); };

  return {
    draft, setDraft, voidDraft, setVoidDraft, fillDraft, setFillDraft, reloadPayments, formError, setFormError,
    rowError, setRowError, notice, busy, refreshing, run, unlessBusy, restored, ready: currentLease !== null,
    conflict, markConflict, loadCurrentPayment,
  };
}
export type BookingPaymentsState = ReturnType<typeof useBookingPaymentsState>;

export function BookingPayments({ bookingId, feeMinor, feeCurrency, commission, payments, receipts = { enabled: false }, today, state, currencyChangePending = false }: BookingPaymentsProps) {
  const { draft, setDraft, voidDraft, setVoidDraft, fillDraft, setFillDraft, reloadPayments, formError, setFormError, rowError, setRowError, notice, busy, refreshing, run, unlessBusy, ready, conflict, markConflict, loadCurrentPayment } = state;
  // While the refreshed server copy loads, nothing is edited against stale totals.
  const locked = busy !== null || !ready || refreshing;
  const currencyMismatch = draft !== null && draft.currency !== feeCurrency;
  const draftLocked = locked || currencyMismatch;

  const receiptsOn = receipts === null || receipts.enabled;
  const receiptRows = receipts?.enabled ? receipts.receipts : [];
  const receipted = receipts?.enabled ? receiptedPaymentIds(receiptRows) : undefined;
  const totals = payments && receipts !== null
    ? bookingFinanceTotals({ feeMinor, currency: feeCurrency, commission, payments, receiptedPaymentIds: receipted }) : null;
  const payeeTotals = totals && payments?.some((payment) => payment.void_kind == null)
    ? bookingPayeeTotals({ currency: totals.currency, payments, receiptedPaymentIds: receipted }) : null;

  const submitDraft = async () => {
    if (!draft || draft.currency !== feeCurrency) return;
    if (currencyChangePending) { setFormError(PAYMENT_CURRENCY_PENDING_MESSAGE); return; }
    const amount = parseMoneyAmount(draft.amount, draft.currency, "payment amount", true);
    if (!amount.success) { setFormError(amount.error); return; }
    // Review DATA-01: a partly typed date reads as empty and would be saved as "no date".
    const incomplete = incompleteDateTimeField(["payment-due-on", "payment-paid-on"].map((id) => document.getElementById(id) as HTMLInputElement | null));
    if (incomplete) { setFormError(incompleteDateTimeMessage(incomplete)); return; }
    if (draft.dueOn && !DATE.test(draft.dueOn)) { setFormError("Enter a valid due date"); return; }
    if (draft.paidOn && !DATE.test(draft.paidOn)) { setFormError("Enter a valid paid date"); return; }
    const dateIssue = dateRangeIssue(draft.dueOn, "a due date", OPERATIONAL_DATE_RANGE)
      ?? dateRangeIssue(draft.paidOn, "a paid date", OPERATIONAL_DATE_RANGE);
    if (dateIssue) { setFormError(dateIssue); return; }
    if (draft.note.trim().length > MAX_PAYMENT_NOTE_LENGTH) {
      setFormError(`Payment note must be at most ${MAX_PAYMENT_NOTE_LENGTH} characters`);
      return;
    }
    const fields = {
      kind: draft.kind, amount_minor: amount.data, due_on: draft.dueOn || null,
      // With receipts in force a new payment is never created already paid (014 gate).
      paid_on: receiptsOn && !draft.replaces ? null : draft.paidOn || null, note: draft.note, currency: draft.currency,
      method: draft.method || null, payee: draft.payee || null,
    };
    // A correction is sent with the version it was opened at; without one it is not sent (015).
    if (draft.replaces && !draft.replacesVersion) {
      setFormError(payments === null ? PAYMENT_CORRECTION_UNVERSIONED_UNLISTED_MESSAGE : PAYMENT_CORRECTION_UNVERSIONED_MESSAGE);
      markConflict(draft.operationId);
      return;
    }
    // The same operationId on every attempt, before and after a reload: one payment at most.
    // What is sent is stored with the draft only once the request really starts (BF01).
    const send = (request: () => ReturnType<typeof createBookingPayment>) => () => {
      const attempt = draftFields(draft);
      const known = draft.sent?.some((sent) => DRAFT_FIELDS.every((field) => sent[field] === attempt[field]));
      if (!known) setDraft({ ...draft, sent: [...(draft.sent ?? []), attempt] });
      return request();
    };
    const saved = draft.replaces
      ? await run("form", send(() => createBookingPayment(bookingId, fields, draft.operationId, draft.replaces!, draft.replacesVersion!)), "Payment corrected.",
        (message, refused) => { setFormError(message); if (refused) markConflict(draft.operationId); }, true)
      : await run("form", send(() => createBookingPayment(bookingId, fields, draft.operationId)), "Payment added.", setFormError, true);
    if (saved) setDraft(null);
  };

  const startCorrection = (payment: BookingPayment) => unlessBusy(() => {
    setFormError(null);
    setVoidDraft(null);
    setFillDraft(null);
    const fields = paymentFields(payment);
    // The version travels with the draft (also across a reload) and is sent back untouched.
    setDraft({ ...fields, operationId: crypto.randomUUID(), replaces: payment.id, replacesVersion: payment.updated_at, base: fields, sent: null, currency: payment.currency });
  });

  const submitVoid = async () => {
    if (!voidDraft) return;
    const reason = voidDraft.reason.trim();
    if (!reason) { setRowError("Enter why this payment is voided"); return; }
    const done = await run(voidDraft.paymentId, () => voidBookingPayment(voidDraft.paymentId, reason), "Payment voided.", setRowError);
    if (done) setVoidDraft(null);
  };

  const submitFill = async () => {
    if (!fillDraft) return;
    const { paymentId, field, value } = fillDraft;
    const method = PAYMENT_METHODS.find((option) => option === value);
    const payee = PAYMENT_PAYEES.find((option) => option === value);
    const detail: PaymentDetail | null = field === "method" ? method ? { field, value: method } : null : payee ? { field, value: payee } : null;
    if (!detail) { setRowError(field === "method" ? "Choose the payment method" : "Choose who receives the payment"); return; }
    // Success only when the saved value is the chosen one; another value already saved is shown.
    const done = await run(paymentId, () => fillBookingPaymentDetail(paymentId, detail), field === "method" ? "Method saved." : "Payee saved.",
      (message, taken) => { setRowError(message); if (taken) { setFillDraft(null); reloadPayments(); } });
    if (done) setFillDraft(null);
  };

  const commissionSummary = commission
    ? `${formatCommissionValue(commission.type, commission.value, feeCurrency)}, ${commission.mode === "on_top" ? "on top of the fee" : "included in the fee"}`
    : "None";

  return (
    <div className="space-y-8">
      <section aria-labelledby="booking-totals-heading" className="space-y-3">
        <h2 id="booking-totals-heading" className="text-base font-medium text-foreground">Totals</h2>
        {payments === null ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">Payments could not be loaded, so totals are not shown.</p>
            <RetryButton label="Retry loading payments" />
          </div>
        ) : receipts === null ? (
          <p role="alert" className="text-sm text-destructive">Receipts could not be loaded, so totals are not shown. Reload the page to try again.</p>
        ) : totals === null ? (
          <p className="text-sm text-muted-foreground">Set and save a booking fee to see totals and record payments.</p>
        ) : (
          <>
            <dl className="grid min-w-0 grid-cols-1 gap-x-8 gap-y-3 rounded-lg border border-border p-4 sm:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">Booking fee</dt><dd className="text-sm font-medium text-foreground">{formatMinorAmount(totals.feeMinor, totals.currency)}</dd></div>
              <div>
                <dt className="text-xs text-muted-foreground">Agency commission</dt>
                <dd className="text-sm font-medium text-foreground">{formatMinorAmount(totals.commissionMinor, totals.currency)}</dd>
                <dd className="text-xs text-muted-foreground">{commissionSummary}</dd>
              </div>
              <div><dt className="text-xs text-muted-foreground">Promoter total</dt><dd className="text-sm font-medium text-foreground">{formatMinorAmount(totals.promoterTotalMinor, totals.currency)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Paid</dt><dd className="text-sm font-medium text-foreground">{formatMinorAmount(totals.paidTotalMinor, totals.currency)}</dd></div>
              <div>
                <dt className="text-xs text-muted-foreground">{totals.outstandingMinor < 0 ? "Overpaid" : "Outstanding"}</dt>
                <dd className="text-sm font-medium text-foreground">{formatMinorAmount(Math.abs(totals.outstandingMinor), totals.currency)}</dd>
              </div>
              {totals.receiptMissingMinor > 0 && (
                <div>
                  <dt className="text-xs text-muted-foreground">Of which paid date recorded, receipt missing</dt>
                  <dd className="text-sm font-medium text-foreground">{formatMinorAmount(totals.receiptMissingMinor, totals.currency)}</dd>
                </div>
              )}
              <div><dt className="text-xs text-muted-foreground">Artist net</dt><dd className="text-sm font-medium text-foreground">{formatMinorAmount(totals.artistNetMinor, totals.currency)}</dd></div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Calculated from the saved fee, commission and payments; nothing here is stored. Only payments with a paid date count as paid. Taxes are not calculated.
            </p>
            {totals.ignoredPayments > 0 && (
              <p role="alert" className="text-sm text-destructive">
                {totals.ignoredPayments} payment(s) in another currency are not included in these totals.
              </p>
            )}
          </>
        )}
      </section>

      {totals && payeeTotals && (
        <section aria-labelledby="booking-payees-heading" className="space-y-3">
          <h2 id="booking-payees-heading" className="text-base font-medium text-foreground">Recorded payments by payee</h2>
          <dl className="grid min-w-0 grid-cols-1 gap-x-8 gap-y-3 rounded-lg border border-border p-4 sm:grid-cols-3">
            {([["artist", "Payments recorded for the artist"], ["agency", "Payments recorded for the agency"], ["unassigned", "Payments recorded without a payee"]] as const).map(([key, label]) => (
              <div key={key}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium text-foreground">{formatMinorAmount(payeeTotals[key].recordedMinor, totals.currency)}</dd>
                <dd className="text-xs text-muted-foreground">Already paid: {formatMinorAmount(payeeTotals[key].paidMinor, totals.currency)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">
            Each amount adds up the payments recorded here, paid or not; it is not money already received. Voided and corrected payments are not counted. What the agency forwards to the artist is not recorded here.
          </p>
        </section>
      )}

      <section aria-labelledby="booking-payments-heading" className="space-y-3">
        <h2 id="booking-payments-heading" className="text-base font-medium text-foreground">Payments</h2>
        <p className="text-sm text-muted-foreground">
          Recorded by the agency, in the booking fee currency. {receiptsOn ? "A payment is paid when it has a paid date and a receipt: attach the receipt, then mark it as paid." : "A payment is paid when it has a paid date."} This does not collect money, issue an invoice or change the booking status.
          Payments are never deleted: Void one that is no longer due (for example, the event was cancelled) or Correct one whose details changed; the original stays in the history.
        </p>
        {payments !== null && payments.length === 0 && (
          <p className="text-sm text-muted-foreground">No payments recorded.</p>
        )}
        {payments !== null && payments.length > 0 && (
          <ul aria-label="Recorded payments" className="divide-y divide-border rounded-lg border border-border">
            {payments.map((payment) => {
              const closed = payment.void_kind != null;
              const overdue = !closed && !!today && !payment.paid_on && !!payment.due_on && payment.due_on < today;
              const name = `${PAYMENT_KIND_LABELS[payment.kind]} ${formatMinorAmount(payment.amount_minor, payment.currency)}`;
              const replaced = payments.find((other) => other.id === payment.replaces_payment_id);
              const paymentReceipts = receiptRows.filter((receipt) => receipt.payment_id === payment.id);
              const hasReceipt = receipted?.has(payment.id) ?? false;
              const paid = receipts !== null && paymentCountsAsPaid(payment, receipted);
              return (
                <li key={payment.id} className="flex min-w-0 flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className={`min-w-0 space-y-1 break-words ${closed ? "text-muted-foreground" : ""}`}>
                    <p className={`flex flex-wrap items-center gap-2 text-sm font-medium ${closed ? "text-muted-foreground" : "text-foreground"}`}>
                      <span className={closed ? "line-through" : undefined}>{name}</span>
                      {payment.void_kind === "void" ? <Badge variant="outline">Voided</Badge>
                        : payment.void_kind === "corrected" ? <Badge variant="outline">Corrected</Badge>
                        : paid
                        ? <Badge variant="default">Paid</Badge>
                        : payment.paid_on
                        ? <Badge variant="destructive">{receipts === null ? "Paid date recorded, receipts not loaded" : RECEIPT_MISSING_LABEL}</Badge>
                        : overdue ? <Badge variant="destructive">Overdue</Badge> : <Badge variant="secondary">Not paid</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {payment.due_on ? `Due ${payment.due_on}` : "No due date"}
                      {payment.paid_on ? ` · Paid on ${payment.paid_on}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Method: {payment.method ? PAYMENT_METHOD_LABELS[payment.method] : "not recorded"} · Payee: {payment.payee ? PAYMENT_PAYEE_LABELS[payment.payee] : "not recorded"}
                    </p>
                    {payment.note && <p className={`text-sm ${closed ? "" : "text-foreground"}`}>{payment.note}</p>}
                    {payment.void_kind === "void" && <p className="text-xs">Voided: {payment.void_reason}{payment.voided_at ? ` (${payment.voided_at.slice(0, 10)})` : ""}. Kept as history; not counted.</p>}
                    {payment.void_kind === "corrected" && <p className="text-xs">Replaced by a correction{payment.voided_at ? ` on ${payment.voided_at.slice(0, 10)}` : ""}. Kept as history; not counted.</p>}
                    {paymentReceipts.length > 0 && (
                      <ul aria-label={`Receipts of ${name}`} className="space-y-2 pt-1">
                        {paymentReceipts.map((receipt) => (
                          <li key={receipt.id} className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                            <span className={`min-w-0 break-all ${receipt.state === "voided" ? "line-through" : "text-foreground"}`}>{receipt.original_name}</span>
                            <span className="text-muted-foreground">{RECEIPT_MEDIA_TYPE_LABELS[receipt.mime] ?? "File"} · {formatReceiptSize(receipt.size_bytes)} · {receipt.stored_at.slice(0, 10)}</span>
                            {receipt.state === "voided"
                              ? <span className="text-muted-foreground">Voided{receipt.voided_at ? ` ${receipt.voided_at.slice(0, 10)}` : ""}: {receipt.void_reason}. Kept as history; not counted.</span>
                              : (
                                <>
                                  <ReceiptDownloadButton receiptId={receipt.id} label={`Download receipt ${receipt.original_name}`} />
                                  <ReceiptVoidControl bookingId={bookingId} receiptId={receipt.id} label={`Void receipt ${receipt.original_name}`} />
                                </>
                              )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {payment.replaces_payment_id && <p className="text-xs text-muted-foreground">Correction of {replaced ? `${PAYMENT_KIND_LABELS[replaced.kind]} ${formatMinorAmount(replaced.amount_minor, replaced.currency)}` : "an earlier payment"}.</p>}
                  </div>
                  {!closed && (
                    <div className="flex flex-wrap gap-2">
                      {/* Not offered for the payment being corrected: the correction replaces it. */}
                      {draft?.replaces === payment.id && <span className="self-center text-sm text-muted-foreground">Being corrected below</span>}
                      {receipts?.enabled && draft?.replaces !== payment.id && (
                        <ReceiptUploadButton bookingId={bookingId} paymentId={payment.id} label={`Attach a receipt to ${name}`} />
                      )}
                      {receipts?.enabled && !payment.paid_on && !hasReceipt && draft?.replaces !== payment.id && (
                        <span className="self-center text-sm text-muted-foreground">{RECEIPT_REQUIRED_MESSAGE}</span>
                      )}
                      {today && !payment.paid_on && draft?.replaces !== payment.id && receipts !== null && (!receipts.enabled || hasReceipt) && (
                        <Button type="button" size="sm" variant="outline" aria-disabled={locked} aria-label={`Mark ${name} as paid today`}
                          onClick={() => run(payment.id, () => markBookingPaymentPaidToday(payment.id), "Payment marked as paid.", setRowError)}>
                          Mark as paid today
                        </Button>
                      )}
                      {/* A written value is final, so filling asks for an explicit Save. */}
                      {draft?.replaces !== payment.id && (["method", "payee"] as const).map((field) => !payment[field] && !(fillDraft?.paymentId === payment.id && fillDraft.field === field) && (
                        <Button key={field} type="button" size="sm" variant="outline" aria-disabled={locked} aria-label={`Add ${field} to ${name}`}
                          onClick={() => unlessBusy(() => { setRowError(null); setVoidDraft(null); setFillDraft({ paymentId: payment.id, field, value: "" }); })}>
                          Add {field}
                        </Button>
                      ))}
                      {draft === null && (
                        <>
                          <Button type="button" size="sm" variant="outline" aria-disabled={locked} aria-label={`Correct ${name}`} onClick={() => startCorrection(payment)}>Correct</Button>
                          {voidDraft?.paymentId !== payment.id && (
                            <Button type="button" size="sm" variant="outline" aria-disabled={locked} aria-label={`Void ${name}`}
                              onClick={() => unlessBusy(() => { setRowError(null); setFillDraft(null); setVoidDraft({ paymentId: payment.id, reason: "" }); })}>
                              Void
                            </Button>
                          )}
                        </>
                      )}
                      {fillDraft?.paymentId === payment.id && !payment[fillDraft.field] && draft?.replaces !== payment.id && (
                        <div role="group" aria-label={`Add ${fillDraft.field} to ${name}`} className="flex w-full min-w-0 flex-col gap-2 sm:w-72">
                          <label htmlFor={`fill-${payment.id}`} className={labelClass}>{fillDraft.field === "method" ? "Payment method" : "Who receives it"}</label>
                          <select id={`fill-${payment.id}`} value={fillDraft.value} disabled={locked} className={selectClass}
                            onChange={(event) => setFillDraft({ ...fillDraft, value: event.target.value })}>
                            <option value="">Choose...</option>
                            {fillDraft.field === "method"
                              ? PAYMENT_METHODS.map((option) => <option key={option} value={option}>{PAYMENT_METHOD_LABELS[option]}</option>)
                              : PAYMENT_PAYEES.map((option) => <option key={option} value={option}>{PAYMENT_PAYEE_LABELS[option]}</option>)}
                          </select>
                          <p className="text-xs text-muted-foreground">Once saved, it can be changed only with Correct.</p>
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" size="sm" aria-disabled={locked} onClick={submitFill}>{busy === payment.id ? "Saving..." : `Save ${fillDraft.field}`}</Button>
                            <Button type="button" size="sm" variant="outline" aria-disabled={locked} aria-label={`Cancel adding ${fillDraft.field}`} onClick={() => unlessBusy(() => { setFillDraft(null); setRowError(null); })}>Cancel</Button>
                          </div>
                        </div>
                      )}
                      {voidDraft?.paymentId === payment.id && (
                        <div role="group" aria-label={`Void ${name}`} className="flex w-full min-w-0 flex-col gap-2 sm:w-72">
                          <label htmlFor={`void-reason-${payment.id}`} className={labelClass}>Why is it voided? (e.g. event cancelled)</label>
                          <Input id={`void-reason-${payment.id}`} disabled={locked} type="text" value={voidDraft.reason} maxLength={MAX_PAYMENT_VOID_REASON_LENGTH} className={fieldClass}
                            onChange={(event) => setVoidDraft({ paymentId: payment.id, reason: event.target.value })} />
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" size="sm" variant="destructive" aria-disabled={locked} onClick={submitVoid}>
                              {busy === payment.id ? "Voiding..." : "Void payment"}
                            </Button>
                            <Button type="button" size="sm" variant="outline" aria-disabled={locked} onClick={() => unlessBusy(() => { setVoidDraft(null); setRowError(null); })}>Keep payment</Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {rowError && <p role="alert" className="text-sm text-destructive">{rowError}</p>}
        {notice && <p role="status" className="text-sm text-foreground">{notice}</p>}

        {payments !== null && !feeCurrency && (
          <p className="text-sm text-muted-foreground">{PAYMENT_NEEDS_FEE_MESSAGE}</p>
        )}
        {payments !== null && feeCurrency && currencyChangePending && (
          <p className="text-sm text-muted-foreground">{PAYMENT_CURRENCY_PENDING_MESSAGE}</p>
        )}
        {payments !== null && feeCurrency && !currencyChangePending && draft === null && (
          <Button type="button" variant="outline" aria-disabled={locked}
            onClick={() => unlessBusy(() => { setFormError(null); setVoidDraft(null); setFillDraft(null); setDraft({ ...EMPTY_DRAFT, currency: feeCurrency, operationId: crypto.randomUUID() }); })}>
            Add payment
          </Button>
        )}
        {draft !== null && (
          <div role="group" aria-label={draft.replaces ? "Correct payment" : "New payment"} className="space-y-4 rounded-lg border border-border p-4">
            {draft.replaces && <p className="text-sm text-muted-foreground">Saving records this as a new payment and keeps the original as corrected history.</p>}
            <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="payment-kind" className={labelClass}>Payment type</label>
                <select id="payment-kind" value={draft.kind} disabled={draftLocked} className={selectClass}
                  onChange={(event) => setDraft({ ...draft, kind: event.target.value as PaymentKind })}>
                  {PAYMENT_KINDS.map((kind) => <option key={kind} value={kind}>{PAYMENT_KIND_LABELS[kind]}</option>)}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="payment-amount" className={labelClass}>Payment amount ({draft.currency})</label>
                <Input id="payment-amount" disabled={draftLocked} type="text" inputMode="decimal" autoComplete="off" value={draft.amount} className={fieldClass}
                  aria-describedby={currencyMismatch || formError ? "payment-form-error" : undefined}
                  onChange={(event) => setDraft({ ...draft, amount: event.target.value })} />
              </div>
              <div className="min-w-0">
                <label htmlFor="payment-due-on" className={labelClass}>Due date (optional)</label>
                <Input id="payment-due-on" disabled={draftLocked} type="date" value={draft.dueOn} className={fieldClass}
                  onChange={(event) => setDraft({ ...draft, dueOn: event.target.value })} />
              </div>
              {receiptsOn && !draft.replaces ? (
                <p className="min-w-0 self-end text-sm text-muted-foreground">Paid date: add the payment, attach its receipt, then mark it as paid.</p>
              ) : (
              <div className="min-w-0">
                <label htmlFor="payment-paid-on" className={labelClass}>Paid date (leave empty if not paid)</label>
                <Input id="payment-paid-on" disabled={draftLocked} type="date" value={draft.paidOn} className={fieldClass}
                  onChange={(event) => setDraft({ ...draft, paidOn: event.target.value })} />
              </div>
              )}
              <div className="min-w-0">
                <label htmlFor="payment-method" className={labelClass}>Payment method (optional)</label>
                <select id="payment-method" value={draft.method} disabled={draftLocked} className={selectClass}
                  onChange={(event) => setDraft({ ...draft, method: event.target.value as DraftFields["method"] })}>
                  <option value="">Not recorded</option>
                  {PAYMENT_METHODS.map((option) => <option key={option} value={option}>{PAYMENT_METHOD_LABELS[option]}</option>)}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="payment-payee" className={labelClass}>Payee: who receives it (optional)</label>
                <select id="payment-payee" value={draft.payee} disabled={draftLocked} className={selectClass}
                  onChange={(event) => setDraft({ ...draft, payee: event.target.value as DraftFields["payee"] })}>
                  <option value="">Not recorded</option>
                  {PAYMENT_PAYEES.map((option) => <option key={option} value={option}>{PAYMENT_PAYEE_LABELS[option]}</option>)}
                </select>
              </div>
              <div className="min-w-0 sm:col-span-2">
                <label htmlFor="payment-note" className={labelClass}>Payment note (optional)</label>
                <Input id="payment-note" disabled={draftLocked} type="text" value={draft.note} maxLength={MAX_PAYMENT_NOTE_LENGTH} className={fieldClass}
                  onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
              </div>
            </div>
            {(currencyMismatch || formError) && <p id="payment-form-error" role="alert" className="text-sm text-destructive">{currencyMismatch ? PAYMENT_DRAFT_CURRENCY_CHANGED_MESSAGE : formError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={submitDraft} disabled={currencyMismatch} aria-disabled={draftLocked} className="aria-disabled:cursor-wait aria-disabled:opacity-50">
                {busy === "form" ? "Saving..." : draft.replaces ? "Save correction" : "Save new payment"}
              </Button>
              {conflict && (
                <Button type="button" variant="outline" aria-disabled={locked} onClick={() => loadCurrentPayment(draft.operationId)}>Load current payment</Button>
              )}
              <Button type="button" variant="outline" aria-disabled={locked} onClick={() => unlessBusy(() => { setDraft(null); setFormError(null); })}>Cancel</Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
