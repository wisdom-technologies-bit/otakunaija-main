"use client"

/**
 * The only way an image enters a studio document.
 *
 * There is no URL field. The writer chooses a file (or a photo from the camera),
 * drops one, or pastes one; the browser downscales and re-encodes it; the
 * authenticated route uploads it to our Cloudinary account; and the editor fills
 * the alt and credit fields right here, because a missing alt or credit is a
 * blocking check at submit.
 *
 * Admins get an "Advanced: replace by URL" disclosure, and only on a host we
 * already trust.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { AlertTriangle, Camera, ImagePlus, Loader2, RefreshCw, Trash2, Upload, X } from "lucide-react"
import { ALLOWED_IMAGE_HOSTS } from "@/lib/studio/schema"
import { prepareImage, uploadImage, type UploadHandle } from "@/lib/studio/media-client"

export type StudioImageValue = {
  src: string
  alt: string
  credit: string
  caption?: string
  width?: number | null
  height?: number | null
  assetId?: string | null
  blurDataUrl?: string | null
  dominantColor?: string | null
  focalX?: number | null
  focalY?: number | null
}

export function isTrustedImageUrl(url: string): boolean {
  if (!url) return false
  if (url.startsWith("/")) return true
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return false
    return ALLOWED_IMAGE_HOSTS.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`))
  } catch {
    return false
  }
}

type Props = {
  role: "contributor" | "admin"
  kind: "cover" | "inline" | "avatar"
  value: StudioImageValue | null
  onChange: (next: StudioImageValue | null) => void
  label?: string
  disabled?: boolean
  /** Cover/avatar show a large preview; inline shows a compact row. */
  compact?: boolean
}

