import { unstable_rethrow } from "next/navigation"
import { listArtistDirectory } from "@/lib/actions/artist-directory"
import { getReferenteContext } from "@/lib/actions/referente"
import type { ArtistDirectoryEntry } from "@/lib/artist-list"
import type { ReferenteContext } from "@/lib/referente"
import ArtistsListClient from "./artists-list-client"

export default async function ArtistsPage() {
  let artists: ArtistDirectoryEntry[] = []
  let loadError = false
  try {
    artists = await listArtistDirectory()
  } catch (error) {
    // Redirects (e.g. onboarding) propagate; a failed read is shown as such, never as an empty roster.
    unstable_rethrow(error)
    loadError = true
  }
  // A failed team read hides the referente filters and names; the roster still renders.
  let referenteContext: ReferenteContext | null = null
  if (!loadError) {
    try {
      referenteContext = await getReferenteContext()
    } catch (error) {
      unstable_rethrow(error)
    }
  }
  return <ArtistsListClient artists={artists} loadError={loadError} referenteContext={referenteContext} />
}
