import { TeamSection } from "@/components/settings/team-section"
import { ThemePreference } from "@/components/settings/theme-preference"
import { getTeam } from "@/lib/actions/team"
import { TEAM_COPY, type Team } from "@/lib/team"

export default async function SettingsPage() {
  // F4 slice 1: the list is read through backbeat_workspace_team_list (migration 017). Until it
  // is applied, or when the read fails, the section says so honestly.
  let team: Team | null = null
  try {
    team = await getTeam()
  } catch {
    team = null
  }

  return (
    <div className="flex flex-col items-center gap-8">
      <div className="text-center">
        <h1 className="text-2xl font-semibold mb-2">Settings</h1>
        <p className="text-muted-foreground">Manage your team and preferences.</p>
      </div>
      {team ? <TeamSection team={team} /> : (
        <section aria-labelledby="team-heading" className="w-full max-w-3xl space-y-3 text-left">
          <h2 id="team-heading" className="text-lg font-semibold">Team</h2>
          <p role="status" className="text-sm text-muted-foreground">{TEAM_COPY.teamUnavailable}</p>
        </section>
      )}
      <ThemePreference />
    </div>
  )
}
