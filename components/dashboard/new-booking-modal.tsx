"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Search, Calendar, CheckCircle2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getArtists, type ArtistOption } from "@/lib/actions/artists";
import { createBooking, type BookingCalendarItem, type CreatedBooking } from "@/lib/actions/bookings";
import { formatArtistBaseRate } from "@/lib/artist-base-rate";
import { findSameDayBookings, isPastBookingDate, sameDayWarning } from "@/lib/booking-display";
import { BookingPromoterSelect } from "@/components/dashboard/booking-promoter-select";
import { OPERATIONAL_DATE_RANGE, dateRangeIssue, dateTimeControls, incompleteDateTimeField, incompleteDateTimeMessage } from "@/lib/calendar-date";

type ModalStep = "select-artist" | "booking-details" | "success";

// Columns follow the dialog width, not the viewport: cards stay at least 16rem wide.
const ARTIST_GRID_CLASS = "grid grid-cols-[repeat(auto-fill,minmax(min(16rem,100%),1fr))] gap-3";

interface NewBookingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedArtist?: ArtistOption | null;
  /** Bookings already loaded by the page; null when that read failed, omitted when not available. */
  existingBookings?: readonly Pick<BookingCalendarItem, "id" | "artist_id" | "date" | "status">[] | null;
  /** Server "today" (configured calendar zone) for the non-blocking past-date hint. */
  calendarToday?: string;
  /** Page the modal was opened from; closing the confirmation stays there. */
  returnTo?: "dashboard" | "artist";
}

