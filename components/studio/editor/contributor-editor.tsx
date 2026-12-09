"use client"

import { StudioEditor } from "./studio-editor"
import {
  listStudioRevisionsAction,
  restoreStudioRevisionAction,
  saveStudioDraftAction,
  submitStudioForReviewAction,
} from "@/app/actions/studio-editor"
import type { StudioDoc } from "@/lib/studio/schema"

/** Binds the contributor server actions to the shared editor. */
export function ContributorEditor(props: {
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
    readTime?: number | null
  }
  categories: string[]
  readOnly: boolean
  tagSuggestions?: string[]
  /** The signed-in contributor, so the on-device snapshot is per person. */
  contributorId: number
  /** The row's version at render time, so even the first save is guarded. */
  version: number
}) {
  return (
    <StudioEditor
      id={props.id}
      role="contributor"
      initialDoc={props.doc}
      initialMeta={props.meta}
      categories={props.categories}
      readOnly={props.readOnly}
      tagSuggestions={props.tagSuggestions ?? []}
      storageOwner={props.contributorId}
      initialVersion={props.version}
      onSave={(payload, base) => saveStudioDraftAction(props.id, payload, base.version)}
      onSubmit={(payload) => submitStudioForReviewAction(props.id, payload)}
      onListRevisions={(docJson) => listStudioRevisionsAction(props.id, docJson)}
      onRestoreRevision={(revisionId) => restoreStudioRevisionAction(props.id, revisionId)}
      classicHref={`/contributor/articles/${props.id}/edit?classic=1`}
      submitLabel="Submit for review"
    />
  )
}
