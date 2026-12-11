"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Modal } from "@/components/studio/ui/modal"

/**
 * "Insert from library".
 *
 * A writer who has already uploaded a picture should not have to upload it
 * again. The picker lists what the SERVER says they may see (their own uploads
 * for a contributor, everyone's for an admin) and hands the chosen asset back
 * with its saved alt text and credit as suggestions. The caller still opens the
 * ordinary image dialog, so alt text and credit are confirmed per use and a
 * paste never skips the accessibility gate.
 */

export type LibraryAsset = {
  id: number
  publicId: string
  url: string
  kind: string
  width: number | null
  height: number | null
  alt: string | null
  credit: string | null
}

export function LibraryPicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean
  onClose: () => void
  onPick: (asset: LibraryAsset) => void
}) {
  const [query, setQuery] = useState("")
  const [assets, setAssets] = useState<LibraryAsset[] | null>(null)
  const [state, setState] = useState<"idle" | "loading" | "error" | "pending">("idle")
  const timer = useRef<number | null>(null)

  const load = useCallback(async (search: string) => {
    setState("loading")
    try {
      const response = await fetch(`/api/studio/media?q=${encodeURIComponent(search)}&limit=36`, { cache: "no-store" })
      if (!response.ok) throw new Error("failed")
      const body = (await response.json()) as { assets?: LibraryAsset[]; pending?: boolean }
      if (body.pending) {
        setState("pending")
        setAssets([])
        return
      }
      setAssets(body.assets ?? [])
      setState("idle")
    } catch {
      setState("error")
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void load("")
  }, [open, load])

  // Debounced search, so typing does not fire a request per keystroke.
  useEffect(() => {
    if (!open) return
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void load(query), 200)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [query, open, load])

  return (
    <Modal open={open} onClose={onClose} title="Insert from library" description="Images you have uploaded before.">
      <label className="block">
        <span className="sr-only">Search the library</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by filename, alt text or credit"
          className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
        />
      </label>

      <p className="mt-2 text-[11px] text-muted-foreground">
        Alt text and credit saved on an image are only a starting suggestion for a new use. Editing them here never
        changes an article that is already published.
      </p>

      {state === "pending" ? (
        <p className="mt-4 text-sm text-muted-foreground">
          The library needs a database update. Upload an image instead; it still works.
        </p>
      ) : null}
      {state === "error" ? (
        <p className="mt-4 text-sm text-muted-foreground">The library could not be loaded. Try again in a moment.</p>
      ) : null}
      {state === "loading" && assets === null ? <p className="mt-4 text-sm text-muted-foreground">Loading…</p> : null}

      {assets && assets.length === 0 && state === "idle" ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {query ? "Nothing matches that search." : "No uploads yet. Upload one from your device."}
        </p>
      ) : null}

      {assets && assets.length > 0 ? (
        <ul className="mt-3 grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {assets.map((asset) => (
            <li key={asset.id}>
              <button
                type="button"
                onClick={() => onPick(asset)}
                className="studio-tap w-full overflow-hidden rounded-md border border-border text-left"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={asset.url}
                  alt={asset.alt ?? ""}
                  width={asset.width ?? 240}
                  height={asset.height ?? 160}
                  loading="lazy"
                  className="h-20 w-full bg-muted object-cover"
                />
                <span className="block truncate p-1 text-[11px] text-muted-foreground">
                  {asset.alt || asset.publicId.split("/").pop()}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </Modal>
  )
}
