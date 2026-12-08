// Review UX-FOCUS: closing the confirmation dialog navigates back to sign-up, which mounts a new
// page with focus on <body>. The close marks the return; the sign-up page then focuses the
// "Continue confirmation" control that opened the dialog, so keyboard position is kept.
// Module state lives for the client session only; a full reload starts without a mark.

export const confirmationOpenerId = "continue-confirmation"

let returnPending = false

export function markConfirmationReturn() {
  returnPending = true
}

/** Focuses the opener once after a marked return; true when it did. */
export function restoreConfirmationOpenerFocus(): boolean {
  if (!returnPending) return false
  returnPending = false
  const opener = document.getElementById(confirmationOpenerId)
  if (!opener) return false
  opener.focus()
  opener.scrollIntoView?.({ block: "nearest" })
  return true
}
