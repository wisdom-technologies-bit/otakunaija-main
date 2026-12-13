"use client"

/**
 * The one writing studio, used by contributors and by admins.
 *
 * Rules it follows:
 *  - the document is canonical ProseMirror JSON; markdown is derived on the
 *    server by lib/studio/serialize-markdown.ts
 *  - autosave writes to the server (debounced), never to localStorage only, so
 *    a phone that dies mid-sentence still has the words
 *  - a local recovery snapshot is kept for the same tab, and offered back after
 *    a crash instead of being applied silently
 *  - the checks panel runs the SAME rules the server runs at submit; the server
 *    result is the one that counts
 *  - mobile first: 360x740 with the keyboard open is the target, the toolbar
 *    scrolls horizontally, the panes are tabs, nothing is hover-only
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { EditorContent, useEditor } from "@tiptap/react"
import type { Editor } from "@tiptap/core"
import {
  Bold,
  ChevronDown,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table as TableIcon,
  Undo2,
  AlertTriangle,
  Lightbulb,
  Info,
  Sparkles,
  Eye,
  ListChecks,
  PenLine,
  History,
  Slash,
  ListTree,
  FolderOpen,
} from "lucide-react"
import { studioExtensions, emptyDoc, CALLOUT_KINDS, type StudioDoc } from "@/lib/studio/schema"
import { ReactNodeViewRenderer } from "@tiptap/react"
import type { Node as TiptapNode } from "@tiptap/core"
import { ComparisonView, ImageCompareView, InfoboxView, TimelineView } from "./block-editors"
import { normalizeStoredDoc } from "@/lib/studio/normalize"
import { docToMarkdown } from "@/lib/studio/serialize-markdown"
import { runChecks, type CheckMeta, type CheckReport } from "@/lib/studio/checks"
import { StudioRenderer } from "@/components/studio/render/document"
import { ImageUploader, type StudioImageValue } from "@/components/studio/media/image-uploader"
import { LibraryPicker } from "@/components/studio/media/library-picker"
import { Modal } from "@/components/studio/ui/modal"
import { SHORTCUTS, SHORTCUT_GROUPS } from "@/lib/studio/shortcuts"
import { TagInput } from "./tag-input"
import { SlashMenu } from "./slash-menu"
import { EntityMentionPicker, type MentionRange } from "./entity-picker"
import { mentionSuggestions } from "@/lib/studio/checks/mentions"
import { ConflictDialog } from "./conflict-dialog"
import { OutlinePanel } from "./outline-panel"
import { collectExternalLinks } from "@/lib/studio/link-extract"
import type { LinkResult } from "@/lib/studio/link-check"
import { SocialPreview } from "./social-preview"
import { cleanPastedHtml, importRemoteImage, planPaste } from "@/lib/studio/smart-paste"
import { useTabLock } from "./use-tab-lock"
import { clearSnapshot, readSnapshot, shouldOfferRecovery, snapshotKey, writeSnapshot, writeSnapshotSync } from "@/lib/studio/local-store"
import type { BlockAction } from "@/lib/studio/blocks"
import { automaticReadTime, resolveReadTime, MAX_OVERRIDE, MIN_OVERRIDE } from "@/lib/studio/read-time"
import { useStudioChrome } from "@/components/studio/studio-shell"
import { setMediaAssetDefaultsAction } from "@/app/actions/studio-media"
import type { StudioConflictCopy } from "@/app/actions/studio-editor"

type SaveState = "idle" | "saving" | "saved" | "error" | "offline"

export type StudioEditorProps = {
  /** draft id (contributor submission) or post id (admin). */
  id: number
  role: "contributor" | "admin"
  initialDoc: StudioDoc | null
  initialMeta: {
    title: string
    excerpt: string
    category: string
    tags: string[]
    coverImage: string
    coverAlt: string
    coverCredit: string
    sources: { url: string; label: string }[]
    /** Admin-only fields. Contributors never send these and the server ignores them. */
    slug?: string
    author?: string
    readTime?: number | null
    featured?: boolean
    trending?: boolean
  }
  readOnly?: boolean
  categories: string[]
  /**
   * Extra controls for the Document panel, rendered with the live metadata so
   * the admin panel's fields stay in sync with what the editor will save.
   */
  documentExtras?: (meta: StudioEditorMeta, setMeta: (next: StudioEditorMeta) => void) => ReactNode
  /** Existing tags on the site, for autosuggest. */
  tagSuggestions?: string[]
  /**
   * How far below the viewport top the editor's sticky bars sit. The admin area
   * has its own sticky header, so the admin studio passes its height.
   */
  topOffsetClass?: string
  /** Server actions, passed in so the same component serves both roles. */
  onSave: (
    payload: StudioEditorPayload,
    base: { version: number | null; hash: string | null },
  ) => Promise<{
    ok: boolean
    message: string
    savedAt?: number
    wordCount?: number
    locate?: number
    version?: number
    hash?: string
    conflict?: StudioConflictCopy
  }>
  onSubmit?: (
    payload: StudioEditorPayload,
  ) => Promise<{ ok: boolean; message: string; failures?: string[]; wordCount?: number; locate?: number }>
  /** Version history: list, and restore one version into the draft. */
  onListRevisions?: (docJson: string) => Promise<{ ok: boolean; revisions: StudioRevisionSummary[]; message?: string }>
  onRestoreRevision?: (revisionId: string) => Promise<{ ok: boolean; message: string; docJson?: string }>
  submitLabel?: string
  /** Who owns this draft, for the on-device snapshot key. */
  storageOwner?: string | number | null
  /**
   * The row version at render time. Without it the first save after a page load
   * carries no base version and cannot notice that another tab or device wrote
   * in between, which is exactly the write the guard exists to catch.
   */
  initialVersion?: number | null
  /** Admin posts: the stored document's fingerprint, for the same reason. */
  initialHash?: string | null
}

export type StudioEditorMeta = StudioEditorProps["initialMeta"]

export type StudioRevisionSummary = {
  id: string
  version: number
  reason: string
  wordCount: number | null
  createdAt: string
  title: string | null
  added: number
  removed: number
  unchanged: boolean
}

export type StudioEditorPayload = {
  /**
   * The document as a JSON string, not an object.
   *
   * Server actions serialise objects through the React Flight protocol, which
   * can hand the server a reference instead of the value (`attrs` arrived as
   * "$T..." in testing). A string crosses that boundary intact, and the server
   * parses and validates it itself.
   */
  docJson: string
  title: string
  excerpt: string
  category: string
  tags: string[]
  coverImage: string
  coverAlt: string
  coverCredit: string
  sources: { url: string; label: string }[]
  contentMd: string
  slug?: string
  author?: string
  readTime?: number | null
  featured?: boolean
  trending?: boolean
  /** Admin only: why this article may publish past a blocking finding. */
  checkOverride?: string
}

/** Local snapshot debounce. Cheap, so it can be short. */
const LOCAL_DEBOUNCE_MS = 300
/** Server sync while the writer keeps typing. */
const SERVER_SYNC_MS = 5000

