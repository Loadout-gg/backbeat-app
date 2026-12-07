"use client"

import { useSyncExternalStore } from "react"
import { useTheme } from "next-themes"
import { Monitor, Moon, Sun } from "lucide-react"

export const THEME_OPTIONS = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
] as const

function subscribeNever() {
  return () => {}
}

export function ThemePreference() {
  const { theme, setTheme } = useTheme()
  // false on the server and during hydration, true once on the client: the stored theme is unknown before that.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false)

  const current = mounted ? (theme ?? "system") : undefined

  return (
    <section aria-labelledby="appearance-heading" className="w-full max-w-md space-y-3 text-left">
      <div>
        <h2 id="appearance-heading" className="text-lg font-semibold">
          Appearance
        </h2>
        <p className="text-sm text-muted-foreground">
          System follows your device setting. Saved on this browser only.
        </p>
      </div>
      {/* Native radios: arrow keys move the choice and the group is one tab stop. */}
      <div role="radiogroup" aria-labelledby="appearance-heading" className="grid grid-cols-3 gap-2">
        {THEME_OPTIONS.map(({ value, label, Icon }) => (
          <label key={value} className="relative">
            <input
              type="radio"
              name="theme"
              value={value}
              checked={current === value}
              disabled={!mounted}
              onChange={() => setTheme(value)}
              className="peer sr-only"
            />
            <span
              className={[
                "flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-border px-3 py-3 text-sm",
                "text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
                "peer-checked:border-primary peer-checked:bg-accent peer-checked:font-medium peer-checked:text-accent-foreground",
                "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:cursor-default",
              ].join(" ")}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              {label}
            </span>
          </label>
        ))}
      </div>
    </section>
  )
}
