/**
 * WORKSPACE-01: the fixed copy of a failed onboarding-status or membership (F50 b) read in
 * getCurrentWorkspaceId. Both run before any write, so a save refused with it wrote nothing
 * (Alberto's review of #86, F1): save actions return it as a result instead of rejecting, so an
 * editor can tell it from an unconfirmed write and does not resend fields the user has put back.
 */
export const WORKSPACE_UNAVAILABLE_MESSAGE = "Unable to load your workspace. Please try again."

/**
 * The same failure as a payment or receipt control shows it. "In this attempt": an earlier attempt
 * whose response was lost may still have been saved. Only for a read that failed before any write.
 */
export const WORKSPACE_UNAVAILABLE_NOTHING_SAVED_MESSAGE =
  "Unable to load your workspace. Nothing was saved in this attempt. Please try again."

export function isWorkspaceUnavailable(error: unknown): boolean {
  return error instanceof Error && error.message === WORKSPACE_UNAVAILABLE_MESSAGE
}
