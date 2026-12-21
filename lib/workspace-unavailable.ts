/**
 * WORKSPACE-01: the fixed copy of a failed onboarding-status read in getCurrentWorkspaceId.
 * The read runs before any write, so a save refused with it wrote nothing (Alberto's review of
 * #86, F1): save actions return it as a result instead of rejecting, so an editor can tell it
 * from an unconfirmed write and does not resend fields the user has put back.
 */
export const WORKSPACE_UNAVAILABLE_MESSAGE = "Unable to load your workspace. Please try again."

export function isWorkspaceUnavailable(error: unknown): boolean {
  return error instanceof Error && error.message === WORKSPACE_UNAVAILABLE_MESSAGE
}
