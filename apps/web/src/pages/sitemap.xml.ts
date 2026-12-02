import type { APIRoute } from "astro";

import { cachePage } from "@/shared/lib/cache.ts";
import { absoluteUrl } from "@/shared/site.ts";

/** The site's pages: the landing page, the license and the privacy notes. */
const PAGES = ["/", "/license", "/privacy"] as const;

export const GET: APIRoute = (context) => {
  cachePage(context);
  const urls = PAGES.map(
    (path) => `<url><loc>${absoluteUrl(path)}</loc></url>`
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    { headers: { "content-type": "application/xml; charset=utf-8" } }
  );
};
