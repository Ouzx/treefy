import { cf } from "@astrojs/cloudflare/hono";
import {
  PREVIEW_CSP_HEADER,
  PURGE_TAGS_HEADER,
  purgeOptions,
} from "@orkide/api-client";
import { baseLocale } from "@orkide/i18n";
import { previewSampleSchema } from "@orkide/validators/preview";
import { astro } from "astro/hono";
import { cache } from "cloudflare:workers";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { trimTrailingSlash } from "hono/trailing-slash";

import { policy, withBanner } from "@/modules/preview/banner.ts";
import { asApi, asVisitor, forwardToApi } from "@/shared/lib/forward.ts";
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
 * 3. `/dl/<what>/<os>/<arch>`, `/install.sh` and `/install.ps1` go to the API too, as `/api/dl/…`: it counts the
 *    download and redirects to the file on the latest GitHub release.
 * 4. `/try/<sample>` is a preview: a sample repo's snapshot page from the API (`/api/previews/<sample>`, cached there for
 *    every visitor and purged when a snapshot is uploaded), sent with the snapshot's own CSP, and counted as `preview_open`
 *    on its way. A banner goes on top as it streams through, which the policy lets in by its hashes. This Worker never
 *    caches it, so every open is counted; an unknown sample is the site's 404.
 * 5. Everything else goes through the Astro pipeline (static assets, middleware, pages).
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
app.get("/install.ps1", (c) =>
  c.env.API.fetch(forwardToApi(asApi(c.req.raw, "/dl/install-ps1")))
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
// `/try` itself is the snapshot named `try`: the samples the hero opens, in one page, switched inside the app
app.get("/try/:sample?", async (c, next) => {
  const sample = c.req.param("sample") ?? "try";
  if (!previewSampleSchema.safeParse(sample).success) {
    return next();
  }
  const url = new URL(c.req.url);
  const api = (path: string, init?: RequestInit) =>
    c.env.API.fetch(forwardToApi(new Request(new URL(path, url), init)));
  const response = await api(
    `/api/previews/${sample}?locale=en`,
    asVisitor(c.req.raw)
  );
  const csp = response.headers.get(PREVIEW_CSP_HEADER);
  if (!(response.ok && csp)) {
    await response.body?.cancel();
    return next();
  }
  // Counted as the beacon counts a click, with the visitor's address, agent and country, so bots stay out.
  const headers = new Headers(c.req.raw.headers);
  headers.set("content-type", "application/json");
  c.executionCtx.waitUntil(
    api("/api/track", {
      body: JSON.stringify({
        detail: sample,
        name: "preview_open",
        path: url.pathname,
        type: "event",
      }),
      cf: c.req.raw.cf,
      headers,
      method: "POST",
    })
  );
  return new Response(withBanner(response, baseLocale).body, {
    headers: {
      "cache-control": "private, max-age=60",
      "content-security-policy": await policy(csp),
      "content-type": "text/html; charset=utf-8",
    },
  });
});
// `trailingSlash: "never"`: `/blog/` permanently redirects to `/blog`.
app.use(trimTrailingSlash({ alwaysRedirect: true }));
app.use(cf());
app.use(astro());

export default app;
