import type { MetadataRoute } from "next"

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Private areas: also marked noindex on the pages themselves.
        disallow: ["/api/", "/contributor", "/contributors/join", "/contributors/verify"],
      },
    ],
    sitemap: "https://otakunaija.name.ng/sitemap.xml",
    host: "https://otakunaija.name.ng",
  }
}
