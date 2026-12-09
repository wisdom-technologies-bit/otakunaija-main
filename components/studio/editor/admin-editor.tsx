"use client"

import { useRouter } from "next/navigation"
import { StudioEditor, type StudioEditorMeta } from "./studio-editor"
import { AdminMetaPanel } from "./admin-meta-panel"
import {
  createAdminStudioPostAction,
  listStudioRevisionsAction,
  publishAdminStudioDocAction,
  restoreAdminStudioRevisionAction,
  saveAdminStudioDocAction,
} from "@/app/actions/studio-editor"
import type { StudioDoc } from "@/lib/studio/schema"

type Meta = StudioEditorMeta

/** Binds the admin server actions to the same editor contributors use. */
export function AdminEditor(props: {
  id: number
  doc: StudioDoc | null
  meta: Meta
  categories: string[]
  tagSuggestions?: string[]
  slugNotice?: string | null
  /** Fingerprint of the stored document, so the first save is guarded too. */
  initialHash?: string | null
}) {
  return (
    <StudioEditor
      id={props.id}
      role="admin"
      initialDoc={props.doc}
      initialMeta={props.meta}
      categories={props.categories}
      tagSuggestions={props.tagSuggestions ?? []}
      topOffsetClass="top-14"
      initialHash={props.initialHash ?? null}
      documentExtras={(meta, setMeta) => (
        <AdminMetaPanel
          postId={props.id || null}
          meta={meta}
          onChange={setMeta}
          tagSuggestions={props.tagSuggestions ?? []}
          slugNotice={props.slugNotice}
        />
      )}
      onSave={(payload, base) => saveAdminStudioDocAction(props.id, payload, base.hash)}
      onSubmit={(payload) => publishAdminStudioDocAction(props.id, payload)}
      onListRevisions={(docJson) => listStudioRevisionsAction(props.id, docJson)}
      onRestoreRevision={(revisionId) => restoreAdminStudioRevisionAction(props.id, revisionId)}
      classicHref={`/admin/posts/${props.id}/edit?classic=1`}
      submitLabel="Publish"
    />
  )
}

/**
 * A brand new post.
 *
 * There is no row until the first save, so this wrapper owns that transition:
 * create, then move to the real edit URL. Keeping the writer on the same
 * document means the second save is an ordinary update.
 */
export function AdminNewPost(props: {
  meta: Meta
  doc: StudioDoc | null
  categories: string[]
  tagSuggestions?: string[]
  newsId?: number
}) {
  const router = useRouter()

  return (
    <StudioEditor
      id={0}
      role="admin"
      initialDoc={props.doc}
      initialMeta={props.meta}
      categories={props.categories}
      tagSuggestions={props.tagSuggestions ?? []}
      topOffsetClass="top-14"
      documentExtras={(meta, setMeta) => (
        <AdminMetaPanel
          postId={null}
          meta={meta}
          onChange={setMeta}
          tagSuggestions={props.tagSuggestions ?? []}
          slugNotice="Generated from the title when you first save."
        />
      )}
      onSave={async (payload) => {
        const result = await createAdminStudioPostAction(payload, { newsId: props.newsId })
        if (result.ok && result.postId) {
          router.replace(`/admin/posts/${result.postId}/edit`)
        }
        return result
      }}
      onSubmit={async (payload) => {
        const result = await createAdminStudioPostAction(payload, { newsId: props.newsId })
        if (result.ok && result.postId) {
          router.replace(`/admin/posts/${result.postId}/edit`)
        }
        return result
      }}
      classicHref="/admin/posts/new?classic=1"
      submitLabel="Create post"
    />
  )
}
