import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

const captured = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }))
vi.mock("@vercel/analytics/next", () => ({
  Analytics: (props: Record<string, unknown>) => { captured.props.push(props); return null },
}))
import { BackbeatAnalytics } from "@/components/backbeat-analytics"
import { REDACTED_INVITE_SEGMENT, redactAnalyticsEvent, redactInviteToken } from "@/lib/analytics"
import { INVITE_TOKEN_PATTERN, invitePath } from "@/lib/team"

const TOKEN = "Ab3_-".repeat(8) + "xYz"
const ORIGIN = "https://app.example.test"

it("the fixture is a real invite token shape", () => {
  expect(TOKEN).toMatch(INVITE_TOKEN_PATTERN)
})

it("INVITE TOKEN: the pageview URL of /invite/<token> is sent without the token", () => {
  expect(redactInviteToken(`${ORIGIN}${invitePath(TOKEN)}`)).toBe(`${ORIGIN}/invite/${REDACTED_INVITE_SEGMENT}`)
  for (const tail of ["", "/", "?utm_source=mail", "#top", "?a=1&b=2#x"]) {
    const sent = redactInviteToken(`${ORIGIN}/invite/${TOKEN}${tail}`)
    expect(sent, tail).toBe(`${ORIGIN}/invite/${REDACTED_INVITE_SEGMENT}${tail}`)
    expect(sent).not.toContain(TOKEN)
  }
  // A path without origin (the form the Next.js integration passes) and a relative URL.
  expect(redactInviteToken(`/invite/${TOKEN}`)).toBe(`/invite/${REDACTED_INVITE_SEGMENT}`)
})

it("INVITE TOKEN: sign-in, sign-up and confirmation reached from an invite carry it in next: stripped there too", () => {
  const next = encodeURIComponent(invitePath(TOKEN))
  for (const page of ["/auth/login", "/auth/signup", "/auth/signup-success"]) {
    const sent = redactInviteToken(`${ORIGIN}${page}?next=${next}`)
    expect(sent).toBe(`${ORIGIN}${page}?next=%2Finvite%2F${REDACTED_INVITE_SEGMENT}`)
    expect(sent).not.toContain(TOKEN)
  }
  // Lowercase escapes, a double-encoded value, a following parameter and a plain value.
  expect(redactInviteToken(`${ORIGIN}/auth/login?next=%2finvite%2f${TOKEN}&x=1`)).toBe(`${ORIGIN}/auth/login?next=%2finvite%2f${REDACTED_INVITE_SEGMENT}&x=1`)
  expect(redactInviteToken(`${ORIGIN}/auth/login?next=%252Finvite%252F${TOKEN}%26x`)).not.toContain(TOKEN)
  expect(redactInviteToken(`${ORIGIN}/auth/login?next=/invite/${TOKEN}#h`)).toBe(`${ORIGIN}/auth/login?next=/invite/${REDACTED_INVITE_SEGMENT}#h`)
  // Twice in one URL.
  expect(redactInviteToken(`${ORIGIN}/invite/${TOKEN}?next=${next}`)).not.toContain(TOKEN)
})

it("INVITE TOKEN: anything in the token position goes, also a malformed or percent-encoded one", () => {
  for (const segment of ["short", `${TOKEN}extra`, "a%20b", "a.b~c", "%41%42"]) {
    expect(redactInviteToken(`${ORIGIN}/invite/${segment}?q=1`), segment).toBe(`${ORIGIN}/invite/${REDACTED_INVITE_SEGMENT}?q=1`)
  }
})

it("other URLs are sent unchanged", () => {
  for (const url of [`${ORIGIN}/`, `${ORIGIN}/dashboard/settings`, `${ORIGIN}/invite`, `${ORIGIN}/invite/`,
    `${ORIGIN}/auth/login?next=%2Fdashboard`, `${ORIGIN}/reinvite/${TOKEN}`, `${ORIGIN}/dashboard?tab=invite`, ""]) {
    expect(redactInviteToken(url), url).toBe(url)
  }
})

it("beforeSend keeps the event and its type and replaces only the URL", () => {
  const pageview = { type: "pageview" as const, url: `${ORIGIN}/invite/${TOKEN}` }
  expect(redactAnalyticsEvent(pageview)).toStrictEqual({ type: "pageview", url: `${ORIGIN}/invite/${REDACTED_INVITE_SEGMENT}` })
  expect(pageview.url).toContain(TOKEN)
  expect(redactAnalyticsEvent({ type: "event" as const, url: `${ORIGIN}/dashboard` })).toStrictEqual({ type: "event", url: `${ORIGIN}/dashboard` })
})

it("WIRING: the app renders Vercel Analytics only through the wrapper, with that beforeSend", () => {
  renderToStaticMarkup(createElement(BackbeatAnalytics))
  expect(captured.props).toHaveLength(1)
  const beforeSend = captured.props[0].beforeSend as (event: { type: string; url: string }) => { url: string } | null
  expect(beforeSend).toBe(redactAnalyticsEvent)
  expect(JSON.stringify(beforeSend({ type: "pageview", url: `${ORIGIN}/invite/${TOKEN}` }))).not.toContain(TOKEN)
  // The root layout mounts the wrapper and nothing imports the package component directly.
  const layout = readFileSync("app/layout.tsx", "utf8")
  expect(layout).toContain('import { BackbeatAnalytics } from "@/components/backbeat-analytics"')
  expect(layout).toContain("<BackbeatAnalytics />")
  expect(layout).not.toContain("@vercel/analytics")
  expect(readFileSync("components/backbeat-analytics.tsx", "utf8")).toContain("<Analytics beforeSend={redactAnalyticsEvent} />")
})
