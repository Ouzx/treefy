import { cf } from "@astrojs/cloudflare/hono";
import { PURGE_TAGS_HEADER, purgeOptions } from "@orkide/api-client";
import { astro } from "astro/hono";
import { cache } from "cloudflare:workers";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { trimTrailingSlash } from "hono/trailing-slash";

import { asApi, forwardToApi } from "@/shared/lib/forward.ts";
import { onSite } from "@/shared/site.ts";

/**
 * Web Worker entry. Hono sits in front of Astro so the Worker owns every request:
 *
 * 1. Requests on the Worker's own workers.dev address (`WORKERS_DEV_HOST`) move permanently to the
 *    public origin (`site`), API calls included, so old links keep working and nothing reaches the
 *    API around the zone's WAF and rate-limiting rules.
 * 2. `/api/*` is forwarded to the API Worker through the Service Binding (same origin for the
 *    browser, no CORS, no extra network hop). When an admin write reports the cache tags it
 *    touched, the rendered pages carrying those tags are purged from this Worker's cache —
 *    Workers Cache is per Worker, so the API cannot purge them itself.
 * 3. `/dl/<what>/<os>/<arch>` and `/install.sh` go to the API too, as `/api/dl/…`: it counts the download
 *    and redirects to the file on the latest GitHub release.
 * 4. Everything else goes through the Astro pipeline (static assets, middleware, pages).
 */
const app = new Hono<{ Bindings: Env }>();

app.all("*", (c, next) => {
  const url = new URL(c.req.url);
  if (!c.env.WORKERS_DEV_HOST || url.hostname !== c.env.WORKERS_DEV_HOST) {
    return next();
  }
  // Never cached: Workers Cache keys by path alone, so a cached redirect would loop the domain.
  c.header("cache-control", "private, no-store");
  const safe = c.req.method === "GET" || c.req.method === "HEAD";
  return c.redirect(onSite(url), safe ? 301 : 308);
});

app.all("/api/*", async (c) => {
  const response = await c.env.API.fetch(forwardToApi(c.req.raw));
  const tags = response.headers.get(PURGE_TAGS_HEADER);
  if (!tags) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.delete(PURGE_TAGS_HEADER);
  if (typeof cache?.purge === "function") {
    c.executionCtx.waitUntil(cache.purge(purgeOptions(tags.split(","))));
  }
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
});

// Downloads are counted on the way to GitHub; the API answers with the redirect.
app.get("/dl/*", (c) =>
  c.env.API.fetch(forwardToApi(asApi(c.req.raw, new URL(c.req.url).pathname)))
);
app.get("/install.sh", (c) =>
  c.env.API.fetch(forwardToApi(asApi(c.req.raw, "/dl/install")))
);

// Pages only: API responses carry their own headers (and are immutable once fetched).
app.use(
  secureHeaders({
    // No `contentSecurityPolicy` here: that header is Astro's (`security.csp`, per-page hashes).
    crossOriginEmbedderPolicy: false,
    permissionsPolicy: {
      camera: [],
      geolocation: [],
      microphone: [],
      payment: [],
    },
    referrerPolicy: "strict-origin-when-cross-origin",
    strictTransportSecurity: "max-age=63072000; includeSubDomains; preload",
    xFrameOptions: "DENY",
  })
);
// `trailingSlash: "never"`: `/blog/` permanently redirects to `/blog`.
app.use(trimTrailingSlash({ alwaysRedirect: true }));
app.use(cf());
app.use(astro());

export default app;
