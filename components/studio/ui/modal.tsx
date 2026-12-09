"use client"

/**
 * A native <dialog> in modal mode.
 *
 * Native modal dialogs already do the hard parts: focus is trapped, Escape
 * closes, the rest of the page is inert, and focus returns to the element that
 * opened it. Re-implementing that by hand is how dialogs end up leaking focus to
 * the page behind them.
 */

import { useEffect, useRef, type ReactNode } from "react"

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  size?: "sm" | "md" | "lg"
}) {
  const ref = useRef<HTMLDialogElement | null>(null)
  const titleId = `modal-title-${title.replace(/\W+/g, "-").toLowerCase()}`

  const opener = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      dialog.showModal()
    }
    if (!open && dialog.open) {
      dialog.close()
      // Closing a native dialog restores focus to the opener, but the browser
      // does it without a focus event ProseMirror can see, so a writer who just
      // answered the conflict dialog types into a document that silently
      // ignores every keystroke. Re-focusing in the next frame is what makes the
      // editor accept input again.
      const target = opener.current
      requestAnimationFrame(() => target?.focus())
    }
  }, [open])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const handleCancel = (event: Event) => {
      event.preventDefault()
      onClose()
    }
    dialog.addEventListener("cancel", handleCancel)
    return () => dialog.removeEventListener("cancel", handleCancel)
  }, [onClose])

  const width = size === "sm" ? "max-w-sm" : size === "lg" ? "max-w-3xl" : "max-w-lg"

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`studio-modal w-[calc(100vw-1.5rem)] ${width} rounded-xl border border-border bg-background p-0 text-foreground backdrop:bg-black/60`}
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-start gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-display text-base font-semibold">
              {title}
            </h2>
            {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="studio-tap grid place-items-center rounded-md text-muted-foreground hover:bg-muted"
          >
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-border px-4 py-3">{footer}</div> : null}
      </div>
    </dialog>
  )
}
