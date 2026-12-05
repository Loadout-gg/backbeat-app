import { ThemePreference } from "@/components/settings/theme-preference"

export default function SettingsPage() {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-8 text-center">
      <div>
        <h1 className="text-2xl font-semibold mb-2">Settings</h1>
        <p className="text-muted-foreground">
          Workspace settings coming soon. You&apos;ll be able to manage your team, billing, and preferences here.
        </p>
      </div>
      <ThemePreference />
    </div>
  )
}
