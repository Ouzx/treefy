# Roadmap

```tree
Legend: ① must read
Roadmap: planned work that is intentionally out of the first release, each item mirrored as a GitHub issue
├── Observability & analytics
│   ├── #1 Sentry → error tracking for both Workers and the web client
│   ├── #2 PostHog → product analytics and feature flags, behind cookie consent
│   ├── #3 Datadog → a log drain from Workers Logs, APM through OpenTelemetry
│   └── #4 Google Analytics 4 and Meta Pixel → marketing analytics, loaded only after consent
├── ① Payments — Polar.sh (#5)
│   ├── Billing package → wraps the Polar SDK, the Better Auth Polar plugin and a verified webhook route in the API
│   ├── Products and prices → configured in Polar, entitlements exposed through RBAC permissions ← see [[docs/flows/auth]]
│   └── Sandbox first → production keys only through `cf workers secrets update`
└── Platform
    ├── #6 TypeScript 7.1 and the content mapper → type-check `.astro` files with `tsc` and drop the TypeScript 6 hook → .pnpmfile.cjs
    ├── #9 `cf` CLI migration → moved (ADR-129); left: the Workers Builds deploy commands and a first deploy → apps/api/cloudflare.config.ts
    ├── #10 Custom domain → move off `workers.dev`, enable zone features and a WAF rate-limiting rule → apps/web/cloudflare.config.ts
    ├── #11 Mobile app → `apps/mobile` with Expo, reusing the client, validators and i18n packages
    ├── #12 NLWeb and MCP endpoint → let AI agents query site content directly
    └── #16 Lighthouse 100 → SEO held at 92 and the home page's performance at 93 to 97 → apps/web/lighthouserc.json
```

Planned work that is intentionally out of the first release. Each item is mirrored as a GitHub issue (label `roadmap`) on the [Orkide roadmap board](https://github.com/users/Ouzx/projects/5).

## Observability & analytics

- [#1](https://github.com/Ouzx/orkide/issues/1) **Sentry** — error tracking for both Workers and the web client (source maps uploaded in CI).
- [#2](https://github.com/Ouzx/orkide/issues/2) **PostHog** — product analytics and feature flags (behind cookie consent).
- [#3](https://github.com/Ouzx/orkide/issues/3) **Datadog** — log drain from Workers Logs / Logpush, APM via OpenTelemetry export.
- [#4](https://github.com/Ouzx/orkide/issues/4) **Google Analytics 4 / Meta Pixel** — marketing analytics, loaded only after consent.

## Payments — Polar.sh

Issue: [#5](https://github.com/Ouzx/orkide/issues/5)

- Add `packages/billing` wrapping `@polar-sh/sdk`, the Better Auth Polar plugin (customer sync on sign-up, checkout, customer portal) and a verified webhook route in `apps/api`.
- Products and prices configured in Polar; entitlements exposed through RBAC permissions.
- Start against the Polar sandbox; production keys only via `cf workers secrets update`.

## Platform

- [#6](https://github.com/Ouzx/orkide/issues/6) **TypeScript 7.1 + `@astrojs/ts-content-mapper`** — type-check `.astro` files with `tsc` and drop the TypeScript 6 hook (ADR-016).
- [#9](https://github.com/Ouzx/orkide/issues/9) **`cf` CLI migration** — done in the repository on 2026-12-17 (ADR-129): both Workers build from `cloudflare.config.ts` through the Vite plugin 2 and the Astro adapter 15, and deploy with `cf deploy --prebuilt --mode production`. Left before the issue closes: each Worker's deploy command in the Workers Builds dashboard becomes its app's `deploy` script ([[docs/flows/ci-deploy]]), and the first deploy checks that the live-visitor Durable Object kept its storage under declarative `exports`.
- [#10](https://github.com/Ouzx/orkide/issues/10) **Custom domain** — move off `workers.dev`, enable zone features (Image transformations via URL, Cache Rules, Markdown for Agents) and a WAF rate-limiting rule. Email no longer depends on it (ADR-027).
- [#11](https://github.com/Ouzx/orkide/issues/11) **Mobile app** — `apps/mobile` with Expo, reusing `api-client`, `validators`, `i18n`.
- [#12](https://github.com/Ouzx/orkide/issues/12) **NLWeb / MCP endpoint** — let AI agents query site content directly.
- [#16](https://github.com/Ouzx/orkide/issues/16) **Lighthouse 100** — SEO is held at 92 by Lighthouse not knowing the `Content-Signal` robots directive, and the home page performance at 93-97 by its hero LCP (ADR-024).
