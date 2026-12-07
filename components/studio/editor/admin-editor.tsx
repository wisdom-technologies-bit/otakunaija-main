"use client"

import { StudioEditor } from "./studio-editor"
import {
  listStudioRevisionsAction,
  publishAdminStudioDocAction,
  restoreAdminStudioRevisionAction,
  saveAdminStudioDocAction,
} from "@/app/actions/studio-editor"
import type { StudioDoc } from "@/lib/studio/schema"

/** Binds the admin server actions to the same editor. */
export function AdminEditor(props: {
  id: number
  doc: StudioDoc | null
  meta: {
    title: string
    excerpt: string
    category: string
    tags: string[]
    coverImage: string
    coverAlt: string
    coverCredit: string
    sources: { url: string; label: string }[]
  }
  categories: string[]
}) {
  return (
    <StudioEditor
      id={props.id}
      role="admin"
      initialDoc={props.doc}
      initialMeta={props.meta}
      categories={props.categories}
      onSave={(payload) => saveAdminStudioDocAction(props.id, payload)}
      onSubmit={(payload) => publishAdminStudioDocAction(props.id, payload)}
      onListRevisions={(docJson) => listStudioRevisionsAction(props.id, docJson)}
      onRestoreRevision={(revisionId) => restoreAdminStudioRevisionAction(props.id, revisionId)}
      classicHref={`/admin/posts/${props.id}/edit`}
      submitLabel="Save and publish"
    />
  )
}
