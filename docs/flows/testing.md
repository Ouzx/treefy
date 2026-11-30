# Tests and measurements

```tree
Tests: unit tests next to the code, API tests inside the Workers runtime, end-to-end tests across four screen widths, and analyses only when asked
├── 1. unit → Vitest in each package, beside the file it covers; `pnpm test` runs them all through Turborepo
│   ├── web → pure modules only; pages and islands are left to Playwright, with a stand-in origin for the site → apps/web/vitest.config.ts
│   ├── types → the typed client's contract is a compile-time test → packages/api-client/package.json
│   └── the API → see the next branch
├── 2. API → tests run inside workerd with real bindings, through the Worker's own fetch handler, so the whole middleware stack runs → apps/api/vitest.config.ts
│   ├── set-up → migrate D1 once per file, empty every table before each test → apps/api/test/setup.ts
│   ├── helpers → a request through the Worker, a JSON call, and `signInAs(role)` with a real signed session → apps/api/test/helpers.ts
│   ├── secrets → throwaway values in the config; Turnstile's always-pass test secret
│   └── a runtime quirk → the file-system module cache is off, or a reused worker's warm request exceeds workerd's message limit
├── 3. end to end → the production build of both Workers, served locally with the same Service Binding, driven by Playwright at 375, 768, 1440 and 2560 px ← see [[docs/flows/ci-deploy]] → apps/web/playwright.config.ts
│   ├── the pages → the list every suite walks → apps/web/e2e/pages.ts
│   ├── signed in → a signed session cookie for the seeded owner, with no OAuth → apps/web/e2e/session.ts#signInAsOwner
│   ├── the data → fixture content and the owner, idempotent → apps/api/seed/e2e.sql
│   └── prepared → `pnpm e2e:prepare` migrates and seeds the local database → ./package.json
├── 4. analyses → on request only; each run is saved to the product's analysis log, and fixes wait for the owner's approval
│   ├── accessibility → axe and horizontal scroll at the same widths → `pnpm test:a11y` ← see [[docs/flows/local-setup]]
│   ├── Lighthouse → three runs of three pages against a local copy of the edge, which compresses text as production does → apps/web/lighthouserc.json
│   ├── the local stack → both Workers on fixed ports, and a third port standing in for the edge → apps/web/scripts/preview-stack.ts
│   └── the log → docs/analysis.md
└── 5. budgets → the client bundles have size limits, checked after a build → apps/web/.size-limit.json
```

Whole files, for a change outside the symbols the nodes name:

- `apps/web/e2e/session.ts`

## unit

Tests that read the environment (the Worker's bindings) run in the runtime, never mocked in Node. A test of a handler goes through `request`, not a direct call.

## end to end

The preview servers are single-threaded Miniflare processes: more workers only queue requests behind each other, so the suite runs four at a time locally and two on CI, with a retry on CI.

## analyses

Lighthouse and accessibility are analysis, not autopilot: no rule or budget is a reason to start optimising unasked (workspace rule 18). Lighthouse asserts a floor per category (accessibility and best practices 1, performance 0.9, SEO 0.92).
