import type { Metadata } from "next"
import Link from "next/link"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { ConstructionFigure } from "@/components/partners/anime-art-academy/construction-figure"
import { MangaStrip } from "@/components/partners/anime-art-academy/manga-strip"
import { RedPenSlider } from "@/components/partners/anime-art-academy/red-pen-slider"
import { VideoFacade } from "@/components/partners/anime-art-academy/video-facade"
import {
  AAA_FACTS,
  AAA_LINKS,
  AAA_PAGE_PATH,
} from "@/lib/partners/anime-art-academy"
import { aaaFontClassName } from "./fonts"
import "./aaa.css"

/**
 * /learn-how-to-draw-anime
 *
 * A hand-written feature page for the Anime Art Academy affiliate partnership.
 * No builder, no page editor, no click-tracking table: the outbound links go
 * straight to Teachable with the affiliate code attached, which is both faster
 * and what the partner's own tracking expects.
 *
 * Static on purpose. Nothing here is per-request, so it is generated once at
 * build time, ships as HTML, and indexes like any other article.
 */

export const dynamic = "force-static"

const SITE = "https://otakunaija.name.ng"
const PAGE_URL = `${SITE}${AAA_PAGE_PATH}`
const UPDATED = "2026-12-09"

export const metadata: Metadata = {
  title: "Learn How to Draw Anime: Inside Anime Art Academy in Japan",
  description:
    "An online art school in Tokyo where working Japanese animators mark your drawings in red pen. How Anime Art Academy works, what it costs, and the two free lessons you can start with.",
  keywords: [
    "learn how to draw anime",
    "anime drawing course",
    "anime art academy",
    "manga drawing lessons",
    "japanese art school online",
    "how to draw manga",
  ],
  alternates: { canonical: AAA_PAGE_PATH },
  openGraph: {
    type: "article",
    url: PAGE_URL,
    title: "Learn How to Draw Anime: Inside Anime Art Academy in Japan",
    description:
      "Video lessons in English from working Japanese animators, with red-pen feedback drawn on your own drawings. What the school is, what it costs, and the free taster course.",
    images: [
      {
        url: "/partners/anime-art-academy/og-learn-how-to-draw-anime.jpg",
        width: 1200,
        height: 630,
        alt: "Panels from Anime Art Academy's introduction manga",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Learn How to Draw Anime: Inside Anime Art Academy in Japan",
    description:
      "Video lessons in English from working Japanese animators, with red-pen feedback on your own drawings.",
    images: ["/partners/anime-art-academy/og-learn-how-to-draw-anime.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
}

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: "Is Anime Art Academy really taught in English by Japanese artists?",
    a: "Yes. The lessons are written and taught in English by animators, illustrators and manga artists who work in Japan. The feedback on your drawings is also written in English, by the same instructors.",
  },
  {
    q: "How much does it cost?",
    a: "The Premium course is a monthly subscription, listed at US$68 per month on their site. You can also buy one-time lesson packs and bundles, which come with lifetime access and unlimited feedback on what you submit. The two-lesson taster course is free.",
  },
  {
    q: "What do I need to start?",
    a: "A pencil and paper are enough. You submit an image of each finished drawing, so a phone camera works. A tablet is useful later, once you reach the colouring lessons, but nothing in the early courses requires one.",
  },
  {
    q: "Is the free taster course the same as the paid lessons?",
    a: "The two free lessons are excerpts from the Premium course, so you get the same teaching style and the same chance to submit work for feedback. They cover drawing a woman's face from the front and balancing the body. Some techniques in them assume a little more than a complete beginner has, which is why the full course starts further back.",
  },
  {
    q: "Do I get a discount code for being an OtakuNaija reader?",
    a: "Not yet. Anime Art Academy creates reader codes for partners after a partnership has sent them steady students, which is how MyAnimeList got theirs. We asked, and we will publish a code here as soon as we have one. We would rather say that than invent a fake offer.",
  },
  {
    q: "Are the instructors marking my work live?",
    a: "No. The teaching is pre-recorded video, and feedback arrives as written notes with corrections drawn on top of your submission. It is not a scheduled video call, which is also why the price is nowhere near a physical art school.",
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
        headline: "Learn How to Draw Anime: Inside Anime Art Academy in Japan",
        description:
          "An online art school in Tokyo where working Japanese animators mark your drawings in red pen. How Anime Art Academy works, what it costs, and the two free lessons you can start with.",
        image: [`${SITE}/partners/anime-art-academy/og-learn-how-to-draw-anime.jpg`],
        datePublished: UPDATED,
        dateModified: UPDATED,
        inLanguage: "en-NG",
        articleSection: "Guides",
        author: { "@type": "Organization", name: "OtakuNaija", url: SITE },
        publisher: { "@type": "Organization", name: "OtakuNaija", url: SITE },
        mainEntityOfPage: { "@type": "WebPage", "@id": PAGE_URL },
        about: { "@id": `${PAGE_URL}#course` },
        disclosure: "OtakuNaija earns a commission on purchases made through links on this page.",
      },
      {
        "@type": "Course",
        "@id": `${PAGE_URL}#course`,
        name: "How to Draw Anime and Manga: Premium",
        description:
          "Step-by-step anime and manga drawing lessons taught in English by working Japanese animators, illustrators and manga artists, with written and red-pen feedback on submitted drawings.",
        url: AAA_LINKS.premium,
        inLanguage: "en",
        educationalLevel: "Beginner to advanced",
        teaches: [
          "Drawing anime faces and expressions",
          "Drawing anime bodies and poses",
          "Anime colouring and shading",
          "Manga line art and inking",
        ],
        provider: {
          "@type": "EducationalOrganization",
          name: AAA_FACTS.name,
          url: "https://animeartacademy.com",
          address: {
            "@type": "PostalAddress",
            addressLocality: "Chiyoda-ku, Tokyo",
            addressCountry: "JP",
          },
        },
        offers: {
          "@type": "Offer",
          price: AAA_FACTS.monthlyPriceUsd,
          priceCurrency: "USD",
          category: "Monthly subscription",
          availability: "https://schema.org/InStock",
          url: AAA_LINKS.premium,
        },
        hasCourseInstance: {
          "@type": "CourseInstance",
          courseMode: "online",
          courseWorkload: "Self-paced video lessons",
        },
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
          {
            "@type": "ListItem",
            position: 3,
            name: "Learn how to draw anime",
            item: PAGE_URL,
          },
        ],
      },
    ],
  }

  return (
    <script
      type="application/ld+json"
      // Static, hand-authored JSON. No user input reaches this string.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }}
    />
  )
}

