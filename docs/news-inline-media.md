# In-article pictures and video for news posts

The ANN pipeline used to keep one picture (the cover) and drop everything else in
the article body: `STRIP_SELECTORS` removed `figure` and `iframe` before the text
was read, and the rewrite prompt asks for "short paragraphs only".

This adds body media without letting the model anywhere near it.

## The flow

1. **Extract** (`lib/news/ann.ts`). Before the strip pass, each `figure`, bare
   `img` and YouTube `iframe` in the article container is read and replaced with
   an empty marker. The marker keeps the item's place in document order, so its
   position is "how many paragraphs came before it", stored as `afterFraction`
   (0..1). A picture that is the same as `og:image` is skipped, because the
   cover already shows it. Text extraction is otherwise untouched: captions and
   credits still never reach the body copy.
2. **Copy** (`lib/news/media-copy.ts`). Each picture is uploaded to Cloudinary
   with the same helper the cover uses (ANN's CDN 403s hotlinks, so the request
   carries the ANN `Referer`). A picture that cannot be copied is dropped. Videos
   keep only the provider and its id: YouTube (`parseYouTubeId`), Vimeo
   (`parseVimeoId`, including the hash an unlisted video needs), X
   (`parseTweetId`, from the iframe or the standard `blockquote.twitter-tweet`)
   and Instagram (`parseInstagramId`). A tweet's words are the author's, not our
   copy, so the blockquote is replaced by the embed instead of being read.
3. **Store** (`lib/news/store.ts`). Media travels inside the `news_ingest.rewritten`
   JSON, so a row rewritten in one run and published in the next keeps it.
4. **Publish** (`lib/news/publish.ts`). `afterFraction` becomes `afterChunk`, a
   1-based paragraph index in the *rewritten* body, computed with the same
   `splitContentChunks` helper the reader uses. The write is a separate,
   best-effort `UPDATE posts SET inline_media` after the post exists.
5. **Render** (`components/blog/inline-media.tsx`). Images are our Cloudinary
   URLs in a `<figure>`; a player or a social post is an id rendered by the
   existing `EmbedFacade`, which loads nothing until the reader taps play. Vimeo
   plays through `player.vimeo.com` with `dnt=1`; X and Instagram get a portrait
   frame instead of a 16:9 box. One player per provider is kept, and posts are
   not capped, because a post is a link rather than a player. No raw HTML is
   ever produced, so the legacy `rehype-raw` renderer is not a risk here.

## Floated pictures

ANN floats its portrait key visuals with `<figure class="fright">` (occasionally
`fleft`), and the copy runs beside them. The extractor reads that class into
`align` ("left" or "right"; anything else is dropped by `normalizeAlign`), and
the reader turns it into a 280px column floated right at `lg` and above. Below
`lg` the picture is a normal full-width block, so nothing is squeezed on a
phone. Full-width figures carry `clear-both`, and the body ends with an empty
`clear-both`, so a float can never run into the source box.

This is why the legacy body renders paragraphs as siblings rather than one
`<div>` per paragraph: a float only wraps text that shares its flow.

## Audio and podcasts

An `<audio>` element or a podcast host iframe in the source becomes an `audio`
item (`parseAudioSource`). Four providers are recognised: a plain file
(`mp3`, `m4a`, `aac`, `ogg`, `opus`, `wav`, `flac`), Spotify, Apple Podcasts and
SoundCloud.

A file gets the browser's own player with `preload="none"`, so nothing downloads
until a reader presses play. A podcast host is framed through the same
click-to-load facade as a video, addressed by its page URL rather than an id,
because that is what those hosts embed. Audio is never copied to Cloudinary: it
is already playable where it lives.

## Galleries

`groupGalleries` (`lib/inline-media.ts`) turns consecutive pictures into one
`gallery` item: two figures with no copy between them share the same
`afterFraction`, and a floated picture never joins, because it is laid out
beside the text rather than stacked. One picture on its own stays a picture, and
a gallery that loses all but one picture at copy time is published as that
picture.

`ArticleGallery` (`components/blog/article-gallery.tsx`) draws a thumbnail grid
and, for each picture, a `:target` overlay using the same `reader-lightbox`
classes as the studio's reader figure. The arrows and the counter are links to
the neighbouring overlay's id, so stepping through costs no JavaScript and the
full-size picture is only downloaded when a reader opens it.

## Why it cannot break auto-publish

- The model never emits media. It writes text; positions come from the extractor.
- A failed copy drops one picture. It never fails a run or a publish.
- `posts.inline_media` is optional. If `docs/sql/news-inline-media.sql` has not
  been run, the write fails, is logged, and the post publishes exactly as before.
- Media is attached after `validateRewrite`, so the copy check, the word floor
  and every existing test see the same input they always did.
- Existing rows (rewritten before this shipped) have no `media` key and publish
  unchanged.

## Limits

- A float is only as good as the source layout: an ANN article that floats a
  landscape picture still gets the same 280px column.
- Pictures are not capped any more: every picture the source carries is kept.
  A run of pictures that sit together in the source (no paragraph between them)
  becomes one gallery instead of a stack of blocks. Players are still capped at
  one per article.
- Image copies run in parallel, and each one has the 15s timeout in
  `lib/news/image.ts`, inside a run that stops itself at 45s. A source with a
  very large picture dump therefore costs one Cloudinary upload per picture and
  can push a run towards that 45s ceiling.
- Image width and height are not stored yet, so an in-body picture has no
  reserved height. Storing the Cloudinary dimensions would remove that shift.
- Only YouTube is supported, because `EmbedFacade` only renders YouTube and X.

## SQL

- Apply: `docs/sql/news-inline-media.sql`
- Undo: `docs/sql/news-inline-media-rollback.sql` (removes the column; the
  articles and the Cloudinary files stay)
