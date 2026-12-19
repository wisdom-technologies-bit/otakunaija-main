import { Caveat, Noto_Sans, Plus_Jakarta_Sans, Shippori_Mincho } from "next/font/google"

/**
 * Three-tier editorial type for the Anime Art Academy feature.
 *
 * 1. Plus Jakarta Sans for body and UI: geometric, studio-grade, not sterile.
 * 2. Shippori Mincho for headlines: a Japanese print serif, closer to a manga
 *    tankobon title page than to a SaaS landing page.
 * 3. Caveat for the red-pen margin notes, used sparingly and rotated.
 *
 * Noto Sans is loaded for the small amount of Japanese marginalia. Only the
 * Latin subset is pulled here (kana are rendered by the system CJK fonts named
 * in the --font-jp fallback stack in aaa.css) so the page keeps a small font
 * payload and no layout shift: next/font self-hosts, preloads and sets
 * size-adjust fallbacks.
 *
 * This was Noto Sans JP. Google returns 248 @font-face ranges for that family
 * even with `subsets: ["latin"]`, and Turbopack's font import map cannot resolve
 * them ("next/font/google queries have exactly one entry"), which failed the
 * Enzonic build with 248 module-not-found errors. Noto Sans is the same Latin
 * design with a single range, and the Japanese glyphs already came from the
 * system CJK stack, so nothing visible changes.
 */

export const aaaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: "variable",
  variable: "--font-aaa-sans",
  display: "swap",
})

export const aaaDisplay = Shippori_Mincho({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-aaa-display",
  display: "swap",
})

export const aaaJapanese = Noto_Sans({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-aaa-jp",
  display: "swap",
})

export const aaaHand = Caveat({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-aaa-hand",
  display: "swap",
})

export const aaaFontClassName = [
  aaaSans.variable,
  aaaDisplay.variable,
  aaaJapanese.variable,
  aaaHand.variable,
].join(" ")
