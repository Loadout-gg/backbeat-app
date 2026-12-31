"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { getBookingArtistContacts, type BookingArtistContacts, type TeamContact } from "@/lib/actions/booking-artist-contacts"
import { UnavailablePart, useLastLoaded, useRetriedPart } from "./booking-travel/form-kit"

const linkClass = "underline underline-offset-4 [overflow-wrap:anywhere]"
const saved = (value: string | null) => value?.trim() || null

/** Stored text is free: a link is offered only when the value is plainly one number or one address. */
function phoneHref(phone: string): string | null {
  const number = phone.replace(/[\s().-]/g, "")
  return /^\+?\d{3,}$/.test(number) ? `tel:${number}` : null
}
function emailHref(email: string): string | null {
  return /^[^\s@?&%,;]+@[^\s@?&%,;]+$/.test(email) ? `mailto:${email}` : null
}

interface BookingArtistContactsPanelProps {
  bookingId: string
  artistId: string
  artistName: string
  /** null: the scoped read failed; the panel says so instead of showing "none saved". */
  contacts: BookingArtistContacts | null
  /** Identifies this server read: a newer read discards a Retry or Refresh result. */
  readId?: string
}

/** Read-only: the artist's saved tour manager and manager. They are changed on Edit artist. */
export function BookingArtistContactsPanel({ bookingId, artistId, artistName, contacts: contactsRead, readId }: BookingArtistContactsPanelProps) {
  // Re-reads only the contacts, never the page, so open booking drafts stay (same as Travel, R09).
  const retry = useRetriedPart(contactsRead, readId, async () => (await getBookingArtistContacts(bookingId)) ?? undefined)
  const loaded = useLastLoaded(retry.value, retry.value === null)
  const contacts = loaded.value ?? null
  const people = contacts ? [["Tour manager", contacts.tourManager], ["Manager", contacts.manager]] as const : []
  const noneSaved = people.every(([, person]) => !saved(person.name) && !saved(person.phone) && !saved(person.email))

  return (
    <section aria-labelledby="artist-contacts-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="artist-contacts-heading" className="min-w-0 text-base font-medium text-foreground [overflow-wrap:anywhere]">Artist contacts: {artistName}</h2>
        {/* New tab: leaving this page would drop an unsaved booking draft. */}
        <a href={`/dashboard/artists/${artistId}/edit`} target="_blank" rel="noopener noreferrer" className="text-sm text-foreground underline underline-offset-4">
          Edit artist (opens in a new tab)
        </a>
      </div>
      {contacts === null ? (
        <UnavailablePart retryLabel="Retry artist contacts" retry={retry}>Artist contacts could not be loaded.</UnavailablePart>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Read-only, from the artist profile. The same contacts show on every booking of this artist.
          </p>
          {noneSaved ? (
            <p className="text-sm text-muted-foreground">No tour manager or manager saved. Add them in Edit artist, under Team contacts.</p>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              {people.map(([role, person]) => <ContactCard key={role} role={role} person={person} />)}
            </div>
          )}
          {loaded.stale ? (
            <UnavailablePart retryLabel="Retry artist contacts" retry={retry}>Artist contacts could not be refreshed. Showing the last loaded contacts.</UnavailablePart>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" size="sm" variant="outline" disabled={retry.pending} onClick={retry.retry}>
                {retry.pending ? "Refreshing…" : "Refresh contacts"}
              </Button>
              <p role="status" className="text-sm text-muted-foreground">
                {retry.failed && !retry.pending ? "Artist contacts could not be refreshed. Showing the last loaded contacts." : ""}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function ContactCard({ role, person }: { role: string; person: TeamContact }) {
  const name = saved(person.name)
  const phone = saved(person.phone)
  const email = saved(person.email)
  const link = (href: string | null, value: string): ReactNode => href ? <a href={href} className={linkClass}>{value}</a> : value
  const rows: [string, ReactNode][] = [
    ["Name", name],
    ["Phone", phone && link(phoneHref(phone), phone)],
    ["Email", email && link(emailHref(email), email)],
  ]
  return (
    <article aria-label={role} className="min-w-0 space-y-3 rounded-lg border border-border p-4">
      <h3 className="font-medium text-foreground">{role}</h3>
      {!name && !phone && !email ? <p className="text-sm text-muted-foreground">Not saved</p> : (
        <dl className="space-y-2 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className={value ? "text-foreground" : "text-muted-foreground"}>{value ?? "Not saved"}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  )
}
