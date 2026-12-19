import { Fragment } from "react"
import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import {
  Zap,
  ArrowLeft,
  Calendar,
  Timer,
  ChartNoAxesColumn,
} from "lucide-react"
import { isBreaking } from "@/lib/post-meta"
import { speculationRulesJson } from "@/lib/speculation"
import { buildArticleJsonLd } from "@/lib/studio/structured-data"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { AaaWideBanner } from "@/components/ads/aaa-wide-banner"
import { Sidebar } from "@/components/sidebar"
import { PostCard } from "@/components/post-card"
import { AdSlot } from "@/components/ad-slot"
import { NewsletterForm } from "@/components/newsletter-form"
import { BlogViewTracker } from "@/components/blog-view-tracker"
import { QualifiedViewBeacon } from "@/components/blog/qualified-view-beacon"
import { ExpandableExcerpt } from "@/components/expandable-excerpt"
import { CommentsSection } from "@/components/comments/CommentsSection"
import { PostUpdates } from "@/components/blog/post-updates"
import { ReportError } from "@/components/blog/report-error"
import { listPostUpdates } from "@/lib/studio/corrections"
import { isPubliclyVisible } from "@/lib/studio/workflow"
import { LegacyPostMarkdown } from "@/components/blog/post-markdown"
import { InlineMediaBlock } from "@/components/blog/inline-media"
import { groupMediaByChunk, normalizeInlineMedia, splitContentChunks } from "@/lib/inline-media"
import { StudioRenderer, extractHeadings, extractInfoboxes, type StudioDocument } from "@/components/studio/render/document"
import { InfoboxCard } from "@/components/studio/render/infobox-card"
import { MentionedList } from "@/components/studio/render/mentioned-list"
import { cloudinaryBlurUrl, mediaAssetForUrl } from "@/lib/studio/media-assets"
import { normalizeStoredDoc } from "@/lib/studio/normalize"
import { mentionedEntityIds } from "@/lib/studio/mentions"
import { entityLinkMap, entitiesForPost, listEntityNamesForMatching, relatedPostsByEntity } from "@/lib/entities/queries"
import { createEntityLinker } from "@/lib/entities/autolink"
import { getRelatedPostsByTags, getSimilarArticles, mergeRelated } from "@/lib/related"
import { ENTITY_TYPE_LABELS } from "@/lib/entities/types"
import MentionCardsLazy from "@/components/topics/mention-cards-lazy"
import { resolveSlugRedirect } from "@/lib/studio/slug-redirects"
import { ArticleToc } from "@/components/studio/render/article-toc"
import { ReadingProgress } from "@/components/studio/render/reading-progress"
import { ContributorMarkdown } from "@/components/contributors/contributor-markdown"
import { getContributorById } from "@/lib/contributors/repo"
import { logOnce } from "@/lib/log-once"
import { planInArticleAds, splitAtBoundaries } from "@/lib/studio/ad-placement"
import { ReaderTools, READER_PREFERENCES_SCRIPT } from "@/components/studio/render/reader-tools"
import { ShareOnSelect } from "@/components/blog/share-on-select"
import {
  formatDate,
  getAllSlugs,
  getCoverImage,
  getPostBySlug,
  getRecentPosts,
  getRelatedPosts,
  getTrendingPosts,
} from "@/lib/posts"

/**
 * Prompt 54 Part 2.1: the reader page is statically served and revalidated,
 * not rendered per request. `force-dynamic` meant every reader waited for
 * Postgres and the page could not be cached by the CDN at all.
 *
 * Publishing, editing and archiving call revalidatePath (see
 * lib/studio/revalidate.ts), so an editor still sees a change immediately;
 * REVALIDATE_SECONDS is the safety net for anything that bypasses those paths.
 */
export const revalidate = 300

