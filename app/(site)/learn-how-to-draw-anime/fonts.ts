import { Caveat, Noto_Sans_JP, Plus_Jakarta_Sans, Shippori_Mincho } from "next/font/google"

/**
 * Three-tier editorial type for the Anime Art Academy feature.
 *
 * 1. Plus Jakarta Sans for body and UI: geometric, studio-grade, not sterile.
 * 2. Shippori Mincho for headlines: a Japanese print serif, closer to a manga
 *    tankobon title page than to a SaaS landing page.
 * 3. Caveat for the red-pen margin notes, used sparingly and rotated.
 *
 * Noto Sans JP is loaded for the small amount of Japanese marginalia. Only the
 * Latin subset is pulled here (a few kana are rendered by the system CJK font
 * named in the fallback stack) so the page keeps a small font payload and no
 * layout shift: next/font self-hosts, preloads and sets size-adjust fallbacks.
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

export const aaaJapanese = Noto_Sans_JP({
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
