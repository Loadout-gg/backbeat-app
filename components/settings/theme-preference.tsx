"use client"

import { useSyncExternalStore } from "react"
import { useTheme } from "next-themes"
import { Monitor, Moon, Sun } from "lucide-react"

import { cn } from "@/lib/utils"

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
      <div role="radiogroup" aria-labelledby="appearance-heading" className="grid grid-cols-3 gap-2">
        {THEME_OPTIONS.map(({ value, label, Icon }) => {
          const selected = current === value
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!mounted}
              onClick={() => setTheme(value)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-lg border px-3 py-3 text-sm transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-primary bg-accent font-medium text-accent-foreground"
                  : "border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              {label}
            </button>
          )
        })}
      </div>
    </section>
  )
}
