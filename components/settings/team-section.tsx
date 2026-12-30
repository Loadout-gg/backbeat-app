"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { createInvite, revokeInvite, setMemberRole, setMemberStatus } from "@/lib/actions/team"
import {
  TEAM_ASSIGNABLE_ROLES,
  TEAM_COPY,
  invitePath,
  teamRoleLabel,
  teamStatusLabel,
  type Team,
  type TeamMember,
} from "@/lib/team"

/**
 * Settings › Team (r02 §5.2, QS8). Every active member sees names, roles and statuses. Emails,
 * pending invitations and every action are for the Master only; the database enforces the same
 * rules, the controls here only avoid offering what it would refuse. No action on one's own row
 * and none on the owner. The invite link is shown once, right after it is created.
 */
export function TeamSection({ team }: { team: Team }) {
  const router = useRouter()
  const lock = useRef(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [link, setLink] = useState<{ email: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)

  async function run(key: string, action: () => Promise<{ success: boolean; error?: string }>, done?: () => void) {
    if (lock.current) return
    lock.current = true
    setBusy(key)
    setError(null)
    try {
      const result = await action()
      if (result.success) {
        done?.()
        router.refresh()
      } else {
        setError(result.error ?? TEAM_COPY.failed)
      }
    } catch {
      setError(TEAM_COPY.failed)
    }
    lock.current = false
    setBusy(null)
  }

  async function invite(event: React.FormEvent) {
    event.preventDefault()
    const sentEmail = email.trim()
    setLink(null)
    setCopied(false)
    await run("invite", async () => {
      const result = await createInvite(sentEmail)
      if (result.success) setLink({ email: sentEmail, url: new URL(invitePath(result.token), window.location.origin).href })
      return result
    }, () => setEmail(""))
  }

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
    } catch {
      // The link stays selectable in the field when the clipboard is not available.
      setCopied(false)
    }
  }

  const canAct = (member: TeamMember) => team.isMaster && member.userId !== team.currentUserId && member.role !== "master"
  const name = (member: TeamMember) => member.displayName?.trim() || "Unnamed member"

  return (
    <section aria-labelledby="team-heading" className="w-full max-w-3xl space-y-4 text-left">
      <div>
        <h2 id="team-heading" className="text-lg font-semibold">Team</h2>
        <p className="text-sm text-muted-foreground">
          {team.isMaster ? "Invite people, change roles and end or restore access." : "Only the workspace owner can change the team."}
        </p>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Team members</caption>
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-medium">Name</th>
              {team.isMaster && <th scope="col" className="py-2 pr-4 font-medium">Email</th>}
              <th scope="col" className="py-2 pr-4 font-medium">Role</th>
              <th scope="col" className="py-2 pr-4 font-medium">Status</th>
              {team.isMaster && <th scope="col" className="py-2 font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {team.members.map((member) => (
              <tr key={member.userId} className="border-b">
                <th scope="row" className="py-2 pr-4 font-normal">
                  {name(member)}{member.userId === team.currentUserId ? " (you)" : ""}
                </th>
                {team.isMaster && <td className="py-2 pr-4 break-all">{member.email ?? "—"}</td>}
                <td className="py-2 pr-4">
                  {canAct(member) && member.status === "active" && member.role ? (
                    <select
                      aria-label={`Role of ${name(member)}`}
                      className="rounded-md border bg-background px-2 py-1"
                      value={member.role}
                      disabled={busy !== null}
                      onChange={(event) => { void run(`role:${member.userId}`, () => setMemberRole(member.userId, event.target.value)) }}
                    >
                      {TEAM_ASSIGNABLE_ROLES.map((role) => <option key={role} value={role}>{teamRoleLabel(role)}</option>)}
                    </select>
                  ) : teamRoleLabel(member.role)}
                </td>
                <td className="py-2 pr-4">{teamStatusLabel(member.status)}</td>
                {team.isMaster && (
                  <td className="py-2">
                    {canAct(member) && member.status === "active" && (
                      <Button size="sm" variant="outline" disabled={busy !== null}
                        aria-label={`Deactivate ${name(member)}`}
                        onClick={() => { void run(`status:${member.userId}`, () => setMemberStatus(member.userId, "inactive")) }}>
                        {busy === `status:${member.userId}` ? "Deactivating..." : "Deactivate"}
                      </Button>
                    )}
                    {canAct(member) && member.status === "inactive" && (
                      <Button size="sm" variant="outline" disabled={busy !== null}
                        aria-label={`Reactivate ${name(member)}`}
                        onClick={() => { void run(`status:${member.userId}`, () => setMemberStatus(member.userId, "active")) }}>
                        {busy === `status:${member.userId}` ? "Reactivating..." : "Reactivate"}
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {team.isMaster && <p className="text-xs text-muted-foreground">A reactivated person returns as Member.</p>}

      {team.isMaster && team.invitesEnabled && (
        <div className="space-y-4 border-t pt-4">
          <h3 className="font-medium">Invitations</h3>
          <form onSubmit={invite} className="flex flex-wrap items-end gap-3">
            <div className="grid min-w-0 flex-1 gap-2">
              <Label htmlFor="invite-email">Email of the person to invite</Label>
              <Input id="invite-email" type="email" autoComplete="off" required value={email}
                onChange={(event) => setEmail(event.target.value)} disabled={busy !== null} />
            </div>
            <Button type="submit" disabled={busy !== null}>{busy === "invite" ? "Creating..." : "Create invite link"}</Button>
          </form>
          <p className="text-xs text-muted-foreground">
            The person joins as Member. The link works for 7 days, once, and only for an account with this email.
          </p>

          {link && (
            <div role="status" className="space-y-2 rounded-md border p-3">
              <p className="text-sm">Invite link for {link.email}</p>
              <div className="flex flex-wrap gap-2">
                <Input readOnly aria-label="Invite link" value={link.url} onFocus={(event) => event.target.select()} className="min-w-0 flex-1" />
                <Button type="button" variant="outline" onClick={() => { void copy() }}>{copied ? "Copied" : "Copy link"}</Button>
              </div>
              <p className="text-xs text-muted-foreground">{TEAM_COPY.linkShownOnce}</p>
            </div>
          )}

          {team.invites.length > 0 && (
            <table className="w-full text-sm">
              <caption className="sr-only">Pending invitations</caption>
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th scope="col" className="py-2 pr-4 font-medium">Invited email</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Expires</th>
                  <th scope="col" className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {team.invites.map((pending) => (
                  <tr key={pending.id} className="border-b">
                    <th scope="row" className="py-2 pr-4 font-normal break-all">{pending.email}</th>
                    <td className="py-2 pr-4">{teamStatusLabel(pending.status)}</td>
                    <td className="py-2 pr-4">{pending.expiresAt.slice(0, 10)}</td>
                    <td className="py-2">
                      <Button size="sm" variant="outline" disabled={busy !== null}
                        aria-label={`Revoke invitation for ${pending.email}`}
                        onClick={() => { void run(`revoke:${pending.id}`, () => revokeInvite(pending.id)) }}>
                        {busy === `revoke:${pending.id}` ? "Revoking..." : "Revoke"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  )
}
