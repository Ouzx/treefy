import { defineConfig } from "@inlang/paraglide-js";

/**
 * Paths that must never be localized: API traffic (proxied to the API Worker), framework assets
 * and machine-readable endpoints that carry their own locale handling.
 */
const unlocalized = [
  "/api/:path(.*)?",
  "/_astro/:path(.*)?",
  "/_server-islands/:path(.*)?",
  "/media/:path(.*)?",
  "/og/:path(.*)?",
  "/.well-known/:path(.*)?",
  "/robots.txt",
  "/llms.txt",
  "/llms-full.txt",
  "/sitemap.xml",
  "/favicon.svg",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/manifest.webmanifest",
];

export default defineConfig({
  emitTsDeclarations: true,
  isServer: "typeof window === 'undefined'",
  outdir: "./src/paraglide",
  routeStrategies: unlocalized.map((match) => ({ exclude: true, match })),
  strategy: ["url", "baseLocale"],
  /**
   * The site serves English only, without a prefix (ADR-037). Turkish keeps its patterns so its
   * addresses are still recognised (the middleware moves them to their English page); a pattern's
   * Turkish entry comes first, since the English catch-all would match it too.
   */
  urlPatterns: [
    {
      localized: [
        ["tr", "/tr"],
        ["en", "/"],
      ],
      pattern: "/",
    },
    {
      localized: [
        ["tr", "/tr/portfolyo/:path(.*)?"],
        ["en", "/portfolio/:path(.*)?"],
      ],
      pattern: "/portfolio/:path(.*)?",
    },
    {
      localized: [
        ["tr", "/tr/iletisim"],
        ["en", "/contact"],
      ],
      pattern: "/contact",
    },
    {
      localized: [
        ["tr", "/tr/:path(.*)?"],
        ["en", "/:path(.*)?"],
      ],
      pattern: "/:path(.*)?",
    },
  ],
});
