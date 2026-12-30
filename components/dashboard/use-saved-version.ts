"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

/**
 * Rule A for a one-form editor (EVENT-01, PROMOTER-01), as the booking editor does (BF02). Holds the
 * version of the saved copy the draft started from. It moves only with a confirmed save, a load of
 * the current record, or a refresh that arrives while nothing is being edited.
 */
export function useSavedVersion<T extends { updated_at: string }>({ saved, isSaving, isEdited, replaceDraft, readCurrent }: {
  /** The latest server copy; undefined when creating. */
  saved: T | undefined
  isSaving: boolean
  isEdited: () => boolean
  /** Puts every draft field on this saved copy and clears the shown error. */
  replaceDraft: (saved: T) => void
  /** Reads the record now: null when it is gone or not accessible; a failed read rejects. */
  readCurrent: () => Promise<T | null>
}) {
  const router = useRouter()
  const [isRefreshing, startRefresh] = useTransition()
  const [draftVersion, setDraftVersion] = useState(saved?.updated_at)
  const [seenVersion, setSeenVersion] = useState(saved?.updated_at)
  const [conflict, setConflict] = useState(false)
  const [isReading, setIsReading] = useState(false)
  const [loadProblem, setLoadProblem] = useState<"failed" | "gone" | null>(null)
  const [currentLoaded, setCurrentLoaded] = useState(false)

  const adopt = (current: T) => {
    setDraftVersion(current.updated_at)
    setConflict(false)
    setLoadProblem(null)
    replaceDraft(current)
  }
  // State adjusted while rendering a new server copy, so the draft and its version never disagree.
  const incoming = saved?.updated_at
  if (saved && incoming !== seenVersion) {
    setSeenVersion(incoming)
    // The version of this editor's own save or load brings nothing new. An edited draft keeps its
    // version, so its save is refused as a conflict.
    if (incoming !== draftVersion && !isSaving && !isEdited()) adopt(saved)
  }

  return {
    conflict, loadProblem, currentLoaded,
    isLoading: isReading || isRefreshing,
    /** The token to send, untouched. An editor without one sends "", which the server refuses. */
    version: draftVersion ?? "",
    startSave: () => { setConflict(false); setLoadProblem(null); setCurrentLoaded(false) },
    refused: () => setConflict(true),
    confirmed: (version: string | undefined) => { if (version) setDraftVersion(version) },
    // Only the record is read first: refreshing the page would unmount the editor, and lose the
    // draft, if that read failed or the record were gone. The rest of the page (title, options,
    // booking status) is refreshed once the draft has been replaced; the fields stay locked until then.
    loadCurrent: async () => {
      if (isReading || isRefreshing || isSaving) return
      setLoadProblem(null)
      setIsReading(true)
      try {
        const current = await readCurrent()
        if (current) {
          adopt(current)
          setCurrentLoaded(true)
          startRefresh(() => router.refresh())
        } else setLoadProblem("gone")
      } catch {
        setLoadProblem("failed")
      }
      setIsReading(false)
    },
  }
}