export function StudioEditor(props: StudioEditorProps) {
  const { id, role, initialDoc, initialMeta, readOnly, categories, onSave, onSubmit, initialVersion, initialHash } =
    props

  const [meta, setMeta] = useState(initialMeta)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [message, setMessage] = useState<string>("")
  const [pane, setPane] = useState<"write" | "outline" | "preview" | "checks" | "history">("write")
  /**
   * Preview modes (prompt 54, Part 1.4). The preview renders through the SAME
   * renderer the reader gets, at the width and theme the editor picks, so a
   * floated figure or a narrow-rail layout can be checked before publishing.
   * These two only affect the preview pane; the site theme is untouched.
   */
  const [previewWidth, setPreviewWidth] = useState<"desktop" | "mobile">("desktop")
  const [previewTheme, setPreviewTheme] = useState<"light" | "dark">("dark")
  const [revisions, setRevisions] = useState<StudioRevisionSummary[] | null>(null)
  const [report, setReport] = useState<CheckReport | null>(null)
  // Stored JSON is normalised on read: drafts saved before link `title` was
  // allowed must submit without the writer rewriting them.
  const [doc, setDoc] = useState<StudioDoc>(() => (normalizeStoredDoc(initialDoc) as StudioDoc) ?? emptyDoc())
  const [recovered, setRecovered] = useState<StudioDoc | null>(null)
  const [recoveredMeta, setRecoveredMeta] = useState<StudioEditorMeta | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const chrome = useStudioChrome()
  const [inlineImage, setInlineImage] = useState<StudioImageValue | null>(null)
  const [pasteNotice, setPasteNotice] = useState<string>("")

  /**
   * A pasted image URL becomes an asset we host, then the ordinary image dialog
   * opens on it: alt text and credit are still required before it can be
   * inserted, so a paste never skips the accessibility gate.
   */
  const importPastedImage = useCallback(async (url: string) => {
    setPasteNotice("Importing that image…")
    const result = await importRemoteImage(url)
    if (!result.ok) {
      setPasteNotice(result.error)
      return
    }
    setPasteNotice("")
    setInlineImage({
      src: result.asset.url,
      alt: "",
      credit: "",
      caption: "",
      width: result.asset.width,
      height: result.asset.height,
      assetId: result.asset.publicId,
      focalX: 50,
      focalY: 50,
    })
    setImageDialogOpen(true)
  }, [])
  const [imageDialogOpen, setImageDialogOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [saveDefaults, setSaveDefaults] = useState(false)
  // The library row id of the image being inserted, when it came from the library.
  const [libraryAssetId, setLibraryAssetId] = useState<number | null>(null)
  const [slashAnchor, setSlashAnchor] = useState<{ top: number; left: number } | null>(null)
  const [mentionRange, setMentionRange] = useState<MentionRange | null>(null)
  // Names on the site, for the auto-suggest rule. One request per session.
  const [entityTerms, setEntityTerms] = useState<{ id: number; type: string; name: string; terms: string[]; status: string }[]>([])
  const [embedDialogOpen, setEmbedDialogOpen] = useState(false)
  /** Prompt 54 Part 2.4: the reading dialog for a ruby annotation. */
  const [rubyDialogOpen, setRubyDialogOpen] = useState(false)
  /** The `?` sheet: the real shortcut list, from lib/studio/shortcuts.ts. */
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [conflict, setConflict] = useState<StudioConflictCopy | null>(null)
  // Admin only: the reason an editor is publishing past a blocking finding.
  const [overrideReason, setOverrideReason] = useState("")
  const [offline, setOffline] = useState(false)
  const dirty = useRef(false)
  const timer = useRef<number | null>(null)
  const localTimer = useRef<number | null>(null)
  // Optimistic concurrency: the version (contributor) or document hash (admin)
  // this tab last read. Every save builds on it, so a stale tab gets a 409.
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const baseVersion = useRef<number | null>(initialVersion ?? null)
  const baseHash = useRef<string | null>(initialHash ?? null)
  const retryDelay = useRef(0)
  // Two saves from THIS tab must not race: the second would carry the same base
  // version as the first and get a 409 against its own sibling. Blur, the timer
  // and the online event can all fire within a few hundred milliseconds.
  const inFlight = useRef(false)
  const key = snapshotKey(role, id, props.storageOwner ?? null)
  const { blocked, takeover } = useTabLock(key, !readOnly)

  /**
   * The shared schema plus React node views for the three layout blocks.
   *
   * The node views live here, not in lib/studio/schema.ts, so the server can
   * import the schema without pulling React into validation.
   */
  const editorExtensions = useMemo(
    () =>
      studioExtensions.map((extension) => {
        const name = (extension as TiptapNode).name
        if (name === "infobox") return (extension as TiptapNode).extend({ addNodeView: () => ReactNodeViewRenderer(InfoboxView) })
        if (name === "timeline") return (extension as TiptapNode).extend({ addNodeView: () => ReactNodeViewRenderer(TimelineView) })
        if (name === "comparison") return (extension as TiptapNode).extend({ addNodeView: () => ReactNodeViewRenderer(ComparisonView) })
        if (name === "imageCompare") return (extension as TiptapNode).extend({ addNodeView: () => ReactNodeViewRenderer(ImageCompareView) })
        return extension
      }),
    [],
  )

  const editor = useEditor({
    extensions: editorExtensions,
    content: ((normalizeStoredDoc(initialDoc) as StudioDoc) ?? emptyDoc()) as never,
    editable: !readOnly && !blocked,
    immediatelyRender: false,
    editorProps: {
      // `?` opens the shortcut sheet; Mod-S saves now. Both are handled here so
      // they work wherever the caret is, and neither inserts a character.
      handleKeyDown: (view, event) => {
        if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const { state } = view
          const { $from } = state.selection
          const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc")
          // Only an empty block: otherwise a writer typing "why?" gets a dialog.
          if (before.trim().length === 0) {
            event.preventDefault()
            setShortcutsOpen(true)
            return true
          }
        }
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault()
          if (editor) void save(editor.getJSON() as StudioDoc)
          return true
        }
        return false
      },
      // Word and Docs paste their own stylesheet with the text; reduce it to the
      // structure the article schema knows before ProseMirror parses it.
      transformPastedHTML: (html) => cleanPastedHtml(html),
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData("text/plain") ?? ""
        if (!text) return false
        const { from, to } = view.state.selection
        const plan = planPaste(text, from !== to)
        if (plan.kind === "link-selection") {
          const href = plan.url
          editor?.chain().focus().extendMarkRange("link").setLink({ href }).run()
          return true
        }
        if (plan.kind === "import-image") {
          void importPastedImage(plan.url)
          return true
        }
        return false
      },
      attributes: {
        class:
          "studio-prose prose-anime prose prose-invert max-w-none prose-sm md:prose-base focus:outline-none min-h-[50vh]",
        "aria-label": "Article body",
      },
    },
    onUpdate: ({ editor: instance }) => {
      dirty.current = true
      const json = instance.getJSON() as StudioDoc
      setDoc(json)
      scheduleSave(json)

      // "/" at the start of an empty block opens the block palette. The slash
      // itself is removed so the block is empty again when a block is chosen.
      const { state } = instance
      const { $from } = state.selection
      if (
        state.selection.empty &&
        $from.parent.isTextblock &&
        $from.parent.textContent === "/" &&
        $from.parent.type.name !== "codeBlock"
      ) {
        const coords = instance.view.coordsAtPos($from.pos)
        instance.chain().deleteRange({ from: $from.pos - 1, to: $from.pos }).run()
        setSlashAnchor({ top: coords.bottom, left: coords.left })
      }

      // "@" or "[[" opens the entity picker. The trigger characters stay in the
      // document until a mention is chosen; if the writer escapes, the text is
      // exactly what they typed.
      const detected = detectMentionTrigger(instance)
      setMentionRange(detected)
    },
  })
  /**
   * Puts the caret back in the document after a dialog closes.
   *
   * Closing a native <dialog> over a contenteditable leaves Chromium routing
   * keystrokes nowhere: `document.activeElement` is the editor, the editor looks
   * focused, and every keystroke is dropped until focus moves through a real
   * element. Focusing the canvas first and the editor in the next frame is what
   * restores typing (verified in scripts/studio/autosave-check.mjs).
   */
  const refocusEditor = () => {
    requestAnimationFrame(() => {
      canvasRef.current?.focus()
      requestAnimationFrame(() => editor?.commands.focus())
    })
  }

  const payload = useCallback(
    (current: StudioDoc): StudioEditorPayload => ({
      docJson: JSON.stringify(current),
      title: meta.title,
      excerpt: meta.excerpt,
      category: meta.category,
      tags: meta.tags,
      coverImage: meta.coverImage,
      coverAlt: meta.coverAlt,
      coverCredit: meta.coverCredit,
      sources: meta.sources,
      contentMd: docToMarkdown(current),
      slug: meta.slug,
      author: meta.author,
      readTime: meta.readTime ?? null,
      featured: meta.featured,
      trending: meta.trending,
      ...(role === "admin" && overrideReason.trim() ? { checkOverride: overrideReason.trim() } : {}),
    }),
    [meta, overrideReason, role],
  )

  const save = useCallback(
    async (current: StudioDoc) => {
      if (readOnly) return
      if (inFlight.current) return
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setOffline(true)
        setSaveState("offline")
        void writeSnapshot(key, { doc: current, meta, at: Date.now(), baseVersion: baseVersion.current })
        return
      }
      setSaveState("saving")
      inFlight.current = true
      try {
        const result = await onSave(payload(current), { version: baseVersion.current, hash: baseHash.current })
        if (result.ok) {
          setSaveState("saved")
          setMessage(result.savedAt ? `Saved ${new Date(result.savedAt).toLocaleTimeString()}` : "Saved")
          dirty.current = false
          retryDelay.current = 0
          setOffline(false)
          if (typeof result.version === "number") baseVersion.current = result.version
          if (typeof result.hash === "string") baseHash.current = result.hash
          void clearSnapshot(key)
        } else if (result.conflict) {
          // Never a silent overwrite: ask.
          setConflict(result.conflict)
          setSaveState("error")
          setMessage(result.message)
          void writeSnapshot(key, { doc: current, meta, at: Date.now(), baseVersion: baseVersion.current })
        } else {
          setSaveState("error")
          setMessage(result.message)
          void writeSnapshot(key, { doc: current, meta, at: Date.now(), baseVersion: baseVersion.current })
          if (result.locate !== undefined) {
            setPane("write")
            locateNode(editor, result.locate)
          }
        }
      } catch {
        // Offline, or the server fell over: the words are on this device and the
        // next successful sync clears the snapshot.
        setSaveState("offline")
        setMessage("Offline: saved on this device")
        void writeSnapshot(key, { doc: current, meta, at: Date.now(), baseVersion: baseVersion.current })
        // Back off, so a dead network is not hammered every five seconds.
        retryDelay.current = Math.min(retryDelay.current === 0 ? 2000 : retryDelay.current * 2, 30_000)
      } finally {
        inFlight.current = false
      }
    },
    [editor, key, meta, onSave, payload, readOnly],
  )

  const scheduleSave = useCallback(
    (current: StudioDoc) => {
      // Local first: a 300 ms snapshot costs nothing and survives a crash.
      if (localTimer.current) window.clearTimeout(localTimer.current)
      localTimer.current = window.setTimeout(() => {
        void writeSnapshot(key, { doc: current, meta, at: Date.now(), baseVersion: baseVersion.current })
      }, LOCAL_DEBOUNCE_MS)
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void save(current), SERVER_SYNC_MS)
    },
    [key, meta, save],
  )

  // The latest document, for effects that fire outside the editor's onUpdate.
  const docRef = useRef(doc)
  useEffect(() => {
    docRef.current = doc
  }, [doc])

  // A metadata edit (title, tags, read time, cover, sources) is a change worth
  // saving even if the writer never types another word. Keyed on the serialised
  // metadata so a re-render with the same values does not save in a loop.
  const metaSignature = JSON.stringify(meta)
  const firstMeta = useRef(true)
  useEffect(() => {
    if (firstMeta.current) {
      firstMeta.current = false
      return
    }
    if (readOnly) return
    scheduleSave(docRef.current)
  }, [metaSignature, readOnly, scheduleSave])

  // At 1280px the three-pane editor needs the width: collapse the sidebar to
  // icons the first time the editor opens there. The writer can expand it again
  // with the focus toggle, and that choice is remembered.
  useEffect(() => {
    if (!chrome || typeof window === "undefined") return
    if (window.matchMedia("(min-width: 1280px)").matches && !chrome.focusMode) chrome.setFocusMode(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A read-only tab is read-only for real: the contenteditable follows the lock.
  useEffect(() => {
    editor?.setEditable(!readOnly && !blocked)
  }, [blocked, editor, readOnly])

  // One fetch per editor session: the names on the site, for "you could link this".
  useEffect(() => {
    let cancelled = false
    fetch("/api/entities/terms", { cache: "force-cache" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { entities?: { id: number; type: string; name: string; terms: string[]; status: string }[] } | null) => {
        if (!cancelled && body?.entities) setEntityTerms(body.entities)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const statusById = useMemo(() => {
    const map: Record<number, string> = {}
    for (const entity of entityTerms) map[entity.id] = entity.status
    return map
  }, [entityTerms])

  // Checks run on every pause in typing, not on every keystroke.
  useEffect(() => {
    const checkMeta: CheckMeta = {
      title: meta.title,
      excerpt: meta.excerpt,
      category: meta.category,
      tags: meta.tags,
      coverImage: meta.coverImage,
      coverAlt: meta.coverAlt,
      coverCredit: meta.coverCredit,
      sources: meta.sources,
      role,
      knownEntities: entityTerms,
      entityStatusById: statusById,
    }
    const handle = window.setTimeout(() => setReport(runChecks(doc as never, checkMeta)), 400)
    return () => window.clearTimeout(handle)
  }, [doc, meta, role, entityTerms, statusById])

  // Offer a crashed session's words back instead of applying them silently.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const snapshot = await readSnapshot(key)
      if (cancelled) return
      if (shouldOfferRecovery(snapshot, null)) {
        setRecovered((snapshot?.doc as StudioDoc) ?? null)
        setRecoveredMeta((snapshot?.meta as typeof meta) ?? null)
      }
    })()
    return () => {
      cancelled = true
    }
    // Only on mount for this draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // Sync while typing: every few seconds if anything changed. A stale tab that
  // hears nothing also stops saving, because the other tab holds the draft.
  useEffect(() => {
    if (readOnly) return
    const interval = window.setInterval(() => {
      if (!dirty.current || blocked || !editor) return
      void save(editor.getJSON() as StudioDoc)
    }, SERVER_SYNC_MS)
    return () => window.clearInterval(interval)
  }, [blocked, editor, readOnly, save])

  // Save on blur, when the tab is hidden, and on the way out.
  useEffect(() => {
    const flush = () => {
      if (!dirty.current || !editor) return
      void save(editor.getJSON() as StudioDoc)
    }
    // pagehide cannot wait for a network round trip, so the snapshot is written
    // synchronously there; the next open offers it back.
    const flushSync = () => {
      if (!dirty.current || !editor) return
      const current = editor.getJSON() as StudioDoc
      writeSnapshotSync(key, {
        doc: current,
        meta,
        at: Date.now(),
        baseVersion: baseVersion.current,
      })
      // A server action cannot be sent with keepalive, so the last save goes to
      // the beacon route, which runs the same validation and version guard.
      if (role === "contributor" && id > 0 && typeof navigator !== "undefined" && navigator.sendBeacon) {
        try {
          const body = JSON.stringify({ id, baseVersion: baseVersion.current, payload: payload(current) })
          navigator.sendBeacon("/api/studio/draft-beacon", new Blob([body], { type: "application/json" }))
        } catch {
          /* the snapshot above is the fallback */
        }
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushSync()
        flush()
      }
    }
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty.current) return
      flushSync()
      event.preventDefault()
      event.returnValue = ""
    }
    const onOnline = () => {
      setOffline(false)
      retryDelay.current = 0
      flush()
    }
    const onOffline = () => {
      setOffline(true)
      setSaveState("offline")
      setMessage("Offline: saved on this device")
    }
    window.addEventListener("blur", flush)
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", flushSync)
    window.addEventListener("beforeunload", beforeUnload)
    window.addEventListener("online", onOnline)
    window.addEventListener("offline", onOffline)
    return () => {
      window.removeEventListener("blur", flush)
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", flushSync)
      window.removeEventListener("beforeunload", beforeUnload)
      window.removeEventListener("online", onOnline)
      window.removeEventListener("offline", onOffline)
    }
  }, [editor, id, key, meta, payload, role, save])

  const wordCount = useMemo(() => {
    const text = JSON.stringify(doc).replace(/"(type|attrs|text|marks|content|level|kind|label|provider|id|src|alt|credit|caption|items|url|index)":/g, " ")
    return text.replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter((word) => word.length > 1).length
  }, [doc])

  const submit = async () => {
    if (!onSubmit || !editor) return
    setSubmitting(true)
    setMessage("")
    try {
      const result = await onSubmit(payload(editor.getJSON() as StudioDoc))
      setMessage(result.ok ? result.message : [result.message, ...(result.failures ?? [])].join(" · "))
      if (result.ok) {
        dirty.current = false
      } else {
        setPane("checks")
        // Show the writer WHERE the problem is, not just that there is one.
        if (result.locate !== undefined) {
          setPane("write")
          locateNode(editor, result.locate)
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  const blocking = report?.blocking.length ?? 0

  /** External links in the document, for the "check links" button. */
  const externalLinks = useMemo(
    () => collectExternalLinks(doc as never).map((link) => link.href),
    [doc],
  )

  /** Names in the text that match an entity but are not linked yet. */
  const suggestedMentions = useMemo(
    () => mentionSuggestions(doc as never, { knownEntities: entityTerms }),
    [doc, entityTerms],
  )

  /**
   * "Link first occurrence of each", from the auto-suggest rule.
   *
   * Finds the plain-text occurrence in the live document, replaces exactly that
   * range with a mention, and does one transaction per entity, so undo walks
   * back one link at a time. It never runs on its own: a person presses it.
   */
  const linkSuggestedMentions = useCallback(() => {
    if (!editor) return
    for (const suggestion of suggestedMentions.slice(0, 8)) {
      const entity = entityTerms.find((term) => term.id === suggestion.entityId)
      if (!entity) continue
      const terms = [...new Set(entity.terms)]
        .filter((term) => term.trim().length >= 3)
        .sort((a, b) => b.length - a.length)
      let linked = false
      editor.state.doc.descendants((node, position) => {
        if (linked || !node.isText || !node.text) return !linked
        if ((node.marks ?? []).some((mark) => mark.type.name === "link")) return true
        for (const term of terms) {
          const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          const match = new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})(?=$|[^\\p{L}\\p{N}])`, "u").exec(node.text)
          if (!match) continue
          const from = position + match.index + match[1].length
          editor
            .chain()
            .insertContentAt(
              { from, to: from + match[2].length },
              { type: "entityMention", attrs: { entityId: entity.id, label: match[2] } },
            )
            .run()
          linked = true
          return false
        }
        return true
      })
    }
  }, [editor, entityTerms, suggestedMentions])

  /**
   * Executes a registry action. Every branch is a single ProseMirror
   * transaction, so one undo puts the document back exactly as it was.
   */
  const runBlock = useCallback(
    (action: BlockAction) => {
      if (!editor) return
      setSlashAnchor(null)
      const chain = editor.chain().focus()
      switch (action.type) {
        case "paragraph":
          chain.setParagraph().run()
          break
        case "heading":
          chain.setNode("heading", { level: action.level }).run()
          break
        case "bulletList":
          chain.toggleBulletList().run()
          break
        case "orderedList":
          chain.toggleOrderedList().run()
          break
        case "blockquote":
          chain.toggleBlockquote().run()
          break
        case "codeBlock":
          chain.toggleCodeBlock().run()
          break
        case "divider":
          chain.setHorizontalRule().run()
          break
        case "callout":
          chain
            .insertContent({ type: "callout", attrs: { kind: action.kind }, content: [{ type: "paragraph" }] })
            .run()
          break
        case "spoiler":
          chain
            .insertContent({ type: "spoilerBlock", attrs: { label: action.label }, content: [{ type: "paragraph" }] })
            .run()
          break
        case "table":
          chain.insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()
          break
        case "image":
          setImageDialogOpen(true)
          break
        case "embed":
          setEmbedDialogOpen(true)
          break
        case "citation": {
          // The marker goes where the caret is; the list is created once at the
          // end of the document if it is not there yet.
          const current = editor.getJSON() as { content?: { type?: string }[] }
          const existing = (current.content ?? []).filter((node) => node.type === "citation").length
          let index = 1
          editor.state.doc.descendants((node) => {
            if (node.type.name === "citation") index += 1
            return true
          })
          chain.insertContent({ type: "citation", attrs: { index: Math.max(index, existing + 1) } }).run()
          const hasList = (editor.getJSON() as { content?: { type?: string }[] }).content?.some(
            (node) => node.type === "citationsList",
          )
          if (!hasList) {
            editor.chain().focus("end").insertContent({ type: "citationsList", attrs: { items: [] } }).run()
          }
          break
        }
        case "infobox":
          chain
            .insertContent({
              type: "infobox",
              attrs: { title: "", entityId: 0, rows: [{ label: "", value: "" }] },
            })
            .run()
          break
        case "timeline":
          chain
            .insertContent({
              type: "timeline",
              attrs: { title: "", items: [{ date: "", label: "", detail: "" }] },
            })
            .run()
          break
        case "comparison":
          chain
            .insertContent({
              type: "comparison",
              attrs: { title: "", columns: ["", ""], rows: [{ label: "", values: ["", ""] }] },
            })
            .run()
          break
        case "imageCompare":
          chain
            .insertContent({
              type: "imageCompare",
              attrs: {
                title: "",
                beforeSrc: "",
                beforeAlt: "",
                beforeCredit: "",
                beforeLabel: "Before",
                afterSrc: "",
                afterAlt: "",
                afterCredit: "",
                afterLabel: "After",
              },
            })
            .run()
          break
        case "sortableTable":
          // A header row is part of the block: the reader sorts by clicking one.
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          editor.chain().focus().updateAttributes("table", { sortable: true }).run()
          break
        case "ruby": {
          // Ruby is a MARK, so it applies to the selection rather than inserting
          // a block. With no selection there is nothing to annotate, so the
          // editor opens the reading dialog and the writer types the base text.
          setRubyDialogOpen(true)
          break
        }
        case "entityMention": {
          // Open the picker at the caret with an empty query: the writer picks
          // the entity, and the mention is inserted with the caret after it.
          const position = editor.state.selection.from
          const coords = editor.view.coordsAtPos(position)
          setMentionRange({ from: position, to: position, query: "", top: coords.bottom, left: coords.left })
          break
        }
        default:
          break
      }
    },
    [editor],
  )

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* top bar */}
      <header
        className={`sticky ${props.topOffsetClass ?? "top-0"} z-40 border-b border-border bg-background/95 backdrop-blur`}
      >
        <div className="flex items-center gap-2 px-3 py-2">
          <a href={role === "admin" ? "/admin/posts" : "/contributor"} className="studio-tap text-sm text-muted-foreground">
            ← Back
          </a>
          <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">
            {saveState === "saving"
              ? "Saving…"
              : saveState === "error"
                ? message || "Not saved"
                : message || (saveState === "saved" ? "Saved" : "")}
          </span>
          {chrome ? (
            <button
              type="button"
              onClick={() => chrome.setFocusMode(!chrome.focusMode)}
              aria-pressed={chrome.focusMode}
              aria-label={chrome.focusMode ? "Leave focus mode" : "Focus mode: collapse the sidebar"}
              title={chrome.focusMode ? "Leave focus mode" : "Focus mode"}
              className="studio-tap rounded border border-border px-2 py-1 text-xs"
            >
              {chrome.focusMode ? "Focus on" : "Focus"}
            </button>
          ) : null}
          {onSubmit ? (
            <button
              type="button"
              onClick={submit}
              disabled={submitting || readOnly || (role === "contributor" && blocking > 0)}
              className="studio-tap rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {submitting ? "Sending…" : (props.submitLabel ?? "Submit for review")}
            </button>
          ) : null}
        </div>

        {slashAnchor ? <SlashMenu anchor={slashAnchor} onPick={runBlock} onClose={() => setSlashAnchor(null)} /> : null}
        {mentionRange ? (
          <EntityMentionPicker
            editor={editor}
            range={mentionRange}
            role={role}
            onClose={() => setMentionRange(null)}
          />
        ) : null}

        <div className="flex gap-1 overflow-x-auto px-2 pb-1" role="tablist" aria-label="Editor panes">
          {(
            [
              ["write", "Write", PenLine],
              ["outline", "Outline", ListTree],
              ["preview", "Preview", Eye],
              ["checks", blocking > 0 ? `Checks (${blocking})` : "Checks", ListChecks],
              ["history", "History", History],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={pane === key}
              onClick={() => setPane(key)}
              className={`studio-tap inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                pane === key ? "bg-muted text-foreground" : "text-muted-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
            </button>
          ))}
          {offline ? (
            <span className="ml-auto shrink-0 self-center pr-2 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              Offline: saved on this device
            </span>
          ) : null}
          <span className={`${offline ? "" : "ml-auto"} shrink-0 self-center pr-2 text-[11px] text-muted-foreground`}>
            {wordCount} words
          </span>
        </div>
      </header>

      {blocked ? (
        <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          <span>This draft is open in another tab. It is read-only here so the two cannot overwrite each other.</span>
          <button
            type="button"
            onClick={takeover}
            className="studio-tap rounded bg-amber-500 px-2 py-1 font-semibold text-white"
          >
            Open here instead
          </button>
        </div>
      ) : null}

      <ConflictDialog
        open={conflict !== null}
        mine={docToMarkdown(doc)}
        theirs={conflict}
        onKeepMine={() => {
          // Build the next save on the server's version, so this write is
          // accepted and the other copy is deliberately replaced.
          if (conflict) baseVersion.current = conflict.version
          setConflict(null)
          dirty.current = true
          void save(docRef.current)
          refocusEditor()
        }}
        onTakeTheirs={() => {
          if (conflict) {
            const adopted = conflict.docJson ? (JSON.parse(conflict.docJson) as StudioDoc) : null
            if (adopted) {
              editor?.commands.setContent(adopted as never)
              setDoc(adopted)
            }
            setMeta((current) => ({ ...current, ...conflict.meta }))
            baseVersion.current = conflict.version
            baseHash.current = null
            dirty.current = false
            setSaveState("saved")
            setMessage("Took the server copy")
            void clearSnapshot(key)
          }
          setConflict(null)
          refocusEditor()
        }}
        onClose={() => {
          setConflict(null)
          refocusEditor()
        }}
      />

      {pasteNotice ? (
        <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs">
          <span>{pasteNotice}</span>
          <button type="button" onClick={() => setPasteNotice("")} className="studio-tap rounded border border-border px-2 py-1">
            Dismiss
          </button>
        </div>
      ) : null}

      {recovered ? (
        <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-xs">
          <span>Found unsaved words from a previous session on this device.</span>
          <button
            type="button"
            className="studio-tap rounded bg-orange-500 px-2 py-1 font-semibold text-white"
            onClick={() => {
              editor?.commands.setContent(recovered as never)
              if (recoveredMeta) setMeta((current) => ({ ...current, ...recoveredMeta }))
              dirty.current = true
              setRecovered(null)
              setRecoveredMeta(null)
              void clearSnapshot(key)
            }}
          >
            Restore
          </button>
          <button
            type="button"
            className="studio-tap rounded border border-border px-2 py-1"
            onClick={() => {
              void clearSnapshot(key)
              setRecovered(null)
              setRecoveredMeta(null)
            }}
          >
            Discard
          </button>
        </div>
      ) : null}

      {/*
        One editor, three columns. The editor is always mounted (hidden with CSS
        when another pane is showing), so switching to Preview or Checks never
        re-initialises ProseMirror, never loses the caret and never interrupts
        autosave. On a phone the same markup collapses to one pane at a time.
      */}
      <div
        ref={canvasRef}
        tabIndex={-1}
        className="flex-1 px-3 pb-24 pt-3 outline-none xl:grid xl:grid-cols-[15rem_minmax(0,1fr)_24rem] xl:items-start xl:gap-4"
        aria-label="Document"
      >
        <aside
          className={`${pane === "outline" ? "block" : "hidden"} xl:sticky xl:top-28 xl:block xl:max-h-[72vh] xl:overflow-y-auto xl:border-r xl:border-border xl:pr-2`}
          aria-label="Outline"
        >
          <OutlinePanel doc={doc} editor={editor} readOnly={readOnly} onReveal={() => setPane("write")} />
        </aside>

        <div className={`min-w-0 ${pane === "write" ? "block" : "hidden"} xl:block`}>
          <>
            <MetaFields
              meta={meta}
              setMeta={setMeta}
              categories={categories}
              readOnly={readOnly}
              role={role}
              extras={props.documentExtras?.(meta, setMeta)}
              tagSuggestions={props.tagSuggestions ?? []}
              wordCount={wordCount}
            />
            <Toolbar
              editor={editor}
              onInsertImage={() => setImageDialogOpen(true)}
              onOpenLibrary={() => setLibraryOpen(true)}
              onInsertBlock={() => {
                if (!editor) return
                const coords = editor.view.coordsAtPos(editor.state.selection.$from.pos)
                setSlashAnchor({ top: coords.bottom, left: coords.left })
              }}
            />
            <EditorContent editor={editor} />
          </>
        </div>

        <aside
          className={`${pane === "preview" || pane === "checks" || pane === "history" ? "block" : "hidden"} xl:sticky xl:top-28 xl:block xl:max-h-[78vh] xl:overflow-y-auto xl:border-l xl:border-border xl:pl-4`}
          aria-label="Preview and checks"
        >
          {pane === "checks" ? (
            <ChecksPanel
              report={report}
              mentionCount={suggestedMentions.length}
              onLinkMentions={linkSuggestedMentions}
              role={role}
              onLocate={(locate) => locateNode(editor, locate)}
              links={externalLinks}
              overrideReason={overrideReason}
              onOverrideReason={setOverrideReason}
            />
          ) : null}

          {pane === "history" ? (
            <HistoryPanel
              revisions={revisions}
              onOpen={async () => {
                if (!props.onListRevisions) {
                  setRevisions([])
                  return
                }
                try {
                  const result = await props.onListRevisions(JSON.stringify(editor?.getJSON() ?? doc))
                  setRevisions(result.revisions)
                  if (!result.ok && result.message) setMessage(result.message)
                } catch {
                  // A failed history read must not look like an empty history.
                  setRevisions([])
                  setMessage("The version history could not be loaded.")
                }
              }}
              onRestore={
                props.onRestoreRevision
                  ? async (revisionId) => {
                      const restore = props.onRestoreRevision
                      if (!restore) return
                      const result = await restore(revisionId)
                      setMessage(result.message)
                      if (result.ok && result.docJson) {
                        editor?.commands.setContent(JSON.parse(result.docJson) as never)
                        setRevisions(null)
                        setPane("write")
                      }
                    }
                  : undefined
              }
            />
          ) : null}

          {pane === "checks" || pane === "history" ? null : (
            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px]" role="group" aria-label="Preview mode">
              <button
                type="button"
                onClick={() => setPreviewWidth("desktop")}
                aria-pressed={previewWidth === "desktop"}
                className="studio-tap rounded border border-border px-2 py-1 aria-pressed:bg-primary/15 aria-pressed:text-primary"
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewWidth("mobile")}
                aria-pressed={previewWidth === "mobile"}
                className="studio-tap rounded border border-border px-2 py-1 aria-pressed:bg-primary/15 aria-pressed:text-primary"
              >
                Mobile
              </button>
              <span className="mx-1 h-4 w-px bg-border" />
              <button
                type="button"
                onClick={() => setPreviewTheme("light")}
                aria-pressed={previewTheme === "light"}
                className="studio-tap rounded border border-border px-2 py-1 aria-pressed:bg-primary/15 aria-pressed:text-primary"
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => setPreviewTheme("dark")}
                aria-pressed={previewTheme === "dark"}
                className="studio-tap rounded border border-border px-2 py-1 aria-pressed:bg-primary/15 aria-pressed:text-primary"
              >
                Dark
              </button>
              <span className="ml-auto text-muted-foreground">{previewWidth === "mobile" ? "360px" : "full width"}</span>
            </div>
          )}

          {pane === "checks" || pane === "history" ? null : (
            <div
              data-preview-mode
              className={`mx-auto rounded-xl border border-border ${
                previewWidth === "mobile" ? "max-w-[360px]" : "max-w-none"
              } ${previewTheme === "light" ? "bg-white text-neutral-900" : "bg-transparent text-foreground"} px-3 py-4`}
            >
            <article
              className={`prose-anime prose ${
                previewTheme === "dark" ? "prose-invert" : "prose-neutral"
              } max-w-none prose-sm md:prose-base`}
            >
              <h1 className="text-2xl font-bold">{meta.title || "Untitled"}</h1>
              <p className="mt-1 text-sm opacity-70">{meta.excerpt}</p>
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs opacity-60">
                <span>{resolveReadTime(wordCount, meta.readTime)} min read</span>
                {meta.tags.map((tag) => (
                  <span key={tag} className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary">
                    #{tag}
                  </span>
                ))}
              </p>
              <StudioRenderer doc={doc as never} />
            </article>
            </div>
          )}

          {pane === "checks" || pane === "history" ? null : (
            <div className="mt-8 border-t border-border pt-4">
              <SocialPreview
                title={meta.title}
                excerpt={meta.excerpt}
                slug={meta.slug ?? ""}
                coverImage={meta.coverImage}
              />
            </div>
          )}
        </aside>
      </div>

      <LibraryPicker
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onPick={(asset) => {
          setLibraryOpen(false)
          setInlineImage({
            src: asset.url,
            alt: asset.alt ?? "",
            credit: asset.credit ?? "",
            caption: "",
            width: asset.width ?? undefined,
            height: asset.height ?? undefined,
            assetId: asset.publicId,
            focalX: 50,
            focalY: 50,
          })
          setSaveDefaults(false)
          setLibraryAssetId(asset.id)
          setImageDialogOpen(true)
        }}
      />

      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard shortcuts"
        description="Everything the editor listens for."
        size="md"
        footer={
          <button
            type="button"
            onClick={() => setShortcutsOpen(false)}
            className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground"
          >
            Done
          </button>
        }
      >
        <div className="space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.id} aria-labelledby={`shortcut-${group.id}`}>
              <h3 id={`shortcut-${group.id}`} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </h3>
              <dl className="mt-1.5 grid gap-1 text-sm sm:grid-cols-2">
                {SHORTCUTS.filter((shortcut) => shortcut.group === group.id).map((shortcut) => (
                  <div key={`${group.id}-${shortcut.keys}`} className="flex items-baseline justify-between gap-2 border-b border-border/50 pb-1">
                    <dt>
                      <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px]">{shortcut.keys}</kbd>
                    </dt>
                    <dd className="text-right text-xs text-muted-foreground">{shortcut.action}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </Modal>

      <RubyDialog
        open={rubyDialogOpen}
        initialBase={(() => {
          if (!editor) return ""
          const { from, to } = editor.state.selection
          return from === to ? "" : editor.state.doc.textBetween(from, to, " ")
        })()}
        onClose={() => setRubyDialogOpen(false)}
        onInsert={(base, reading) => {
          if (!editor) return
          const chain = editor.chain().focus()
          const { empty } = editor.state.selection
          if (!empty) {
            // A selection is annotated in place: no text is inserted, so the
            // writer's sentence is untouched.
            chain.setMark("ruby", { reading }).run()
          } else {
            chain.insertContent({ type: "text", text: base, marks: [{ type: "ruby", attrs: { reading } }] }).run()
          }
          setRubyDialogOpen(false)
        }}
      />
      <EmbedDialog
        open={embedDialogOpen}
        onClose={() => setEmbedDialogOpen(false)}
        onInsert={(provider, id) => {
          editor?.chain().focus().insertContent({ type: "embed", attrs: { provider, id } }).run()
          setEmbedDialogOpen(false)
        }}
      />

      <Modal
        open={imageDialogOpen}
        onClose={() => {
          setImageDialogOpen(false)
          setInlineImage(null)
        }}
        title="Add an image"
        description="It is uploaded to OtakuNaija and resized on your device first."
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setImageDialogOpen(false)
                setInlineImage(null)
              }}
              className="studio-tap rounded-md border border-border px-3 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!inlineImage || inlineImage.alt.trim().length < 10 || !inlineImage.credit.trim()}
              onClick={() => {
                if (!inlineImage) return
                editor
                  ?.chain()
                  .focus()
                  .setImage({
                    src: inlineImage.src,
                    alt: inlineImage.alt,
                    credit: inlineImage.credit,
                    caption: inlineImage.caption ?? "",
                    width: inlineImage.width ?? null,
                    height: inlineImage.height ?? null,
                    assetId: inlineImage.assetId ?? null,
                    focalX: inlineImage.focalX ?? 50,
                    focalY: inlineImage.focalY ?? 50,
                  } as never)
                  .run()
                if (saveDefaults && libraryAssetId) {
                  void setMediaAssetDefaultsAction({
                    id: libraryAssetId,
                    alt: inlineImage.alt,
                    credit: inlineImage.credit,
                  })
                }
                setImageDialogOpen(false)
                setInlineImage(null)
                setSaveDefaults(false)
                setLibraryAssetId(null)
              }}
              className="studio-tap rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              Insert image
            </button>
          </>
        }
      >
        <ImageUploader
          role={role}
          kind="inline"
          value={inlineImage}
          onChange={setInlineImage}
          compact
        />
        {libraryAssetId ? (
          <label className="mt-2 flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={saveDefaults}
              onChange={(event) => setSaveDefaults(event.target.checked)}
              className="mt-0.5 h-3.5 w-3.5"
            />
            <span>
              Save this alt text and credit as the default for this image. It is only a starting point for future
              uses; articles already published keep the words they were published with.
            </span>
          </label>
        ) : null}
        {inlineImage && (inlineImage.alt.trim().length < 10 || !inlineImage.credit.trim()) ? (
          <p className="mt-2 text-xs text-destructive">
            Alt text (10 characters or more) and a credit are required before an image can be inserted.
          </p>
        ) : null}
      </Modal>
    </div>
  )
}

function locateNode(editor: Editor | null, locate: number | undefined) {
  if (!editor || locate === undefined) return
  let index = 0
  editor.state.doc.forEach((child, offset) => {
    if (index === locate) {
      editor.commands.setTextSelection(offset + 1)
      const dom = editor.view.nodeDOM(offset)
      if (dom instanceof HTMLElement) {
        dom.scrollIntoView({ block: "center", behavior: "smooth" })
        // A visible flash, so "locate" is not a silent scroll.
        dom.classList.add("studio-locate-flash")
        window.setTimeout(() => dom.classList.remove("studio-locate-flash"), 1600)
      }
    }
    index += 1
  })
}

/**
 * The sources list.
 *
 * The schema has carried `sources` since Stage 1 and the "news-source" check
 * blocks a News article without an https source, but the studio had no field to
 * type one into: a contributor writing News was blocked with no way forward.
 * This is that field, for both roles.
 */
function SourcesEditor({
  sources,
  onChange,
  readOnly,
}: {
  sources: { url: string; label: string }[]
  onChange: (next: { url: string; label: string }[]) => void
  readOnly?: boolean
}) {
  const update = (index: number, patch: Partial<{ url: string; label: string }>) => {
    onChange(sources.map((source, i) => (i === index ? { ...source, ...patch } : source)))
  }
  return (
    <fieldset className="rounded-md border border-border bg-card/40 px-2 py-2">
      <legend className="px-1 text-xs font-medium">Sources</legend>
      <p className="text-[11px] text-muted-foreground">
        Where the facts came from. A News article needs at least one https link here.
      </p>
      <ul className="mt-2 space-y-2">
        {sources.map((source, index) => {
          const bad = source.url.trim().length > 0 && !/^https:\/\//i.test(source.url.trim())
          return (
            <li key={index} className="grid gap-1 sm:grid-cols-[1fr_1.4fr_auto]">
              <label className="block">
                <span className="sr-only">Source {index + 1} label</span>
                <input
                  value={source.label}
                  onChange={(event) => update(index, { label: event.target.value })}
                  readOnly={readOnly}
                  placeholder="Label, e.g. Anime News Network"
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                />
              </label>
              <label className="block">
                <span className="sr-only">Source {index + 1} URL</span>
                <input
                  value={source.url}
                  onChange={(event) => update(index, { url: event.target.value })}
                  readOnly={readOnly}
                  inputMode="url"
                  placeholder="https://…"
                  aria-invalid={bad}
                  className={`w-full rounded-md border bg-background px-2 py-1.5 text-xs ${
                    bad ? "border-destructive" : "border-border"
                  }`}
                />
              </label>
              {readOnly ? null : (
                <button
                  type="button"
                  onClick={() => onChange(sources.filter((_, i) => i !== index))}
                  className="studio-tap rounded-md border border-border px-2 py-1.5 text-xs"
                  aria-label={`Remove source ${index + 1}`}
                >
                  Remove
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {badSourceCount(sources) > 0 ? (
        <p className="mt-1 text-[11px] text-destructive">Sources must start with https://</p>
      ) : null}
      {readOnly || sources.length >= 12 ? null : (
        <button
          type="button"
          onClick={() => onChange([...sources, { url: "", label: "" }])}
          className="studio-tap mt-2 rounded-md border border-border px-2 py-1 text-xs"
        >
          Add a source
        </button>
      )}
    </fieldset>
  )
}

function badSourceCount(sources: { url: string }[]): number {
  return sources.filter((source) => source.url.trim().length > 0 && !/^https:\/\//i.test(source.url.trim())).length
}

function MetaFields({
  meta,
  setMeta,
  categories,
  readOnly,
  role,
  extras,
  tagSuggestions,
  wordCount,
}: {
  meta: StudioEditorProps["initialMeta"]
  setMeta: (next: StudioEditorProps["initialMeta"]) => void
  categories: string[]
  readOnly?: boolean
  role: "contributor" | "admin"
  extras?: ReactNode
  tagSuggestions: string[]
  wordCount: number
}) {
  // Read time: automatic unless the writer turns the override on. The automatic
  // number is live (words / 200) so they can see it change as they type.
  const autoMinutes = automaticReadTime(wordCount)
  const [overrideOn, setOverrideOn] = useState(meta.readTime != null)
  useEffect(() => {
    if (meta.readTime != null && !overrideOn) setOverrideOn(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.readTime])
  return (
    <div className="mb-3 space-y-2">
      <label className="block">
        <span className="sr-only">Title</span>
        <input
          value={meta.title}
          onChange={(event) => setMeta({ ...meta, title: event.target.value })}
          readOnly={readOnly}
          placeholder="Title"
          className="w-full border-0 bg-transparent px-0 text-2xl font-bold outline-none placeholder:text-muted-foreground"
        />
      </label>
      <label className="block">
        <span className="sr-only">Excerpt</span>
        <textarea
          value={meta.excerpt}
          onChange={(event) => setMeta({ ...meta, excerpt: event.target.value })}
          readOnly={readOnly}
          rows={2}
          placeholder="Excerpt (120-200 characters)"
          className="w-full resize-none rounded-md border border-border bg-card/40 px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <select
          value={meta.category}
          onChange={(event) => setMeta({ ...meta, category: event.target.value })}
          disabled={readOnly}
          aria-label="Category"
          className="rounded-md border border-border bg-card/40 px-2 py-1.5 text-sm"
        >
          <option value="">Category…</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
        {role === "contributor" ? (
          <>
            <TagInput
              value={meta.tags}
              onChange={(tags) => setMeta({ ...meta, tags })}
              suggestions={tagSuggestions}
              disabled={readOnly}
              hint="Up to 5. Readers browse by tag."
            />
            <div className="rounded-md border border-border bg-card/40 px-2 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">Read time</span>
                <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={overrideOn}
                    disabled={readOnly}
                    onChange={(event) => {
                      setOverrideOn(event.target.checked)
                      setMeta({ ...meta, readTime: event.target.checked ? autoMinutes : null })
                    }}
                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                  />
                  Set manually
                </label>
              </div>
              {overrideOn ? (
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="number"
                    min={MIN_OVERRIDE}
                    max={MAX_OVERRIDE}
                    value={meta.readTime ?? autoMinutes}
                    disabled={readOnly}
                    aria-label="Read time in minutes"
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      setMeta({ ...meta, readTime: Number.isFinite(value) ? value : null })
                    }}
                    className="w-16 rounded-md border border-border bg-background px-2 py-1 text-sm"
                  />
                  <span className="text-[11px] text-muted-foreground">
                    minutes (1-{MAX_OVERRIDE}). Automatic would be {autoMinutes}.
                  </span>
                </div>
              ) : (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {autoMinutes} min, calculated from {wordCount.toLocaleString()} words at 200 wpm.
                </p>
              )}
            </div>
          </>
        ) : null}
      </div>
      <ImageUploader
        role={role}
        kind="cover"
        label="Cover image"
        disabled={readOnly}
        value={
          meta.coverImage
            ? { src: meta.coverImage, alt: meta.coverAlt, credit: meta.coverCredit }
            : null
        }
        onChange={(next) =>
          setMeta({
            ...meta,
            coverImage: next?.src ?? "",
            coverAlt: next?.alt ?? "",
            coverCredit: next?.credit ?? "",
          })
        }
      />
      <SourcesEditor
        sources={meta.sources}
        onChange={(sources) => setMeta({ ...meta, sources })}
        readOnly={readOnly}
      />
      {extras}
    </div>
  )
}

function Toolbar({
  editor,
  onInsertImage,
  onInsertBlock,
  onOpenLibrary,
}: {
  editor: Editor | null
  onInsertImage: () => void
  onInsertBlock: () => void
  onOpenLibrary: () => void
}) {
  if (!editor) return null

  const button = (
    label: string,
    Icon: typeof Bold,
    action: () => void,
    active?: boolean,
  ) => (
    <button
      key={label}
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={action}
      className={`studio-tap inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border ${
        active ? "bg-muted text-foreground" : "text-muted-foreground"
      }`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  )

  return (
    <div className="sticky top-[86px] z-30 -mx-3 mb-3 flex gap-1 overflow-x-auto border-b border-border bg-background/95 px-3 py-1.5 backdrop-blur">
      {button("Bold", Bold, () => editor.chain().focus().toggleBold().run(), editor.isActive("bold"))}
      {button("Italic", Italic, () => editor.chain().focus().toggleItalic().run(), editor.isActive("italic"))}
      {button("Strikethrough", Strikethrough, () => editor.chain().focus().toggleStrike().run(), editor.isActive("strike"))}
      {button("Heading", ChevronDown, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive("heading", { level: 2 }))}
      {button("Bulleted list", List, () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"))}
      {button("Numbered list", ListOrdered, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive("orderedList"))}
      {button("Quote", Quote, () => editor.chain().focus().toggleBlockquote().run(), editor.isActive("blockquote"))}
      {button("Link", Link2, () => {
        const href = window.prompt("Link URL (https:// or mailto:)")
        if (!href) return
        if (!/^(https:\/\/|mailto:|\/|#)/i.test(href)) {
          window.alert("Only https://, mailto:, / and # links are allowed.")
          return
        }
        editor.chain().focus().extendMarkRange("link").setLink({ href }).run()
      }, editor.isActive("link"))}
      {button("Divider", Minus, () => editor.chain().focus().setHorizontalRule().run())}
      {button("Image", ImageIcon, onInsertImage)}
      {button("Insert from library", FolderOpen, onOpenLibrary)}
      {button("Table", TableIcon, () => editor.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run())}
      {button("Insert block", Slash, onInsertBlock)}
      {button("Callout", Info, () => editor.chain().focus().insertContent({ type: "callout", attrs: { kind: "info" }, content: [{ type: "paragraph" }] }).run())}
      {button("Warning callout", AlertTriangle, () => editor.chain().focus().insertContent({ type: "callout", attrs: { kind: "warning" }, content: [{ type: "paragraph" }] }).run())}
      {button("Tip callout", Lightbulb, () => editor.chain().focus().insertContent({ type: "callout", attrs: { kind: "tip" }, content: [{ type: "paragraph" }] }).run())}
      {button("Spoiler", Sparkles, () => editor.chain().focus().insertContent({ type: "spoilerBlock", attrs: { label: "Spoiler" }, content: [{ type: "paragraph" }] }).run())}
      {button("Undo", Undo2, () => editor.chain().focus().undo().run())}
      {button("Redo", Redo2, () => editor.chain().focus().redo().run())}
      <span className="ml-auto hidden shrink-0 self-center pl-2 text-[11px] text-muted-foreground sm:block">
        {CALLOUT_KINDS.length} callouts · / for blocks
      </span>
    </div>
  )
}

function ChecksPanel({
  report,
  role,
  onLocate,
  links,
  mentionCount,
  onLinkMentions,
  overrideReason,
  onOverrideReason,
}: {
  report: CheckReport | null
  role: "contributor" | "admin"
  onLocate: (locate?: number) => void
  links: string[]
  mentionCount: number
  onLinkMentions: () => void
  overrideReason?: string
  onOverrideReason?: (value: string) => void
}) {
  const [linkResults, setLinkResults] = useState<LinkResult[] | null>(null)
  const [linkState, setLinkState] = useState<"idle" | "running" | "error">("idle")

  const checkLinks = async () => {
    setLinkState("running")
    try {
      const response = await fetch("/api/studio/link-check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ urls: links }),
      })
      if (!response.ok) throw new Error("failed")
      const body = (await response.json()) as { results?: LinkResult[] }
      setLinkResults(body.results ?? [])
      setLinkState("idle")
    } catch {
      setLinkState("error")
    }
  }

  if (!report) return <p className="text-sm text-muted-foreground">Running the checks…</p>

  const groups: { severity: "block" | "warn" | "info"; title: string }[] = [
    {
      severity: "block",
      title: role === "admin" ? "Blocking — fix, or override below with a reason" : "Must fix before submitting",
    },
    { severity: "warn", title: "Worth a look" },
    { severity: "info", title: "Nudges" },
  ]

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {report.canSubmit
          ? role === "admin"
            ? "Nothing is blocking. You can publish."
            : "Nothing is blocking. You can submit for review."
          : `${report.blocking.length} thing(s) must be fixed before you can ${role === "admin" ? "publish" : "submit"}.`}
      </p>
      {mentionCount > 0 ? (
        <div className="rounded-md border border-border bg-muted/40 p-2.5">
          <p className="text-sm">
            {mentionCount === 1 ? "One name in the text" : `${mentionCount} names in the text`} could link to a topic page.
          </p>
          <button
            type="button"
            onClick={onLinkMentions}
            className="mt-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Link first occurrence of each
          </button>
        </div>
      ) : null}
      {groups.map((group) => {
        const findings = report.findings.filter((finding) => finding.severity === group.severity)
        if (findings.length === 0) return null
        return (
          <section key={group.severity}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group.title}</h3>
            <ul className="space-y-1.5">
              {findings.map((finding, index) => (
                <li key={`${finding.id}-${index}`}>
                  <button
                    type="button"
                    onClick={() => onLocate(finding.locate)}
                    className={`w-full rounded-md border px-2.5 py-2 text-left text-sm ${
                      finding.severity === "block"
                        ? "border-red-500/40 bg-red-500/10"
                        : finding.severity === "warn"
                          ? "border-orange-500/40 bg-orange-500/10"
                          : "border-border bg-muted/30"
                    }`}
                  >
                    {finding.message}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}

      {role === "admin" && report.blocking.length > 0 && onOverrideReason ? (
        <section className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Publish anyway
          </h3>
          <p className="text-xs text-amber-800 dark:text-amber-200">
            An editor may publish past {report.blocking.length} blocking finding
            {report.blocking.length === 1 ? "" : "s"}, but the reason is saved with the article and shown to the
            rest of the team. Contributors cannot do this.
          </p>
          <label className="mt-2 block">
            <span className="text-xs font-medium">Why it is safe to publish</span>
            <textarea
              value={overrideReason ?? ""}
              onChange={(event) => onOverrideReason(event.target.value)}
              rows={2}
              placeholder="At least 10 characters, e.g. the 290-word limit does not apply to a photo essay."
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            />
          </label>
        </section>
      ) : null}

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Links</h3>
        {links.length === 0 ? (
          <p className="text-sm text-muted-foreground">No outside links to check yet.</p>
        ) : (
          <>
            <button
              type="button"
              onClick={checkLinks}
              disabled={linkState === "running"}
              className="studio-tap rounded-md border border-border px-2.5 py-1.5 text-sm disabled:opacity-60"
            >
              {linkState === "running" ? "Checking…" : `Check ${links.length} link${links.length === 1 ? "" : "s"}`}
            </button>
            {linkState === "error" ? (
              <p className="mt-2 text-sm text-muted-foreground">The check could not run. Try again in a moment.</p>
            ) : null}
            {linkResults ? (
              <ul className="mt-2 space-y-1.5">
                {linkResults.map((result) => (
                  <li key={result.href} className="text-sm">
                    <span className={result.ok ? "text-muted-foreground" : "font-medium text-red-600"}>
                      {result.ok ? `OK (${result.status})` : (result.reason ?? `Broken (${result.status})`)}
                    </span>{" "}
                    <span className="break-all opacity-80">{result.href}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </section>
    </div>
  )
}

/**
 * Version history.
 *
 * Loaded on demand: a writer on a slow connection should not pay for the list
 * until they open it. Each row shows what that version would change against the
 * text on screen, so "restore" is an informed click, not a guess.
 */
function HistoryPanel({
  revisions,
  onOpen,
  onRestore,
}: {
  revisions: StudioRevisionSummary[] | null
  onOpen: () => Promise<void>
  onRestore?: (revisionId: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (revisions !== null) return
    let cancelled = false
    setBusy(true)
    onOpen()
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [revisions, onOpen])

  if (failed) {
    return <p className="text-sm text-muted-foreground">The version history could not be loaded. Try again in a moment.</p>
  }
  if (busy || revisions === null) {
    return <p className="text-sm text-muted-foreground">Loading the history…</p>
  }
  if (revisions.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No saved versions yet. Every autosave and every submit adds one, so this fills up as you write.
      </p>
    )
  }

  return (
    <ul className="space-y-2">
      {revisions.map((revision) => (
        <li key={revision.id} className="rounded-lg border border-border bg-card/40 px-3 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-sm font-medium">{labelFor(revision.reason)}</span>
            <span className="text-xs text-muted-foreground">
              v{revision.version} · {new Date(revision.createdAt).toLocaleString()}
              {revision.wordCount !== null ? ` · ${revision.wordCount} words` : ""}
            </span>
            <span className="ml-auto text-xs">
              {revision.unchanged ? (
                <span className="text-muted-foreground">same as now</span>
              ) : (
                <>
                  <span className="text-emerald-600 dark:text-emerald-400">+{revision.added}</span>{" "}
                  <span className="text-red-600 dark:text-red-400">−{revision.removed}</span>
                </>
              )}
            </span>
          </div>
          {onRestore && !revision.unchanged ? (
            <button
              type="button"
              onClick={() => void onRestore(revision.id)}
              className="studio-tap mt-2 rounded border border-border px-2 py-1 text-xs"
            >
              Restore this version
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

function labelFor(reason: string): string {
  const labels: Record<string, string> = {
    autosave_checkpoint: "Autosave",
    manual_save: "Saved",
    submit: "Submitted",
    changes_requested: "Changes requested",
    approve: "Approved",
    admin_edit: "Editor edit",
    restore: "Restored",
  }
  return labels[reason] ?? reason
}

/**
 * Embed: a provider and an id, never a URL.
 *
 * The renderer builds the iframe itself from the allow list, so a pasted URL
 * cannot become arbitrary third-party script on the article page.
 */
function EmbedDialog({
  open,
  onClose,
  onInsert,
}: {
  open: boolean
  onClose: () => void
  onInsert: (provider: "youtube" | "x", id: string) => void
}) {
  const [provider, setProvider] = useState<"youtube" | "x">("youtube")
  const [id, setId] = useState("")

  // A pasted URL is reduced to its id: writers copy links, not ids.
  const cleanId = (() => {
    const raw = id.trim()
    if (!raw) return ""
    if (provider === "youtube") {
      const match = raw.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{6,})/)
      return match ? match[1] : raw.replace(/[^\w-]/g, "")
    }
    const match = raw.match(/status\/(\d+)/)
    return match ? match[1] : raw.replace(/[^\d]/g, "")
  })()

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Embed a video or post"
      description="Only YouTube and X are allowed. The player loads when the reader taps it."
      size="sm"
      footer={
        <>
          <button type="button" onClick={onClose} className="studio-tap rounded-md border border-border px-3 py-1.5 text-sm">
            Cancel
          </button>
          <button
            type="button"
            disabled={!cleanId}
            onClick={() => {
              onInsert(provider, cleanId)
              setId("")
            }}
            className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            Insert
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block">
          <span className="text-xs font-medium">Provider</span>
          <select
            value={provider}
            onChange={(event) => setProvider(event.target.value as "youtube" | "x")}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          >
            <option value="youtube">YouTube</option>
            <option value="x">X (Twitter)</option>
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium">{provider === "youtube" ? "Video link or id" : "Post link or id"}</span>
          <input
            value={id}
            onChange={(event) => setId(event.target.value)}
            placeholder={provider === "youtube" ? "https://youtu.be/…" : "https://x.com/…/status/…"}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
          <span className="mt-1 block text-[11px] text-muted-foreground">
            {cleanId ? `Will embed: ${cleanId}` : "Paste the link and the id is picked out for you."}
          </span>
        </label>
      </div>
    </Modal>
  )
}


/**
 * Looks just behind the caret for `@word` or `[[word`.
 *
 * Returns null unless the caret is inside one, so the picker closes as soon as
 * the writer types a space. The range covers only the trigger and the query, so
 * replacing it leaves the rest of the sentence intact.
 */
function detectMentionTrigger(editor: Editor): MentionRange | null {
  const { state } = editor
  if (!state.selection.empty) return null
  const caret = state.selection.from
  const start = Math.max(0, caret - 40)
  let before = ""
  try {
    before = state.doc.textBetween(start, caret, "\n", " ")
  } catch {
    return null
  }
  const match = /(?:^|[\s(\u00a0])(?:@([\p{L}\p{N}_'.-]{0,30})|\[\[([^[\]\n]{0,40}))$/u.exec(before)
  if (!match) return null
  const isAt = match[1] !== undefined
  const query = (isAt ? match[1] : match[2]) ?? ""
  const triggerLength = isAt ? 1 : 2
  const from = caret - query.length - triggerLength
  try {
    const coords = editor.view.coordsAtPos(caret)
    return { from, to: caret, query, top: coords.bottom, left: coords.left }
  } catch {
    return null
  }
}

/**
 * The ruby (furigana) dialog.
 *
 * Ruby is a mark, so it needs the base text and the reading together: with a
 * selection the base is already there and only the reading is asked for; with no
 * selection both fields are filled in and the pair is inserted as one text node
 * carrying the mark.
 */
function RubyDialog({
  open,
  initialBase,
  onClose,
  onInsert,
}: {
  open: boolean
  initialBase: string
  onClose: () => void
  onInsert: (base: string, reading: string) => void
}) {
  const [base, setBase] = useState(initialBase)
  const [reading, setReading] = useState("")

  useEffect(() => {
    if (open) {
      setBase(initialBase)
      setReading("")
    }
  }, [open, initialBase])

  const ready = reading.trim().length > 0 && base.trim().length > 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reading above the text"
      description="For a Japanese word: the characters stay in the sentence and the reading sits above them."
      size="sm"
      footer={
        <>
          <button type="button" onClick={onClose} className="studio-tap rounded-md border border-border px-3 py-1.5 text-sm">
            Cancel
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => onInsert(base, reading.trim())}
            className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            Apply
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block">
          <span className="text-xs font-medium">Text</span>
          <input
            value={base}
            onChange={(event) => setBase(event.target.value)}
            placeholder="東京"
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
          <span className="mt-1 block text-[11px] text-muted-foreground">
            With text selected this is already filled in and is not inserted again.
          </span>
        </label>
        <label className="block">
          <span className="text-xs font-medium">Reading</span>
          <input
            value={reading}
            onChange={(event) => setReading(event.target.value.slice(0, 60))}
            placeholder="とうきょう"
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </label>
      </div>
    </Modal>
  )
}
