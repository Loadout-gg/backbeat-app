"use client"

import { Analytics } from "@vercel/analytics/next"
import { redactAnalyticsEvent } from "@/lib/analytics"

/**
 * Vercel Analytics with the invite token stripped from every URL it sends. A client component
 * because `beforeSend` is a function and cannot be passed from the server layout.
 */
export function BackbeatAnalytics() {
  return <Analytics beforeSend={redactAnalyticsEvent} />
}
