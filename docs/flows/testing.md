# Tests and measurements

```tree
Tests: unit tests next to the code, API tests inside the Workers runtime, end-to-end tests across four screen widths, and analyses only when asked
├── 1. Unit → Vitest in each package, beside the file it covers; `pnpm test` runs them all through Turborepo
│   ├── Web → pure modules only; pages and islands are left to Playwright, with a stand-in origin for the site → apps/web/vitest.config.ts
│   ├── Types → the typed client's contract is a compile-time test → packages/api-client/package.json
│   └── The API → see the next branch
├── 2. API → tests run inside workerd with real bindings, through the Worker's own fetch handler, so the whole middleware stack runs → apps/api/vitest.config.ts
│   ├── Set-up → migrate D1 once per file, empty every table before each test → apps/api/test/setup.ts
│   ├── Helpers → a request through the Worker, a JSON call, and `signInAs(role)` with a real signed session → apps/api/test/helpers.ts
│   ├── Secrets → throwaway values in the config; Turnstile's always-pass test secret
│   └── A runtime quirk → the file-system module cache is off, or a reused worker's warm request exceeds workerd's message limit
├── 3. End to end → the web Worker's production build and an `e2e`-mode build of the API (its secrets from `.dev.vars`), served locally with the same Service Binding, driven by Playwright at 375, 768, 1440 and 2560 px ← see [[docs/flows/ci-deploy]] → apps/web/playwright.config.ts
│   ├── The pages → the list every suite walks → apps/web/e2e/pages.ts
│   ├── Signed in → a signed session cookie for the seeded owner, with no OAuth → apps/web/e2e/session.ts#signInAsOwner
│   ├── The data → fixture content and the owner, idempotent → apps/api/seed/e2e.sql
│   └── Prepared → `pnpm e2e:prepare` migrates and seeds the local database → ./package.json
├── 4. Analyses → on request only; each run is saved to the product's analysis log, and fixes wait for the owner's approval
│   ├── Accessibility → axe and horizontal scroll at the same widths → `pnpm test:a11y` ← see [[docs/flows/local-setup]]
│   ├── Lighthouse → three runs of three pages against a local copy of the edge, which compresses text as production does → apps/web/lighthouserc.json
│   ├── The local stack → both Workers on fixed ports, and a third port standing in for the edge → apps/web/scripts/preview-stack.ts
│   └── The log → docs/analysis.md
└── 5. Budgets → the client bundles have size limits, checked after a build → apps/web/.size-limit.json
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/e2e/session.ts`

## Unit

Tests that read the environment (the Worker's bindings) run in the runtime, never mocked in Node. A test of a handler goes through `request`, not a direct call.

## End to end

The preview servers are single-threaded Miniflare processes: more workers only queue requests behind each other, so the suite runs four at a time locally and two on CI, with a retry on CI.

## Analyses

Lighthouse and accessibility are analysis, not autopilot: no rule or budget is a reason to start optimising unasked (workspace rule 18). Lighthouse asserts a floor per category (accessibility and best practices 1, performance 0.9, SEO 0.92).
