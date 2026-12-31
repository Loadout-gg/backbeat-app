"use client";

import { useEffect, useId, useRef, useState, useTransition, type ChangeEvent, type ReactNode } from "react";
import { BOOKING_FEE_CURRENCIES, parseBookingFee, formatBookingFeeInput, type BookingFeeCurrency, type BookingFeeError } from "@/lib/booking-fee";
import { createBookingSchema, updateBookingSchema } from "@/lib/booking-validation";
import { BOOKING_CURRENT_LOADED_NOTICE, BOOKING_SAVE_CONFLICT_MESSAGE } from "@/lib/booking-version";
import { OPERATIONAL_DATE_RANGE, dateRangeIssue, incompleteDateTimeField, incompleteDateTimeMessage } from "@/lib/calendar-date";
import {
  BOOKING_DETAIL_FIELDS, bookingDetailDraft, bookingDetailValue, sameBookingDetail,
  type BookingDetailDraft, type BookingDetailKey, type BookingShowDetails,
} from "@/lib/booking-show-details";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X, Trash2, Plus, Clock, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { updateBooking, updateBookingStatus, deleteBooking, type BookingWithArtist } from "@/lib/actions/bookings";
import {
  BOOKING_STATUS_LABELS, BOOKING_TRANSITION_LABELS, bookingStatusBadgeVariant,
  holdRankLabel, isHoldExpired, isPastBookingDate, sameDayWarning,
} from "@/lib/booking-display";
import { allowedBookingTransitions, type BookingStatus } from "@/lib/booking-status";
import { formatArtistBaseRate } from "@/lib/artist-base-rate";
import { BookingPromoterSelect } from "@/components/dashboard/booking-promoter-select";
import type { PromoterOption } from "@/lib/actions/events";
import type { BookingEventLink as LinkedEvent } from "@/lib/actions/booking-events";
import { BookingEventLink } from "./booking-event-link";
import { BOOKING_EVENT_COPY, bookingDeleteBlockedHint, cancelBookingConfirmCopy } from "@/lib/booking-event";
import {
  BOOKING_HAS_PAYMENTS_MESSAGE, COMMISSION_CURRENCY_CHANGED_MESSAGE, COMMISSION_MODES, COMMISSION_MODE_LABELS, COMMISSION_WITHIN_FEE_MESSAGE, DEFAULT_COMMISSION_MODE,
  MAX_TAX_NOTE_LENGTH, artistDefaultCommission, bookingCommission, defaultCommissionPrefill, formatArtistDefaultCommission,
  formatBasisPoints, parseCommissionPercent, parseMoneyAmount,
  type BookingPayment, type CommissionMode, type CommissionType,
} from "@/lib/booking-finance";
import { BookingPayments, useBookingPaymentsState } from "./booking-payments";
import type { BookingPaymentReceipts } from "@/lib/actions/booking-payment-receipts";

interface EventBookingClientProps {
  booking: BookingWithArtist;
  /** Verified request user for browser payment drafts. Missing identity disables draft recovery. */
  draftOwnerId?: string | null;
  /** Counts of other non-cancelled bookings by date; null when the scoped read failed. */
  sameDayBookingCounts?: Readonly<Partial<Record<string, number>>> | null;
  /** Server-calculated priority for the persisted hold, without peer booking records. */
  holdPosition?: Readonly<{ rank: number; total: number }> | null;
  /** Server "today" (configured calendar zone). Without it, completion is not offered. */
  today?: string;
  /** Payments of this booking; null when that read failed (shown as an error, not as "none"). */
  payments?: readonly BookingPayment[] | null;
  /** Payment receipts (migration 014); see BookingPayments. */
  receipts?: BookingPaymentReceipts | null;
  /** Promoter directory options; null when that read failed. Omitted: no promoter selector. */
  promoters?: readonly PromoterOption[] | null;
  /** Event created from this booking; null = none, "unavailable" = read failed. Omitted: no event section. */
  linkedEvent?: LinkedEvent | null | "unavailable";
  /** Travel and Accommodation tab bodies (server-loaded, self-saving); see docs/booking-travel.md. */
  travelPanel?: ReactNode;
  accommodationPanel?: ReactNode;
  /** Artist contacts tab body (server-loaded, read-only); see docs/booking-show-details.md. */
  artistContactsPanel?: ReactNode;
  /** Referente control (self-saving). Rendered outside the draft area: it never marks the booking draft unsaved. */
  referentePanel?: ReactNode;
}

/** Saved values the form started from; a field is sent only when the draft differs from it. */
type EditBaseline = {
  date: string; startTime: string; durationMinutes: number; notes: string;
  venueName: string; venueAddress: string; contactNameMain: string; contactPhoneMain: string; contactEmailMain: string;
  promoterId: string;
  taxNote: string;
  holdExpiresOn: string;
  details: BookingDetailDraft;
};

function editBaseline(booking: BookingWithArtist): EditBaseline {
  return {
    date: booking.date,
    startTime: booking.start_time ? booking.start_time.slice(0, 5) : "10:30",
    durationMinutes: booking.duration_minutes || 0,
    notes: booking.notes || "",
    venueName: booking.venue_name ?? "",
    venueAddress: booking.venue_address ?? "",
    contactNameMain: booking.contact_name_main ?? "",
    contactPhoneMain: booking.contact_phone_main ?? "",
    contactEmailMain: booking.contact_email_main ?? "",
    promoterId: booking.promoter_id ?? "",
    taxNote: booking.tax_note ?? "",
    holdExpiresOn: booking.hold_expires_on ?? "",
    details: bookingDetailDraft(booking),
  };
}

// Server trims these fields and stores blank as null; whitespace-only edits are not changes.
const sameText = (draft: string, saved: string) => draft.trim() === saved.trim();

/** Calendar-date label for a stored YYYY-MM-DD value, independent of the viewer zone. */
function savedDateLabel(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
  });
}

const UNCONFIRMED_SAVE =
  "Unable to save booking. The result could not be confirmed. Your changes are still on this page; open this booking in a new tab to check what was saved before saving again.";
const UNAVAILABLE_SAVE =
  "This booking was not found in your current workspace, so the changes were not saved. It may have been deleted or be outside your access. Your changes are still on this page; check Bookings before creating it again.";

const TABS = [
  "Performance",
  "Financial",
  "Travel",
  "Accommodation",
  "Documents",
  "Artist contacts",
] as const;

