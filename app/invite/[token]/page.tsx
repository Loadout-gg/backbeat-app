import type { Metadata } from "next"
import Link from "next/link"
import { BackbeatLogoFull } from "@/components/backbeat-logo"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { AcceptInvite } from "@/components/invite/accept-invite"
import { SupportLink } from "@/components/support-link"
import { createClient } from "@/lib/supabase/server"
import { INVITE_TOKEN_PATTERN, TEAM_COPY, invitePath, teamInvitesEnabled } from "@/lib/team"

// F4 slice 1 (r02 D6-A). Public route: nothing here names a workspace or an email, and the token
// is never looked up before the visitor is signed in and asks to accept. Headers no-store,
// noindex and no-referrer are set by the proxy and next.config.
export const metadata: Metadata = {
  title: "Invitation | Backbeat",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}
export const dynamic = "force-dynamic"

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex justify-center"><BackbeatLogoFull /></div>
        <Card>
          <CardHeader><CardTitle><h1 className="text-2xl">Invitation</h1></CardTitle></CardHeader>
          <CardContent className="grid gap-4">{children}</CardContent>
        </Card>
      </div>
    </main>
  )
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params

  if (!teamInvitesEnabled()) {
    return <Frame><p role="status" className="text-sm">{TEAM_COPY.invitesUnavailable}</p></Frame>
  }
  if (!INVITE_TOKEN_PATTERN.test(token)) {
    return <Frame><p role="alert" className="text-sm">{TEAM_COPY.refusal}</p><SupportLink /></Frame>
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    const next = encodeURIComponent(invitePath(token))
    return (
      <Frame>
        <p className="text-sm">{TEAM_COPY.loggedOut}</p>
        <Button asChild><Link href={`/auth/login?next=${next}`} prefetch={false}>Sign in</Link></Button>
        <Button asChild variant="outline"><Link href={`/auth/signup?next=${next}`} prefetch={false}>Create an account</Link></Button>
      </Frame>
    )
  }
  return <Frame><AcceptInvite token={token} /></Frame>
}
