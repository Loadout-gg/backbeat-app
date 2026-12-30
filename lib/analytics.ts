/**
 * Vercel Analytics sends the page URL of every pageview and event. An invitation link carries
 * its token in the path (/invite/<token>), and the sign-in, sign-up and confirmation pages reached
 * from it carry the same path in "next" (/auth/login?next=%2Finvite%2F<token>). The token is a
 * credential: it is replaced before anything is sent, in both forms and wherever it appears.
 */
export const REDACTED_INVITE_SEGMENT = "redacted"

// "/invite/<segment>": each slash plain or percent-encoded (once or more: %2F, %252F, ...). The
// segment runs to the next delimiter (/ ? # & =, plain or encoded), so a mangled token goes too.
const SLASH = "(?:\\/|%(?:25)*2F)"
const INVITE_SEGMENT = new RegExp(`(${SLASH}invite${SLASH})(?:[^/?#&=%\\s]|%(?!(?:25)*(?:2F|3F|23|26|3D)))+`, "gi")

/** The same URL with every invite token replaced. Never throws; other URLs are returned as they are. */
export function redactInviteToken(url: string): string {
  return url.replace(INVITE_SEGMENT, `$1${REDACTED_INVITE_SEGMENT}`)
}

/** `beforeSend` for Vercel Analytics: the event is kept, its URL is sent without the invite token. */
export function redactAnalyticsEvent<T extends { url: string }>(event: T): T {
  return { ...event, url: redactInviteToken(event.url) }
}