const LONG_DURATION_MINUTES = 24 * 60;
// TIME-01 known limit: the hh:mm text field states its format, and its error names the field.
const LONG_DURATION_HINT = "Hours and minutes (hh:mm), like 25:00 for 25 hours.";
const LONG_DURATION_ERROR = "Duration: enter hours and minutes (hh:mm), like 25:00.";
const formatLongDuration = (mins: number) => `${Math.floor(mins / 60).toString().padStart(2, "0")}:${(mins % 60).toString().padStart(2, "0")}`;
/** "25:00" or "100:30" to minutes; null for anything that is not hours:minutes. */
const parseLongDuration = (text: string): number | null => {
  const match = /^(\d{1,4}):([0-5]\d)$/.exec(text.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

// Review R07: open travel-leg, accommodation and payment forms are separate drafts with their own
// save. Names what is still unsaved and how to save it, or null when no such form is open. The
// payment draft is passed in: it lives in page state and survives the Financial tab unmounting.
function openLogisticsDrafts(root: HTMLElement | null, paymentDraftOpen = false): string | null {
  if (!root) return null;
  const parts: string[] = [];
  if (root.querySelector('form[aria-label$="travel leg"]')) parts.push("an open travel leg form (Travel tab: Add travel leg or Save travel leg)");
  if (root.querySelector('form[aria-label$="accommodation"]')) parts.push("an open accommodation form (Accommodation tab: Add accommodation or Save accommodation)");
  if (paymentDraftOpen) parts.push("an open payment form (Financial tab: Save new payment or Save correction)");
  return parts.length === 0 ? null : `Not saved yet: ${parts.length > 2 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join(" and ")}.`;
}

export function EventBookingClient({ booking, draftOwnerId, sameDayBookingCounts, holdPosition, today, payments = [], receipts, promoters, linkedEvent, travelPanel, accommodationPanel, artistContactsPanel, referentePanel }: EventBookingClientProps) {
  const router = useRouter();
  const [isSaving, setIsSaving] = useState(false);
  const saveInFlight = useRef(false);
  const draftRevision = useRef(0);
  const [isSaved, setIsSaved] = useState(false);
  // Review R07: travel legs and accommodation are separate forms with their own save. Their
  // open forms are probed in the DOM when the booking is saved, so "Booking saved." never
  // suggests that such a draft is safe.
  const editorRoot = useRef<HTMLDivElement>(null);
  const [logisticsDraftOpen, setLogisticsDraftOpen] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feeError, setFeeError] = useState<BookingFeeError | null>(null);
  const [activeTab, setActiveTab] = useState("Performance");
  const feeFocusTarget = useRef<BookingFeeError["field"] | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deleteInFlight = useRef(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const deleteQuestionId = useId();
  const deleteBlockedId = useId();
  // A booking that has an event cannot be deleted (migration 008); it can only be cancelled.
  const hasLinkedEvent = linkedEvent != null && linkedEvent !== "unavailable";
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const deleteCancelRef = useRef<HTMLButtonElement>(null);
  // Keyboard flow: opening moves focus to Cancel (the safe choice); Cancel returns it to Delete.
  const deleteFocusAfterRender = useRef<"cancel" | "trigger" | null>(null);
  useEffect(() => {
    const target = deleteFocusAfterRender.current;
    deleteFocusAfterRender.current = null;
    if (target === "cancel") deleteCancelRef.current?.focus();
    if (target === "trigger") deleteTriggerRef.current?.focus();
  }, [showDeleteConfirm]);
  const [pendingStatus, setPendingStatus] = useState<BookingStatus | null>(null);
  const statusInFlight = useRef(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState("");
  const [statusChangedTo, setStatusChangedTo] = useState<BookingStatus | null>(null);
  // "Cancel booking" asks first: for a converted booking it is final and cancels the event.
  const [confirmCancel, setConfirmCancel] = useState(false);
  // A save or status change is reported only once the refreshed server copy is rendered,
  // so the page never says "saved" next to stale totals or lists.
  const [isRefreshing, startRefresh] = useTransition();
  const refreshAfterWrite = () => startRefresh(() => router.refresh());
  const baseline = useRef<EditBaseline | null>(null);
  if (baseline.current === null) baseline.current = editBaseline(booking);
  // Fields sent by a save whose outcome was not confirmed: their stored value is unknown,
  // so they are resent with the current draft until a save is confirmed.
  const uncertainFields = useRef(new Set<string>());
  // BF02: the version (updated_at, untouched string) of the saved copy this draft started from.
  // Every save is checked against it in the same statement that writes; it moves only with a
  // confirmed save, a load of the current booking, or a refresh while nothing is being edited.
  const draftVersion = useRef(booking.updated_at);
  const seenVersion = useRef(booking.updated_at);
  const [saveConflict, setSaveConflict] = useState(false);
  const [loadPending, setLoadPending] = useState(false);
  const [currentLoaded, setCurrentLoaded] = useState(false);
  const [holdExpiresOn, setHoldExpiresOn] = useState(booking.hold_expires_on ?? "");

  // Form state - Performance tab
  const [bookingDate, setBookingDate] = useState(booking.date);
  const [feeAmount, setFeeAmount] = useState(() => formatBookingFeeInput(booking.fee_amount_minor, booking.fee_currency));
  const [feeCurrency, setFeeCurrency] = useState<string>(booking.fee_currency ?? "");
  const [feeDirty, setFeeDirty] = useState(false);
  const [feeBaseline, setFeeBaseline] = useState(() => ({ fee_amount_minor: booking.fee_amount_minor, fee_currency: booking.fee_currency }));
  const [feeSync, setFeeSync] = useState({ savedCurrency: booking.fee_currency, savedAmount: booking.fee_amount_minor, rebasePending: false, commissionHydrationPending: false });
  // Financial tab drafts: commission and tax note are saved with "Update booking", like the fee.
  const savedCommission = bookingCommission(booking);
  const [commissionType, setCommissionType] = useState<CommissionType | "">(savedCommission?.type ?? "");
  const [commissionValue, setCommissionValue] = useState(() => !savedCommission ? ""
    : savedCommission.type === "percent" ? formatBasisPoints(savedCommission.value)
    : formatBookingFeeInput(savedCommission.value, booking.fee_currency ?? "EUR"));
  const [commissionMode, setCommissionMode] = useState<CommissionMode>(savedCommission?.mode ?? DEFAULT_COMMISSION_MODE);
  const [commissionDirty, setCommissionDirty] = useState(false);
  const [commissionError, setCommissionError] = useState<string | null>(null);
  if (feeSync.savedCurrency !== booking.fee_currency) {
    setFeeSync({ savedCurrency: booking.fee_currency, savedAmount: booking.fee_amount_minor, rebasePending: true, commissionHydrationPending: true });
  } else if (feeSync.savedAmount !== booking.fee_amount_minor) {
    // Review BF04: a fee changed elsewhere in the same currency. An untouched fee draft follows it
    // (same rebase as a currency change, without relabelling the commission); an edited one is kept.
    setFeeSync({ ...feeSync, savedAmount: booking.fee_amount_minor, rebasePending: true });
  } else if (feeSync.rebasePending && !feeDirty && !(commissionDirty && commissionType === "fixed")) {
    // Keep the rebase pending while edits are dirty. Rebase the clean pair together;
    // neither the fee nor an untouched fixed commission is relabelled in a new currency.
    setFeeSync({ ...feeSync, rebasePending: false, commissionHydrationPending: false });
    setFeeAmount(formatBookingFeeInput(booking.fee_amount_minor, booking.fee_currency));
    setFeeCurrency(booking.fee_currency ?? "");
    setFeeBaseline({ fee_amount_minor: booking.fee_amount_minor, fee_currency: booking.fee_currency });
    if (feeSync.commissionHydrationPending && !commissionDirty && (commissionType === "fixed" || savedCommission?.type === "fixed")) {
      setCommissionType(savedCommission?.type ?? "");
      setCommissionValue(!savedCommission ? "" : savedCommission.type === "percent" ? formatBasisPoints(savedCommission.value)
        : formatBookingFeeInput(savedCommission.value, booking.fee_currency));
      setCommissionMode(savedCommission?.mode ?? DEFAULT_COMMISSION_MODE);
    }
  }
  // A fixed artist default is in its own currency and a booking is created without a fee, so it
  // is prefilled here: when a booking that currently has no saved fee and no saved commission
  // gets a fee in that currency. While a fee is saved the default is not offered, so removing
  // the commission of a priced booking sticks. Nothing durable records "the default was already
  // offered": a booking whose fee was cleared and saved is again a booking without a fee, and
  // the prefill (always visible, with its notice, and editable before saving) is offered again.
  const artistDefault = artistDefaultCommission(booking.artist);
  const fixedDefaultPending = !savedCommission && booking.fee_currency === null && artistDefault?.type === "fixed";
  const [commissionPrefilled, setCommissionPrefilled] = useState(false);
  const applyFixedDefault = (nextCurrency: string) => {
    if (!fixedDefaultPending || !artistDefault) return false;
    const prefill = defaultCommissionPrefill(artistDefault, nextCurrency || null);
    if (prefill.status === "applied" && artistDefault.currency && (commissionPrefilled || (!commissionDirty && commissionType === ""))) {
      setCommissionType("fixed");
      setCommissionValue(formatBookingFeeInput(prefill.commission.value, artistDefault.currency));
      setCommissionMode(prefill.commission.mode);
      setCommissionDirty(true);
      setCommissionPrefilled(true);
      setCommissionError(null);
      return true;
    }
    if (prefill.status !== "applied" && commissionPrefilled) {
      // The untouched prefill does not follow the fee into another currency.
      setCommissionType("");
      setCommissionValue("");
      setCommissionMode(DEFAULT_COMMISSION_MODE);
      setCommissionDirty(false);
      setCommissionPrefilled(false);
      setCommissionError(null);
      return true;
    }
    return false;
  };
  // Neutral notice about the artist's fixed default: prefilled, or not prefilled because the
  // booking fee is in another currency (no conversion). Nothing is shown once a commission is saved.
  const feeCurrencyDraft = BOOKING_FEE_CURRENCIES.find((code) => code === feeCurrency);
  const commissionDefaultNotice = !artistDefault || artistDefault.type !== "fixed" || !artistDefault.currency || savedCommission
    ? null
    : commissionPrefilled
      ? `Prefilled from the artist's default commission (${formatArtistDefaultCommission(artistDefault)}). Saved with Update booking.`
      : commissionType === "" && feeCurrencyDraft && feeCurrencyDraft !== artistDefault.currency
        ? `The artist's default commission (${formatArtistDefaultCommission(artistDefault)}) is not prefilled: it is in ${artistDefault.currency} and this booking's fee is in ${feeCurrencyDraft}.`
        : null;
  const savedTaxNote = booking.tax_note ?? "";
  const [taxNote, setTaxNote] = useState(savedTaxNote);
  const hasPayments = !!payments && payments.length > 0;
  // Review BF03: the currency lock is right, but a draft changed before the first payment landed
  // would be resent (and refused) on every save. Offer the way back, keeping the other edits.
  // The latest read, not the edit baseline: a fee draft defers the rebase, so the baseline can still
  // hold a currency that a colleague replaced before recording the payment (Codex review, PR #83).
  const savedFeeCurrency = booking.fee_currency ?? "";
  const feeCurrencyDiverged = hasPayments && feeCurrency !== savedFeeCurrency;
  // Review BF04: an edited fee is kept when a refresh brings another saved fee; say so, so the
  // operator sees both values instead of a silent divergence between the field and the totals.
  // Compared with the read seen when the draft was started, not with the baseline, which moves on a
  // confirmed save before the refresh brings the new read.
  const [feeDraftRead, setFeeDraftRead] = useState({ fee_amount_minor: booking.fee_amount_minor, fee_currency: booking.fee_currency });
  const startFeeDraft = () => {
    if (!feeDirty) setFeeDraftRead({ fee_amount_minor: booking.fee_amount_minor, fee_currency: booking.fee_currency });
    setFeeDirty(true);
  };
  const feeDraftParsed = feeDirty ? parseBookingFee(feeAmount, feeCurrency) : null;
  const savedFeeMovedUnderDraft = feeDirty
    && (booking.fee_amount_minor !== feeDraftRead.fee_amount_minor || booking.fee_currency !== feeDraftRead.fee_currency)
    && !(feeDraftParsed?.success && feeDraftParsed.data.fee_amount_minor === booking.fee_amount_minor
      && feeDraftParsed.data.fee_currency === booking.fee_currency);
  const savedFeeLabel = booking.fee_amount_minor === null || !booking.fee_currency
    ? "not specified"
    : `${booking.fee_currency} ${formatBookingFeeInput(booking.fee_amount_minor, booking.fee_currency)}`;
  const restoreFeeCurrency = () => {
    setFeeCurrency(savedFeeCurrency); setFeeError(null); setSaveError(null);
    if (commissionType === "fixed") setCommissionDirty(true);
  };
  const isCompleted = booking.status === "completed";
  const deleteBlocked = isCompleted || hasPayments || hasLinkedEvent;
  // Owned here, not by the panel: the Financial tab content unmounts on a tab change.
  const paymentsState = useBookingPaymentsState(draftOwnerId, booking.workspace_id, booking.id, payments);
  // F36: read when an Update booking save completes, so its status names an open payment form.
  const paymentDraftOpen = useRef(false);
  useEffect(() => { paymentDraftOpen.current = paymentsState.draft !== null; }, [paymentsState.draft]);
  // A status notice describes the last status change only: a payment action that starts or reports
  // its own result replaces it. Errors are separate state and are not touched.
  const paymentKey = `${paymentsState.busy ?? ""}|${paymentsState.notice}`;
  const [seenPaymentKey, setSeenPaymentKey] = useState(paymentKey);
  if (paymentKey !== seenPaymentKey) {
    setSeenPaymentKey(paymentKey);
    if (paymentsState.busy !== null || paymentsState.notice !== "") {
      setStatusNotice("");
      setStatusChangedTo(null);
    }
  }
  // A payment draft restored after a reload is shown once, so it can be retried with its original
  // key (state adjusted during render, not in an effect: https://react.dev/learn/you-might-not-need-an-effect).
  const [restoredDraftShown, setRestoredDraftShown] = useState(false);
  if (paymentsState.restored && !restoredDraftShown) {
    setRestoredDraftShown(true);
    setActiveTab("Financial");
  }

  const [startTime, setStartTime] = useState(
    booking.start_time ? booking.start_time.slice(0, 5) : "10:30"
  );
  const [durationMinutes, setDurationMinutes] = useState(
    booking.duration_minutes || 0
  );
  // Review TIME-01: a time control cannot show 24 hours or more (the browser blanks "25:00"), so a
  // stored long duration is edited as "hours:minutes" text. Shorter ones keep the time control.
  const [durationText, setDurationText] = useState<string | null>(
    (booking.duration_minutes ?? 0) >= LONG_DURATION_MINUTES ? formatLongDuration(booking.duration_minutes ?? 0) : null
  );
  const [notes, setNotes] = useState(booking.notes || "");

  // Venue fields
  const [venueName, setVenueName] = useState(booking.venue_name ?? "");
  const [venueAddress, setVenueAddress] = useState(booking.venue_address ?? "");
  // Show details (migration 012): one text draft per column, converted on save.
  const [details, setDetails] = useState<BookingDetailDraft>(() => bookingDetailDraft(booking));
  // Review BOOK-DATE-03 (Doors open): a partly typed time reads as "" with badInput. While its tab is
  // open the DATA-01 check names it; a tab change unmounts the control and its badInput, so the last
  // complete value is kept here and restored then, instead of the "" being saved as a cleared time.
  const [partialDetails, setPartialDetails] = useState<Partial<BookingDetailDraft>>({});
  const [partialDetailsTab, setPartialDetailsTab] = useState(activeTab);
  if (partialDetailsTab !== activeTab) {
    setPartialDetailsTab(activeTab);
    if (Object.keys(partialDetails).length > 0) {
      setDetails((current) => ({ ...current, ...partialDetails }));
      setPartialDetails({});
    }
  }
  const detailInput = (key: BookingDetailKey) => ({
    id: `booking-${key.replaceAll("_", "-")}`,
    value: details[key],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const partial = "validity" in event.target && event.target.validity.badInput;
      if (partial && !(key in partialDetails)) setPartialDetails((current) => ({ ...current, [key]: details[key] }));
      if (!partial && key in partialDetails) {
        setPartialDetails(({ [key]: _complete, ...rest }) => rest);
      }
      setDetails((current) => ({ ...current, [key]: event.target.value }));
    },
  });

  // Main contact
  const [contactNameMain, setContactNameMain] = useState(booking.contact_name_main ?? "");
  const [contactPhoneMain, setContactPhoneMain] = useState(booking.contact_phone_main ?? "");
  const [contactEmailMain, setContactEmailMain] = useState(booking.contact_email_main ?? "");
  const [promoterId, setPromoterId] = useState(booking.promoter_id ?? "");

  const artist = booking.artist;
  const artistDisplayName = artist.stage_name || artist.name || "Unknown";

  // Consume submit-only focus intent when Radix mounts the field, even from another tab.
  const focusFeeError = (field: BookingFeeError["field"], element: HTMLElement | null) => {
    if (element && feeFocusTarget.current === field) {
      feeFocusTarget.current = null;
      element.focus();
    }
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const formatDuration = (mins: number) => {
    // No duration recorded: leave the field empty instead of showing 00:00.
    if (!mins) return "";
    const h = Math.floor(mins / 60)
      .toString()
      .padStart(2, "0");
    const m = (mins % 60).toString().padStart(2, "0");
    return `${h}:${m}`;
  };

  const computeEndTime = () => {
    if (!startTime || !durationMinutes) return "-";
    const [h, m] = startTime.split(":").map(Number);
    const totalMins = h * 60 + m + durationMinutes;
    const endH = Math.floor((totalMins % (24 * 60)) / 60);
    const endM = totalMins % 60;
    const end = `${endH.toString().padStart(2, "0")}:${endM.toString().padStart(2, "0")}`;
    // Same wording as the bookings list and the travel sheet when the set ends after midnight.
    const daysLater = Math.floor(totalMins / (24 * 60));
    return daysLater === 0 ? end : daysLater === 1 ? `${end} (next day)` : `${end} (${daysLater} days later)`;
  };

  // Non-blocking notice for the draft date, using only server-projected counts.
  const sameDayCount = sameDayBookingCounts?.[bookingDate] ?? 0;
  const draftDateChanged = bookingDate !== booking.date;
  const sameDayNotice = sameDayBookingCounts === null
    ? "Other bookings for this date could not be checked."
    : sameDayCount > 0 ? sameDayWarning(sameDayCount) : null;

  // Status is always read from the server copy of the booking, never from a local draft.
  // A cancelled booking that has an event never reopens (008 BB009): rebooking is a new booking.
  const cancelledWithEvent = booking.status === "cancelled" && hasLinkedEvent;
  const statusTargets = (today ? allowedBookingTransitions(booking.status, booking.date, today) : [])
    .filter((target) => !(cancelledWithEvent && target === "in_progress"));
  const holdExpired = today ? isHoldExpired(booking, today) : false;
  const holdPriority = holdRankLabel(holdPosition ?? null);
  const completionHint = booking.status === "confirmed" && !!today && isPastBookingDate(booking.date, today);

  /** BF02: put every booking draft field (not travel, accommodation or payment forms) on this saved copy. */
  const loadSavedBooking = (saved: BookingWithArtist) => {
    baseline.current = editBaseline(saved);
    uncertainFields.current.clear();
    draftVersion.current = saved.updated_at;
    seenVersion.current = saved.updated_at;
    const fee = { fee_amount_minor: saved.fee_amount_minor, fee_currency: saved.fee_currency };
    const commission = bookingCommission(saved);
    setHoldExpiresOn(saved.hold_expires_on ?? "");
    setBookingDate(saved.date);
    setFeeAmount(formatBookingFeeInput(saved.fee_amount_minor, saved.fee_currency));
    setFeeCurrency(saved.fee_currency ?? "");
    setFeeDirty(false);
    setFeeBaseline(fee);
    setFeeDraftRead(fee);
    setFeeSync({ savedCurrency: saved.fee_currency, savedAmount: saved.fee_amount_minor, rebasePending: false, commissionHydrationPending: false });
    setFeeError(null);
    setCommissionType(commission?.type ?? "");
    setCommissionValue(!commission ? "" : commission.type === "percent" ? formatBasisPoints(commission.value)
      : formatBookingFeeInput(commission.value, saved.fee_currency ?? "EUR"));
    setCommissionMode(commission?.mode ?? DEFAULT_COMMISSION_MODE);
    setCommissionDirty(false);
    setCommissionPrefilled(false);
    setCommissionError(null);
    setTaxNote(saved.tax_note ?? "");
    setStartTime(saved.start_time ? saved.start_time.slice(0, 5) : "10:30");
    setDurationMinutes(saved.duration_minutes || 0);
    setDurationText((saved.duration_minutes ?? 0) >= LONG_DURATION_MINUTES ? formatLongDuration(saved.duration_minutes ?? 0) : null);
    setNotes(saved.notes || "");
    setVenueName(saved.venue_name ?? "");
    setVenueAddress(saved.venue_address ?? "");
    setDetails(bookingDetailDraft(saved));
    setPartialDetails({});
    setContactNameMain(saved.contact_name_main ?? "");
    setContactPhoneMain(saved.contact_phone_main ?? "");
    setContactEmailMain(saved.contact_email_main ?? "");
    setPromoterId(saved.promoter_id ?? "");
  };
  /** True while any booking field differs from the copy the draft started from. */
  const hasBookingDraft = () => {
    const saved = baseline.current ?? editBaseline(booking);
    return uncertainFields.current.size > 0 || feeDirty || commissionDirty
      || Object.keys(partialDetails).length > 0
      || (durationText !== null && parseLongDuration(durationText) !== durationMinutes)
      || bookingDate !== saved.date || startTime !== saved.startTime || durationMinutes !== saved.durationMinutes
      || notes !== saved.notes || promoterId !== saved.promoterId || holdExpiresOn !== saved.holdExpiresOn
      || !sameText(taxNote, saved.taxNote) || !sameText(venueName, saved.venueName) || !sameText(venueAddress, saved.venueAddress)
      || !sameText(contactNameMain, saved.contactNameMain) || !sameText(contactPhoneMain, saved.contactPhoneMain)
      || !sameText(contactEmailMain, saved.contactEmailMain)
      || BOOKING_DETAIL_FIELDS.some((field) => !sameBookingDetail(details[field.key], saved.details[field.key]));
  };
  // BF02: a refreshed copy with a new version. Nothing edited: the form follows it (so a later edit
  // starts from what is saved now). Something edited: the draft and its version are kept, and the
  // save is refused as a conflict. After "Load current booking", the refreshed copy replaces the draft.
  useEffect(() => {
    const incoming = booking.updated_at;
    if (loadPending) {
      if (isRefreshing || incoming === draftVersion.current) return;
      setLoadPending(false);
      setSaveConflict(false);
      setSaveError(null);
      loadSavedBooking(booking);
      setCurrentLoaded(true);
      return;
    }
    if (incoming === seenVersion.current) return;
    seenVersion.current = incoming;
    // The version this editor's own confirmed save returned: nothing new to load.
    if (incoming === draftVersion.current) return;
    if (!saveInFlight.current && !hasBookingDraft()) loadSavedBooking(booking);
    // Runs for a new saved version or a requested load, not for each keystroke of the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking, loadPending, isRefreshing]);
  // Review BF05: a refresh can bring an expiry set elsewhere. An untouched draft follows it; an edited
  // draft keeps the user's value. Either way the expiry is compared with the baseline, never with props.
  // Declared after the BF02 version effect on purpose (effects run in order): that effect decides
  // whether the draft is clean against the unchanged baseline first, and rebases the whole draft and
  // its version; this one then has nothing left to do. Only for an edited draft does it move the
  // expiry alone (Codex review, PR #93).
  const incomingHoldExpiry = booking.hold_expires_on ?? "";
  useEffect(() => {
    const base = baseline.current;
    if (!base || incomingHoldExpiry === base.holdExpiresOn) return;
    if (holdExpiresOn === base.holdExpiresOn && !uncertainFields.current.has("hold_expires_on")) {
      base.holdExpiresOn = incomingHoldExpiry;
      setHoldExpiresOn(incomingHoldExpiry);
    }
    // Only a change of the saved value matters here, not each keystroke of the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingHoldExpiry]);
  const loadCurrentBooking = () => {
    if (isRefreshing || saveInFlight.current) return;
    setLoadPending(true);
    refreshAfterWrite();
  };

  const handleStatusChange = async (target: BookingStatus) => {
    if (statusInFlight.current || isRefreshing) return;
    statusInFlight.current = true;
    setConfirmCancel(false);
    setPendingStatus(target);
    setStatusError(null);
    setStatusNotice("");
    setStatusChangedTo(null);
    try {
      const result = await updateBookingStatus(booking.id, target, booking.status);
      if (!result.success) {
        setStatusError(result.error || "Unable to update the booking status. Please try again.");
        return;
      }
      setHoldExpiresOn("");
      if (baseline.current) baseline.current.holdExpiresOn = "";
      setStatusNotice(`Status changed to ${BOOKING_STATUS_LABELS[target].toLowerCase()}.`);
      setStatusChangedTo(target);
      refreshAfterWrite();
    } catch {
      setStatusError("Unable to confirm the status change. Reload the booking before retrying.");
    } finally {
      statusInFlight.current = false;
      setPendingStatus(null);
    }
  };

  const handleUpdateBooking = async () => {
    if (saveInFlight.current || isRefreshing) return;
    setIsSaved(false);
    setLogisticsDraftOpen(null);
    // The save reports its own result: an earlier status notice no longer applies.
    setStatusNotice("");
    setStatusChangedTo(null);
    setSaveError(null);
    setSaveConflict(false);
    setCurrentLoaded(false);
    setFeeError(null);
    // Review DATA-01: a partly typed date or time reads as empty and would clear the saved value.
    const incomplete = incompleteDateTimeField(
      ["booking-date", "booking-hold-expiry", "booking-start-time", "booking-duration", "booking-doors-open", "booking-doors-close"]
        .map((id) => document.getElementById(id) as HTMLInputElement | null),
    );
    if (incomplete) {
      setSaveError(incompleteDateTimeMessage(incomplete));
      return;
    }
    if (durationText !== null && durationText.trim() !== "" && parseLongDuration(durationText) === null) {
      setSaveError(LONG_DURATION_ERROR);
      setActiveTab("Performance");
      return;
    }
    const uncertain = uncertainFields.current;
    // DATE-01: the accepted range applies to a date this save writes. The date is sent only when
    // changed, so an unrelated edit (a note) never depends on it.
    const bookingDateChanged = bookingDate !== (baseline.current ?? editBaseline(booking)).date || uncertain.has("date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate) || (bookingDateChanged && !createBookingSchema.shape.date.safeParse(bookingDate).success)) {
      setSaveError(dateRangeIssue(bookingDate, "a booking date", OPERATIONAL_DATE_RANGE) ?? "Enter a valid booking date");
      setActiveTab("Performance");
      return;
    }
    const holdExpiryChanged = booking.status === "hold" &&
      (holdExpiresOn !== (baseline.current ?? editBaseline(booking)).holdExpiresOn || uncertain.has("hold_expires_on"));
    if (holdExpiryChanged && holdExpiresOn && !updateBookingSchema.shape.hold_expires_on.safeParse(holdExpiresOn).success) {
      setSaveError(dateRangeIssue(holdExpiresOn, "a hold expiry date", OPERATIONAL_DATE_RANGE) ?? "Enter a valid hold expiry date");
      return;
    }
    const fee = parseBookingFee(feeAmount, feeCurrency);
    if (feeDirty && !fee.success) {
      feeFocusTarget.current = fee.field;
      setFeeError(fee);
      setActiveTab("Financial");
      return;
    }
    // Commission: sent only when edited. A fixed amount is read in the fee currency of this draft.
    setCommissionError(null);
    let commissionPatch: { commission_type: CommissionType | null; commission_value: number | null; commission_mode: CommissionMode | null; expected_fee_currency?: BookingFeeCurrency } | null = null;
    if (commissionDirty || uncertain.has("commission_type")) {
      const failCommission = (message: string) => { setCommissionError(message); setActiveTab("Financial"); };
      if (commissionType === "") {
        commissionPatch = { commission_type: null, commission_value: null, commission_mode: null };
      } else if (commissionType === "percent") {
        const percent = parseCommissionPercent(commissionValue);
        if (!percent.success) return failCommission(percent.error);
        commissionPatch = { commission_type: "percent", commission_value: percent.data, commission_mode: commissionMode };
      } else {
        if (!feeDirty && feeCurrency !== (booking.fee_currency ?? "")) {
          // The saved fee currency changed under an unchanged fee draft: adopt it and let the
          // member re-check the amount, instead of reinterpreting it in the new currency.
          setFeeSync({ ...feeSync, rebasePending: false, commissionHydrationPending: false });
          setFeeAmount(formatBookingFeeInput(booking.fee_amount_minor, booking.fee_currency));
          setFeeCurrency(booking.fee_currency ?? "");
          setFeeBaseline({ fee_amount_minor: booking.fee_amount_minor, fee_currency: booking.fee_currency });
          return failCommission(COMMISSION_CURRENCY_CHANGED_MESSAGE);
        }
        const currency = BOOKING_FEE_CURRENCIES.find((code) => code === feeCurrency);
        if (!currency) return failCommission("Choose a booking fee currency before entering a fixed commission");
        const amount = parseMoneyAmount(commissionValue, currency, "commission amount");
        if (!amount.success) return failCommission(amount.error);
        const draftFee = fee.success ? fee.data.fee_amount_minor : null;
        if (commissionMode === "included" && draftFee !== null && amount.data > draftFee) return failCommission(COMMISSION_WITHIN_FEE_MESSAGE);
        commissionPatch = { commission_type: "fixed", commission_value: amount.data, commission_mode: commissionMode, expected_fee_currency: currency };
      }
    }
    if (taxNote.trim().length > MAX_TAX_NOTE_LENGTH) {
      setSaveError(`Tax note must be at most ${MAX_TAX_NOTE_LENGTH} characters`);
      setActiveTab("Financial");
      return;
    }
    const saved = baseline.current ?? editBaseline(booking);
    const detailPatch: Record<string, string | number | null> = {};
    for (const field of BOOKING_DETAIL_FIELDS) {
      if (sameBookingDetail(details[field.key], saved.details[field.key]) && !uncertain.has(field.key)) continue;
      const parsed = bookingDetailValue(field, details[field.key]);
      if (!parsed.success) {
        setSaveError(parsed.error);
        setActiveTab("Performance");
        return;
      }
      detailPatch[field.key] = parsed.value;
    }
    saveInFlight.current = true;
    const submittedRevision = draftRevision.current;
    setIsSaving(true);

    // Send only what this editor changed since the values it loaded or last saved,
    // so a concurrent edit to another field is not overwritten with a stale copy.
    const send = (field: string, changed: boolean) => changed || uncertain.has(field);
    const feePatch = feeDirty && fee.success && send("fee_amount_minor",
      fee.data.fee_amount_minor !== feeBaseline.fee_amount_minor || fee.data.fee_currency !== feeBaseline.fee_currency)
      ? fee.data : null;
    const submitted: EditBaseline = {
      date: bookingDate, startTime, durationMinutes, notes,
      venueName, venueAddress, contactNameMain, contactPhoneMain, contactEmailMain,
      promoterId,
      taxNote,
      holdExpiresOn,
      details,
    };

    const patch = {
      ...(send("date", bookingDate !== saved.date) ? { date: bookingDate } : {}),
      ...(feePatch ?? {}),
      ...(commissionPatch ?? {}),
      ...(send("tax_note", !sameText(taxNote, saved.taxNote)) ? { tax_note: taxNote } : {}),
      ...(holdExpiryChanged ? { hold_expires_on: holdExpiresOn || null } : {}),
      ...(send("promoter_id", promoterId !== saved.promoterId) ? { promoter_id: promoterId || null } : {}),
      ...(send("start_time", startTime !== saved.startTime) ? { start_time: startTime } : {}),
      ...(send("duration_minutes", durationMinutes !== saved.durationMinutes) ? { duration_minutes: durationMinutes || null } : {}),
      ...(send("notes", notes !== saved.notes) ? { notes: notes || null } : {}),
      ...(send("venue_name", !sameText(venueName, saved.venueName)) ? { venue_name: venueName } : {}),
      ...(send("venue_address", !sameText(venueAddress, saved.venueAddress)) ? { venue_address: venueAddress } : {}),
      ...(send("contact_name_main", !sameText(contactNameMain, saved.contactNameMain)) ? { contact_name_main: contactNameMain } : {}),
      ...(send("contact_phone_main", !sameText(contactPhoneMain, saved.contactPhoneMain)) ? { contact_phone_main: contactPhoneMain } : {}),
      ...(send("contact_email_main", !sameText(contactEmailMain, saved.contactEmailMain)) ? { contact_email_main: contactEmailMain } : {}),
      // Shape checked field by field above; updateBookingSchema validates it again on the server.
      ...(detailPatch as Partial<BookingShowDetails>),
    };

    try {
      const result = await updateBooking(booking.id, patch, draftVersion.current);
      if (result.conflict) {
        // BF02: nothing was written. The draft stays as typed until the user loads the current booking.
        setSaveConflict(true);
        setSaveError(BOOKING_SAVE_CONFLICT_MESSAGE);
        return;
      }
      if (!result.success) {
        setSaveError(result.error === "Booking not found"
          ? UNAVAILABLE_SAVE
          : result.error || "Unable to save booking. Please try again.");
        // Load the saved currency so the next save adopts it before re-checking the amount.
        if (result.error === COMMISSION_CURRENCY_CHANGED_MESSAGE) router.refresh();
        return;
      }
      baseline.current = submitted;
      if (result.version) draftVersion.current = result.version;
      if (feePatch) setFeeBaseline(feePatch);
      if (feePatch || commissionPatch) {
        // A fee acknowledgement supersedes the deferred rebase. A commission-only
        // acknowledgement skips only stale commission hydration, not the fee rebase.
        setFeeSync((current) => current.rebasePending
          ? { ...current, rebasePending: !feePatch, commissionHydrationPending: false }
          : current);
      }
      uncertain.clear();
      setFeeDirty(false);
      setCommissionDirty(false);
      setCommissionPrefilled(false);
      setIsSaved(draftRevision.current === submittedRevision);
      setLogisticsDraftOpen(openLogisticsDrafts(editorRoot.current, paymentDraftOpen.current));
      refreshAfterWrite();
    } catch {
      // The write may have committed: keep these fields in every later save until one is confirmed.
      for (const field of Object.keys(patch)) uncertain.add(field);
      setSaveError(UNCONFIRMED_SAVE);
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleteInFlight.current || deleteBlocked) return;
    deleteInFlight.current = true;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const result = await deleteBooking(booking.id);
      if (result.success) {
        router.push("/dashboard/bookings");
      } else if (result.error === BOOKING_EVENT_COPY.bookingHasEvent) {
        // An event was linked meanwhile (another tab): keep the booking and show the link.
        setShowDeleteConfirm(false);
        setDeleteError(BOOKING_EVENT_COPY.bookingHasEvent);
        router.refresh();
      } else {
        // Only the fixed "has payments" copy is shown as returned; anything else stays generic.
        setDeleteError(result.error === BOOKING_HAS_PAYMENTS_MESSAGE ? BOOKING_HAS_PAYMENTS_MESSAGE : "Unable to delete booking. Please try again.");
      }
    } catch {
      setDeleteError(
        "Unable to confirm deletion. Check the booking list before retrying."
      );
    } finally {
      deleteInFlight.current = false;
      setIsDeleting(false);
    }
  };

  const realName = artist.surname
    ? `${artist.name || ""} ${artist.surname}`.trim()
    : artist.name || "";

  return (
    <>
    {referentePanel && <div className="mx-auto mb-4 w-full min-w-0 max-w-5xl">{referentePanel}</div>}
    <div ref={editorRoot} className="w-full min-w-0 max-w-5xl mx-auto" onChangeCapture={(event) => {
      // Review TRAVEL-02 / F36: Travel, Accommodation and payment drafts have their own save. Typing
      // there neither hides nor invalidates the outcome of Update booking; only a booking field does.
      if (event.target instanceof Element && event.target.closest("[data-own-save]")) return;
      draftRevision.current += 1; setIsSaved(false);
    }}>
      {/* Card container */}
      <div className="min-w-0 bg-card border border-border rounded-xl shadow-sm">
        {/* Header row */}
        <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6 border-b border-border">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-foreground">
              Event booking
            </h1>
            <Badge variant={bookingStatusBadgeVariant(booking.status)} aria-label={`Status: ${BOOKING_STATUS_LABELS[booking.status]}`}>
              {BOOKING_STATUS_LABELS[booking.status]}
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-3">
          <Link
            href={`/dashboard/bookings/${booking.id}/travel-sheet`}
            className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-foreground underline-offset-4 hover:underline focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          >
            <FileText aria-hidden="true" className="h-4 w-4" />
            Travel sheet
          </Link>
          <Link
            href="/dashboard/bookings"
            className="rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
            aria-label="Close booking, back to Bookings"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </Link>
          </div>
        </div>

        {/* Artist summary bar */}
        <div className="grid min-w-0 gap-4 px-4 py-4 sm:px-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] bg-muted/30 border-b border-border">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar className="h-14 w-14 shrink-0">
              <AvatarImage
                src={artist.profile_image_url || undefined}
                alt={artistDisplayName}
              />
              <AvatarFallback className="bg-muted text-foreground">
                {getInitials(artistDisplayName)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 break-words">
              <h2 className="font-semibold text-lg text-foreground">
                {artistDisplayName}
              </h2>
              <p className="text-sm text-muted-foreground">
                {realName || "Name unknown"}
              </p>
            </div>
          </div>
          <div className="grid min-w-0 grid-cols-[minmax(5rem,1fr)_minmax(0,auto)] items-start gap-4 break-words xl:text-right">
            <div>
              <p className="text-sm text-foreground">
                {artist.location || "Not set"}
              </p>
              <p className="text-xs text-muted-foreground">Location</p>
            </div>
            <div>
              <p className="font-semibold text-lg text-foreground">
                {formatArtistBaseRate(artist.fee, artist.currency)}
              </p>
              <p className="text-xs text-muted-foreground">Base rate</p>
            </div>
          </div>
        </div>

        {/* Status: transitions are separate from "Update booking" and apply immediately. */}
        <section aria-labelledby="booking-status-heading" className="space-y-3 border-b border-border px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 id="booking-status-heading" className="text-base font-medium text-foreground">Status</h2>
            <Badge variant={bookingStatusBadgeVariant(booking.status)}>{BOOKING_STATUS_LABELS[booking.status]}</Badge>
            {holdExpired && <Badge variant="destructive">Hold expired</Badge>}
            {holdPriority && <Badge variant="outline">{holdPriority}</Badge>}
          </div>
          {statusTargets.length > 0 && (
            <p id="booking-status-scope" className="text-sm text-muted-foreground">
              Status changes apply immediately to the saved booking on {savedDateLabel(booking.date)}.
              Other booking edits on this page are saved only with Update booking; travel, accommodation and payment forms have their own save.
            </p>
          )}
          {draftDateChanged && (
            <p className="text-sm text-foreground">
              The booking date below is changed but not saved. Status{holdPriority ? ", hold priority" : ""} and
              hold expiry still refer to the saved date, {savedDateLabel(booking.date)}.
            </p>
          )}
          {holdExpired && (
            <p className="text-sm text-muted-foreground">
              The hold expiry date has passed. The booking stays on hold until you change its status; nothing was cancelled.
            </p>
          )}
          {completionHint && (
            <p className="text-sm text-muted-foreground">This show date has passed. Mark as completed once the show has taken place.</p>
          )}
          {(booking.status === "completed" || statusTargets.includes("completed")) && (
            <p className="text-sm text-muted-foreground">Completed means the show took place. It does not record a payment.</p>
          )}
          {booking.status === "hold" && (
            <div className="max-w-xs">
              <label htmlFor="booking-hold-expiry" className="mb-1.5 block text-xs font-medium text-foreground">
                Hold expires on (optional)
              </label>
              <Input
                id="booking-hold-expiry"
                type="date"
                value={holdExpiresOn}
                onChange={(event) => setHoldExpiresOn(event.target.value)}
                disabled={isSaving}
                aria-describedby="booking-hold-expiry-help"
                className="h-9 min-w-0 text-sm"
              />
              <p id="booking-hold-expiry-help" className="mt-1.5 text-xs text-muted-foreground">
                Saved with Update booking. After this date the hold is flagged as expired; it is not cancelled or changed automatically.
              </p>
            </div>
          )}
          {statusTargets.length > 0 ? (
            <div role="group" aria-label="Change status" className="flex min-w-0 flex-wrap gap-2">
              {statusTargets.map((target) => (
                <Button
                  key={target}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (pendingStatus !== null || isRefreshing) return;
                    if (target === "cancelled") setConfirmCancel(true);
                    else void handleStatusChange(target);
                  }}
                  aria-disabled={pendingStatus !== null || isRefreshing}
                  className="h-auto min-h-9 whitespace-normal aria-disabled:cursor-wait aria-disabled:opacity-50"
                >
                  {pendingStatus === target ? "Updating..." : BOOKING_TRANSITION_LABELS[target]}
                </Button>
              ))}
            </div>
          ) : cancelledWithEvent ? null : (
            <p className="text-sm text-muted-foreground">
              {booking.status === "completed" ? "A completed booking cannot change status." : "No status change is available right now."}
            </p>
          )}
          {cancelledWithEvent && (
            <p className="text-sm text-muted-foreground">
              {`This booking has an event and was cancelled, so it cannot be reopened. ${BOOKING_EVENT_COPY.rebook} `}
              <Link href={`/dashboard/artists/${booking.artist_id}`} className="font-medium text-foreground underline underline-offset-4">
                {`Open ${artistDisplayName} to create a new booking`}
              </Link>
            </p>
          )}
          <Dialog open={confirmCancel} onOpenChange={(open) => { if (!open) setConfirmCancel(false); }}>
            <DialogContent showCloseButton={false} role="alertdialog">
              <DialogHeader>
                <DialogTitle>Cancel this booking?</DialogTitle>
                <DialogDescription>
                  {cancelBookingConfirmCopy(linkedEvent === "unavailable" ? "unknown" : hasLinkedEvent)}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setConfirmCancel(false)} autoFocus>
                  Keep booking
                </Button>
                <Button type="button" variant="destructive" onClick={() => handleStatusChange("cancelled")}>
                  Yes, cancel booking
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          {statusError && <p role="alert" className="text-sm text-destructive">{statusError}</p>}
          {isRefreshing && statusNotice && (
            <p role="status" className="text-sm text-muted-foreground">Updating the page...</p>
          )}
          {statusNotice && !isRefreshing && <p role="status" className="text-sm text-foreground">{statusNotice}</p>}
          {statusNotice && statusChangedTo && !isRefreshing && (
            <p className="text-sm">
              <Link href={`/dashboard/bookings?status=${statusChangedTo}`} className="underline underline-offset-4">
                {`View ${BOOKING_STATUS_LABELS[statusChangedTo].toLowerCase()} bookings`}
              </Link>
            </p>
          )}
        </section>

        {linkedEvent !== undefined && (
          <BookingEventLink bookingId={booking.id} status={booking.status} linkedEvent={linkedEvent} />
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-0 min-w-0">
          <div className="px-4 py-3 sm:px-6 border-b border-border">
            <TabsList aria-label="Booking sections" className="grid h-auto w-full grid-cols-2 gap-1 bg-transparent p-0 sm:grid-cols-3 xl:flex xl:justify-start">
              {TABS.map((tab) => (
                <TabsTrigger key={tab} value={tab.replaceAll(" ", "-")} className="min-h-10 min-w-0 whitespace-normal px-3 py-2 xl:flex-none data-[state=active]:bg-muted data-[state=active]:shadow-none">
                  {tab}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <TabsContent value="Performance" className="min-w-0 px-4 py-6 sm:px-6">
            <div className="space-y-8">
              {/* Performance date & time */}
              <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <div>
                  <h3 className="text-base font-medium text-foreground mb-3">
                    Performance date
                  </h3>
                  <div className="bg-muted/50 rounded-lg p-4">
                    <label htmlFor="booking-date" className="mb-1.5 block text-xs font-medium text-foreground">
                      Booking date
                    </label>
                    <Input
                      id="booking-date"
                      type="date"
                      required
                      value={bookingDate}
                      onChange={(event) => setBookingDate(event.target.value)}
                      disabled={isSaving}
                      aria-describedby={sameDayNotice ? "booking-same-day" : undefined}
                      className="h-9 min-w-0 text-sm"
                    />
                    {sameDayNotice && (
                      <p id="booking-same-day" role="status" className="mt-2 text-sm text-muted-foreground">
                        {draftDateChanged && <span>{`For the new date ${savedDateLabel(bookingDate)} (not saved yet): `}</span>}
                        <span>{sameDayNotice}</span>
                      </p>
                    )}
                  </div>
                </div>
                <div>
                  <h3 className="text-base font-medium text-foreground mb-3">
                    Performance time
                  </h3>
                  <div className="border border-border rounded-lg p-4">
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label htmlFor="booking-start-time" className="text-xs font-medium text-foreground mb-1.5 block">
                          Start time
                        </label>
                        <div className="relative">
                          <Clock className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                          <Input
                            id="booking-start-time"
                            type="time"
                            value={startTime}
                            onChange={(e) => setStartTime(e.target.value)}
                            className="min-w-0 pl-8 h-9 text-sm"
                          />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <label htmlFor="booking-duration" className="text-xs font-medium text-foreground mb-1.5 block">
                          Duration
                        </label>
                        <Input
                          id="booking-duration"
                          type={durationText === null ? "time" : "text"}
                          inputMode={durationText === null ? undefined : "numeric"}
                          placeholder={durationText === null ? undefined : "hh:mm"}
                          aria-describedby={durationText === null ? undefined : "booking-duration-hint"}
                          value={durationText ?? formatDuration(durationMinutes)}
                          onChange={(e) => {
                            if (durationText !== null) {
                              setDurationText(e.target.value);
                              if (e.target.value.trim() === "") setDurationMinutes(0);
                              else {
                                const parsed = parseLongDuration(e.target.value);
                                if (parsed !== null) setDurationMinutes(parsed);
                              }
                              return;
                            }
                            const [h, m] = e.target.value
                              .split(":")
                              .map(Number);
                            setDurationMinutes((h || 0) * 60 + (m || 0));
                          }}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                        {durationText !== null && (
                          <p id="booking-duration-hint" className="mt-1 text-xs text-muted-foreground">{LONG_DURATION_HINT}</p>
                        )}
                      </div>
                      <div className="min-w-0">
                        <label htmlFor="booking-end-time" className="text-xs font-medium text-foreground mb-1.5 block">
                          End time
                        </label>
                        <Input
                          id="booking-end-time"
                          readOnly
                          value={computeEndTime()}
                          className="min-w-0 h-9 border-transparent bg-muted/50 text-sm text-muted-foreground"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-sm text-muted-foreground">
                Drivers are recorded per travel leg in the Travel tab.
              </p>
              {/* Venue & Additional details */}
              <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2">
                <div>
                  <h3 className="text-base font-medium text-foreground mb-3">
                    Venue
                  </h3>
                  <div className="border border-border rounded-lg p-4">
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="venue-name" className="text-xs font-medium text-foreground mb-1.5 block">
                          Venue name
                        </label>
                        <Input
                          placeholder="Venue name"
                          id="venue-name"
                          value={venueName}
                          onChange={(e) => setVenueName(e.target.value)}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="venue-address" className="text-xs font-medium text-foreground mb-1.5 block">
                          Venue address
                        </label>
                        <Input
                          placeholder="Venue address"
                          id="venue-address"
                          value={venueAddress}
                          onChange={(e) => setVenueAddress(e.target.value)}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-venue-web" className="text-xs font-medium text-foreground mb-1.5 block">
                          Venue website
                        </label>
                        <Input
                          placeholder="Venue website"
                          {...detailInput("venue_web")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-stage" className="text-xs font-medium text-foreground mb-1.5 block">
                          Stage
                        </label>
                        <Input
                          placeholder="Stage"
                          {...detailInput("stage")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-capacity" className="text-xs font-medium text-foreground mb-1.5 block">
                          Capacity
                        </label>
                        <Input
                          placeholder="Capacity"
                          {...detailInput("capacity")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-doors-open" className="text-xs font-medium text-foreground mb-1.5 block">
                          Doors open
                        </label>
                        <Input
                          placeholder="Doors open"
                          type="time"
                          {...detailInput("doors_open")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-doors-close" className="text-xs font-medium text-foreground mb-1.5 block">
                          Doors close
                        </label>
                        <Input
                          placeholder="Doors close"
                          type="time"
                          {...detailInput("doors_close")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                    </div>
                  </div>
                </div>
                <div>
                  <h3 className="text-base font-medium text-foreground mb-3">
                    Additional details
                  </h3>
                  <div className="border border-border rounded-lg p-4">
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="booking-event-type" className="text-xs font-medium text-foreground mb-1.5 block">
                          Event type
                        </label>
                        <Input
                          placeholder="Event type"
                          {...detailInput("event_type")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-expected-audience" className="text-xs font-medium text-foreground mb-1.5 block">
                          Expected audience
                        </label>
                        <Input
                          placeholder="Expected audience"
                          {...detailInput("expected_audience")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-billing" className="text-xs font-medium text-foreground mb-1.5 block">
                          Billing
                        </label>
                        <Input
                          placeholder="Billing"
                          {...detailInput("billing")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-distance-airport-hotel" className="text-xs font-medium text-foreground mb-1.5 block">
                          Distance airport → hotel
                        </label>
                        <Input
                          placeholder="Distance airport → hotel"
                          {...detailInput("distance_airport_hotel")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-distance-hotel-club" className="text-xs font-medium text-foreground mb-1.5 block">
                          Distance hotel → club
                        </label>
                        <Input
                          placeholder="Distance hotel → club"
                          {...detailInput("distance_hotel_club")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Lineup */}
              <div>
                <h3 className="text-base font-medium text-foreground mb-3">
                    Lineup
                  </h3>
                  <div className="border border-border rounded-lg p-4">
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="booking-lineup-open" className="text-xs font-medium text-foreground mb-1.5 block">
                          Opening act
                        </label>
                        <Input
                          placeholder="Opening act"
                          {...detailInput("lineup_open")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-lineup-close" className="text-xs font-medium text-foreground mb-1.5 block">
                          Closing act
                        </label>
                        <Input
                          placeholder="Closing act"
                          {...detailInput("lineup_close")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="booking-other-acts" className="text-xs font-medium text-foreground mb-1.5 block">
                          Other acts
                        </label>
                        <Textarea
                          placeholder="Other acts"
                          maxLength={2000}
                          {...detailInput("other_acts")}
                          className="min-h-[72px] min-w-0 text-sm placeholder:text-foreground"
                        />
                      </div>
                    </div>
                  </div>
                </div>

              {/* Production */}
                <div>
                  <h3 className="text-base font-medium text-foreground mb-3">
                    Production and hospitality
                  </h3>
                  <div className="border border-border rounded-lg p-4">
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="booking-visuals" className="text-xs font-medium text-foreground mb-1.5 block">
                          Visuals
                        </label>
                        <Textarea
                          placeholder="Visuals"
                          maxLength={1000}
                          {...detailInput("visuals")}
                          className="min-h-[72px] min-w-0 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-hospitality" className="text-xs font-medium text-foreground mb-1.5 block">
                          Hospitality
                        </label>
                        <Textarea
                          placeholder="Hospitality"
                          maxLength={2000}
                          {...detailInput("hospitality")}
                          className="min-h-[72px] min-w-0 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="booking-emergency-contacts" className="text-xs font-medium text-foreground mb-1.5 block">
                          Emergency contacts
                        </label>
                        <Textarea
                          placeholder="Emergency contacts"
                          maxLength={2000}
                          {...detailInput("emergency_contacts")}
                          className="min-h-[72px] min-w-0 text-sm placeholder:text-foreground"
                        />
                      </div>
                    </div>
                  </div>
                </div>

              {/* Contact info */}
              <div>
                <h3 className="text-base font-medium text-foreground mb-3">
                  Contact info
                </h3>
                <div className="space-y-4">
                  {promoters !== undefined && (
                    <BookingPromoterSelect
                      id="booking-promoter"
                      value={promoterId}
                      onChange={setPromoterId}
                      options={promoters}
                      disabled={isSaving}
                      className="max-w-md"
                    />
                  )}
                  {/* Main contact */}
                  <div className="border border-border rounded-lg p-4">
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label htmlFor="contact-name-main" className="text-xs font-medium text-foreground mb-1.5 block">
                          Contact name (main)
                        </label>
                        <Input
                          placeholder="Contact name"
                          id="contact-name-main"
                          value={contactNameMain}
                          onChange={(e) => setContactNameMain(e.target.value)}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="contact-phone-main" className="text-xs font-medium text-foreground mb-1.5 block">
                          Phone number
                        </label>
                        <Input
                          placeholder="Phone number"
                          id="contact-phone-main"
                          value={contactPhoneMain}
                          onChange={(e) => setContactPhoneMain(e.target.value)}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="contact-email-main" className="text-xs font-medium text-foreground mb-1.5 block">
                          Email
                        </label>
                        <Input
                          placeholder="Email"
                          id="contact-email-main"
                          type="email"
                          value={contactEmailMain}
                          onChange={(e) => setContactEmailMain(e.target.value)}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Secondary contact */}
                  <div className="min-w-0 border border-border rounded-lg p-4">
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label htmlFor="booking-contact-name-secondary" className="text-xs font-medium text-foreground mb-1.5 block">
                          Contact name (secondary)
                        </label>
                        <Input
                          placeholder="Contact name"
                          {...detailInput("contact_name_secondary")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-contact-phone-secondary" className="text-xs font-medium text-foreground mb-1.5 block">
                          Phone number (secondary)
                        </label>
                        <Input
                          placeholder="Phone number"
                          {...detailInput("contact_phone_secondary")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="booking-contact-email-secondary" className="text-xs font-medium text-foreground mb-1.5 block">
                          Email (secondary)
                        </label>
                        <Input
                          placeholder="Email"
                          type="email"
                          {...detailInput("contact_email_secondary")}
                          className="min-w-0 h-9 text-sm placeholder:text-foreground"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <h3 className="text-base font-medium text-foreground mb-3">
                  <label htmlFor="booking-note">Note</label>
                </h3>
                <Textarea
                  id="booking-note"
                  placeholder="Type your note here."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-w-0 min-h-[100px] resize-y placeholder:text-foreground"
                />
              </div>
            </div>
          </TabsContent>
          <TabsContent value="Financial" className="min-w-0 px-4 py-6 sm:px-6">
            <div className="max-w-xl space-y-4">
              <h2 className="text-base font-medium text-foreground">Booking fee</h2>
              <p id="booking-fee-help" className="text-sm text-muted-foreground">
                Recorded for this booking only. This does not change the artist&apos;s base rate or confirm the booking.
                Clear both fields to remove the fee. Enter amounts without grouping separators; JPY uses whole numbers.
              </p>
              <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="booking-fee-amount" className="mb-1.5 block text-xs font-medium text-foreground">
                    Booking fee amount
                  </label>
                  <Input
                    id="booking-fee-amount"
                    ref={(element) => focusFeeError("amount", element)}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={feeAmount}
                    onChange={(event) => { setFeeAmount(event.target.value); startFeeDraft(); setFeeError(null); }}
                    disabled={isSaving}
                    aria-invalid={feeError?.field === "amount"}
                    aria-describedby={feeError?.field === "amount" ? "booking-fee-help booking-fee-amount-error" : "booking-fee-help"}
                    className="h-9 min-w-0 text-sm"
                  />
                  {feeError?.field === "amount" && (
                    <p id="booking-fee-amount-error" role="alert" className="mt-1.5 text-sm text-destructive">{feeError.error}</p>
                  )}
                </div>
                <div className="min-w-0">
                  <label htmlFor="booking-fee-currency" className="mb-1.5 block text-xs font-medium text-foreground">
                    Booking fee currency
                  </label>
                  <select
                    id="booking-fee-currency"
                    ref={(element) => focusFeeError("currency", element)}
                    value={feeCurrency}
                    onChange={(event) => {
                      setFeeCurrency(event.target.value); startFeeDraft(); setFeeError(null);
                      if (applyFixedDefault(event.target.value)) return;
                      // A fixed commission is an amount in the fee currency: re-read it in the new one.
                      if (commissionType === "fixed") setCommissionDirty(true);
                    }}
                    disabled={isSaving || hasPayments}
                    aria-invalid={feeError?.field === "currency"}
                    aria-describedby={feeError?.field === "currency" ? "booking-fee-help booking-fee-currency-error" : "booking-fee-help"}
                    className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-invalid:border-destructive"
                  >
                    <option value="">Not specified</option>
                    {BOOKING_FEE_CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                  </select>
                  {feeError?.field === "currency" && (
                    <p id="booking-fee-currency-error" role="alert" className="mt-1.5 text-sm text-destructive">{feeError.error}</p>
                  )}
                </div>
              </div>
              {hasPayments && (
                <p className="text-sm text-muted-foreground">
                  Payments are recorded for this booking: the fee amount can change, the fee currency cannot.
                </p>
              )}
              {savedFeeMovedUnderDraft && (
                <p role="status" className="text-sm text-muted-foreground">
                  The saved fee was changed elsewhere and is now {savedFeeLabel}. Your edited fee above is kept and is saved only with Update booking.
                </p>
              )}
              {feeCurrencyDiverged && (
                <div className="flex flex-wrap items-center gap-3">
                  <p role="status" className="text-sm text-destructive">
                    The fee currency was changed before a payment was recorded and cannot be saved.
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={restoreFeeCurrency} disabled={isSaving}>
                    Restore saved currency ({savedFeeCurrency || "Not specified"})
                  </Button>
                </div>
              )}

              <h2 className="pt-4 text-base font-medium text-foreground">Agency commission</h2>
              <p id="booking-commission-help" className="text-sm text-muted-foreground">
                Saved with Update booking. New bookings start from the artist&apos;s default commission, if one is set;
                a fixed default applies only when the fee is in the same currency. A fixed amount is in the booking fee currency.
              </p>
              <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="booking-commission-type" className="mb-1.5 block text-xs font-medium text-foreground">
                    Commission type
                  </label>
                  <select
                    id="booking-commission-type"
                    value={commissionType}
                    onChange={(event) => {
                      setCommissionType(event.target.value as CommissionType | "");
                      setCommissionValue(""); setCommissionDirty(true); setCommissionError(null); setCommissionPrefilled(false);
                    }}
                    disabled={isSaving}
                    aria-describedby="booking-commission-help"
                    className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <option value="">No commission</option>
                    <option value="percent">Percentage of the fee</option>
                    <option value="fixed">Fixed amount</option>
                  </select>
                </div>
                {commissionType !== "" && (
                  <div className="min-w-0">
                    <label htmlFor="booking-commission-value" className="mb-1.5 block text-xs font-medium text-foreground">
                      {commissionType === "percent" ? "Commission percentage (%)" : `Commission amount (${feeCurrency || "fee currency"})`}
                    </label>
                    <Input
                      id="booking-commission-value"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={commissionValue}
                      onChange={(event) => { setCommissionValue(event.target.value); setCommissionDirty(true); setCommissionError(null); setCommissionPrefilled(false); }}
                      disabled={isSaving}
                      aria-invalid={commissionError !== null}
                      aria-describedby={commissionError ? "booking-commission-help booking-commission-error" : "booking-commission-help"}
                      className="h-9 min-w-0 text-sm"
                    />
                  </div>
                )}
                {commissionType !== "" && (
                  <div className="min-w-0 sm:col-span-2">
                    <label htmlFor="booking-commission-mode" className="mb-1.5 block text-xs font-medium text-foreground">
                      Commission mode
                    </label>
                    <select
                      id="booking-commission-mode"
                      value={commissionMode}
                      onChange={(event) => { setCommissionMode(event.target.value as CommissionMode); setCommissionDirty(true); setCommissionError(null); setCommissionPrefilled(false); }}
                      disabled={isSaving}
                      className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      {COMMISSION_MODES.map((mode) => <option key={mode} value={mode}>{COMMISSION_MODE_LABELS[mode]}</option>)}
                    </select>
                  </div>
                )}
              </div>
              {commissionError && (
                <p id="booking-commission-error" role="alert" className="text-sm text-destructive">{commissionError}</p>
              )}
              {commissionDefaultNotice && (
                <p id="booking-commission-default" className="text-sm text-muted-foreground">{commissionDefaultNotice}</p>
              )}

              <h2 className="pt-4 text-base font-medium text-foreground">
                <label htmlFor="booking-tax-note">Tax note</label>
              </h2>
              <Textarea
                id="booking-tax-note"
                value={taxNote}
                onChange={(event) => setTaxNote(event.target.value)}
                disabled={isSaving}
                maxLength={MAX_TAX_NOTE_LENGTH}
                aria-describedby="booking-tax-note-help"
                className="min-w-0 min-h-[80px] resize-y"
              />
              <p id="booking-tax-note-help" className="text-xs text-muted-foreground">
                Free text, saved with Update booking. No tax is calculated from it.
              </p>
            </div>
            <div data-own-save="" className="mt-8 max-w-3xl border-t border-border pt-6">
              <BookingPayments
                bookingId={booking.id}
                feeMinor={booking.fee_amount_minor}
                feeCurrency={booking.fee_currency}
                commission={savedCommission}
                payments={payments}
                receipts={receipts}
                today={today}
                state={paymentsState}
                currencyChangePending={feeCurrency !== (booking.fee_currency ?? "")}
              />
            </div>
          </TabsContent>
          {/* Mounted while hidden so an unsaved travel or accommodation draft survives a tab switch. */}
          {travelPanel && (
            <TabsContent value="Travel" forceMount data-own-save="" className="min-w-0 px-4 py-6 sm:px-6 data-[state=inactive]:hidden">
              {travelPanel}
            </TabsContent>
          )}
          {accommodationPanel && (
            <TabsContent value="Accommodation" forceMount data-own-save="" className="min-w-0 px-4 py-6 sm:px-6 data-[state=inactive]:hidden">
              {accommodationPanel}
            </TabsContent>
          )}
          {/* Mounted while hidden so refreshed contacts stay across a tab switch. */}
          {artistContactsPanel && (
            <TabsContent value="Artist-contacts" forceMount className="min-w-0 px-4 py-6 sm:px-6 data-[state=inactive]:hidden">
              {artistContactsPanel}
            </TabsContent>
          )}
          {TABS.filter((tab) => tab !== "Performance" && tab !== "Financial"
            && !(tab === "Travel" && travelPanel) && !(tab === "Accommodation" && accommodationPanel) && !(tab === "Artist contacts" && artistContactsPanel)).map((tab) => (
            <TabsContent key={tab} value={tab.replaceAll(" ", "-")} className="min-w-0 px-4 py-16 text-center sm:px-6">
              <h2 className="text-lg font-medium text-foreground mb-2">{tab}</h2>
              <p className="text-muted-foreground">This section is coming soon.</p>
            </TabsContent>
          ))}
        </Tabs>

        {/* Bottom actions */}
        <div className="flex flex-col gap-4 rounded-b-xl bg-card px-4 py-4 sm:px-6 lg:sticky lg:bottom-0 lg:z-10 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between border-t border-border">
          <div className="relative">
            {deleteError && !deleteBlocked && (
              <p role="alert" className="mb-2 text-sm text-destructive">
                {deleteError}
              </p>
            )}
            {deleteBlocked ? (
              // A booking with an event (008, BB011) or with any payment row (007 RESTRICT FK,
              // owner decision incl. voided or corrected rows) is cancelled, never deleted. The
              // database stays the authority; this only avoids a dead end.
              // On wide screens the footer is sticky: keep the reason beside the button so it stays short.
              <div className="flex max-w-md flex-col gap-2 lg:max-w-xl lg:flex-row lg:items-center lg:gap-3">
                <Button variant="outline" disabled aria-describedby={deleteBlockedId} className="lg:shrink-0">
                  <Trash2 aria-hidden="true" className="h-4 w-4 mr-2" />
                  Delete
                </Button>
                <p id={deleteBlockedId} className="text-sm text-muted-foreground">
                  {bookingDeleteBlockedHint(booking.status, { hasLinkedEvent, hasPayments })}
                </p>
              </div>
            ) : showDeleteConfirm ? (
              <div role="group" aria-labelledby={deleteQuestionId} className="flex flex-wrap items-center gap-2">
                <span id={deleteQuestionId} className="text-sm text-muted-foreground">
                  Delete this booking?
                </span>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleDelete}
                  disabled={isDeleting}
                >
                  {isDeleting ? "Deleting..." : "Yes, delete"}
                </Button>
                <Button
                  ref={deleteCancelRef}
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    deleteFocusAfterRender.current = "trigger";
                    setShowDeleteConfirm(false);
                  }}
                  disabled={isDeleting}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                ref={deleteTriggerRef}
                variant="outline"
                onClick={() => {
                  setDeleteError(null);
                  deleteFocusAfterRender.current = "cancel";
                  setShowDeleteConfirm(true);
                }}
              >
                <Trash2 aria-hidden="true" className="h-4 w-4 mr-2" />
                Delete
              </Button>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            {saveError && <p role="alert" className="max-w-md text-sm text-destructive">{saveError}</p>}
            {saveConflict && (
              <Button
                type="button"
                variant="outline"
                onClick={loadCurrentBooking}
                aria-disabled={loadPending || isRefreshing || isSaving}
                className="aria-disabled:cursor-wait aria-disabled:opacity-50"
              >
                {loadPending ? "Loading..." : "Load current booking"}
              </Button>
            )}
            <p role="status" aria-live="polite" aria-atomic="true" className="text-sm text-foreground">
              {currentLoaded && !isSaved ? BOOKING_CURRENT_LOADED_NOTICE : isSaved
                ? (isRefreshing ? "Saving..."
                  : logisticsDraftOpen ? `Booking details saved. ${logisticsDraftOpen}`
                  : "Booking saved.")
                : ""}
            </p>
            <Button
              variant="default"
              onClick={handleUpdateBooking}
              aria-disabled={isSaving || isRefreshing}
              className="aria-disabled:cursor-wait aria-disabled:opacity-50"
            >
              {isSaving || isRefreshing ? "Saving..." : "Update booking"}
            </Button>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
