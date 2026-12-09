import { IBM_Plex_Mono, Instrument_Sans, Newsreader } from "next/font/google"

/**
 * Type for the Bergamo listening guide.
 *
 * Deliberately not the Anime Art Academy page's pairing: this one is an audio
 * editorial, so it borrows from printed music criticism and broadcast.
 *
 * - Newsreader: a newspaper serif with real optical sizes, for headlines and
 *   pull quotes. Reads like a listening guide, not a landing page.
 * - Instrument Sans: tight neutral UI sans for body, chips and buttons.
 * - IBM Plex Mono: episode numbers, timestamps, language tags, the console.
 */

export const radioDisplay = Newsreader({
  subsets: ["latin"],
  weight: "variable",
  style: ["normal", "italic"],
  variable: "--font-radio-display",
  display: "swap",
})

export const radioSans = Instrument_Sans({
  subsets: ["latin"],
  weight: "variable",
  variable: "--font-radio-sans",
  display: "swap",
})

export const radioMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-radio-mono",
  display: "swap",
})

export const radioFontClassName = [
  radioDisplay.variable,
  radioSans.variable,
  radioMono.variable,
].join(" ")
