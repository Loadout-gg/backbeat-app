import Link from "next/link"
import { notFound, unstable_rethrow } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { getTravelSheetSource } from "@/lib/actions/travel-sheet"
import { configuredCalendarDay } from "@/lib/calendar-day"
import { TRAVEL_SHEET_LOAD_FAILED, buildTravelSheet, type TravelSheetSource } from "@/lib/travel-sheet"
import { PrintButton } from "./print-button"
import { TravelSheetView } from "./travel-sheet-view"

interface TravelSheetPageProps {
  params: Promise<{ id: string }>
}

export default async function TravelSheetPage({ params }: TravelSheetPageProps) {
  const { id } = await params
  let source: TravelSheetSource | null
  let failed = false
  try {
    source = await getTravelSheetSource(id)
  } catch (error) {
    unstable_rethrow(error)
    source = null
    failed = true
  }
  if (!source && !failed) notFound()

  return (
    <div className="space-y-4 print:space-y-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={`/dashboard/bookings/${id}`}
          className="inline-flex items-center gap-2 text-sm font-medium underline-offset-4 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to booking
        </Link>
        {source ? <PrintButton /> : null}
      </div>
      {source ? (
        <TravelSheetView sheet={buildTravelSheet(source, configuredCalendarDay())} />
      ) : (
        <p role="alert" className="rounded-lg border border-destructive p-4 text-sm text-destructive">
          {TRAVEL_SHEET_LOAD_FAILED}
        </p>
      )}
    </div>
  )
}
