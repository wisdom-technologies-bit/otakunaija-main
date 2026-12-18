import { fileURLToPath } from "node:url"

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The deployed bundle has no writable <distDir>/cache, so the default handler
  // logged "Failed to update prerender cache ... mkdir /var/task/.next/cache"
  // on every ISR render. See cache-handler.js.
  cacheHandler: fileURLToPath(new URL("./cache-handler.js", import.meta.url)),
  experimental: { cpus: 1 },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
    // Remote covers we may use directly when the Cloudinary copy fails.
    // Keep in sync with ALLOWED_COVER_HOSTS in lib/news/image-hosts.ts.
    remotePatterns: [
      { protocol: "https", hostname: "www.animenewsnetwork.com" },
      { protocol: "https", hostname: "cdn.animenewsnetwork.com" },
      // Anime Corner article art (lib/news/image-hosts.ts keeps the two in sync).
      { protocol: "https", hostname: "static.animecorner.me" },
      { protocol: "https", hostname: "animecorner.me" },
      // AniList artwork for the upcoming anime cache (s4.anilist.co serves
      // every coverImage/bannerImage URL returned by graphql.anilist.co).
      { protocol: "https", hostname: "s4.anilist.co" },
      // TMDB title logos (app/api/cron/series-logos). `images.unoptimized` is on,
      // so this is documentation plus a guarantee if that ever changes.
      { protocol: "https", hostname: "image.tmdb.org" },
    ],
  },
}

export default nextConfig
