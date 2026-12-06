"use client"

import { useEffect, useState } from "react"
import { Monitor, Moon, Sun } from "lucide-react"
import { STUDIO_THEME_STORAGE_KEY } from "@/lib/studio/constants"
import { cn } from "@/lib/utils"

type Mode = "light" | "dark" | "system"

const MODES: { mode: Mode; label: string; icon: typeof Sun }[] = [
  { mode: "light", label: "Light", icon: Sun },
  { mode: "dark", label: "Dark", icon: Moon },
  { mode: "system", label: "System", icon: Monitor },
]

function applyMode(mode: Mode) {
  const resolved =
    mode === "system"
      ? window.matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark"
      : mode
  document.documentElement.dataset.studioTheme = resolved
  document.documentElement.dataset.studioThemeMode = mode
}

/**
 * Three-way theme switch for the studio only.
 *
 * Persisted in localStorage and applied to <html data-studio-theme>, which is
 * scoped to .studio-root in studio.css. The public site keeps its forced dark
 * theme; this never touches it.
 */
export function StudioThemeToggle({ className }: { className?: string }) {
  const [mode, setMode] = useState<Mode>("dark")
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let stored: Mode = "dark"
    try {
      const raw = window.localStorage.getItem(STUDIO_THEME_STORAGE_KEY)
      if (raw === "light" || raw === "dark" || raw === "system") stored = raw
    } catch {
      // private mode: keep the default
    }
    setMode(stored)
    applyMode(stored)
    setReady(true)

    const media = window.matchMedia("(prefers-color-scheme: light)")
    const onChange = () => {
      if ((document.documentElement.dataset.studioThemeMode ?? "dark") === "system") applyMode("system")
    }
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])

  function choose(next: Mode) {
    setMode(next)
    applyMode(next)
    try {
      window.localStorage.setItem(STUDIO_THEME_STORAGE_KEY, next)
    } catch {
      // ignore
    }
  }

  return (
    <div
      className={cn("inline-flex items-center gap-0.5 rounded-full border border-border bg-card p-0.5", className)}
      role="group"
      aria-label="Theme"
    >
      {MODES.map(({ mode: value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => choose(value)}
          aria-pressed={ready && mode === value}
          aria-label={label}
          title={`${label} theme`}
          className={cn(
            "studio-tap grid place-items-center rounded-full px-2.5 py-1.5 text-xs",
            ready && mode === value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
