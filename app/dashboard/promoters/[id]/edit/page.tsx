import { notFound, unstable_rethrow } from "next/navigation"
import { RecordUnavailable } from "@/components/record-unavailable"
import { getPromoter } from "@/lib/actions/promoters"
import { PromoterFormPage } from "../../promoter-form-page"

export default async function EditPromoterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  // A failed read is not "not found": Retry reads the same promoter again.
  let promoter: Awaited<ReturnType<typeof getPromoter>>
  try {
    promoter = await getPromoter(id)
  } catch (error) {
    unstable_rethrow(error)
    return <RecordUnavailable heading="Promoter unavailable" message="Unable to load the promoter. Please try again." />
  }
  if (!promoter) notFound()
  return <PromoterFormPage promoter={promoter} />
}
