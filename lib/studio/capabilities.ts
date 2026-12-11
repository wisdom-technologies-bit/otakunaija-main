/**
 * What each role may do in the studio.
 *
 * The owner's rule for Prompt 53: an admin writing an article must get
 * EVERYTHING a contributor gets, from the same components, plus the admin-only
 * powers. The way that survives the next change is one table of flags, read by
 * the editor and re-checked on the server, instead of scattered
 * `role === "admin"` tests that drift apart.
 *
 * These flags are a UI contract only. Every write is authorised again in
 * app/actions/studio-editor.ts, which never trusts this module's output.
 */

export type StudioRole = "contributor" | "admin"

export type StudioCapabilities = {
  /** Insert mentions, and search AniList from the picker. */
  mentions: boolean
  /** Suggest a brand-new entity (contributors: limited, queued for approval). */
  suggestEntities: boolean
  /** Create people/character/studio entities directly. */
  createEntitiesDirectly: boolean
  /** Edit an entity's summary and facts. */
  editEntityFacts: boolean
  /** Blocking checks are warnings that can be overridden with a reason. */
  overrideChecks: boolean
  /** Publish, unpublish and delete. */
  publish: boolean
  /** Set featured, trending, slug, author byline and read time. */
  publishingMeta: boolean
  /** Open a contributor submission in reviewer mode and approve it. */
  reviewSubmissions: boolean
  /** Edit someone else's article. */
  editOthersWork: boolean
  /** See every contributor's uploads in the media library. */
  allMedia: boolean
}

const CONTRIBUTOR: StudioCapabilities = {
  mentions: true,
  suggestEntities: true,
  createEntitiesDirectly: false,
  editEntityFacts: false,
  overrideChecks: false,
  publish: false,
  publishingMeta: false,
  reviewSubmissions: false,
  editOthersWork: false,
  allMedia: false,
}

const ADMIN: StudioCapabilities = {
  ...CONTRIBUTOR,
  createEntitiesDirectly: true,
  editEntityFacts: true,
  overrideChecks: true,
  publish: true,
  publishingMeta: true,
  reviewSubmissions: true,
  editOthersWork: true,
  allMedia: true,
}

export function capabilitiesFor(role: StudioRole): StudioCapabilities {
  return role === "admin" ? ADMIN : CONTRIBUTOR
}

/** The one place that answers "does this role get this power". */
export function can(role: StudioRole, capability: keyof StudioCapabilities): boolean {
  return capabilitiesFor(role)[capability]
}