export async function generateStaticParams() {
  // A cold or unreachable database at build time must not fail the deploy: with
  // an empty list every slug is rendered on demand and then cached, which is
  // exactly the ISR behaviour above.
  try {
    const slugs = await getAllSlugs()
    return slugs.map((s) => ({ slug: s.slug }))
  } catch (error) {
    logOnce("blog-generate-static-params", error)
    return []
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const post = await getPostBySlug(slug)
  if (!post) return { title: "Post not found" }

  const cover = getCoverImage(post, 1200, 630)
  // Prompt 54 Part 1.5: an editor can override the search title and description
  // without changing the article's own headline. Null keeps today's behaviour.
  const title = post.seo_title?.trim() || post.title
  const description = post.seo_description?.trim() || post.excerpt
  return {
    title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      title,
      description,
      type: "article",
      publishedTime: post.published_at,
      authors: [post.author],
      tags: post.tags ?? [],
      images: [{ url: cover, width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [cover],
    },
  }
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await getPostBySlug(slug)
  if (!post) {
    // A renamed article should not 404: the old slug knows where it went.
    const moved = await resolveSlugRedirect(slug)
    if (moved && moved.toSlug !== slug) permanentRedirect(`/blog/${moved.toSlug}`)
    notFound()
  }

  // Part 4.7, the public-leak guarantee. A future published_at is a schedule and
  // an archived_at is a takedown; neither may be readable at this URL. The check
  // lives here, at the one place a slug becomes a page, rather than in each
  // query that might forget it.
  if (!isPubliclyVisible(post)) notFound()

  const postUpdates = await listPostUpdates(post.id)
  // Only the kinds that admit a published mistake become JSON-LD corrections; a
  // routine update is not a correction and must not be described as one.
  const corrections = postUpdates.filter((entry) => entry.kind === "correction" || entry.kind === "retraction_note")

  // One extra query ONLY for contributor posts. Existing posts cost nothing
  // extra and render through the original pipeline below.
  const isContributorPost = Boolean(post.contributor_id)
  // Studio articles carry canonical JSON; posts written before the studio have
  // content_json === null and keep the exact markdown path below.
  const studioDoc = (post.content_json ? normalizeStoredDoc(post.content_json) : null) as StudioDocument | null
  // One query for the whole article: a mention is stored as an ID, so the link
  // is resolved here, at render time, and a renamed entity is always current.
  const mentionMap = studioDoc ? await entityLinkMap(mentionedEntityIds(studioDoc)) : {}
  // The module and the related list read the published rows, not the document,
  // so both are one query each and neither can disagree with the links above.
  const mentioned = await entitiesForPost(post.id)
  /*
    Entity links for the body. Built once per request and handed to every chunk,
    so an entity is linked at its first mention only. Contributor posts are
    excluded: they render through the sanitising pipeline, and this plugin
    rewrites the tree.
  */
  const entityLinker = isContributorPost
    ? undefined
    : createEntityLinker(
        (await listEntityNamesForMatching(800)).map((entity) => ({
          id: entity.id,
          type: entity.type,
          slug: entity.slug,
          terms: entity.terms,
        })),
      )
  const relatedBySubject = await relatedPostsByEntity(post.id, 3)
  const studioHeadings = studioDoc ? extractHeadings(studioDoc) : []
  // Part 2.4: one plan per render, on the server, so the HTML already contains
  // the slots in the right places and nothing shifts on the client.
  const studioSegments = studioDoc
    ? splitAtBoundaries(
        ((studioDoc as { content?: unknown[] }).content ?? []) as never[],
        planInArticleAds(studioDoc as never),
      )
    : []
  // Part 2.1: the rail's infoboxes come from the document itself, and the
  // cover's alt text, credit and blur placeholder come from the media library
  // (one indexed lookup, only when the post actually has a cover).
  const infoboxes = studioDoc ? extractInfoboxes(studioDoc) : []
  const coverAsset = post.cover_image ? await mediaAssetForUrl(post.cover_image) : null
  const coverAlt = (post.cover_alt ?? "").trim() || coverAsset?.alt?.trim() || post.title
  const coverCredit = (post.cover_credit ?? "").trim() || coverAsset?.credit?.trim() || ""
  const coverBlur = post.cover_image ? cloudinaryBlurUrl(post.cover_image) : null
  const contributor = post.contributor_id ? await getContributorById(post.contributor_id) : null
  const authorUrl = contributor ? `https://otakunaija.name.ng/authors/${contributor.slug}` : "https://otakunaija.name.ng"

  // Tag matches first, category only to top up: every rewritten report is filed
  // under "News", so a pure category list recommends an arbitrary story.
  const postTags = (post.tags ?? []).filter((tag): tag is string => Boolean(tag))
  const [byTag, byCategory, recent, trending] = await Promise.all([
    postTags.length > 0 ? getRelatedPostsByTags(post.slug, postTags, post.category, 3) : Promise.resolve([]),
    getRelatedPosts(post.slug, post.category, 3),
    getRecentPosts(4),
    getTrendingPosts(5),
  ])
  const related = mergeRelated(post.slug, byTag, byCategory, 3)
  // A different question from "related": wording similarity, so a reader on a
  // trailer story also sees the box-office story that shares no tag.
  const similar = await getSimilarArticles(
    post.slug,
    `${post.title} ${post.excerpt ?? ""}`,
    [post.slug, ...related.map((item) => item.slug)],
    3,
  )

  // Split the markdown into paragraphs. The publisher used the same helper to
  // place in-body media, so a picture follows the paragraph it was written for.
  const paragraphs = splitContentChunks(post.content)
  const inlineMedia = groupMediaByChunk(normalizeInlineMedia(post.inline_media), paragraphs.length)

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#article-body"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Skip to the article
      </a>
      <SiteHeader />
      <BlogViewTracker postId={post.id} />
      {/* One extra request, and only on contributor posts: the qualified-view
          history Phase 2 will pay from. Legacy posts add no request at all. */}
      {isContributorPost ? <QualifiedViewBeacon postId={post.id} /> : null}

      {/* Part 2.5: the saved reading preferences are applied before paint, so a
          reader who chose XL never sees a standard-size flash and a reflow. */}
      <script dangerouslySetInnerHTML={{ __html: READER_PREFERENCES_SCRIPT }} />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "BreadcrumbList",
                "itemListElement": [
                  {
                    "@type": "ListItem",
                    "position": 1,
                    "name": "Home",
                    "item": "https://otakunaija.name.ng/"
                  },
                  {
                    "@type": "ListItem",
                    "position": 2,
                    "name": "Blog",
                    "item": "https://otakunaija.name.ng/blog"
                  },
                  {
                    "@type": "ListItem",
                    "position": 3,
                    "name": post.title,
                    "item": `https://otakunaija.name.ng/blog/${post.slug}`
                  }
                ]
              },
              // Part 2.2: one builder, tested against schema.org's shape.
              buildArticleJsonLd({
                post,
                coverUrl: getCoverImage(post, 1200, 630),
                authorUrl,
                authorAvatar: contributor?.avatar_url ?? null,
                entities: mentioned,
                corrections,
                studioAuthored: Boolean(studioDoc),
              }),
            ]
          })
        }}
      />

      {/* Prompt 54 Part 2.8: PREFETCH, never prerender.
          Prerendering runs the target page's scripts, which would fire the view
          counter and load the ads of an article the reader never opened. A
          prefetch only warms the document, so the next tap is instant and
          nothing is counted. Same-origin articles only; the exclusion list is
          in lib/speculation.ts and tested. */}
      <script
        type="speculationrules"
        dangerouslySetInnerHTML={{ __html: speculationRulesJson() }}
      />

      <main id="article-body" className="flex-1">
        <div className="mx-auto max-w-7xl px-4 md:px-6">
          <div className="py-4">
            <AdSlot slot="header" />
          </div>

          <div className="grid min-w-0 gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_320px]">
            <article className="min-w-0">
              <Link
                href="/blog"
                className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-primary"
              >
                <ArrowLeft className="h-3 w-3" /> Back to blog
              </Link>

              <div className="mt-4 flex items-center gap-2">
                <Link
                  href={`/blog?category=${encodeURIComponent(post.category)}`}
                  className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-primary-foreground"
                >
                  {post.category}
                </Link>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl md:text-3xl font-bold leading-tight tracking-tight text-balance">
                  {post.title}
                </h1>
                {/* Prompt 54 Part 4.5: six hours of "Breaking", then it stops. */}
                {isBreaking(post.breaking_until) ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-destructive-foreground">
                    <Zap className="h-3 w-3" aria-hidden="true" /> Breaking
                  </span>
                ) : null}
              </div>

              <ExpandableExcerpt excerpt={post.excerpt} />

              <dl className="mt-5 grid max-w-2xl grid-cols-2 overflow-hidden rounded-xl border border-border/70 bg-muted/20 text-sm sm:grid-cols-4">
                <div className="col-span-2 flex min-w-0 items-center gap-3 border-b border-border/70 px-3 py-3 sm:col-span-1 sm:border-b-0 sm:border-r">
                  <Image
                    src={
                      contributor?.avatar_url
                        ? contributor.avatar_url
                        : post.author.trim().toLowerCase() === "wisdom"
                          ? "/wisdom.png"
                          : "/logo.png"
                    }
                    alt=""
                    width={28}
                    height={28}
                    className="h-7 w-7 shrink-0 rounded-full border border-primary/40 object-cover"
                  />
                  <div className="min-w-0">
                    <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Written by</dt>
                    <dd className="truncate font-semibold text-foreground" title={post.author}>
                      {contributor ? (
                        <Link href={`/authors/${contributor.slug}`} className="hover:text-primary">
                          {post.author}
                        </Link>
                      ) : (
                        post.author
                      )}
                    </dd>
                  </div>
                </div>
                <div className="flex items-center gap-2 border-b border-border/70 px-3 py-3 sm:border-b-0 sm:border-r">
                  <Calendar className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Published</dt>
                    <dd className="text-xs font-medium text-foreground">{formatDate(post.published_at)}</dd>
                    {post.last_modified_at ? (
                      <dd className="mt-0.5 text-[10px] text-muted-foreground">
                        Updated{" "}
                        <time dateTime={post.last_modified_at}>{formatDate(post.last_modified_at)}</time>
                      </dd>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-2 border-r border-border/70 px-3 py-3">
                  <Timer className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Read time</dt>
                    <dd className="text-xs font-medium text-foreground">{post.read_time} min</dd>
                  </div>
                </div>
                <div className="flex items-center gap-2 px-3 py-3">
                  <ChartNoAxesColumn className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Views</dt>
                    <dd className="text-xs font-medium text-foreground">{post.views.toLocaleString()}</dd>
                  </div>
                </div>
              </dl>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <ReaderTools
                  url={`https://otakunaija.name.ng/blog/${post.slug}`}
                  title={post.title}
                />

                <Link
                  href="https://www.google.com/preferences/source?q=otakunaija.name.ng"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="transition-transform duration-200 hover:scale-105"
                >

                  {/* Dark Mode */}
                  <Image
                    src="/google_preferred_source_badge_light_en@2x.png"
                    alt="Add OtakuNaija as a preferred source on Google"
                    width={100}
                    height={32}
                    className="hidden dark:block h-8 w-auto"
                    priority
                  />

                  {/* Light Mode */}
                  <Image
                    src="/google_preferred_source_badge_dark_en@2x.png"
                    alt="Add OtakuNaija as a preferred source on Google"
                    width={100}
                    height={32}
                    className="block dark:hidden h-8 w-auto"
                    priority
                  />

                </Link>
              </div>

              {/* Part 2: the cover's own alt text and credit, and a blur
                  placeholder from the media library so the slot is never an
                  empty grey box on a slow connection. */}
              <figure className="mt-8">
                <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-border bg-muted">
                  <Image
                    src={getCoverImage(post, 1400, 800)}
                    alt={coverAlt}
                    fill
                    priority
                    placeholder={coverBlur ? "blur" : "empty"}
                    blurDataURL={coverBlur ?? undefined}
                    className="object-cover"
                    sizes="(min-width: 1024px) 760px, 100vw"
                  />
                </div>
                {coverCredit ? (
                  <figcaption className="mt-2 text-[11px] text-muted-foreground">{coverCredit}</figcaption>
                ) : null}
              </figure>

              {/* Part 3.2: the corrections box opens the article, before the body. */}
              <PostUpdates updates={postUpdates} />

              {/* Part 2.1: below 1024px the infobox is a collapsible card at
                  the top of the body; the desktop copy lives in the rail. */}
              {infoboxes.length > 0 ? (
                <div className="mt-8 lg:hidden print:hidden">
                  <InfoboxCard boxes={infoboxes} collapsible />
                </div>
              ) : null}

              {studioDoc ? (
                <div className="mt-8 xl:grid xl:grid-cols-[200px_minmax(0,1fr)] xl:gap-10">
                  <ArticleToc headings={studioHeadings} />
                  <div>
                    {/* Under two minutes there is nothing to track. */}
                    {post.read_time >= 2 ? <ReadingProgress /> : null}
                    {mentioned.length > 0 ? <MentionCardsLazy /> : null}
                    <div
                      id="studio-article-body"
                      data-studio-article
                      className="prose-anime prose prose-invert max-w-none prose-sm md:prose-base"
                    >
                      {/* Part 2.4: the ad boundaries come from the document, so
                          an ad never lands under a heading or inside a list. */}
                      {studioSegments.map((segment, index) => (
                        <div key={index} className="contents">
                          <StudioRenderer
                            doc={{ type: "doc", content: segment as never }}
                            entities={mentionMap}
                            /* Part 2.1/2.2: the rail owns the infoboxes and the
                               margin, so the body neither redraws them nor puts
                               sidenotes in the strip the rail needs. */
                            hoistInfobox={infoboxes.length > 0}
                            citationMode={infoboxes.length > 0 ? "popover" : "sidenote"}
                          />
                          {index < studioSegments.length - 1 ? (
                            <div className="not-prose my-8">
                              <AdSlot slot="footer" />
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <ShareOnSelect
                      containerId="studio-article-body"
                      baseUrl={`https://otakunaija.name.ng/blog/${post.slug}`}
                    />
                  </div>
                </div>
              ) : (
                <div
                  data-legacy-article
                  className="mt-8 prose-anime prose prose-invert max-w-none prose-sm md:prose-base"
                >

                  {/* Paragraphs are siblings, not wrapped in a div each: a
                      picture the source floated can only wrap the text that
                      follows it if both share one flow. */}
                  {paragraphs.map((paragraph, index) => (
                    <Fragment key={index}>
                      {isContributorPost ? (
                        <ContributorMarkdown markdown={paragraph} />
                      ) : (
                        <LegacyPostMarkdown markdown={paragraph} entityLinker={entityLinker} />
                      )}

                      <InlineMediaBlock items={inlineMedia.get(index + 1) ?? []} />

                      {(index + 1) % 4 === 0 && index !== paragraphs.length - 1 && (
                        <div className="my-8 not-prose">
                          <AdSlot slot="footer" />
                        </div>
                      )}

                    </Fragment>
                  ))}
                  {/* Stops a floated picture from running into the source box. */}
                  <div className="clear-both" aria-hidden="true" />

                </div>
              )}

              {relatedBySubject.length > 0 ? (
                <section aria-labelledby="more-on-subject" className="mt-10">
                  <h2 id="more-on-subject" className="font-display text-lg font-semibold">
                    More about the same subjects
                  </h2>
                  <ul className="mt-3 divide-y divide-border/60">
                    {relatedBySubject.map((item) => (
                      <li key={item.id} className="py-2">
                        <Link href={`/blog/${item.slug}`} className="font-medium hover:underline">
                          {item.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {item.category} · shares {item.shared} {item.shared === 1 ? "subject" : "subjects"}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {post.source_url ? (
                <div className="mt-8 rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm">
                  <p className="text-foreground/80">
                    Source:{" "}
                    <a
                      href={post.source_url}
                      target="_blank"
                      rel="noopener nofollow"
                      className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
                    >
                      {post.source_name || "Anime News Network"}
                    </a>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Rewritten by OtakuNaija from the original report.
                  </p>
                </div>
              ) : null}

              {post.tags && post.tags.length > 0 ? (
                <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-border pt-6">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tags:</span>
                  {post.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full border border-border bg-card px-3 py-1 text-xs text-foreground/80"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              ) : null}

              {/* Part 3: the dated corrections log, then the reader's report link. */}
              <ReportError slug={post.slug} />

              <div className="cv-auto-short mt-10">
                <NewsletterForm />
              </div>

              {mentioned.length > 0 ? (
                <div className="lg:hidden print:hidden">
                  <MentionedList entities={mentioned} />
                </div>
              ) : null}

              {related.length > 0 ? (
                <section className="cv-auto mt-14">
                  <h2 className="font-display text-2xl md:text-3xl font-bold">Related articles</h2>
                  <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {related.map((p) => (
                      <PostCard key={p.id} post={p} />
                    ))}
                  </div>
                </section>
              ) : null}

              {similar.length > 0 ? (
                <section aria-labelledby="similar-articles" className="cv-auto mt-14">
                  <h2 id="similar-articles" className="font-display text-2xl md:text-3xl font-bold">
                    Similar articles
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Closest reads by wording and subject, not just the same category.
                  </p>
                  <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {similar.map((p) => (
                      <PostCard key={p.id} post={p} />
                    ))}
                  </div>
                </section>
              ) : null}

              {/* Part 2.9: the printed copy carries its own provenance, since a
                  sheet of paper has no address bar. Hidden on screen. */}
              <div className="print-footer hidden">
                <p>
                  <strong>{post.title}</strong> by {post.author}
                </p>
                <p>
                  Published {formatDate(post.published_at)}
                  {post.last_modified_at ? ` · updated ${formatDate(post.last_modified_at)}` : ""}
                </p>
                <p>https://otakunaija.name.ng/blog/{post.slug}</p>
                {coverCredit ? <p>Cover: {coverCredit}</p> : null}
                <p>© OtakuNaija. Printed for personal reading.</p>
              </div>

              {/* The partner strip lives in the reading column. It used to be a
                  direct child of the two-column grid, where it took the rail's
                  cell on lg and pushed the whole rail under the article. */}
              <div className="print:hidden">
                <AaaWideBanner />
              </div>

              {/* Comment System */}
              <div className="cv-auto">
                <CommentsSection postSlug={post.slug} />
              </div>
            </article>

            {/* Part 2.1: at >=1024px the right rail holds the infobox and
                "Mentioned in this article" above the existing recent/trending
                column, which stays exactly where it was. */}
            <div className="min-w-0 space-y-6">
              {infoboxes.length > 0 ? (
                <div className="hidden lg:block lg:sticky lg:top-24 print:hidden">
                  <InfoboxCard boxes={infoboxes} />
                </div>
              ) : null}
              {mentioned.length > 0 ? (
                <div className="hidden lg:block print:hidden">
                  <MentionedList entities={mentioned} compact />
                </div>
              ) : null}
              <Sidebar recent={recent} trending={trending} showAnnotationPanel showCommunityPoll />
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
