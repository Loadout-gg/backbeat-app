"use client"

import { Button } from "@/components/ui/button"
import type { VersionCopy } from "@/lib/event-promoter-version"
import type { useSavedVersion } from "./use-saved-version"

/** The save error, and for a conflict (rule A) the way to load the current record. */
export function SaveFeedback({ error, saved, copy }: {
  error: string | null
  saved: Pick<ReturnType<typeof useSavedVersion>, "conflict" | "loadProblem" | "currentLoaded" | "isLoading" | "loadCurrent">
  copy: VersionCopy
}) {
  const message = saved.loadProblem === "failed" ? copy.loadFailed : saved.loadProblem === "gone" ? copy.gone : error
  return (
    <>
      <p role="status" aria-live="polite" aria-atomic="true" className="text-sm text-foreground empty:m-0">
        {saved.currentLoaded ? copy.loaded : ""}
      </p>
      {message && (
        <div role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{message}</div>
      )}
      {saved.conflict && (
        <Button
          type="button" variant="outline" onClick={saved.loadCurrent} aria-disabled={saved.isLoading}
          className="aria-disabled:cursor-wait aria-disabled:opacity-50"
        >
          {saved.isLoading ? "Loading..." : copy.load}
        </Button>
      )}
    </>
  )
}
