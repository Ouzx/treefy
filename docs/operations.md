# Operations

```tree
Legend: ① must read
Operations: how treefy.ouzx.me runs in production, how to run it locally, what waits on the owner and the day-to-day work
├── Production → treefy.ouzx.me on the ouzx.me zone, its Workers and its own Cloudflare resources → apps/web/cloudflare.config.ts, apps/api/cloudflare.config.ts
├── Local setup ← see [[docs/flows/local-setup]] → apps/api/.dev.vars.example
├── Claude Code on the web → cloud sessions start from the orkide-solutions workspace, whose docs folder has an `agent-setup.md` for them
├── Pending production setup → what waits on the owner; none is set to a placeholder, the API starts without them
│   ├── 1. ① GitHub sign-in → an OAuth App, both secrets set on Dec 1, so `/admin` signs in → packages/auth/src/server.ts
│   ├── 2. ① `ANALYTICS_API_TOKEN` → set on Dec 1, so the stats page reads → apps/api/src/modules/stats/analytics.ts
│   └── 3. `RESEND_API_KEY` → optional, only if a mail is ever added back (ADR-027) → apps/api/src/shared/mailer.ts
├── The preview's snapshots → rebuilt and uploaded at each release by one command ← see [[docs/publish-previews]] → scripts/preview/publish.sh
├── ① Day to day → deploys, migrations, secrets and the remote cache
│   ├── Deploys → from `main` through Workers Builds, one build per Worker; manually the API first, then the web; production builds only (ADR-129) → apps/api/package.json
│   ├── Remote migrations → the API's Workers Builds command runs them before every deploy; a manual `deploy` does not → apps/api/package.json
│   ├── ① Backups → cf has no D1 export, and Wrangler's refuses the database once the search migration's FTS5 table exists; the restore path is D1 Time Travel, which rolls back the whole database → packages/db/migrations/20261202015933_search/migration.sql
│   ├── Secrets → `cf workers secrets update <NAME> --type secret_text` inside `apps/api`, never in git; production declares only `BETTER_AUTH_SECRET` and `OWNER_EMAIL` (ADR-129, ADR-172) → apps/api/cloudflare.config.ts
│   ├── Content in and out as Markdown → `pnpm content:import <dir>` and `pnpm content:export <dir>`, local unless `--remote` (Orkide's ADR-042); treefy keeps no documents, so it has nothing to move today → apps/api/scripts/content.ts
│   └── Turborepo Remote Cache → the repo secret `TURBO_TOKEN` and the variable `TURBO_TEAM` → .github/workflows/ci.yml
└── Rate limiting is approximate → soft abuse damping, not a guarantee → apps/api/src/core/middleware/rate-limit.ts
```

## Production

