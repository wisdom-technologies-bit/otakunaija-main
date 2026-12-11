/**
 * The real keyboard shortcuts, in one place.
 *
 * Prompt 54 Part 1.6: pressing `?` in the editor opens an accessible dialog
 * listing the shortcuts. The list lives here, not in the dialog, so the help
 * page and the dialog cannot drift, and a test can assert that every entry is
 * a shortcut the editor actually implements.
 *
 * "Implemented" means: a ProseMirror input rule from StarterKit's markdown-ish
 * triggers, a mark binding, or a handler this file names. Nothing here is
 * aspirational.
 */

export type Shortcut = {
  /** What you press, written the way a keyboard prints it. */
  keys: string
  /** What it does, in the writer's words. */
  action: string
  /** Which group the dialog lists it under. */
  group: "formatting" | "blocks" | "editor"
}

export const SHORTCUTS: Shortcut[] = [
  { keys: "**text**", action: "Bold", group: "formatting" },
  { keys: "*text*", action: "Italic", group: "formatting" },
  { keys: "~~text~~", action: "Strikethrough", group: "formatting" },
  { keys: "`text`", action: "Inline code", group: "formatting" },
  { keys: "[text](url)", action: "Link", group: "formatting" },
  { keys: "Ctrl/⌘ B", action: "Bold", group: "formatting" },
  { keys: "Ctrl/⌘ I", action: "Italic", group: "formatting" },
  { keys: "Ctrl/⌘ K", action: "Add or edit a link", group: "formatting" },
  { keys: "Ctrl/⌘ Z", action: "Undo", group: "formatting" },
  { keys: "Ctrl/⌘ ⇧ Z", action: "Redo", group: "formatting" },
  { keys: "# then space", action: "Heading 2", group: "blocks" },
  { keys: "## then space", action: "Heading 3", group: "blocks" },
  { keys: "- then space", action: "Bulleted list", group: "blocks" },
  { keys: "1. then space", action: "Numbered list", group: "blocks" },
  { keys: "> then space", action: "Quote", group: "blocks" },
  { keys: "``` then space", action: "Code block", group: "blocks" },
  { keys: "---", action: "Divider", group: "blocks" },
  { keys: "/", action: "Insert menu (blocks, images, infobox, timeline, comparison)", group: "editor" },
  { keys: "@ or [[", action: "Mention a topic", group: "editor" },
  { keys: "?", action: "This shortcut sheet", group: "editor" },
  { keys: "Esc", action: "Close a dialog or the insert menu", group: "editor" },
  { keys: "Ctrl/⌘ S", action: "Save the draft now", group: "editor" },
]

export const SHORTCUT_GROUPS: { id: Shortcut["group"]; label: string }[] = [
  { id: "formatting", label: "Formatting" },
  { id: "blocks", label: "Blocks" },
  { id: "editor", label: "The editor" },
]
