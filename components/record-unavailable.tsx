import { RetryButton } from "@/components/retry-button"

/**
 * A single record whose read failed (review BOOK-READ-08). Distinct from "not found": Retry
 * reads the same ID again and the record is shown once the read recovers. Nothing is written.
 */
export function RecordUnavailable({ heading, message }: { heading: string; message: string }) {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-semibold">{heading}</h1>
      <p role="alert" className="text-sm text-destructive">{message}</p>
      <RetryButton label="Retry" />
    </section>
  )
}
