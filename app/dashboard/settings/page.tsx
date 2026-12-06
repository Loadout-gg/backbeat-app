import { unstable_rethrow } from "next/navigation"
import { ThemePreference } from "@/components/settings/theme-preference"
import { LegalProfileSection } from "@/components/settings/legal-profile-section"
import { getLegalProfile, type LegalProfileState } from "@/lib/actions/contract-settings"

export default async function SettingsPage() {
  // A failed read is null and shown as such; it never hides the rest of the page.
  let legalProfile: LegalProfileState | null = null
  try {
    legalProfile = await getLegalProfile()
  } catch (error) {
    unstable_rethrow(error)
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8 p-4 text-center sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold mb-2">Settings</h1>
        <p className="text-muted-foreground">
          Workspace settings coming soon. You&apos;ll be able to manage your team, billing, and preferences here.
        </p>
      </div>
      <ThemePreference />
      <LegalProfileSection state={legalProfile} />
    </div>
  )
}
