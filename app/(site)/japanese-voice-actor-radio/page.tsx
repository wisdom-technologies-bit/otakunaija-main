import type { Metadata } from "next"
import Link from "next/link"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { Glossary } from "@/components/bergamo/glossary"
import { VibePicker } from "@/components/bergamo/vibe-picker"
import {
  BERGAMO_LINKS,
  BERGAMO_PAGE_PATH,
  EPISODES,
  HOSTS,
} from "@/lib/bergamo"
import { radioFontClassName } from "./fonts"
import "./radio.css"

/**
 * /japanese-voice-actor-radio
 *
 * An editorial listening guide, not a partner page: no affiliate links, no
 * tracking, no sponsorship, and it says so on the page. Bergamo suggested the
 * feature and supplied the free samples; nothing here is paid placement.
 *
 * Static, so it prerenders at build time and indexes as an article.
 */

export const dynamic = "force-static"

const SITE = "https://otakunaija.name.ng"
const PAGE_URL = `${SITE}${BERGAMO_PAGE_PATH}`
const PUBLISHED = "2026-12-09"

export const metadata: Metadata = {
  title: "Japanese Voice Actor Radio: A Listening Guide for Anime Fans",
  description:
    "Voice actors in Japan host their own radio shows, unscripted and as themselves. How seiyu radio works, four hosts worth following, and three free episodes with English subtitles.",
  keywords: [
    "japanese voice actor radio",
    "seiyuu radio",
    "voice actor podcast japan",
    "bergamo radio",
    "anime voice actors",
    "japanese listening practice anime",
  ],
  alternates: { canonical: BERGAMO_PAGE_PATH },
  openGraph: {
    type: "article",
    url: PAGE_URL,
    title: "Japanese Voice Actor Radio: A Listening Guide for Anime Fans",
    description:
      "The voices behind the characters, talking as themselves. Three free episodes, four hosts, and the words you need to follow a Japanese radio show.",
    images: [
      {
        url: "/partners/bergamo/friday-night-chill.webp",
        width: 960,
        height: 540,
        alt: "Friday Night Chill, hosted by Kanon Shizaki on Bergamo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Japanese Voice Actor Radio: A Listening Guide",
    description:
      "Three free episodes from Tokyo, four hosts, and the vocabulary of seiyu radio.",
    images: ["/partners/bergamo/friday-night-chill.webp"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
}

const FAQS = [
  {
    q: "Do I need to understand Japanese to watch these?",
    a: "Two of the three samples carry English subtitles: Friday Night Chill #5 and Honki daze! #85. Open the captions menu on YouTube and choose English where it is listed. Nanari #115 is Japanese only, which makes it the third one to try rather than the first.",
  },
  {
    q: "Is this free?",
    a: "The three samples are free and need no account. They are the first half of each episode. The rest of the catalogue belongs to Bergamo, and their international guide is the place to check what is currently open.",
  },
  {
    q: "What exactly is seiyū radio?",
    a: "A radio show hosted by a voice actor, in character as nobody. Japanese voice actors have presented their own programmes for decades, first on broadcast radio and now mostly as streamed audio and video. The format is a host, listener mail, a few recurring segments, and a guest now and then.",
  },
  {
    q: "Why does the actor sound so different from the anime role?",
    a: "Because they are not acting. A character voice is built for a role and held for the length of a scene. On a radio show the host uses their own speaking voice, with their own accent and timing. That contrast is the reason people listen.",
  },
  {
    q: "Can I watch this from Nigeria?",
    a: "Yes. The samples are ordinary YouTube videos, so no region lock and no card needed. Tokyo is eight hours ahead of Lagos, which only matters for their live events: a 20:00 JST stream starts at 12:00 in the afternoon for you.",
  },
  {
    q: "Is OtakuNaija being paid for this?",
    a: "No. This is an editorial feature. There are no affiliate links on this page, no tracking, and no sponsorship. Bergamo suggested the piece and gave us the free samples to point at, and that is the whole arrangement.",
  },
]

function JsonLd() {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${PAGE_URL}#article`,
        isPartOf: { "@id": `${SITE}/#website` },
        headline: "Japanese Voice Actor Radio: A Listening Guide for Anime Fans",
        description:
          "How Japanese voice actor radio works, four hosts worth following, and three free episodes you can watch from outside Japan.",
        image: [`${SITE}/partners/bergamo/friday-night-chill.webp`],
        datePublished: PUBLISHED,
        dateModified: PUBLISHED,
        inLanguage: "en-NG",
        articleSection: "Guides",
        author: { "@type": "Organization", name: "OtakuNaija", url: SITE },
        publisher: { "@type": "Organization", name: "OtakuNaija", url: SITE },
        mainEntityOfPage: { "@type": "WebPage", "@id": PAGE_URL },
        isAccessibleForFree: true,
      },
      {
        "@type": "ItemList",
        "@id": `${PAGE_URL}#episodes`,
        name: "Free Bergamo samples",
        numberOfItems: EPISODES.length,
        itemListElement: EPISODES.map((e, i) => ({
          "@type": "ListItem",
          position: i + 1,
          item: {
            "@type": "CreativeWork",
            name: `${e.show} ${e.episode}`,
            url: `https://www.youtube.com/watch?v=${e.youtubeId}`,
            inLanguage: "ja",
            creator: { "@type": "Organization", name: "Bergamo", url: BERGAMO_LINKS.home },
          },
        })),
      },
      {
        "@type": "FAQPage",
        "@id": `${PAGE_URL}#faq`,
        mainEntity: FAQS.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${PAGE_URL}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE },
          { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE}/blog` },
          { "@type": "ListItem", position: 3, name: "Japanese voice actor radio", item: PAGE_URL },
        ],
      },
    ],
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }}
    />
  )
}

export default function VoiceActorRadioPage() {
  return (
    <div className={`rd ${radioFontClassName} flex min-h-dvh flex-col`}>
      <JsonLd />
      <SiteHeader />

      <main className="flex-1">
        <article>
          {/* ------------------------------------------------------- hero */}
          <header className="rd-hero">
            <div className="rd-shell rd-hero__inner">
              <div>
                <p className="rd-badge">
                  <b>
                    <span className="rd-dot" aria-hidden="true" />
                    On air
                  </b>
                  OtakuNaija editorial feature
                </p>

                <h1 className="rd-h1">
                  The voices you know, talking as <em>themselves</em>.
                </h1>

                <p className="rd-lede">
                  Japanese voice actors spend their off-hours hosting radio shows where nobody hands
                  them a script. Bergamo streams those shows out of Tokyo. Here is what the format is,
                  who is worth following, and three free episodes you can start with tonight, two of
                  them with English subtitles.
                </p>

                <div className="rd-meta">
                  <span>3 free samples</span>
                  <span data-sep aria-hidden="true">/</span>
                  <span>2 with English subtitles</span>
                  <span data-sep aria-hidden="true">/</span>
                  <span>Tokyo, JST</span>
                </div>
              </div>

              <aside className="rd-console" aria-label="The three free samples">
                <div className="rd-console__head">
                  <span>Bergamo · Tokyo</span>
                  <span>Japanese audio</span>
                </div>
                <div className="rd-console__body">
                  {EPISODES.map((e) => (
                    <div className="rd-console__row" key={e.key}>
                      <span className="rd-console__show">{e.show}</span>
                      <span className="rd-console__host">{e.hosts}</span>
                      <span className="rd-console__no">
                        {e.episode}
                        {e.hasEnglish ? " · EN" : " · JA"}
                      </span>
                    </div>
                  ))}
                  <div className="rd-wave" aria-hidden="true">
                    {Array.from({ length: 34 }).map((_, i) => (
                      <i
                        key={i}
                        style={{
                          animationDelay: `${(i % 9) * 0.11}s`,
                          height: `${34 + ((i * 37) % 62)}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </aside>
            </div>
          </header>

          {/* ------------------------------------------------------ body */}
          <div className="rd-shell">
            <div className="rd-meta" style={{ color: "var(--muted)", paddingTop: 22 }}>
              <span>By the OtakuNaija desk</span>
              <span data-sep aria-hidden="true">/</span>
              <span>9 December 2026</span>
              <span data-sep aria-hidden="true">/</span>
              <span>7 min read</span>
            </div>

            <div className="rd-note">
              <b>Editorial feature.</b> No affiliate links, no sponsorship, no payment. Bergamo
              suggested this piece and pointed us at their free samples; they did not see it before
              publication and they are not paying for it. Commercial partnerships on OtakuNaija are
              always labelled separately, and this is not one.
            </div>

            {/* 01 */}
            <section className="rd-section" aria-labelledby="rd-pick">
              <p className="rd-kicker">01 · Pick your vibe</p>
              <h2 className="rd-h2" id="rd-pick">
                Three shows, three different rooms.
              </h2>
              <p className="rd-prose">
                Start with the mood you actually want, not the show with the most episodes. Each of
                these is a free first half, so nothing is lost if you pick wrong.
              </p>
              <div style={{ marginTop: 26 }}>
                <VibePicker />
              </div>
            </section>

            {/* 02 */}
            <section className="rd-section" aria-labelledby="rd-what">
              <p className="rd-kicker">02 · The format</p>
              <h2 className="rd-h2" id="rd-what">
                A radio show is the only place a voice actor is not playing a part.
              </h2>

              <div className="rd-prose">
                <p>
                  In an anime, everything about a performance is decided before the actor walks in:
                  the character, the scene, the pitch, the length. A radio show has none of that.
                  There is a host, an open microphone, a stack of listener mail and an hour to fill.
                </p>
                <p>
                  That is why the format survives. Fans who already know an actor from a role get to
                  hear the person underneath it, in their own accent and their own timing, being funny
                  or tired or both. In Japan these shows have run for decades on broadcast radio, and
                  they moved online with the audience: video, live streams, ticketed recordings.
                </p>
                <p>
                  Bergamo is the web-radio arm of Atrays, a Tokyo company. They produce Japanese
                  language shows hosted by voice actors, including <strong>Bergamo TALKS</strong> and{" "}
                  <strong>ONE TO ONE</strong>, and they run public recordings that fans buy tickets
                  for. For a reader outside Japan, that is a lot of culture sitting behind a language
                  wall. The samples below are the way through it.
                </p>
              </div>

              <blockquote className="rd-pull">
                The appeal is not the interview. It is an hour of someone being themselves with the
                microphone still on.
              </blockquote>
            </section>

            {/* 03 */}
            <section className="rd-section" aria-labelledby="rd-hosts">
              <p className="rd-kicker">03 · The hosts</p>
              <h2 className="rd-h2" id="rd-hosts">
                You have heard them before. This is the rest of the voice.
              </h2>

              <div className="rd-hosts">
                {HOSTS.map((h) => (
                  <div className="rd-host" key={h.name}>
                    <div className="rd-host__name">
                      {h.name}
                      <span className="rd-host__jp">{h.jp}</span>
                    </div>
                    <ul className="rd-host__roles">
                      {h.roles.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                    <p>{h.note}</p>
                  </div>
                ))}
              </div>

              <p className="rd-footnote">
                Role and background details come from Bergamo&apos;s own host profiles on{" "}
                <a href={BERGAMO_LINKS.global} target="_blank" rel="noopener noreferrer">
                  their international guide
                </a>
                .
              </p>
            </section>

            {/* 04 */}
            <section className="rd-section" aria-labelledby="rd-gloss">
              <p className="rd-kicker">04 · Glossary</p>
              <h2 className="rd-h2" id="rd-gloss">
                Seven words and the show stops sounding like noise.
              </h2>
              <p className="rd-prose">
                You do not need Japanese to hear the structure. These are the terms that organise
                almost every episode, and the ones hosts say out loud before each segment.
              </p>
              <div style={{ marginTop: 8 }}>
                <Glossary />
              </div>
            </section>

            {/* 05 */}
            <section className="rd-section" aria-labelledby="rd-how">
              <p className="rd-kicker">05 · How to listen from here</p>
              <h2 className="rd-h2" id="rd-how">
                Three steps, and one that saves your data.
              </h2>

              <div className="rd-steps">
                <div className="rd-step">
                  <span className="rd-step__no">01</span>
                  <h3>Open a sample</h3>
                  <p>
                    Press play on any card above, or open it on YouTube. The free half is the first
                    part of the episode, so you are hearing the actual opening, not a trailer.
                  </p>
                </div>
                <div className="rd-step">
                  <span className="rd-step__no">02</span>
                  <h3>Turn on captions</h3>
                  <p>
                    Captions menu, then English where it is listed. If a video has no English track,
                    Auto-translate appears when captions exist at all. It is rough, and it is enough
                    to follow the shape of a conversation.
                  </p>
                </div>
                <div className="rd-step">
                  <span className="rd-step__no">03</span>
                  <h3>Drop the quality</h3>
                  <p>
                    These are talk shows. Set the quality to 480p or lower and you lose nothing but
                    megabytes. Worth doing on mobile data in Lagos.
                  </p>
                </div>
              </div>

              <p className="rd-footnote">
                Bergamo also runs ticketed online events and public recordings, listed on their{" "}
                <a href={BERGAMO_LINKS.events} target="_blank" rel="noopener noreferrer">
                  events page
                </a>{" "}
                with tickets through ZAIKO. Those are in Japanese, and all times are JST, which is
                eight hours ahead of Lagos.
              </p>
            </section>

            {/* 06 */}
            <section className="rd-section" aria-labelledby="rd-faq">
              <p className="rd-kicker">06 · Questions</p>
              <h2 className="rd-h2" id="rd-faq">
                Before you press play.
              </h2>

              <div className="rd-faq">
                {FAQS.map((f, i) => (
                  <div className="rd-faq__row" key={f.q}>
                    <span className="rd-faq__mark" aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <h3 className="rd-faq__q">{f.q}</h3>
                      <p className="rd-faq__a">{f.a}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 07 */}
            <section className="rd-close" aria-labelledby="rd-more">
              <p className="rd-kicker" style={{ color: "rgba(245,246,248,0.55)" }}>
                07 · Keep going
              </p>
              <h2 className="rd-h2" id="rd-more">
                There are six free videos, not three.
              </h2>
              <p className="rd-prose" style={{ marginTop: 14 }}>
                The three above are the ones with hosts we could introduce properly. Bergamo&apos;s
                international guide also opens up Kokokyan! and a sample from Rio Toyosu, and it keeps
                a subtitle guide for anyone who wants to go further into the catalogue.
              </p>
              <div className="rd-actions">
                <a
                  className="rd-btn"
                  href={BERGAMO_LINKS.freeVideos}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  All free videos
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M7 17L17 7M17 7H9M17 7v8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </a>
                <a
                  className="rd-btn rd-btn--ghost"
                  href={BERGAMO_LINKS.channel}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Programme list
                </a>
              </div>
            </section>

            <div className="rd-credit">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/partners/bergamo/bergamo-logo.png"
                alt="Bergamo logo"
                width={265}
                height={393}
                loading="lazy"
                decoding="async"
              />
              <p>
                Logo used with permission, credited to Bergamo. Episode thumbnails belong to Bergamo
                and are shown here to identify the free samples. Written and edited by the OtakuNaija
                desk. Corrections go to{" "}
                <Link href="/contact">our contact form</Link>.
              </p>
            </div>
          </div>
        </article>
      </main>

      <SiteFooter />
    </div>
  )
}
