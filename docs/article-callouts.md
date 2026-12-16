# Boxes and pull quotes in news bodies

News posts render through `LegacyPostMarkdown`, which understands plain markdown
only. The contributor studio has callout nodes, but a node cannot reach a news
post, and storing raw HTML to fake one would put unvetted markup in front of
readers. So a box is written as a marker instead.

## Writing one

```
:::update New date
The premiere moves to **April 2**, three weeks later than planned.

- Streaming: Crunchyroll
- Broadcast: Tokyo MX
:::
```

The opening line is `:::` followed by a kind, then an optional title. Everything
between it and a closing `:::` becomes the box. Blank lines around the block are
optional, and the content inside can be any markdown the renderer already
handles: paragraphs, emphasis, links, lists.

Leave one blank line after the closing `:::` so the next paragraph is read as
article copy rather than as part of the box.

Kinds: `note`, `update`, `warning`, `correction`. With no title the box shows the
kind's label ("Update", "Correction"). An unknown kind such as `:::sidebar` is
left alone and shows up as literal text, so a typo is visible rather than silent.

## How it renders

`remarkArticleBlocks` (`lib/markdown/blocks.ts`) rewrites the marker into one
`aside` node before `rehype-raw` runs, and `LegacyPostMarkdown` maps that `aside`
to `ArticleCallout` (`components/blog/article-callout.tsx`), a server component
with no client JavaScript. Nothing is stored as HTML, so the legacy path needs no
allow-list and the sanitised contributor path is untouched.

The marker is cut out of the paragraph it starts in, and the closing marker is
found at the end of any block inside the box, including the last item of a list.

## Who writes them

Editors, by hand, in the post editor. The rewrite prompt does not emit callouts:
ANN has no such boxes, so a model-written one would be emphasis the source never
gave, and the prompt still forbids anything outside paragraphs, headings, lists,
one rule and small tables. If ANN starts publishing update or correction notices,
`:::update` and `:::correction` can be added to the prompt on their own.

## Pull quotes

The same marker with `quote` as its kind, and the slot after the kind holds the
attribution:

```
:::quote Hayao Miyazaki, director
Animation is not a genre for kids.
:::
```

`remarkArticleBlocks` emits a `blockquote` carrying `data-pullquote`, and
`LegacyPostMarkdown` maps it to `ArticlePullQuote`
(`components/blog/article-pull-quote.tsx`): the quotation set in larger italic
type against an accent rule, the attribution beneath it in small caps. Without an
attribution the line is simply left out. A normal `>` blockquote in the copy is
untouched, because the mapping only takes over when `data-pullquote` is present.

Pull quotes are the source's own words, so like callouts they are written by
editors, not by the rewrite prompt.

## Code blocks

A fenced block that names its language is highlighted by `rehype-highlight`
(installed for the legacy renderer only; the contributor path is untouched).
`detect` is off and the language list is limited, so a fence without a language
stays plain text instead of being guessed at, and an unknown language does not
throw. The colours are defined in `app/globals.css` under `.prose-anime`, with
the fence itself getting a panel so the tokens have something to sit on.
