# A request through the web Worker

```tree
A page request: the web Worker owns every request, sends API calls on, and gives the rest to Astro, which routes by language and renders a page the edge can cache (apps/web/src/worker.ts)
├── 1. old address → a request on the Worker's own workers.dev host moves permanently to the public origin, API calls included, so nothing reaches the API around the zone's rules → apps/web/src/worker.ts
│   └── the target → built on the public origin with the path set, not resolved, so `//host` stays a path → apps/web/src/shared/site.ts#onSite
├── 2. the API → `/api/*` is forwarded through the Service Binding; a write's purge header is read, acted on and removed ← see [[docs/flows/api-request]], [[docs/flows/http-cache]]
├── 3. headers → pages get strict transport, frame denial, a locked-down permissions policy; the CSP is Astro's, hashed per page → apps/web/astro.config.ts
├── 4. trailing slash → `/en/blog/` redirects to `/en/blog`
├── 5. Astro → static assets, then the middleware, then the page
│   ├── the language → an unprefixed path redirects (307, never cached) to the visitor's language; a prefixed one is de-localized before routing ← see [[docs/flows/i18n]] → apps/web/src/middleware.ts#onRequest
│   ├── agents → a client that prefers `text/markdown` is rewritten to the document's Markdown alternate ← see [[docs/flows/seo-discovery]] → apps/web/src/shared/lib/markdown.ts#markdownAlternate
│   └── the locale → set on `Astro.locals` for every page → apps/web/src/env.d.ts
├── 6. the page → data comes from the API through the typed client, the layout wraps it, and the HTML is a pure function of the URL ← see [[docs/flows/pages]]
│   ├── server calls → apps/web/src/shared/lib/api.ts#orNotFound
│   ├── not found → a missing document renders the 404 sheet in the current language → apps/web/src/shared/lib/not-found.ts#notFound
│   └── errors → the 404 and 500 pages → apps/web/src/pages/404.astro
├── 7. the strict policy → no inline `style` attributes, no `define:vars` scripts, no server-rendered React form action; the one inline script is hashed into the CSP ← see [[docs/flows/skin]]
│   └── the hash → computed at build time from the theme script's text → apps/web/astro.config.ts#themeScriptHash
└── 8. built → the build's commit and its last three commits are baked in for the title block → apps/web/astro.config.ts
    └── bindings → the API Service Binding, assets, the public origin and the workers.dev host → apps/web/wrangler.jsonc
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/src/shared/site.ts`
- `apps/web/src/middleware.ts`
- `apps/web/src/shared/lib/markdown.ts`
- `apps/web/src/shared/lib/api.ts`
- `apps/web/src/shared/lib/not-found.ts`
- `apps/web/astro.config.ts`

## old address

The workers.dev address is kept only for old links: a 301 for GET and HEAD, a 308 otherwise, never cached because Workers Cache keys by path alone and a cached redirect would loop the domain. The redirect is applied before anything else, so the API cannot be reached around the zone's WAF and rate limiting (ADR-035).

## the strict policy

The CSP is `security.csp` in `apps/web/astro.config.ts`: scripts from the site and Turnstile only, frames from Turnstile only, no objects, `frame-ancestors 'none'`. Islands get translated strings as props so Paraglide stays off the client. Fonts come from Astro's font provider and are preloaded per layout.

## built

`PUBLIC_BUILD` and `PUBLIC_REVISIONS` are defined by Vite from git (or `WORKERS_CI_COMMIT_SHA` on Workers Builds); without git they are `dev` and an empty list.
