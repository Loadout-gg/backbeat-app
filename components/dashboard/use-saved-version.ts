"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

/**
 * Rule A for a one-form editor (EVENT-01, PROMOTER-01), as the booking editor does (BF02). Holds the
 * version of the saved copy the draft started from. It moves only with a confirmed save, a load of
 * the current record, or a refresh that arrives while nothing is being edited.
 */
export function useSavedVersion<T extends { updated_at: string }>({ saved, isSaving, isEdited, replaceDraft }: {
  /** The latest server copy; undefined when creating. */
  saved: T | undefined
  isSaving: boolean
  isEdited: () => boolean
  /** Puts every draft field on this saved copy and clears the shown error. */
  replaceDraft: (saved: T) => void
}) {
  const router = useRouter()
  const [isRefreshing, startRefresh] = useTransition()
  const [draftVersion, setDraftVersion] = useState(saved?.updated_at)
  const [seenVersion, setSeenVersion] = useState(saved?.updated_at)
  const [conflict, setConflict] = useState(false)
  const [loadRequested, setLoadRequested] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [currentLoaded, setCurrentLoaded] = useState(false)

  // State adjusted while rendering a new server copy, so the draft and its version never disagree.
  const incoming = saved?.updated_at
  const adopt = (current: T, requested: boolean) => {
    setSeenVersion(current.updated_at)
    setDraftVersion(current.updated_at)
    setConflict(false)
    setLoadFailed(false)
    setCurrentLoaded(requested)
    replaceDraft(current)
  }
  if (saved && loadRequested) {
    if (!isRefreshing) {
      setLoadRequested(false)
      // A refresh that ended without another copy: the draft stays and the load can be tried again.
      if (incoming === draftVersion) setLoadFailed(true)
      else adopt(saved, true)
    }
  } else if (saved && incoming !== seenVersion) {
    setSeenVersion(incoming)
    // The version this editor's own confirmed save returned brings nothing new. An edited draft
    // keeps its version, so its save is refused as a conflict.
    if (incoming !== draftVersion && !isSaving && !isEdited()) adopt(saved, false)
  }

  return {
    conflict, loadFailed, currentLoaded,
    isLoading: loadRequested || isRefreshing,
    /** The token to send, untouched. An editor without one sends "", which the server refuses. */
    version: draftVersion ?? "",
    startSave: () => { setConflict(false); setLoadFailed(false); setCurrentLoaded(false) },
    refused: () => setConflict(true),
    confirmed: (version: string | undefined) => { if (version) setDraftVersion(version) },
    loadCurrent: () => {
      if (loadRequested || isRefreshing || isSaving) return
      setLoadFailed(false)
      setLoadRequested(true)
      startRefresh(() => router.refresh())
    },
  }
}
