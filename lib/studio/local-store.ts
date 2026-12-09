/**
 * Where the editor keeps work that has not reached the server yet.
 *
 * IndexedDB first, because a localStorage snapshot is capped at ~5 MB and a
 * long article with base64 images blows past that, and because IDB writes do
 * not block the main thread while someone is typing. localStorage is kept as a
 * fallback for private windows and any browser that refuses IDB, and as the
 * synchronous path for `pagehide`, where an async transaction may not finish.
 *
 * Everything is wrapped: a storage failure must never lose the editor, and must
 * never be reported as a successful save.
 */

export type LocalSnapshot = {
  /** Bumped when the shape below changes; an older snapshot is discarded. */
  schemaVersion: number
  doc: unknown
  meta: unknown
  at: number
  /** The server version this snapshot was based on, when known. */
  baseVersion?: number | null
}

export const SNAPSHOT_SCHEMA_VERSION = 1

const DB_NAME = "otakunaija-studio"
const DB_VERSION = 1
const STORE = "snapshots"
const FALLBACK_PREFIX = "studio:recovery:v2:"

/** One snapshot per draft, per role, per person. */
export function snapshotKey(role: "contributor" | "admin", id: number, owner?: string | number | null): string {
  return `${role}:${owner ?? "self"}:${id}`
}

export function fallbackKey(key: string): string {
  return `${FALLBACK_PREFIX}${key}`
}

/**
 * Whether to offer a snapshot back.
 *
 * A snapshot is only interesting if it holds something the server does not: the
 * editor clears it on every successful save, so its presence means the tab died
 * mid-edit, the network dropped, or the save was rejected. The time check keeps
 * a stale leftover (a save that succeeded but whose clear failed) from nagging.
 */
export function shouldOfferRecovery(
  snapshot: LocalSnapshot | null,
  serverSavedAt: number | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!snapshot) return false
  if (snapshot.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) return false
  if (!snapshot.doc) return false
  // Clock skew and "just saved" leftovers: only offer something at least a
  // second newer than the server copy.
  if (serverSavedAt && snapshot.at <= serverSavedAt + 1000) return false
  // A snapshot from the future is a broken clock, not unsaved work.
  if (snapshot.at > now + 60_000) return false
  return true
}

function hasIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined"
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("indexedDB unavailable"))
    request.onblocked = () => reject(new Error("indexedDB blocked"))
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = run(transaction.objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error("indexedDB request failed"))
    })
  } finally {
    db.close()
  }
}

/** Writes the snapshot. Resolves to the backend actually used. */
export async function writeSnapshot(
  key: string,
  snapshot: Omit<LocalSnapshot, "schemaVersion">,
): Promise<"indexeddb" | "localstorage" | "none"> {
  const record: LocalSnapshot = { ...snapshot, schemaVersion: SNAPSHOT_SCHEMA_VERSION }
  if (hasIndexedDb()) {
    try {
      await withStore("readwrite", (store) => store.put(record, key))
      return "indexeddb"
    } catch {
      /* fall through to localStorage */
    }
  }
  return writeSnapshotSync(key, record) ? "localstorage" : "none"
}

/**
 * Synchronous write, for `pagehide`. Only localStorage can be trusted to finish
 * while the tab is going away.
 */
export function writeSnapshotSync(key: string, snapshot: Omit<LocalSnapshot, "schemaVersion">): boolean {
  try {
    const record: LocalSnapshot = { ...snapshot, schemaVersion: SNAPSHOT_SCHEMA_VERSION }
    window.localStorage.setItem(fallbackKey(key), JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

export async function readSnapshot(key: string): Promise<LocalSnapshot | null> {
  if (hasIndexedDb()) {
    try {
      const record = await withStore<LocalSnapshot | undefined>("readonly", (store) => store.get(key))
      if (record) {
        if (record.schemaVersion === SNAPSHOT_SCHEMA_VERSION) return record
        // An old shape is discarded rather than guessed at.
        await clearSnapshot(key)
        return null
      }
    } catch {
      /* fall through */
    }
  }
  try {
    const raw = window.localStorage.getItem(fallbackKey(key))
    if (!raw) return null
    const parsed = JSON.parse(raw) as LocalSnapshot
    if (parsed?.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
      window.localStorage.removeItem(fallbackKey(key))
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export async function clearSnapshot(key: string): Promise<void> {
  if (hasIndexedDb()) {
    try {
      await withStore("readwrite", (store) => store.delete(key))
    } catch {
      /* nothing to clear */
    }
  }
  try {
    window.localStorage.removeItem(fallbackKey(key))
  } catch {
    /* nothing to clear */
  }
}
