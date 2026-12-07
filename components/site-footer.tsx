import Link from "next/link"
import { CATEGORIES } from "@/lib/posts"
import { AdSlot } from "@/components/ad-slot"
import Image from "next/image"

export function SiteFooter() {
  return (
    <footer data-testid="site-footer" className="border-t border-border bg-card/40 mt-16">
      <div className="mx-auto max-w-7xl px-4 md:px-6">
        <div className="py-8">
          <AdSlot slot="footer" label="Advertisement" />
        </div>

        <div className="grid gap-10 py-12 md:grid-cols-4">
          <div className="md:col-span-2">
            <Link href="/" className="flex items-center gap-2 font-display text-xl font-bold">
              <img
                src="/logo.png"
                alt="OtakuNaija logo"
                className="h-8 w-8 rounded-md object-cover"
              />
              Otaku<span className="text-primary">Naija</span>
            </Link>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
              Nigeria&apos;s home for anime culture. We cover the latest news, reviews, and guides for every Naija
              otaku — from Shonen marathons to slice-of-life classics.
            </p>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground">Explore</h3>
            <ul className="mt-4 space-y-2 text-sm">
              <li>
                <Link href="/" className="text-muted-foreground hover:text-primary">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/blog" className="text-muted-foreground hover:text-primary">
                  Blog
                </Link>
              </li>
              <li>
                <Link href="/episodes" className="text-muted-foreground hover:text-primary">
                  Episodes
                </Link>
              </li>
              <li>
                <Link href="/about" className="text-muted-foreground hover:text-primary">
                  About
                </Link>
              </li>
              <li>
                <Link href="/contact" className="text-muted-foreground hover:text-primary">
                  Contact
                </Link>
              </li>
              <li>
                <Link href="/contributors" className="text-muted-foreground hover:text-primary">
                  Write for OtakuNaija
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground">Categories</h3>
            <ul className="mt-4 space-y-2 text-sm">
              {CATEGORIES.map((c) => (
                <li key={c}>
                  <Link
                    href={`/blog?category=${encodeURIComponent(c)}`}
                    className="text-muted-foreground hover:text-primary"
                  >
                    {c}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="border-t border-border py-6 text-sm text-muted-foreground">

  <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">

    <p>
      © {new Date().getFullYear()} OtakuNaija. All rights reserved.
    </p>

    <div className="flex flex-wrap items-center gap-5">

      <Link href="/privacy" className="hover:text-primary">
        Privacy Policy
      </Link>

      <Link href="/terms" className="hover:text-primary">
        Terms &amp; Conditions
      </Link>

      <Link href="/contact" className="hover:text-primary">
        Contact
      </Link>

      {/* Google Preferred Source */}
      <a
        href="https://www.google.com/preferences/source?q=otakunaija.name.ng"
        target="_blank"
        rel="noopener noreferrer"
      >

        <Image
          src="/google_preferred_source_badge_light_en@2x.png"
          alt="Google Preferred Source"
          width={100}
          height={32}
          className="hidden dark:block h-6 w-auto"
        />

        <Image
          src="/google_preferred_source_badge_dark_en@2x.png"
          alt="Google Preferred Source"
          width={100}
          height={32}
          className="block dark:hidden h-6 w-auto"
        />

      </a>

      {/* Simple Analytics */}
      <a
        href="https://dashboard.simpleanalytics.com/otakunaija.name.ng?utm_source=otakunaija.name.ng&utm_content=badge&affiliate=kiwed"
        referrerPolicy="origin"
        target="_blank"
        rel="noopener noreferrer"
      >
        <picture>
          <source
            srcSet="https://simpleanalyticsbadges.com/otakunaija.name.ng?mode=dark"
            media="(prefers-color-scheme: dark)"
          />
          <img
            src="https://simpleanalyticsbadges.com/otakunaija.name.ng?mode=light"
            loading="lazy"
            referrerPolicy="no-referrer"
            crossOrigin="anonymous"
            alt="Simple Analytics badge"
            className="h-6 w-auto"
          />
        </picture>
      </a>

    </div>

  </div>

  {/* RSS Links */}
  <div className="mt-5 flex flex-col items-center gap-3 border-t border-border pt-5 sm:flex-row sm:justify-center">

    <a
      href="/rss.xml"
      target="_blank"
      rel="alternate"
      type="application/rss+xml"
      className="hover:text-primary"
    >
      Blog RSS Feed
    </a>

    <a
      href="/episodes-rss.xml"
      target="_blank"
      rel="alternate"
      type="application/rss+xml"
      className="hover:text-primary"
    >
      Episodes RSS Feed
    </a>

  </div>

</div>
      </div>
    </footer>
  )
}