export function NewBookingModal({
  open,
  onOpenChange,
  preselectedArtist,
  existingBookings,
  calendarToday,
  returnTo = "dashboard",
}: NewBookingModalProps) {
  const router = useRouter();
  const [step, setStep] = useState<ModalStep>(
    preselectedArtist ? "booking-details" : "select-artist"
  );
  const [artists, setArtists] = useState<ArtistOption[]>([]);
  const [artistsError, setArtistsError] = useState<string | null>(null);
  const [rosterAttempt, setRosterAttempt] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [draftArtist, setSelectedArtist] = useState<ArtistOption | null>(
    preselectedArtist || null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [completion, setCompletion] = useState<{
    session: number;
    request: number;
    booking: CreatedBooking;
    artist: ArtistOption;
  } | null>(null);

  // Success renders the artist submitted with that booking, not refreshed props.
  const selectedArtist = step === "success"
    ? completion?.artist ?? null
    : draftArtist;
  const createdBooking = completion?.booking ?? null;
  const preselectedArtistId = preselectedArtist?.id;

  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("10:30");
  // Empty until the user sets it: a prefilled 00:00 reads as a real zero-length set.
  const [duration, setDuration] = useState("");
  const [notes, setNotes] = useState("");
  const [promoterId, setPromoterId] = useState("");
  // Review BOOK-DATE-03: a partly typed control reads as "" (badInput); it is named, not saved as empty.
  const [incompleteField, setIncompleteField] = useState<string | null>(null);
  // DATE-01: a year outside 2000 to 2100 (year "26" arrives as 0026) blocks the save on this field.
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  // BOOK-CRE-01: one id per creation intent (this opening of the dialog), sent again on every
  // retry, so a save whose answer was lost cannot create a second booking. A confirmed booking
  // ends the intent; the next opening starts a new one, so identical bookings stay possible.
  const creationKey = useRef<string | null>(null);

  const lifecycle = useRef({
    mounted: false,
    open: false,
    artistId: undefined as string | undefined,
    session: 0,
    saveRequest: 0,
    rosterRequest: 0,
    saving: false,
  });

  const invalidateSession = useCallback(() => {
    const current = lifecycle.current;
    current.session += 1;
    current.saveRequest += 1;
    current.rosterRequest += 1;
    current.saving = false;
  }, []);

  const isCurrentSession = useCallback((session: number) => {
    const current = lifecycle.current;
    return current.mounted && current.open && current.session === session;
  }, []);

  useLayoutEffect(() => {
    const current = lifecycle.current;
    current.mounted = true;
    return () => {
      current.mounted = false;
      invalidateSession();
    };
  }, [invalidateSession]);

  // Invalidate at commit, before a settled promise can affect another session.
  // A same-ID RSC object refresh is deliberately not a new session.
  useLayoutEffect(() => {
    const current = lifecycle.current;
    if (current.open === open && current.artistId === preselectedArtistId) return;

    invalidateSession();
    current.open = open;
    current.artistId = preselectedArtistId;

    setIsSaving(false);
    setIsLoading(open && !preselectedArtistId);
    setArtistsError(null);
    setSaveError(null);
    setIncompleteField(null);
    setDateRangeError(null);
    setCompletion(null);

    creationKey.current = null;
    if (!open) return;
    creationKey.current = crypto.randomUUID();

    // A controlled open/identity transition initializes this modal's draft.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedArtist(preselectedArtist || null);
    setStep(preselectedArtist ? "booking-details" : "select-artist");
    setArtists([]);
    setSearchQuery("");
    setDate("");
    setStartTime("10:30");
    setDuration("");
    setNotes("");
    setPromoterId("");
  }, [open, preselectedArtist, preselectedArtistId, invalidateSession]);

  useEffect(() => {
    if (!open || preselectedArtistId) return;

    const current = lifecycle.current;
    const session = current.session;
    const request = ++current.rosterRequest;
    const isCurrent = () =>
      isCurrentSession(session) &&
      lifecycle.current.rosterRequest === request;

    // Each open/retry starts a fresh roster read, not an unmarked stale list.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);
    setArtists([]);
    setArtistsError(null);

    async function loadArtists() {
      try {
        const result = await getArtists();
        if (isCurrent()) setArtists(result);
      } catch {
        if (isCurrent()) {
          setArtistsError("Unable to load artists. Please try again.");
        }
      } finally {
        if (isCurrent()) setIsLoading(false);
      }
    }

    void loadArtists();
    return () => {
      if (current.rosterRequest === request) {
        current.rosterRequest += 1;
      }
    };
  }, [open, preselectedArtistId, rosterAttempt, isCurrentSession]);

  const filteredArtists = artists.filter((artist) => {
    const query = searchQuery.toLowerCase();
    return (
      artist.stage_name?.toLowerCase().includes(query) ||
      artist.name?.toLowerCase().includes(query) ||
      artist.surname?.toLowerCase().includes(query) ||
      artist.real_name?.toLowerCase().includes(query) ||
      artist.genre?.toLowerCase().includes(query) ||
      artist.genres?.some((g) => g.toLowerCase().includes(query)) ||
      artist.location?.toLowerCase().includes(query)
    );
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      // Invalidate immediately, including before the parent commits open=false.
      invalidateSession();
      lifecycle.current.open = false;
      setIsSaving(false);
      setIsLoading(false);
    }
    onOpenChange(nextOpen);
  };

  const handleSelectArtist = (artist: ArtistOption) => {
    if (!lifecycle.current.open) return;
    invalidateSession();
    setIsLoading(false);
    setSelectedArtist(artist);
    setCompletion(null);
    setSaveError(null);
    setStep("booking-details");
  };

  const handleSaveBooking = async () => {
    const current = lifecycle.current;
    if (
      !current.mounted ||
      !current.open ||
      current.saving ||
      step !== "booking-details" ||
      !draftArtist ||
      !date ||
      !startTime
    ) return;

    const incompleteControl = dateTimeControls(detailsRef.current)
      .find((control) => incompleteDateTimeField([control]) !== null);
    if (incompleteControl) {
      setSaveError(null);
      setIncompleteField(incompleteControl.id);
      incompleteControl.focus();
      return;
    }
    setIncompleteField(null);
    const rangeIssue = dateRangeIssue(date, "a booking date", OPERATIONAL_DATE_RANGE);
    if (rangeIssue) {
      // Nothing is sent; the draft stays as typed.
      setSaveError(null);
      setDateRangeError(rangeIssue);
      document.getElementById("new-booking-date")?.focus();
      return;
    }
    setDateRangeError(null);

    const session = current.session;
    const request = ++current.saveRequest;
    const submittedArtist = Object.freeze({ ...draftArtist });
    const submitted = Object.freeze({ date, startTime, duration, notes, promoterId });
    current.saving = true;
    setIsSaving(true);
    setSaveError(null);

    const isCurrent = () =>
      isCurrentSession(session) &&
      lifecycle.current.saveRequest === request;
    const [hours, minutes] = submitted.duration.split(":").map(Number);
    const durationMinutes = (hours || 0) * 60 + (minutes || 0);
    creationKey.current ??= crypto.randomUUID();
    const operationId = creationKey.current;

    try {
      const result = await createBooking({
        artistId: submittedArtist.id,
        date: submitted.date,
        startTime: submitted.startTime,
        durationMinutes,
        notes: submitted.notes || undefined,
        ...(submitted.promoterId ? { promoterId: submitted.promoterId } : {}),
      }, operationId);

      if (!isCurrent()) return;

      if (result.success && result.booking) {
        if (result.booking.artist_id !== submittedArtist.id) {
          setSaveError(
            "Unable to confirm the saved booking. Check Bookings before retrying."
          );
          return;
        }
        // This intent is done: whatever happens next is a new booking.
        if (creationKey.current === operationId) creationKey.current = null;
        setCompletion({
          session,
          request,
          artist: submittedArtist,
          booking: Object.freeze({ ...result.booking }),
        });
        setStep("success");
      } else {
        setSaveError(result.error || "Unable to save booking. Please try again.");
      }
    } catch {
      if (isCurrent()) {
        setSaveError(
          "Unable to save booking. The result could not be confirmed. Your details are still here; check Bookings before saving again."
        );
      }
    } finally {
      if (isCurrent()) {
        lifecycle.current.saving = false;
        setIsSaving(false);
      }
    }
  };

  const hasCurrentCompletion = () =>
    completion !== null &&
    isCurrentSession(completion.session) &&
    lifecycle.current.saveRequest === completion.request;

  // Return to the page the user started from (dashboard or artist profile) and
  // refresh its server data so the new booking is listed there.
  const handleCloseConfirmation = () => {
    if (!hasCurrentCompletion()) return;
    handleOpenChange(false);
    router.refresh();
  };

  const handleOpenBooking = () => {
    if (!hasCurrentCompletion() || !completion) return;
    const bookingId = completion.booking.id;
    handleOpenChange(false);
    router.push(`/dashboard/bookings/${bookingId}`);
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const formatBookingDate = (dateStr: string) => {
    const d = new Date(dateStr + "T00:00:00");
    const options: Intl.DateTimeFormatOptions = {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    };
    const formatted = d.toLocaleDateString("en-US", options);
    // "Tuesday, May 9, 2025" -> "May 9, 2025 (Tuesday)"
    const parts = formatted.split(", ");
    if (parts.length === 3) {
      return `${parts[1]}, ${parts[2]} (${parts[0]})`;
    }
    return formatted;
  };

  // Non-blocking hints for the draft date; neither prevents saving.
  const isPastDate = Boolean(date && calendarToday && isPastBookingDate(date, calendarToday));
  const sameDayCount = draftArtist && date && existingBookings
    ? findSameDayBookings(existingBookings, { artistId: draftArtist.id, date }).length
    : 0;
  const sameDayNotice = draftArtist && date && existingBookings === null
    ? "Other bookings for this date could not be checked."
    : sameDayCount > 0 ? sameDayWarning(sameDayCount) : null;
  // Upcoming calendar = today or later in the configured zone; unknown "today" promises neither.
  const createdIsPast = Boolean(createdBooking && calendarToday && isPastBookingDate(createdBooking.date, calendarToday));
  const createdIsUpcoming = Boolean(createdBooking && calendarToday && !createdIsPast);
  const dateNoticeIds = [
    isPastDate ? "new-booking-past-date" : "",
    sameDayNotice ? "new-booking-same-day" : "",
  ].filter(Boolean).join(" ");
  // The incomplete control carries its own message (aria-invalid + aria-describedby).
  const incompleteProps = (id: string, label: string, describedBy?: string) => ({
    "aria-invalid": incompleteField === id || undefined,
    "aria-describedby": [describedBy, incompleteField === id ? `${id}-incomplete` : ""].filter(Boolean).join(" ") || undefined,
    onInput: (event: FormEvent<HTMLInputElement>) => {
      if (incompleteField === id && !event.currentTarget.validity.badInput) setIncompleteField(null);
    },
    note: incompleteField === id
      ? <p id={`${id}-incomplete`} className="mt-2 text-sm text-destructive-foreground">{incompleteDateTimeMessage(label)}</p>
      : null,
  });
  const dateIncomplete = incompleteProps("new-booking-date", "Date", dateNoticeIds || undefined);
  const startIncomplete = incompleteProps("new-booking-start-time", "Start time");
  const durationIncomplete = incompleteProps("new-booking-duration", "Duration");

  // Dynamic width based on step
  const dialogClassName =
    step === "select-artist"
      ? // sm: is needed: DialogContent's base sm:max-w-lg otherwise wins from the sm breakpoint.
        "w-[calc(100vw-2rem)] max-w-6xl sm:max-w-6xl max-h-[calc(100dvh-2rem)] overflow-y-auto p-0"
      : step === "success"
        ? "max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto p-0"
        : "w-[calc(100vw-2rem)] max-w-5xl sm:max-w-5xl max-h-[calc(100dvh-2rem)] overflow-y-auto p-0";

  return (
    <Dialog open={open} onOpenChange={step === "success" ? (next) => { if (!next) handleCloseConfirmation() } : handleOpenChange}>
      <DialogContent aria-describedby={undefined} className={dialogClassName} showCloseButton={step !== "success"}>
        {/* ========== STEP 1: Select Artist ========== */}
        {step === "select-artist" && (
          <>
            <DialogHeader className="px-6 pt-6 pb-4">
              <DialogTitle className="text-xl font-semibold">
                New booking
              </DialogTitle>
            </DialogHeader>

            <div className="px-6 pb-6">
              <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-base font-medium text-foreground">
                  Select artist
                </h3>
                <div className="relative w-full sm:w-80">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by name, genre or location"
                    aria-label="Search artists"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>

              <div className="overflow-y-auto max-h-[60vh] pr-2">
                {isLoading ? (
                  <div className={ARTIST_GRID_CLASS}>
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card animate-pulse"
                      >
                        <div className="h-10 w-10 rounded-full bg-muted shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-24 bg-muted rounded" />
                          <div className="h-3 w-20 bg-muted rounded" />
                        </div>
                        <div className="h-8 w-16 bg-muted rounded shrink-0" />
                      </div>
                    ))}
                  </div>
                ) : artistsError ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <p role="alert" className="mb-4 text-sm text-destructive">
                      {artistsError}
                    </p>
                    <Button
                      variant="outline"
                      onClick={() => setRosterAttempt((attempt) => attempt + 1)}
                    >
                      Retry loading artists
                    </Button>
                  </div>
                ) : filteredArtists.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <p className="text-muted-foreground mb-4">
                      {searchQuery
                        ? "No artists found matching your search"
                        : "No artists available in your workspace"}
                    </p>
                    {!searchQuery && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          if (!lifecycle.current.open) return;
                          handleOpenChange(false);
                          router.push("/dashboard/artists/new");
                        }}
                      >
                        Add artist
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className={ARTIST_GRID_CLASS}>
                    {filteredArtists.map((artist) => (
                      <div
                        key={artist.id}
                        className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-foreground/20 transition-colors"
                      >
                        <Avatar className="h-10 w-10 shrink-0">
                          <AvatarImage
                            src={artist.profile_image_url || undefined}
                            alt={artist.stage_name}
                          />
                          <AvatarFallback className="bg-muted text-muted-foreground text-sm">
                            {getInitials(artist.stage_name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm text-foreground truncate">
                            {artist.stage_name}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {artist.real_name || artist.name || "Name unknown"}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSelectArtist(artist)}
                          className="shrink-0"
                          aria-label={`Select ${artist.stage_name}`}
                        >
                          Select
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* ========== STEP 2: Booking Details ========== */}
        {step === "booking-details" && selectedArtist && (
          <>
            <DialogHeader className="px-6 pt-6 pb-4">
              <DialogTitle className="text-xl font-semibold">
                New booking
              </DialogTitle>
            </DialogHeader>

            <div ref={detailsRef} className="px-6 pb-6">
              {/* Selected artist header */}
              <div className="flex flex-wrap items-center justify-between gap-4 py-4 border-t border-b border-border mb-6">
                <div className="flex min-w-0 items-center gap-4">
                  <Avatar className="h-14 w-14">
                    <AvatarImage
                      src={selectedArtist.profile_image_url || undefined}
                      alt={selectedArtist.stage_name}
                    />
                    <AvatarFallback className="bg-muted text-muted-foreground">
                      {getInitials(selectedArtist.stage_name)}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <h3 className="font-semibold text-lg text-foreground">
                      {selectedArtist.stage_name}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {selectedArtist.real_name || selectedArtist.name || "Name unknown"}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-lg text-foreground">
                    {formatArtistBaseRate(selectedArtist.base_rate, selectedArtist.currency)}
                  </p>
                  <p className="text-sm text-muted-foreground">Base rate</p>
                </div>
              </div>

              {/* Form fields */}
              <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
                {/* Left column */}
                <div className="min-w-0 space-y-6">
                  {/* Select date */}
                  <div>
                    <h4 className="text-base font-medium text-foreground mb-3">
                      <label htmlFor="new-booking-date">Select date</label>
                    </h4>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="new-booking-date"
                        type="date"
                        value={date}
                        onChange={(e) => { setDate(e.target.value); setDateRangeError(null); }}
                        onBlur={(e) => setDateRangeError(dateRangeIssue(e.currentTarget.value, "a booking date", OPERATIONAL_DATE_RANGE))}
                        className="pl-9"
                        placeholder="Pick a date"
                        aria-describedby={[dateIncomplete["aria-describedby"], dateRangeError ? "new-booking-date-range" : ""].filter(Boolean).join(" ") || undefined}
                        aria-invalid={dateIncomplete["aria-invalid"] || (dateRangeError ? true : undefined)}
                        onInput={dateIncomplete.onInput}
                        disabled={isSaving}
                      />
                    </div>
                    {dateIncomplete.note}
                    {dateRangeError && (
                      <p id="new-booking-date-range" className="mt-2 text-sm text-destructive-foreground">{dateRangeError}</p>
                    )}
                    {isPastDate && (
                      <p id="new-booking-past-date" role="status" className="mt-2 text-sm text-muted-foreground">
                        This date is in the past. You can still save the booking; it will be listed in Bookings, not in the upcoming calendar.
                      </p>
                    )}
                    {sameDayNotice && (
                      <p id="new-booking-same-day" role="status" className="mt-2 text-sm text-muted-foreground">
                        {sameDayNotice}
                      </p>
                    )}
                  </div>

                  {/* Performance time */}
                  <div>
                    <h4 className="text-base font-medium text-foreground mb-3">
                      Performance time
                    </h4>
                    <div className="border border-border rounded-lg p-4">
                      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="min-w-0">
                          <label htmlFor="new-booking-start-time" className="text-sm text-muted-foreground mb-2 block">
                            Start time
                          </label>
                          <Input
                            id="new-booking-start-time"
                            type="time"
                            value={startTime}
                            onChange={(e) => setStartTime(e.target.value)}
                            className="min-w-0 w-full"
                            aria-describedby={startIncomplete["aria-describedby"]}
                            aria-invalid={startIncomplete["aria-invalid"]}
                            onInput={startIncomplete.onInput}
                            disabled={isSaving}
                          />
                          {startIncomplete.note}
                        </div>
                        <div className="min-w-0">
                          <label htmlFor="new-booking-duration" className="text-sm text-muted-foreground mb-2 block">
                            Duration
                          </label>
                          <Input
                            type="time"
                            id="new-booking-duration"
                            className="min-w-0 w-full"
                            value={duration}
                            onChange={(e) => setDuration(e.target.value)}
                            placeholder="00:00"
                            aria-describedby={durationIncomplete["aria-describedby"]}
                            aria-invalid={durationIncomplete["aria-invalid"]}
                            onInput={durationIncomplete.onInput}
                            disabled={isSaving}
                          />
                          {durationIncomplete.note}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Optional promoter from the directory */}
                  <BookingPromoterSelect
                    id="new-booking-promoter"
                    value={promoterId}
                    onChange={setPromoterId}
                    disabled={isSaving}
                  />
                </div>

                {/* Right column - Notes */}
                <div className="min-w-0">
                  <h4 className="text-base font-medium text-foreground mb-3">
                    <label htmlFor="new-booking-notes">Note</label>
                  </h4>
                  <Textarea
                    id="new-booking-notes"
                    placeholder="Type your message here."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="min-h-[180px] resize-y"
                    disabled={isSaving}
                  />
                </div>
              </div>

              {saveError && <p role="alert" className="mt-4 text-sm text-destructive">{saveError}</p>}
              {isSaving && (
                <p role="status" className="mt-4 text-sm text-muted-foreground">
                  Closing this dialog does not cancel a submitted booking.
                  Check Bookings before submitting again.
                </p>
              )}
              {/* Save button */}
              <div className="flex justify-end mt-6">
                <Button
                  onClick={handleSaveBooking}
                  disabled={!date || !startTime || isSaving}
                  className="bg-foreground text-background hover:bg-foreground/90"
                >
                  {isSaving ? "Saving..." : "Save on calendar"}
                </Button>
              </div>
            </div>
          </>
        )}

        {/* ========== STEP 3: Success Confirmation ========== */}
        {step === "success" && createdBooking && selectedArtist && (
          <div className="px-4 py-6 sm:px-8 sm:py-10">
            <div className="flex justify-end -mt-4 -mr-2 mb-2">
              <button
                type="button"
                onClick={handleCloseConfirmation}
                className="rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                aria-label="Close"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            <div className="border border-border rounded-lg p-4 sm:p-8">
              {/* Title */}
              <DialogTitle className="text-2xl font-semibold text-foreground text-center mb-3 text-balance">
                {`Booking saved for ${selectedArtist.stage_name} on ${formatBookingDate(createdBooking.date)}`}
              </DialogTitle>
              <p className="mb-8 text-center text-sm text-muted-foreground">
                {createdIsPast
                  ? "This date is in the past, so the booking does not appear in the artist\u2019s upcoming calendar. Find it in Bookings."
                  : createdIsUpcoming
                    ? "It appears in the artist\u2019s upcoming calendar and in Bookings."
                    : "Find it in Bookings."}
              </p>

              <div className="border-t border-border pt-6 pb-6">
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-8">
                  {/* Artist */}
                  <div>
                    <h4 className="text-base font-medium text-foreground mb-3">
                      Artist
                    </h4>
                    <div className="flex items-center gap-3 bg-muted/50 rounded-lg p-3">
                      <Avatar className="h-10 w-10 shrink-0">
                        <AvatarImage
                          src={selectedArtist.profile_image_url || undefined}
                          alt={selectedArtist.stage_name}
                        />
                        <AvatarFallback className="bg-muted text-muted-foreground text-sm">
                          {getInitials(selectedArtist.stage_name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-foreground truncate">
                          {selectedArtist.stage_name}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {selectedArtist.real_name || selectedArtist.name || "Name unknown"}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Date */}
                  <div>
                    <h4 className="text-base font-medium text-foreground mb-3">
                      Date
                    </h4>
                    <div className="bg-muted/50 rounded-lg p-3 flex items-center min-h-[58px]">
                      <p className="font-medium text-sm text-foreground">
                        {formatBookingDate(createdBooking.date)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-border pt-6">
                <div className="flex flex-wrap items-center justify-center gap-4">
                  <Button
                    variant="outline"
                    onClick={handleCloseConfirmation}
                  >
                    {returnTo === "artist" ? "Back to artist profile" : "Back to dashboard"}
                  </Button>
                  <Button
                    onClick={handleOpenBooking}
                    className="bg-foreground text-background hover:bg-foreground/90"
                  >
                    Open booking
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
