# A request through the web Worker

```tree
A page request: the web Worker owns every request, sends API calls and downloads on, serves a preview under its own policy, and gives the rest to Astro, which renders a page the edge can cache (apps/web/src/worker.ts)
├── 1. Old address → a request on the Worker's own workers.dev host moves permanently to the public origin, API calls included, so nothing reaches the API around the zone's rules → apps/web/src/worker.ts
│   └── The target → built on the public origin with the path set, not resolved, so `//host` stays a path → apps/web/src/shared/site.ts#onSite
├── 2. The API → `/api/*` is forwarded through the Service Binding; a write's purge header is read, acted on and removed ← see [[docs/flows/api-request]], [[docs/flows/http-cache]]
├── 3. A download → `/dl/*`, `/install.sh` and `/install.ps1` go to the API as `/api/dl/…`, which counts it and redirects to the release ← see [[docs/downloads]] → apps/web/src/shared/lib/forward.ts#asApi
├── 4. Headers → pages get strict transport, frame denial, a locked-down permissions policy; the CSP is Astro's, hashed per page → apps/web/astro.config.ts
├── 5. A preview → `/try/<sample>` is a snapshot page with its own CSP, never cached here ← see [[docs/try]] → apps/web/src/worker.ts
├── 6. Trailing slash → `/license/` redirects to `/license`
├── 7. Astro → static assets, then the middleware, then the page
│   ├── The language → English is served at the bare path, and a Turkish address moves for good to its English page ← see [[docs/flows/i18n]] → apps/web/src/middleware.ts#onRequest
│   └── The locale → set on `Astro.locals` for every page → apps/web/src/env.d.ts
├── 8. The page → the layout wraps it, and the HTML is a pure function of the URL ← see [[docs/landing]], [[docs/site]]
│   └── Errors → the 404 and 500 pages → apps/web/src/pages/404.astro
└── 9. The strict policy → no inline `style` attributes, no `define:vars` scripts, no server-rendered React form action; the one inline script is hashed into the CSP ← see [[docs/site]]
    ├── The hash → computed at build time from the theme script's text → apps/web/astro.config.ts#themeScriptHash
    └── Bindings → the API Service Binding, assets, the public origin and the workers.dev host → apps/web/cloudflare.config.ts
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/site.ts`
- `apps/web/src/shared/lib/forward.ts`
- `apps/web/src/middleware.ts`
- `apps/web/astro.config.ts`

## Old address

The workers.dev address is kept only for old links: a 301 for GET and HEAD, a 308 otherwise, never cached because Workers Cache keys by path alone and a cached redirect would loop the domain. The redirect is applied before anything else, so the API cannot be reached around the zone's WAF and rate limiting (ADR-035).

## The strict policy

The CSP is `security.csp` in `apps/web/astro.config.ts`: scripts from the site only, no frames, no objects, `frame-ancestors 'none'`. Fonts come from Astro's font provider and are preloaded per layout.
