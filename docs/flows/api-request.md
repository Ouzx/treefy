# A request through the API

```tree
Legend: ① must read
A request through the API: the web Worker forwards /api/* over a Service Binding, and the API Worker runs it through one middleware stack to a module's handler (apps/api/src/app.ts)
├── 1. Arrives → the API has no public address, so every request comes from the web Worker ← see [[docs/flows/web-request]] → apps/api/src/index.ts
│     the same Worker also exports the queue consumer, the cron handler and the presence Durable Object
├── 2. Context → request id, async context, Server-Timing, a logger of its own, and the visitor's language → apps/api/src/core/middleware/context.ts#requestContext
│   ├── Typed → the per-request values handlers read through `c.var`, and the bindings → apps/api/src/core/env.ts#AppEnv
│   └── Language → `?locale=`, then the `PARAGLIDE_LOCALE` cookie, then Accept-Language, then English ← see [[docs/flows/i18n]]
├── 3. no-store by default → a response nobody marked cacheable is `private, no-store` ← see [[docs/flows/http-cache]] → apps/api/src/core/cache.ts#noStoreByDefault
├── 4. ① Security → strict headers, an Origin check on form writes (JSON writes rely on no CORS), a 256 KB body cap → apps/api/src/core/middleware/security.ts#security
│   └── Uploads → `/api/admin/media` takes its own, larger cap ← see [[docs/flows/media]]
├── 5. ETag → every response but `/api/live/*`, whose stream must not be buffered → apps/api/src/app.ts
├── 6. ① Sign-in → `/auth/*` is throttled hard and handed to Better Auth ← see [[docs/flows/auth]] → apps/api/src/app.ts
├── 7. ① Throttle and session → the per-IP limit, then the visitor's user and session, or none → apps/api/src/core/middleware/rate-limit.ts#rateLimit
│   └── Session → the cookie cache first, D1 only on a miss → apps/api/src/core/middleware/auth.ts#session
├── 8. Route → a module's router matches the path; its schema validates the input
│   ├── Router → one per module, failing validation as one `validation_failed` problem → apps/api/src/core/factory.ts#createRouter
│   ├── Guard → `requirePermission` checks the role before the handler runs ← see [[docs/flows/auth]] → apps/api/src/core/middleware/auth.ts#requirePermission
│   ├── Handler → the module's service, then its repository → apps/api/src/app.ts
│   └── Modules → system, live, post, project, taxonomy, media, contact, site, stats, preview
├── 9. Answer → the JSON the route's schema describes, or an RFC 9457 problem ← see [[docs/flows/errors]]
├── 10. Logged → one access line with status and duration, at the level the status asks for ← see [[docs/flows/logging]]
└── 11. Described → the OpenAPI document and its reference page, built once per isolate → apps/api/src/core/openapi.ts#registerOpenApi
      what the routes promise is the contract the typed client reads ← see [[docs/flows/types-contract]]
```

Whole files, for a change outside the symbols the nodes name:

- `apps/api/src/core/middleware/context.ts`
- `apps/api/src/core/cache.ts`
- `apps/api/src/core/env.ts`
- `apps/api/src/core/middleware/security.ts`
- `apps/api/src/core/middleware/rate-limit.ts`
- `apps/api/src/core/middleware/auth.ts`
- `apps/api/src/core/factory.ts`
- `apps/api/src/core/openapi.ts`

## Arrives

The web Worker forwards `/api/*` through the `API` Service Binding (`apps/web/src/worker.ts`). The API Worker has neither a workers.dev address nor preview URLs, so the Service Binding is its only door (ADR-035). Locally the same two Workers run on Miniflare joined the same way ([[docs/flows/local-setup]]).

The Worker's entry (`apps/api/src/index.ts`) exports three handlers and one class: `fetch` (this flow), `queue` ([[docs/flows/jobs]]), `scheduled` ([[docs/flows/scheduled]]) and `LiveVisitors` ([[docs/flows/live-visitors]]).

## Context

The order matters: the request id comes first (an incoming `x-request-id` is kept), then `contextStorage()` so any code can reach the request with `getContext()` (the cache purge does), then timing, the logger and the language. The language middleware shares Paraglide's cookie, so the API and the web app always agree on it.

## Security

| Layer | What it does |
| --- | --- |
| Secure headers | A CSP that denies everything (the API's one HTML page, the Scalar reference at `/api/docs`, has its scripts blocked by it and renders blank), `frame-ancestors 'none'`, HSTS, same-site resource policy |
| CSRF | A form-type write (urlencoded, multipart, plain text) must carry the site's own `Origin` (`BETTER_AUTH_URL`) or `Sec-Fetch-Site: same-origin`; a JSON write is not checked, and is safe only because the API sends no CORS headers, so a cross-site JSON request fails its preflight |
| Body limit | `DEFAULT_BODY_LIMIT_BYTES` (256 KB) except the upload path, which sets its own |

## Throttle and session

`rateLimit(binding, scope)` keys a Workers Rate Limiting binding by client IP and scope. Two bindings exist: `RATE_LIMIT_API` for all traffic and `RATE_LIMIT_STRICT` for all of `/api/auth/*` (sign-in, sign-out, passkeys, sessions), uploads and the contact form (limits in `apps/api/cloudflare.config.ts`).

| Request | Counted? |
| --- | --- |
| A visitor's, with `cf-connecting-ip` | Yes |
| The web Worker's own render, with no IP | No: counting them would pool every render under one key |
| A render whose URL the visitor chose (a slug, a cursor) | Yes: the web Worker passes the visitor's IP (`asVisitor`) |
| Local development (`ENVIRONMENT=development`) | No: the dev server, the e2e suite and Lighthouse share one IP |

The limits are soft: the binding is approximate (see `docs/operations.md`).

## Route

A module owns its routes, its service and its repository, each in a file of its own under `apps/api/src/modules`. Routes are `createRoute` objects, so one declaration gives the validation, the handler's types, the OpenAPI entry and the typed client. `idParams`, `slugParams`, `localeQuery`, `json` and `problems` are the shared pieces (`apps/api/src/core/responses.ts`).

## Modules

| Module | Flow |
| --- | --- |
| system (`/health`, `/flags`) | [[docs/flows/feature-flags]] |
| live | [[docs/flows/live-visitors]] |
| post, project | [[docs/flows/publishing]] |
| taxonomy | [[docs/flows/taxonomy]] |
| media | [[docs/flows/media]] |
| contact | [[docs/flows/contact]] |
| site | [[docs/flows/site-content]] |
| stats, with the downloads | [[docs/flows/analytics]], [[docs/downloads]] |
| preview | [[docs/try]] |

## Described

`registerOpenApi` serves the OpenAPI document (`openapi.json` under `/api`; it is generated once per isolate; only its `servers` entry follows the request) and a Scalar reference at `/api/docs`. It registers the session cookie as the `session` security scheme, and names the recursive rich-text node so the generator emits a `$ref` instead of expanding it forever.