export default function LearnHowToDrawAnimePage() {
  return (
    <div className={`aaa ${aaaFontClassName} flex min-h-dvh flex-col`}>
      <JsonLd />
      <SiteHeader />

      <main className="flex-1">
        <article>
          {/* ------------------------------------------------------- hero */}
          <header className="aaa-hero">
            <span className="aaa-vertical" aria-hidden="true">
              東京 · TOKYO · 絵を描く
            </span>
            <div className="aaa-shell aaa-hero__inner">
              <div>
                <p className="aaa-eyebrow">
                  <span>Partner feature</span>
                  <span>Anime Art Academy · Tokyo</span>
                </p>
                <h1 className="aaa-h1">
                  Learn to draw anime the way it&apos;s taught <em>in Tokyo</em>.
                </h1>
                <p className="aaa-lede">
                  Anime Art Academy is an online school in Japan. Working animators, illustrators and
                  manga artists teach in English over video, then mark your drawings by hand, in red
                  pen, on your own work. Two lessons are free, so you can judge the teaching before you
                  pay for anything.
                </p>
                <div className="aaa-actions">
                  <a
                    className="aaa-btn"
                    href={AAA_LINKS.taster}
                    target="_blank"
                    rel="sponsored noopener noreferrer"
                  >
                    Start the free taster course
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </a>
                  <a className="aaa-btn aaa-btn--ghost" href="#curriculum">
                    What you actually learn
                  </a>
                </div>
                <p className="aaa-micro">
                  2 free lessons · feedback from a Japanese instructor · no card needed
                </p>
              </div>

              <figure className="aaa-hero__art">
                <div className="aaa-hero__stack">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    data-backing="1"
                    src="/partners/anime-art-academy/panels/panel-08.webp"
                    alt=""
                    width={260}
                    height={211}
                    aria-hidden="true"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    data-backing="2"
                    src="/partners/anime-art-academy/panels/panel-12.webp"
                    alt=""
                    width={260}
                    height={212}
                    aria-hidden="true"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="aaa-print"
                    src="/partners/anime-art-academy/hero-banner.webp"
                    alt="Anime Art Academy banner: Japanese artists teaching anime and manga drawing online"
                    width={708}
                    height={440}
                    fetchPriority="high"
                    decoding="async"
                  />
                </div>
                <span className="aaa-hand aaa-hero__note">red pen, on your own drawing</span>
              </figure>
            </div>
          </header>

          {/* ------------------------------------------------------ sheet */}
          <div className="aaa-sheet">
            <div className="aaa-shell">
              <div className="aaa-byline">
                <span>By the OtakuNaija desk</span>
                <span data-dot aria-hidden="true" />
                <span>9 December 2026</span>
                <span data-dot aria-hidden="true" />
                <span>9 min read</span>
                <span data-dot aria-hidden="true" />
                <span>Guide</span>
              </div>

              {/* 01 ------------------------------------------------------ */}
              <section className="aaa-section" aria-labelledby="aaa-why">
                <p className="aaa-kicker">01 · Why this page exists</p>
                <h2 className="aaa-h2" id="aaa-why">
                  Everyone wants to draw the characters they watch. Almost nobody is taught how.
                </h2>

                <div className="aaa-split">
                  <div className="aaa-prose aaa-prose--lede">
                    <p>
                      Ask in any Nigerian anime group how to start drawing manga and you will get a
                      playlist. Tutorials are good at showing you one finished character, step by
                      step. They are terrible at the part that actually decides whether your drawing
                      works: the construction underneath it, and why your face looks off even though
                      you copied every line.
                    </p>
                    <p>
                      That gap is what a school fills. The problem was always distance and price. A
                      year at an art school in Japan costs more than most people here earn, before
                      flights. Anime Art Academy exists to sell the same teaching as video lessons,
                      in English, at a monthly price.
                    </p>
                    <p>
                      <strong>We are not neutral here, and we are telling you that up front.</strong>{" "}
                      The school approached us and offered a revenue share. We said yes because the
                      product fits what our readers keep asking for, and because the free trial means
                      you can check our judgment for nothing.
                    </p>
                  </div>

                  <aside className="aaa-note" aria-label="How we are paid">
                    <span className="aaa-note__label">How we get paid</span>
                    If you buy through a link on this page, OtakuNaija earns{" "}
                    <strong>{AAA_FACTS.commissionRate}% of the sale</strong>. The price you pay does not
                    change. A click is credited to us for up to {AAA_FACTS.cookieDays} days, and a
                    refunded purchase earns us nothing. We have no discount code for readers yet, and
                    we will not pretend otherwise.
                  </aside>
                </div>
              </section>

              {/* 02 ------------------------------------------------------ */}
              <section className="aaa-section" aria-labelledby="aaa-what">
                <p className="aaa-kicker">02 · What the school is</p>
                <h2 className="aaa-h2" id="aaa-what">
                  Six things that are true about Anime Art Academy.
                </h2>

                <div className="aaa-bento">
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">01</span>
                    <h3 className="aaa-h3">Taught in English, by people working in the industry</h3>
                    <p>
                      Lessons are created and taught in English by animators, illustrators and manga
                      artists working in Japan. It is not a translated course with subtitles bolted on.
                    </p>
                  </div>
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">02</span>
                    <h3 className="aaa-h3">Built in order, from faces outward</h3>
                    <p>
                      Faces and heads first, then bodies and poses, then colour. You follow along with
                      a pencil or a tablet and pause whenever you need to.
                    </p>
                  </div>
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">03</span>
                    <h3 className="aaa-h3">Your drawing comes back marked</h3>
                    <p>
                      You submit a photo of your work. An instructor writes advice and draws the
                      corrections directly on top of your drawing, in red.
                    </p>
                  </div>
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">04</span>
                    <h3 className="aaa-h3">Monthly, or one pack at a time</h3>
                    <p>
                      A monthly subscription for the full course, or single lesson packs bought once
                      with lifetime access and unlimited feedback.
                    </p>
                  </div>
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">05</span>
                    <h3 className="aaa-h3">A Discord of people at the same stage</h3>
                    <p>
                      Students post progress and critique each other. Useful in month three, when
                      motivation is the thing that usually runs out.
                    </p>
                  </div>
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">06</span>
                    <h3 className="aaa-h3">Free lessons on every course</h3>
                    <p>
                      Besides the two-lesson taster, each course lets you watch one or two lessons
                      before you decide. No card for any of it.
                    </p>
                  </div>
                </div>

                <p className="aaa-footnote">
                  Anime Art Academy has run revenue-share partnerships with{" "}
                  <a
                    href="https://mxj.myanimelist.net/animeartacademy/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    MyAnimeList
                  </a>{" "}
                  for about four years and with{" "}
                  <a
                    href="https://medibangpaint.com/en/use/2023/10/aaa_promotion/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    MediBang Paint
                  </a>{" "}
                  for about three. Their other partner work is listed on{" "}
                  <a href={AAA_LINKS.activities} target="_blank" rel="sponsored noopener noreferrer">
                    their activities page
                  </a>
                  .
                </p>
              </section>

              {/* 03 ------------------------------------------------------ */}
              <section className="aaa-section" aria-labelledby="aaa-redpen">
                <p className="aaa-kicker">03 · The red pen</p>
                <h2 className="aaa-h2" id="aaa-redpen">
                  The difference between &ldquo;good try&rdquo; and a line drawn on your own paper.
                </h2>

                <div className="aaa-split">
                  <div className="aaa-prose">
                    <p>
                      Most online courses end with a comment box. You upload, someone replies
                      &ldquo;nice work, watch your proportions&rdquo;, and you learn nothing, because
                      you already knew your proportions were wrong. Knowing is not the problem.
                    </p>
                    <p>
                      Red-pen correction is a different thing. The instructor draws over your drawing:
                      this eye sits two millimetres too low, this jaw should stop here, this shoulder
                      line is what makes the arm look broken. You see the fix on your own character,
                      in your own hand, and it stays.
                    </p>
                    <p>
                      The pair below is from their own partner page. On the left is a drawing the way
                      a student submitted it. Drag the line across and the same drawing comes back
                      with an instructor&apos;s notes written on it.
                    </p>
                  </div>

                  <RedPenSlider
                    beforeSrc="/partners/anime-art-academy/feedback-before.webp"
                    afterSrc="/partners/anime-art-academy/feedback-after.webp"
                    beforeAlt="A student's anime drawing as submitted for feedback"
                    afterAlt="The same student drawing with an instructor's red-pen corrections and notes on top"
                  />
                </div>
              </section>

              {/* 04 ------------------------------------------------------ */}
              <section className="aaa-section" aria-labelledby="aaa-inside">
                <p className="aaa-kicker">04 · Inside the school</p>
                <h2 className="aaa-h2" id="aaa-inside">
                  Two minutes of their own introduction, and the manga they send to partners.
                </h2>

                <div className="aaa-split" style={{ marginTop: 26 }}>
                  <div>
                    <VideoFacade
                      poster="/partners/anime-art-academy/intro-brief-poster.jpg"
                      src="/partners/anime-art-academy/intro-brief.mp4"
                      duration="2:39"
                      title="Anime Art Academy brief introduction"
                    />
                    <p className="aaa-footnote">
                      Their introduction video, hosted here so nothing loads until you press play. It
                      is the school speaking for itself, not our summary of it.
                    </p>
                  </div>
                  <div>
                    <div className="aaa-prose" style={{ marginTop: 0 }}>
                      <p>
                        The lessons are not one long lecture. Each topic is a short video, a
                        demonstration you follow with a pencil in your hand, and then an exercise you
                        submit.
                      </p>
                      <p>
                        That loop, watch, draw, get marked, is the whole method. It is also why the
                        school can be honest about the taster: the two free lessons show you the loop,
                        not a sales pitch dressed as a lesson.
                      </p>
                      <p>
                        What an instructor looks at first, before anything else on the page, is the
                        construction under the drawing. Switch the layers below.
                      </p>
                    </div>
                    <div style={{ marginTop: 24 }}>
                      <ConstructionFigure />
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 40 }}>
                  <MangaStrip />
                </div>
              </section>

              {/* 05 ------------------------------------------------------ */}
              <section className="aaa-section" id="curriculum" aria-labelledby="aaa-price">
                <p className="aaa-kicker">05 · Courses and price</p>
                <h2 className="aaa-h2" id="aaa-price">
                  What it costs, and what you get for it.
                </h2>

                <div className="aaa-split" style={{ marginTop: 28 }}>
                  <div className="aaa-price">
                    <span className="aaa-price__label">Premium course · subscription</span>
                    <p className="aaa-price__amount">
                      ${AAA_FACTS.monthlyPriceUsd}
                      <small>/ month</small>
                    </p>
                    <ul className="aaa-list">
                      <li>The full anime and manga drawing course, faces through to colour</li>
                      <li>Practice files and live demonstration lessons</li>
                      <li>Submit your drawings for written advice and red-pen corrections</li>
                      <li>Free lessons available before you subscribe</li>
                    </ul>
                    <div className="aaa-actions" style={{ marginTop: 24 }}>
                      <a
                        className="aaa-btn"
                        href={AAA_LINKS.premium}
                        target="_blank"
                        rel="sponsored noopener noreferrer"
                      >
                        See the Premium course
                      </a>
                    </div>
                    <p className="aaa-footnote" style={{ marginTop: 22 }}>
                      One-time lesson packs and bundles sit alongside the subscription, with lifetime
                      access and unlimited feedback. Prices are set by Anime Art Academy and can
                      change: the figure above is what their site showed on 9 December 2026.
                    </p>
                  </div>

                  <div>
                    <a
                      className="aaa-tall"
                      href={AAA_LINKS.allCourses}
                      target="_blank"
                      rel="sponsored noopener noreferrer"
                      aria-label="Browse all Anime Art Academy courses"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/partners/anime-art-academy/tall-banner-pink.webp"
                        alt="Anime Art Academy"
                        width={300}
                        height={600}
                        loading="lazy"
                        decoding="async"
                      />
                    </a>
                    <p className="aaa-footnote">
                      Not ready to pay? The{" "}
                      <a href={AAA_LINKS.taster} target="_blank" rel="sponsored noopener noreferrer">
                        two-lesson taster course
                      </a>{" "}
                      is free and includes feedback on your work.
                    </p>
                  </div>
                </div>

                <a
                  className="aaa-banner-strip"
                  href={AAA_LINKS.taster}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/partners/anime-art-academy/wide-banner-blue.webp"
                    alt="Anime Art Academy banner"
                    width={728}
                    height={90}
                    loading="lazy"
                    decoding="async"
                  />
                </a>
                <p className="aaa-banner-caption">
                  <span aria-hidden="true">↳</span> Partner banner · leads to the free taster course
                </p>
              </section>

              {/* 06 ------------------------------------------------------ */}
              <section className="aaa-section" aria-labelledby="aaa-who">
                <p className="aaa-kicker">06 · Honest fit</p>
                <h2 className="aaa-h2" id="aaa-who">
                  Who this suits, and who should keep their money.
                </h2>

                <div className="aaa-bento" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">Worth it if</span>
                    <ul className="aaa-list">
                      <li>You want structure instead of a folder of bookmarked tutorials.</li>
                      <li>You can already copy a character but cannot invent one.</li>
                      <li>You want a professional to tell you what is wrong with your drawing.</li>
                      <li>You are aiming at art school, commissions or a portfolio.</li>
                    </ul>
                  </div>
                  <div className="aaa-cell">
                    <span className="aaa-cell__no">Skip it if</span>
                    <ul className="aaa-list">
                      <li>You want to draw one specific character from a show and stop there.</li>
                      <li>You need a live class at a fixed time with a teacher watching.</li>
                      <li>You cannot commit to drawing between lessons. The feedback only works if you submit.</li>
                      <li>You are not ready to pay anything at all. Do the free lessons first.</li>
                    </ul>
                  </div>
                </div>
              </section>

              {/* 07 ------------------------------------------------------ */}
              <section className="aaa-section" aria-labelledby="aaa-faq">
                <p className="aaa-kicker">07 · Questions</p>
                <h2 className="aaa-h2" id="aaa-faq">
                  The things people ask us before signing up.
                </h2>

                <div className="aaa-faq">
                  {FAQS.map((f) => (
                    <details key={f.q}>
                      <summary>{f.q}</summary>
                      <div>
                        <p>{f.a}</p>
                      </div>
                    </details>
                  ))}
                </div>
              </section>

              {/* 08 ------------------------------------------------------ */}
              <section className="aaa-cta" aria-labelledby="aaa-start">
                <p className="aaa-kicker" style={{ color: "rgba(250,248,245,0.6)" }}>
                  08 · Start here
                </p>
                <h2 className="aaa-h2" id="aaa-start">
                  Two free lessons. Draw the first one tonight.
                </h2>
                <p className="aaa-prose" style={{ color: "rgba(250,248,245,0.76)", marginTop: 16 }}>
                  A front-facing female face, then a body that actually balances. Submit both and a
                  Japanese instructor marks them. If the teaching does not land, you have lost an
                  evening and no money.
                </p>
                <div className="aaa-actions">
                  <a
                    className="aaa-btn"
                    href={AAA_LINKS.taster}
                    target="_blank"
                    rel="sponsored noopener noreferrer"
                  >
                    Get the free taster course
                  </a>
                  <a
                    className="aaa-btn aaa-btn--ghost"
                    href={AAA_LINKS.allCourses}
                    target="_blank"
                    rel="sponsored noopener noreferrer"
                  >
                    Browse every course
                  </a>
                </div>

                <a
                  className="aaa-banner-strip"
                  href={AAA_LINKS.home}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                  style={{ maxWidth: 800 }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/partners/anime-art-academy/wide-banner-green.webp"
                    alt="Anime Art Academy banner"
                    width={780}
                    height={90}
                    loading="lazy"
                    decoding="async"
                  />
                </a>
              </section>

              <p className="aaa-footnote">
                Written and edited by the OtakuNaija desk. We have not been paid for this article; we
                earn a commission only if a reader buys through our links.{" "}
                The links on this page carry our affiliate code.{" "}
                Questions about the school go to{" "}
                <a href="https://animeartacademy.com/p/contact" target="_blank" rel="noopener noreferrer">
                  Anime Art Academy
                </a>
                . Corrections to this page go to{" "}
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