Production is `https://treefy.ouzx.me` (first deployed on 2026-11-29): the web Worker `treefy-web` serves it as its custom domain on the `ouzx.me` zone (`domains` in `apps/web/cloudflare.config.ts`), and its workers.dev address `https://treefy-web.ouzx.workers.dev` redirects there (`WORKERS_DEV_HOST`; as on every Orkide site, a page already in the Worker's cache is served on either host, since Workers Cache keys by path). The API Worker `treefy-api` has no public address (no workers.dev, no preview URLs, ADR-035) and is reached only through the Service Binding: the browser only talks to web, and `/api/*` is forwarded. Decisions behind this setup: ADR-019 to ADR-021, the preview's in ADR-041; the security gates in code and at the edge are in `security.md`.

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

Copy `apps/api/.dev.vars.example` to `.dev.vars` in `apps/api` and run `pnpm dev`; the steps, the required values and the checks are in [[docs/flows/local-setup]]. treefy adds nothing of its own: the site's Workers run as Orkide's do.

## Claude Code on the web

Cloud sessions start from the `orkide-solutions` workspace; see the `agent-setup.md` in its docs folder.

## Pending production setup

The site, the stats beacon, the downloads and the preview work without these; each one waits on the owner. None is set to a placeholder: the API starts without them (GitHub sign-in stays off, no mail is sent, stats read as empty).

1. **GitHub sign-in** (needed to sign in to `/admin`; set on 2026-12-01): an **OAuth App** (GitHub -> Settings -> Developer settings -> OAuth Apps -> New), not a GitHub App, which shares the verified email sign-in checks only with an extra permission. Homepage `https://treefy.ouzx.me`, callback `https://treefy.ouzx.me/api/auth/callback/github` (update both whenever the public origin changes). Then, from `apps/api`:
   ```bash
   pnpm exec cf workers secrets update GITHUB_CLIENT_ID --type secret_text
   pnpm exec cf workers secrets update GITHUB_CLIENT_SECRET --type secret_text
   ```
   Both, or sign-in stays off. The first sign-in with the `OWNER_EMAIL` address creates the `owner` account (sign-up is otherwise closed); add a passkey afterwards.
2. **`ANALYTICS_API_TOKEN`** (needed to read the stats page; set on 2026-12-01): create an API token with _Account Analytics: Read_ on this account, then `pnpm exec cf workers secrets update ANALYTICS_API_TOKEN --type secret_text` from `apps/api`. Events are written from the first visit on; only reading them waits for the token.
3. **`RESEND_API_KEY`** (optional): nothing sends mail since the contact page went. Set it (`pnpm exec cf workers secrets update RESEND_API_KEY --type secret_text` from `apps/api`) only if a mail is ever added back (ADR-027).

## The preview's snapshots

`https://treefy.ouzx.me/try/<sample>` serves `<sample>.html` under `previews/` in `treefy-media` (ADR-041); the samples are whatever is uploaded there: `hyper-sync` and, since v0.1.0, `treefy` itself. `/try` itself serves `try.html` under `previews/`, the page the hero's Try opens: the public samples, github.com/Ouzx/treefy-samples, a workspace of four small projects with their PRs, tours, pre-reviews, merge order and a review session's made-up notes (ADR-050). `ouzx-me` is no longer linked; its old upload stays until it is deleted (below). At each release, rebuild and upload them with one command from the repo's root, naming the sample repos' clones (each a scratch clone with its tree docs and PRs; their snapshots are kept beside them, never in git). hyper-sync's PRs went with its scratch repo on Nov 30, so its changes show as branches. A page's ages count from the visitor's clock, so the samples look older until the page is built again:

```bash
scripts/preview/publish.sh [--no-upload] [--notes] [--try <clone>]... <out-dir> <clone>...
# today, from a worktree in the workspace's worktrees/, with S=../.prototypes/treefy-samples:
# scripts/preview/publish.sh --notes --try $S/treefy-samples $S/snapshots $S/hyper-sync $S/treefy
# (treefy is a fresh clone of the public repo, gh repo clone Ouzx/treefy, made again at each release; --no-upload builds and checks only)
```

It builds the local app, snapshots each repo named last (`apps/local/snapshot.ts`, its PRs read through `gh`) and the `--try` repos together, refuses a page that holds a path or a token of the machine, and uploads each as `previews/<repo folder>.html`, the `--try` page as `try.html`. The samples' clone is made again at each release, its old folder moved away first: `bun scripts/preview/samples.ts ../.prototypes/treefy-samples` clones them and puts what treefy knows of them, from their own `store/`, into its git folder. `--notes` publishes the notes of every repo named, so none of the others' clones may hold a review session of yours (`.git/treefy/sessions`). The upload alone purges the cached preview pages, within seconds (the bucket's event notification reaches the API's queue consumer, which purges the `previews` tag; it logs `preview snapshot changed`). A new sample is a new upload; its link on the landing page is a code change. To take one down: `pnpm exec cf r2 objects delete previews/<sample>.html --bucket-name treefy-media` from `apps/api`.

## Day to day

- Deploys happen from `main` through Workers Builds (one build per Worker, watch paths per app: `apps/<app>/*`, `packages/*` and the workspace files, never Markdown or `docs/`); other branches upload a version without a public URL. Build `pnpm turbo run build --filter=@orkide/<app>...`; deploy `pnpm --filter @orkide/api run db:migrate:remote && pnpm --filter @orkide/api run deploy` for the API, `pnpm --filter @orkide/web run deploy` for the web. Manual deploy: the same two commands, API first. Each app's `deploy` is `cf deploy --prebuilt --mode production`, which refuses a build recorded in another mode, such as the `e2e` build a local preview leaves (ADR-129); never a bare `cf deploy --prebuilt`, which skips that check. Other branches upload with `pnpm --filter @orkide/<app> exec cf workers versions create --prebuilt --mode production`.
- Backups: cf has no D1 export, and from the deploy that applies `20261202015933_search` Wrangler's refuses treefy's database (D1 cannot export a database holding an FTS5 virtual table). Restoring is D1 Time Travel (`cf d1 time-travel restore`), which rolls back the whole database to a point in time.
- Remote migrations: `pnpm --filter @orkide/api db:migrate:remote`. The API's build command in the Workers Builds dashboard runs it before every deploy (ADR-020); `package.json`'s `build` and `deploy` don't, so run it first before a manual deploy.
- Secrets: `pnpm exec cf workers secrets update <NAME> --type secret_text` inside `apps/api` (it asks for the value); values never go in git. Production declares only `BETTER_AUTH_SECRET` and `OWNER_EMAIL` in `cloudflare.config.ts`, so a deploy refuses to run without them and keeps every other secret (ADR-129). Set: `BETTER_AUTH_SECRET` (generated at the first deploy; changing it signs everyone out and resets the day's visitor hashes) and `OWNER_EMAIL` (who may sign up, and where contact mail goes; ADR-172). `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` (an OAuth App's) and `ANALYTICS_API_TOKEN` since 2026-12-01. Pending: optionally `RESEND_API_KEY` (above). `ENVIRONMENT`, `LOG_LEVEL` and `BETTER_AUTH_URL` are text values in production's config (`apps/api/cloudflare.config.ts`), and secrets from `.dev.vars` in every other mode.
- Turborepo Remote Cache in CI: set repo secret `TURBO_TOKEN` and variable `TURBO_TEAM`.

## Rate limiting is approximate

The `RATE_LIMIT_*` bindings are Workers Rate Limiting: counters are local to one Cloudflare location, cached per isolate, permissive and eventually consistent (the docs say it is "intentionally designed to not be used as an accurate accounting system"). On 2026-10-02 bursts of 14 and 40 invalid POSTs to `/api/contact` on workers.dev, all served from FRA with `cf-connecting-ip` present and the limiter code deployed, returned 422 and never 429. Treat the binding as soft abuse damping, not a guarantee. Contact abuse is bounded by Turnstile; for a hard limit add a WAF rate-limiting rule once a custom domain exists (issue #10). Open question: why 40 sequential requests from one IP in one location did not trip a 10/60s limit.
