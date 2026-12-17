# CI and deploy

```tree
Legend: ① must read
① CI and deploy: every push and pull request runs one backstop job, the heavy checks being the git hooks' (ADR-114); a push to main deploys each Worker through Workers Builds
├── 1. Setup → one composite action installs the pinned Node and pnpm and the frozen lockfile, shared by every job → .github/actions/setup/action.yml
├── 2. Jobs → one backstop job, cancelling an older run of the same ref, with read-only permissions and an optional Turborepo remote cache → .github/workflows/ci.yml
│   ├── Build and test → a clean install, then every package's build and tests, for a pre-push hook skipped with --no-verify ← see [[docs/flows/testing]]
│   ├── Lint, typecheck and size → the pre-push hook's, before anything leaves the machine ← see [[docs/flows/commit-checks]]
│   └── e2e → by hand: `pnpm e2e:prepare`, then `pnpm test:e2e`, against a local stack, with Playwright's Chromium
│       └── The local stack → throwaway secrets, a forced rebuild so a cached build's missing `.dev.vars` cannot fail it, then migrate and seed → .github/actions/local-stack/action.yml
├── 3. Deploy → a push to `main` builds each Worker, with watch paths per app; the API's build command, set in the Workers Builds dashboard (ADR-020), runs the remote migrations first ← see [[docs/flows/database]]
│   ├── Manually → build, then `deploy` in the app; the API's `deploy` does not migrate, so run `db:migrate:remote` first → ./turbo.json
│   └── Workers → the API has no public address, the web Worker owns the domain ← see [[docs/flows/web-request]] → apps/api/wrangler.jsonc
├── 4. Dependencies → Renovate groups the catalog into one pull request, and keeps TypeScript, Vitest, Cloudflare Vite plugin and Astro adapter majors back until their blockers clear (the last two wait for the `cf` move, Orkide roadmap #9) → ./renovate.json
├── 5. Contributing → the issue forms and the pull request checklist
│   ├── Bug → .github/ISSUE_TEMPLATE/bug.yml
│   ├── Feature → .github/ISSUE_TEMPLATE/feature.yml
│   ├── No blank issues → .github/ISSUE_TEMPLATE/config.yml
│   └── The checklist → .github/pull_request_template.md
└── 6. What to know → production values and the day-to-day commands are in the operations doc → docs/operations.md
```

## Jobs

| Where | Runs | When |
| --- | --- | --- |
| pre-push hook | `pnpm check`, `sherif`, the i18n build and `knip`, typecheck, test with coverage, build, `pnpm size`; the app's look and speed when `apps/local` changed | each push, in order, stopping at the first that fails |
| CI, Build and test | a clean install, `turbo run build test` | each push to `main` and each pull request |
| By hand | `pnpm e2e:prepare` then `pnpm test:e2e` | as the site's flows change |

## Deploy

Task dependencies are in `turbo.json`: a build, typecheck and test first run the dependencies' builds, `cf-typegen` and the declaration types; `deploy` waits for build, typecheck and test. The ADR log (`docs/decisions.md`) records why the setup is so.
