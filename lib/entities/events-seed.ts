/**
 * The conventions the site writes about, as `entities` rows of type `event`.
 *
 * No API carries anime events, so this list is the source. It is deliberately
 * short and hand-checked: the major events a news article is likely to name. An
 * editor adds the rest through /admin/entities, and the sync never overwrites a
 * row it did not create (see the COALESCE on summary/body_md in
 * anilist-sync.ts).
 *
 * `dateRange` states the recurring pattern and the next edition, because a
 * hardcoded "2026" ages badly: the pattern stays true and the next edition is
 * what a reader is looking for. Every link below was checked and answers 200.
 *
 * Run it with GET /api/cron/entities-sync?kinds=event.
 */

export type EventSeed = {
  name: string
  /** Recurring pattern plus the next edition, shown as the Date range fact. */
  dateRange: string
  location: string
  link: string
  aliases?: string[]
}

export const EVENT_SEED: EventSeed[] = [
  {
    name: "AnimeJapan",
    aliases: ["AJ"],
    dateRange: "Late March, annually · 27–28 March 2027",
    location: "Tokyo Big Sight, Tokyo",
    link: "https://anime-japan.jp/en/",
  },
  {
    name: "Comic Market",
    aliases: ["Comiket", "C109", "Comic Market 109"],
    dateRange: "August and December, annually · 29–31 December 2026",
    location: "Tokyo Big Sight, Tokyo",
    link: "https://www.comiket.co.jp/",
  },
  {
    name: "Anime Expo",
    aliases: ["AX"],
    dateRange: "Early July, annually · 2–5 July 2027",
    location: "Los Angeles Convention Center, Los Angeles",
    link: "https://www.anime-expo.org/",
  },
  {
    name: "Jump Festa",
    dateRange: "Mid-December, annually · 19–20 December 2026",
    location: "Makuhari Messe, Chiba",
    link: "https://www.jumpfesta.com/",
  },
  {
    name: "Anime NYC",
    dateRange: "August, annually · 26–29 August 2027",
    location: "Jacob K. Javits Convention Center, New York City",
    link: "https://animenyc.com/",
  },
  {
    name: "MCM London Comic Con",
    aliases: ["MCM London"],
    dateRange: "May and October, annually · 28–30 May 2027",
    location: "ExCeL London, London",
    link: "https://www.mcmcomiccon.com/london/en-us.html",
  },
  {
    name: "Anime Festival Asia",
    aliases: ["AFA", "AFA Singapore", "AFASG"],
    dateRange: "Late November, annually · 27–29 November 2026",
    location: "Suntec Singapore Convention & Exhibition Centre, Singapore",
    link: "https://animefestival.asia/",
  },
]
