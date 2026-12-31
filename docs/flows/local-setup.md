# Running it locally

```tree
Local stack: both Workers run on Miniflare with local D1, R2 and queues, joined by the same Service Binding as production
├── 1. Installed → `pnpm install`, which also installs the git hooks ← see [[docs/flows/workspace]] → ./package.json
├── 2. Secrets → the API's `.dev.vars` file, from the example file; any value works locally for GitHub and email ← see [[docs/flows/auth]] → apps/api/.dev.vars.example
│   ├── Required → a 32-character secret, the origin, the owner's email, and the GitHub client id and secret
│   ├── Declared → outside production the config declares every secret and the three local values (`ENVIRONMENT`, `LOG_LEVEL`, `BETTER_AUTH_URL`), the only bindings the Vite plugin fills from `.dev.vars` → apps/api/cloudflare.config.ts
│   ├── Checked before start → a missing or incomplete file stops `dev` and `preview` with what to do; otherwise the Worker dies at boot with an opaque ZodError → apps/api/scripts/require-dev-vars.ts
│   └── Development mode → `ENVIRONMENT=development` switches the per-IP rate limits off
├── 3. Run → `pnpm dev` starts every app
│   ├── The API → on 8787, through the Cloudflare Vite plugin, in the `development` mode → apps/api/vite.config.ts
│   ├── The web app → Astro on 4321, which reaches the API through the dev registry → apps/web/package.json
│   └── The config → bindings, queues, cron, the Durable Object, rate limits, as a function of the mode → apps/api/cloudflare.config.ts
├── 4. Database → migrate the local D1 and seed it for the end-to-end run; cf keeps each app's local state in its `.cloudflare/state` ← see [[docs/flows/database]] → apps/api/package.json
├── 5. Built and served → `pnpm build`, then `pnpm e2e:prepare`, then `pnpm test:e2e` or `pnpm lighthouse`; the API's `preview` first rebuilds it in the `e2e` mode, since a production build takes no local values ← see [[docs/flows/testing]] → apps/api/package.json
└── 6. Types for bindings → the Vite plugin and `cf-typegen` (`cf workers types`) write them into the app's `.cloudflare` folder, inferred from the config's types; they are generated and not committed, and Turborepo regenerates them when the config changes ← see [[docs/flows/ci-deploy]] → apps/api/tsconfig.json
    ├── The secrets production leaves undeclared → typed by hand → apps/api/src/secrets.d.ts
    └── The API's declaration types → emitted for the client package → apps/api/tsconfig.types.json
```

## Secrets

Production secrets live in Cloudflare (`cf workers secrets update <NAME> --type secret_text`), never in git. When `dev` or `preview` starts, the Vite plugin reads `.dev.vars` (`.dev.vars.<mode>` first, if there is one) into the secrets the config declares; it never overrides a text value, which is why the config declares the local values as secrets outside production (ADR-129). A build never needs secrets, but the preview does.

`BETTER_AUTH_SECRET` needs 32 or more characters (any value locally), `BETTER_AUTH_URL` is `http://localhost:4321`, and `OWNER_EMAIL` is any address, your GitHub one if you sign in with GitHub locally. GitHub, Resend and Turnstile values may be placeholders unless you exercise those flows; Turnstile's test secret `1x0000000000000000000000000000000AA` always passes. A secret the file leaves out is only warned about at start; leave it empty instead, as the example file does.

## Run

The web Worker's own bindings (the API service, assets, the public origin) are in `apps/web/cloudflare.config.ts`; its TypeScript config is `apps/web/tsconfig.json`. `docs/operations.md` has the day-to-day notes.

## Database

A checkout from before the cf move kept its local data in Wrangler's `.wrangler/state`, in the same layout: move it once, before the first `dev`, to keep it (`mv apps/api/.wrangler/state apps/api/.cloudflare/state`).