export function ImageUploader({ role, kind, value, onChange, label, disabled, compact }: Props) {
  const inputId = useId()
  const cameraId = useId()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const cameraRef = useRef<HTMLInputElement | null>(null)
  const altRef = useRef<HTMLInputElement | null>(null)
  const handleRef = useRef<UploadHandle | null>(null)

  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [lastFile, setLastFile] = useState<File | null>(null)
  const [savedBytes, setSavedBytes] = useState<string | null>(null)
  const [showUrl, setShowUrl] = useState(false)
  const [urlDraft, setUrlDraft] = useState("")
  const [urlError, setUrlError] = useState<string | null>(null)

  useEffect(() => () => handleRef.current?.cancel(), [])

  const start = useCallback(
    async (file: File) => {
      setError(null)
      setProgress(0)
      setBusy(true)
      setLastFile(file)
      setSavedBytes(null)
      try {
        const prepared = await prepareImage(file)
        if (prepared.originalBytes > prepared.bytes) {
          const saved = Math.round((1 - prepared.bytes / prepared.originalBytes) * 100)
          setSavedBytes(`Resized on this device: ${formatBytes(prepared.originalBytes)} → ${formatBytes(prepared.bytes)} (${saved}% smaller)`)
        }
        const handle = uploadImage({
          file: prepared.file,
          kind,
          role,
          onProgress: setProgress,
        })
        handleRef.current = handle
        const asset = await handle.promise
        onChange({
          src: asset.url,
          alt: value?.alt ?? "",
          credit: value?.credit ?? "",
          width: asset.width || prepared.width || null,
          height: asset.height || prepared.height || null,
          assetId: asset.publicId,
          focalX: value?.focalX ?? 50,
          focalY: value?.focalY ?? 50,
        })
        setBusy(false)
        // The next thing the writer must do is describe the image.
        window.setTimeout(() => altRef.current?.focus(), 50)
      } catch (uploadError) {
        setBusy(false)
        if (uploadError instanceof DOMException && uploadError.name === "AbortError") {
          setError("Upload cancelled.")
        } else {
          setError(uploadError instanceof Error ? uploadError.message : "Upload failed.")
        }
      } finally {
        handleRef.current = null
      }
    },
    [kind, onChange, role, value?.alt, value?.credit, value?.focalX, value?.focalY],
  )

  function takeFiles(files: FileList | null | undefined) {
    const file = files?.[0]
    if (!file) return
    if (!/^image\//i.test(file.type)) {
      setError("That file is not an image. Use a JPEG, PNG or WebP.")
      return
    }
    void start(file)
  }

  function onPaste(event: React.ClipboardEvent) {
    const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith("image/"))
    if (!file) return
    event.preventDefault()
    void start(file)
  }

  const altMissing = value ? value.alt.trim().length < 10 : false
  const creditMissing = value ? value.credit.trim().length === 0 : false

  return (
    <div
      className="space-y-2"
      onPaste={onPaste}
      onDragOver={(event) => {
        if (disabled) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        if (disabled) return
        event.preventDefault()
        setDragging(false)
        takeFiles(event.dataTransfer?.files)
      }}
      data-dragging={dragging ? "true" : undefined}
    >
      {label ? <p className="text-sm font-medium">{label}</p> : null}

      <input
        ref={fileRef}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        disabled={disabled || busy}
        onChange={(event) => {
          takeFiles(event.target.files)
          event.target.value = ""
        }}
      />
      <input
        ref={cameraRef}
        id={cameraId}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={disabled || busy}
        onChange={(event) => {
          takeFiles(event.target.files)
          event.target.value = ""
        }}
      />

      {!value ? (
        <div
          className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
            dragging ? "border-primary bg-primary/5" : "border-border bg-card/40"
          }`}
        >
          <ImagePlus className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
          <p className="mt-2 text-xs text-muted-foreground">
            {busy ? "Uploading…" : "Drag an image here, paste one, or"}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={disabled || busy}
              className="studio-tap inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Choose image
            </button>
            <button
              type="button"
              onClick={() => cameraRef.current?.click()}
              disabled={disabled || busy}
              className="studio-tap inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50 sm:hidden"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" /> Take photo
            </button>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            JPEG, PNG or WebP. Resized on your device before upload.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            className={`relative overflow-hidden rounded-lg border border-border bg-muted ${
              compact ? "aspect-[16/9] max-h-48" : "aspect-[16/9]"
            }`}
            style={value.dominantColor ? { backgroundColor: value.dominantColor } : undefined}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value.src}
              alt={value.alt || ""}
              width={value.width ?? undefined}
              height={value.height ?? undefined}
              className="h-full w-full object-cover"
              style={
                value.focalX !== null && value.focalX !== undefined && value.focalY !== null && value.focalY !== undefined
                  ? { objectPosition: `${value.focalX}% ${value.focalY}%` }
                  : undefined
              }
            />
            {busy ? (
              <div className="absolute inset-0 grid place-items-center bg-background/70">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              </div>
            ) : null}
          </div>

          {busy ? (
            <div className="space-y-1">
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Upload progress"
              >
                <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{progress}%</span>
                <button type="button" onClick={() => handleRef.current?.cancel()} className="studio-tap underline">
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={disabled || busy}
              className="studio-tap inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Replace
            </button>
            <button
              type="button"
              onClick={() => {
                handleRef.current?.cancel()
                onChange(null)
              }}
              disabled={disabled}
              className="studio-tap inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium">
                Alt text <span className="text-destructive">*</span>
              </span>
              <input
                ref={altRef}
                value={value.alt}
                onChange={(event) => onChange({ ...value, alt: event.target.value })}
                readOnly={disabled}
                maxLength={125}
                aria-invalid={altMissing}
                placeholder="What the image shows, for screen readers"
                className={`mt-1 w-full rounded-md border px-2 py-1.5 text-sm ${
                  altMissing ? "border-destructive/60" : "border-border"
                } bg-card/40`}
              />
              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                {value.alt.trim().length}/125, 10 minimum. Not a filename.
              </span>
            </label>
            <label className="block">
              <span className="text-xs font-medium">
                Credit <span className="text-destructive">*</span>
              </span>
              <input
                value={value.credit}
                onChange={(event) => onChange({ ...value, credit: event.target.value })}
                readOnly={disabled}
                maxLength={200}
                aria-invalid={creditMissing}
                placeholder="Source / credit, e.g. Photo: Studio Ghibli"
                className={`mt-1 w-full rounded-md border px-2 py-1.5 text-sm ${
                  creditMissing ? "border-destructive/60" : "border-border"
                } bg-card/40`}
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium">Caption (optional)</span>
            <input
              value={value.caption ?? ""}
              onChange={(event) => onChange({ ...value, caption: event.target.value })}
              readOnly={disabled}
              maxLength={200}
              className="mt-1 w-full rounded-md border border-border bg-card/40 px-2 py-1.5 text-sm"
            />
          </label>

          <FocalPoint value={value} onChange={onChange} disabled={disabled} />
        </div>
      )}

      {savedBytes ? <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{savedBytes}</p> : null}

      {error ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="flex-1">{error}</span>
          {lastFile ? (
            <button type="button" onClick={() => void start(lastFile)} className="studio-tap font-semibold underline">
              Retry
            </button>
          ) : null}
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="studio-tap">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {role === "admin" && value ? (
        <div>
          <button
            type="button"
            onClick={() => setShowUrl((open) => !open)}
            aria-expanded={showUrl}
            className="text-[11px] text-muted-foreground underline"
          >
            Advanced: replace by URL
          </button>
          {showUrl ? (
            <div className="mt-1 space-y-1">
              <div className="flex gap-1">
                <input
                  value={urlDraft}
                  onChange={(event) => setUrlDraft(event.target.value)}
                  placeholder="https://res.cloudinary.com/…"
                  className="min-w-0 flex-1 rounded-md border border-border bg-card/40 px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const url = urlDraft.trim()
                    if (!isTrustedImageUrl(url)) {
                      setUrlError(`Use an https image on ${ALLOWED_IMAGE_HOSTS.join(", ")}.`)
                      return
                    }
                    setUrlError(null)
                    onChange({ ...value, src: url, assetId: null })
                    setShowUrl(false)
                  }}
                  className="studio-tap rounded-md border border-border px-2 py-1 text-xs font-semibold"
                >
                  Use
                </button>
              </div>
              {urlError ? <p className="text-[11px] text-destructive">{urlError}</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function FocalPoint({
  value,
  onChange,
  disabled,
}: {
  value: StudioImageValue
  onChange: (next: StudioImageValue) => void
  disabled?: boolean
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const x = value.focalX ?? 50
  const y = value.focalY ?? 50

  function set(event: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return
    const bounds = ref.current?.getBoundingClientRect()
    if (!bounds) return
    const nextX = Math.round(Math.min(100, Math.max(0, ((event.clientX - bounds.left) / bounds.width) * 100)))
    const nextY = Math.round(Math.min(100, Math.max(0, ((event.clientY - bounds.top) / bounds.height) * 100)))
    onChange({ ...value, focalX: nextX, focalY: nextY })
  }

  return (
    <div>
      <p className="text-xs font-medium">Focal point</p>
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        aria-label={`Focal point, ${x}% across, ${y}% down. Use arrow keys to move.`}
        onPointerDown={set}
        onKeyDown={(event) => {
          if (disabled) return
          const step = event.shiftKey ? 10 : 2
          if (event.key === "ArrowLeft") onChange({ ...value, focalX: Math.max(0, x - step) })
          else if (event.key === "ArrowRight") onChange({ ...value, focalX: Math.min(100, x + step) })
          else if (event.key === "ArrowUp") onChange({ ...value, focalY: Math.max(0, y - step) })
          else if (event.key === "ArrowDown") onChange({ ...value, focalY: Math.min(100, y + step) })
          else return
          event.preventDefault()
        }}
        className="relative mt-1 h-16 w-full cursor-crosshair overflow-hidden rounded-md border border-border bg-muted"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={value.src} alt="" className="h-full w-full object-cover opacity-60" />
        <span
          aria-hidden="true"
          className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow"
          style={{ left: `${x}%`, top: `${y}%` }}
        />
      </div>
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
