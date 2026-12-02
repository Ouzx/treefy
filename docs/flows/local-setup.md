# Running it locally

```tree
Local stack: both Workers run on Miniflare with local D1, R2 and queues, joined by the same Service Binding as production
├── 1. Installed → `pnpm install`, which also installs the git hooks ← see [[docs/flows/workspace]] → ./package.json
├── 2. Secrets → the API's `.dev.vars` file, from the example file; any value works locally for email; GitHub may stay empty, and then nobody signs in locally ← see [[docs/flows/auth]] → apps/api/.dev.vars.example
│   ├── Required → a 32-character secret and the origin
│   ├── Checked before start → a missing or incomplete file stops `dev` and `preview` with what to do; otherwise the Worker dies at boot with an opaque ZodError → apps/api/scripts/require-dev-vars.ts
│   └── Development mode → `ENVIRONMENT=development` switches the per-IP rate limits off
├── 3. Run → `pnpm dev` starts every app
│   ├── The API → on 8787, through the Cloudflare Vite plugin → apps/api/vite.config.ts
│   ├── The web app → Astro on 4321, which reaches the API through the dev registry → apps/web/package.json
│   └── The config → bindings, queues, cron, the Durable Object, rate limits → apps/api/wrangler.jsonc
├── 4. Database → migrate the local D1 and seed it for the end-to-end run ← see [[docs/flows/database]] → apps/api/package.json
├── 5. Production build → `pnpm build`, then `pnpm e2e:prepare`, then `pnpm test:e2e` or `pnpm lighthouse` ← see [[docs/flows/testing]]
└── 6. Types for bindings → `cf-typegen` writes `worker-configuration.d.ts` from the Wrangler files and the API's `.dev.vars.example`; it is generated and not committed, and Turborepo reruns it when either changes ← see [[docs/flows/ci-deploy]] → apps/api/tsconfig.json
    └── The API's declaration types → emitted for the client package → apps/api/tsconfig.types.json
```

## Secrets

Production secrets live in Cloudflare (`wrangler secret put`), never in git. The Vite plugin copies `.dev.vars` into the API's build output, so a build never needs secrets but the preview does.

`BETTER_AUTH_SECRET` needs 32 or more characters (any value locally) and `BETTER_AUTH_URL` is `http://localhost:4321`. GitHub may stay empty (then the admin is closed locally, [[docs/flows/auth]]); Resend and Turnstile values may be placeholders unless you exercise those flows; Turnstile's test secret `1x0000000000000000000000000000000AA` always passes.

## Run

The web Worker's own bindings (the API service, assets, the public origin) are in `apps/web/wrangler.jsonc`; its TypeScript config is `apps/web/tsconfig.json`. `docs/operations.md` has the day-to-day notes.
