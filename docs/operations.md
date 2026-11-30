# Operations

```tree
Legend: ① must read
Operations: how treefy.ouzx.me runs in production, how to run it locally, what waits on the owner and the day-to-day work
├── Production → treefy.ouzx.me on the ouzx.me zone, its Workers and its own Cloudflare resources → apps/web/wrangler.jsonc, apps/api/wrangler.jsonc
├── Local setup ← see [[docs/flows/local-setup]] → apps/api/.dev.vars.example
├── Claude Code on the web → cloud sessions start from the orkide-solutions workspace, whose docs folder has an `agent-setup.md` for them
├── Pending production setup → what waits on the owner; none is set to a placeholder, the API starts without them
│   ├── 1. GitHub OAuth app → to sign in to `/admin`, with both secrets set → packages/auth/src/server.ts
│   ├── 2. `ANALYTICS_API_TOKEN` → to read the stats page → apps/api/src/modules/stats/analytics.ts
│   └── 3. `RESEND_API_KEY` → optional, only if a mail is ever added back (ADR-027) → apps/api/src/shared/mailer.ts
├── The preview's snapshots → rebuilt and uploaded at each release by one command ← see [[docs/publish-previews]] → scripts/preview/publish.sh
├── ① Day to day → deploys, migrations, secrets and the remote cache
│   ├── Deploys → from `main` through Workers Builds, one build per Worker; manually the API first, then the web → apps/api/package.json
│   ├── Remote migrations → the API build runs them before every deploy → apps/api/package.json
│   ├── Secrets → `wrangler secret put <NAME>` inside `apps/api`, never in git; the vars are in apps/api/wrangler.jsonc
│   └── Turborepo Remote Cache → the repo secret `TURBO_TOKEN` and the variable `TURBO_TEAM` → .github/workflows/ci.yml
└── Rate limiting is approximate → soft abuse damping, not a guarantee → apps/api/src/core/middleware/rate-limit.ts
```

## Production

