/**
 * Bergamo listening guide: the three free samples and the host facts, kept in
 * one module so the cards, the console panel and the structured data cannot
 * drift apart.
 *
 * Everything here is taken from Bergamo's own international guide
 * (bergamo.audio/global) and from the introduction their team sent us. No
 * episode content is described beyond its format, because we have not
 * transcribed the audio and will not guess at it.
 */

export const BERGAMO_PAGE_PATH = "/japanese-voice-actor-radio"

export const BERGAMO_LINKS = {
  global: "https://bergamo.audio/global/",
  freeVideos: "https://bergamo.audio/global/#free-videos",
  home: "https://bergamo.audio/",
  channel: "https://bergamo.audio/channel/",
  events: "https://bergamo.audio/event/",
  shop: "https://bergamo.audio/shop/",
} as const

export type VibeKey = "late-night" | "high-energy" | "banter"

export type Episode = {
  key: VibeKey
  /** Mood label the reader picks. */
  mood: string
  /** One line under the mood label. */
  moodSub: string
  youtubeId: string
  show: string
  showJp: string
  episode: string
  hosts: string
  format: string
  subtitles: string
  hasEnglish: boolean
  poster: string
  blurb: string
}

export const EPISODES: Episode[] = [
  {
    key: "late-night",
    mood: "Late-night relaxation",
    moodSub: "One voice, no rush",
    youtubeId: "NqDjnYsxBXQ",
    show: "Friday Night Chill",
    showJp: "フライデーナイトチル",
    episode: "#5",
    hosts: "Kanon Shizaki",
    format: "Solo",
    subtitles: "English subtitles",
    hasEnglish: true,
    poster: "/partners/bergamo/friday-night-chill.webp",
    blurb:
      "A relaxed solo talk show. The free first half has Japanese audio with English subtitles, which makes it the easiest of the three to start with.",
  },
  {
    key: "high-energy",
    mood: "High-energy stories",
    moodSub: "One voice, turned up",
    youtubeId: "t1HpPKd2uo8",
    show: "Honki daze! Naomi Ohzora",
    showJp: "本気だぜ！大空直美",
    episode: "#85",
    hosts: "Naomi Ohzora",
    format: "Solo",
    subtitles: "English subtitles",
    hasEnglish: true,
    poster: "/partners/bergamo/honki-daze.webp",
    blurb:
      "Naomi Ohzora hosting alone at full volume. The free first half has Japanese audio with English subtitles.",
  },
  {
    key: "banter",
    mood: "Co-host banter",
    moodSub: "Two voices, one room",
    youtubeId: "q3rp9uwkdFY",
    show: "Nanari",
    showJp: "長谷川育美・川井田夏海のなんにもしたくありません",
    episode: "#115",
    hosts: "Ikumi Hasegawa & Natsumi Kawaida",
    format: "Two hosts",
    subtitles: "Japanese only",
    hasEnglish: false,
    poster: "/partners/bergamo/nanari.webp",
    blurb:
      "Two voice actors talking to each other rather than to an audience. This free sample is in Japanese without subtitles, so it is the one to try once you can follow the rhythm.",
  },
]

export const HOSTS = [
  {
    name: "Kanon Shizaki",
    jp: "志崎樺音",
    roles: ["Rinko Shirokane, BanG Dream!", "Roselia, keyboards", "Rei Togetsu, D4DJ First Mix"],
    note: "A voice actor and musician. She also releases music under her own name, including the 2023 single prayer. On Bergamo she hosts Friday Night Chill.",
  },
  {
    name: "Naomi Ohzora",
    jp: "大空直美",
    roles: ["Sakuna, Sakuna: Of Rice and Ruin", "Hana Uzaki, Uzaki-chan", "Tamamo Cross, Umamusume"],
    note: "From Osaka Prefecture. Anime, games and narration. She draws, and she listens to comedians' radio shows, which is a fair warning for what her own show sounds like.",
  },
  {
    name: "Ikumi Hasegawa",
    jp: "長谷川育美",
    roles: ["Ikuyo Kita, BOCCHI THE ROCK!", "Übel, Frieren", "Arcueid, TSUKIHIME"],
    note: "From Tochigi Prefecture. Co-hosts with Natsumi Kawaida, which means two people who already know each other rather than an interview.",
  },
  {
    name: "Natsumi Kawaida",
    jp: "川井田夏海",
    roles: ["Akino, The Concierge", "Himari Momochi, Momochi House", "Games and dubbing"],
    note: "From Aichi Prefecture. The other half of the co-hosted show. Theatre is her off-day habit.",
  },
] as const

export const GLOSSARY = [
  {
    term: "Futsūota",
    jp: "ふつおた",
    def: "Literally ordinary mail. Listener messages with no set theme: what you ate, what you are watching, what happened on the bus. Most shows open with a batch of these.",
  },
  {
    term: "Corner",
    jp: "コーナー",
    def: "A recurring segment with its own premise, usually announced by name. One corner might collect bad puns, another asks listeners to describe a character badly. The corner names are where a show's personality lives.",
  },
  {
    term: "Su-no-koe",
    jp: "素の声",
    def: "The actor's natural speaking voice, the one they use at home, as opposed to a character voice. Half the appeal of seiyū radio is hearing that register for an hour.",
  },
  {
    term: "Chara-goe",
    jp: "キャラ声",
    def: "Character voice: the pitch, rhythm and mannerisms an actor builds for a role. Hosts switch into it on request, usually mid-sentence, which is the moment clips get cut from.",
  },
  {
    term: "Kami-kai",
    jp: "神回",
    def: "A god episode. Fan shorthand for an instalment that went so well it gets recommended to newcomers forever. Every long-running show has a few.",
  },
  {
    term: "Kōkai rokuon",
    jp: "公開録音",
    def: "A public recording, taped in front of an audience, often ticketed and sometimes streamed. Bergamo runs these regularly, which is how a radio show turns into an event.",
  },
  {
    term: "Personality",
    jp: "パーソナリティ",
    def: "The host of a Japanese radio programme, borrowed from the English word. Not a presenter reading links: the personality is expected to carry the hour as themselves.",
  },
] as const