Production is `https://treefy.ouzx.me` (first deployed on 2026-11-29): the web Worker `treefy-web` serves it as its custom domain on the `ouzx.me` zone (`routes` in `apps/web/wrangler.jsonc`), and its workers.dev address `https://treefy-web.ouzx.workers.dev` redirects there (`WORKERS_DEV_HOST`; as on every Orkide site, a page already in the Worker's cache is served on either host, since Workers Cache keys by path). The API Worker `treefy-api` has no public address (no workers.dev, no preview URLs, ADR-035) and is reached only through the Service Binding: the browser only talks to web, and `/api/*` is forwarded. Decisions behind this setup: ADR-019 to ADR-021, the preview's in ADR-041; the security gates in code and at the edge are in `security.md`.

Own resources, all on the account that holds the `ouzx.me` zone (`55e0c641ab2a26144df0acd1b4ce3371`), none shared with Orkide, ouzx.me or AbanTCon:

| Resource | Name | Id |
| --- | --- | --- |
| Workers | `treefy-api`, `treefy-web` | tags `44cab5d883734b14bf0d81a911420035`, `695b4939220345d5aa33a2afcd0a56eb` |
| D1 | `treefy` (binding `DB`) | `961fa951-6422-43d5-9b66-e29db65d3807` |
| R2 | `treefy-media` (binding `MEDIA`): `media/` for uploads, `previews/` for the preview's snapshots |  |
| R2 event notification | `previews/`, object created or deleted → queue `treefy-jobs` (purges the preview pages) | rule `1fcea849-add6-442b-aeca-e9ad22a141ab` |
| Queues | `treefy-jobs`, dead letters to `treefy-jobs-dlq` | `8fc8a926898f4af08016bda31e199e8a`, `4cd09808ca954b7f96fc4ab1b9a642b3` |
| Flagship | app `treefy`: `live-visitors` on, `contact-form` off | `8992daab-c528-4803-a312-43fc115bf97d` |
| Analytics Engine | dataset `treefy_events` (made by its first write) |  |
| Rate limits | namespaces 4001 (API) and 4002 (strict) |  |
| Durable Object | `LiveVisitors`, made by the API's deploy |  |
| Cron | one trigger, `*/5 * * * *` |  |
| Workers Builds | `Ouzx/treefy`, each Worker: `main` deploys, other branches upload a version | connection `7a2b90b5-c097-4a58-ad3b-30e34223697e` |

No Turnstile widget: nothing public takes a form since the contact page went, so the API has no `TURNSTILE_SITE_KEY` and no `TURNSTILE_SECRET_KEY`.

## Local setup

1. `pnpm install`, then create `.dev.vars` in `apps/api` from `apps/api/.dev.vars.example`. `BETTER_AUTH_SECRET` needs 32+ characters (any value locally); `BETTER_AUTH_URL` is `http://localhost:4321`; GitHub, Resend and Turnstile values may be placeholders unless you exercise those flows (Turnstile's test secret `1x0000000000000000000000000000000AA` always passes). Set `ENVIRONMENT=development` (this also switches the per-IP rate limits off).
2. `pnpm dev` for the live stack. For the production build: `pnpm build`, `pnpm e2e:prepare` (migrates and seeds the local D1), then `pnpm test:e2e` / `pnpm lighthouse`.
3. The file is copied into the API build output, so a missing or incomplete `.dev.vars` makes the Worker fail at boot with a ZodError. `pnpm dev` and `pnpm preview` in `apps/api` check it first and say what is missing; builds themselves never need secrets (production secrets live in Cloudflare).

## Claude Code on the web

Cloud sessions start from the `orkide-solutions` workspace; see the `agent-setup.md` in its docs folder.

## Pending production setup

The site, the stats beacon, the downloads and the preview work without these; each one waits on the owner. None is set to a placeholder: the API starts without them (GitHub sign-in stays off, no mail is sent, stats read as empty).

1. **GitHub OAuth app** (needed to sign in to `/admin`): GitHub -> Settings -> Developer settings -> OAuth Apps -> New. Homepage `https://treefy.ouzx.me`, callback `https://treefy.ouzx.me/api/auth/callback/github` (update both whenever the public origin changes). Then, from `apps/api`:
   ```bash
   pnpm exec wrangler secret put GITHUB_CLIENT_ID
   pnpm exec wrangler secret put GITHUB_CLIENT_SECRET
   ```
   Both, or sign-in stays off. The first sign-in with an `ADMIN_EMAILS` address creates the `owner` account (sign-up is otherwise closed); add a passkey afterwards.
2. **`ANALYTICS_API_TOKEN`** (needed to read the stats page): create an API token with _Account Analytics: Read_ on this account, then `pnpm exec wrangler secret put ANALYTICS_API_TOKEN` from `apps/api`. Events are written from the first visit on; only reading them waits for the token.
3. **`RESEND_API_KEY`** (optional): nothing sends mail since the contact page went. Set it (`pnpm exec wrangler secret put RESEND_API_KEY` from `apps/api`) only if a mail is ever added back (ADR-027).

## The preview's snapshots

`https://treefy.ouzx.me/try/<sample>` serves `<sample>.html` under `previews/` in `treefy-media` (ADR-041); the samples are whatever is uploaded there: `hyper-sync` and, since v0.1.0, `treefy` itself, which the landing's examples open. `/try` itself serves `try.html` under `previews/`, the page the hero's Try opens: `hyper-sync` and `tea-timer` (the app's tour sample) in one snapshot, switched inside the app (ADR-050). `ouzx-me` is no longer linked; its old upload stays until it is deleted (below). At each release, rebuild and upload them with one command from the repo's root, naming the sample repos' clones (each a scratch clone with its tree docs and PRs; their snapshots are kept beside them, never in git):

```bash
scripts/preview/publish.sh [--no-upload] [--try <clone>]... <out-dir> <clone>...
# today, from a worktree in the workspace's worktrees/, with S=../.prototypes/treefy-samples:
# scripts/preview/publish.sh --try $S/hyper-sync --try $S/tea-timer $S/snapshots $S/hyper-sync $S/treefy
# (treefy is a fresh clone of the public repo, gh repo clone Ouzx/treefy, made again at each release; --no-upload builds and checks only)
```

It builds the local app, snapshots each repo named last (`apps/local/snapshot.ts`, its PRs read through `gh`) and the `--try` repos together, refuses a page that holds a path or a token of the machine, and uploads each as `previews/<repo folder>.html`, the `--try` page as `try.html`. The tea-timer clone is the app's tour sample made as a repo: `bun scripts/preview/tea-timer.ts ../.prototypes/treefy-samples` makes it (once; `apps/local/sample.ts` builds it there and keeps it), its agent's tour in its git folder. The upload alone purges the cached preview pages, within seconds (the bucket's event notification reaches the API's queue consumer, which purges the `previews` tag; it logs `preview snapshot changed`). A new sample is a new upload; its link on the landing page is a code change. To take one down: `pnpm exec wrangler r2 object delete treefy-media/previews/<sample>.html --remote` from `apps/api`.

## Day to day

- Deploys happen from `main` through Workers Builds (one build per Worker, watch paths per app: `apps/<app>/*`, `packages/*` and the workspace files, never Markdown or `docs/`); other branches upload a version without a public URL. Build `pnpm turbo run build --filter=@orkide/<app>...`; deploy `pnpm --filter @orkide/api run db:migrate:remote && pnpm --filter @orkide/api run deploy` for the API, `pnpm --filter @orkide/web run deploy` for the web. Manual deploy: the same two commands, API first.
- Remote migrations: `pnpm --filter @orkide/api db:migrate:remote` (the API build runs it before every deploy).
- Secrets: `wrangler secret put <NAME>` inside `apps/api`; values never go in git. Set: `BETTER_AUTH_SECRET` (generated at the first deploy; changing it signs everyone out and resets the day's visitor hashes). Pending: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ANALYTICS_API_TOKEN`, optionally `RESEND_API_KEY` (above). `ENVIRONMENT`, `LOG_LEVEL` and `BETTER_AUTH_URL` are vars in `apps/api/wrangler.jsonc`.
- Turborepo Remote Cache in CI: set repo secret `TURBO_TOKEN` and variable `TURBO_TEAM`.

## Rate limiting is approximate

The `RATE_LIMIT_*` bindings are Workers Rate Limiting: counters are local to one Cloudflare location, cached per isolate, permissive and eventually consistent (the docs say it is "intentionally designed to not be used as an accurate accounting system"). On 2026-10-02 bursts of 14 and 40 invalid POSTs to `/api/contact` on workers.dev, all served from FRA with `cf-connecting-ip` present and the limiter code deployed, returned 422 and never 429. Treat the binding as soft abuse damping, not a guarantee. Contact abuse is bounded by Turnstile; for a hard limit add a WAF rate-limiting rule once a custom domain exists (issue #10). Open question: why 40 sequential requests from one IP in one location did not trip a 10/60s limit.
