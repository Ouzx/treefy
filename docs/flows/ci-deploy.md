# CI and deploy

```tree
CI and deploy: every push and pull request runs the checks in parallel; a push to main deploys each Worker through Workers Builds
├── 1. setup → one composite action installs the pinned Node and pnpm and the frozen lockfile, shared by every job → .github/actions/setup/action.yml
├── 2. jobs → a workflow runs them at once, cancelling an older run of the same ref, with read-only permissions and an optional Turborepo remote cache → .github/workflows/ci.yml
│   ├── lint → Ultracite, Sherif (catalog and range consistency), the i18n build so Knip resolves its output, then Knip for unused files and dependencies
│   ├── typecheck → every package ← see [[docs/flows/workspace]]
│   ├── test → every package ← see [[docs/flows/testing]]
│   ├── build → both Workers
│   ├── e2e → after the build, against a local stack, with Playwright's Chromium; a failure uploads its report
│   │   └── the local stack → throwaway secrets, a forced rebuild so a cached build's missing `.dev.vars` cannot fail it, then migrate and seed → .github/actions/local-stack/action.yml
│   └── size → after the build, the bundle budgets
├── 3. deploy → a push to `main` builds each Worker, with watch paths per app; the API build runs the remote migrations first ← see [[docs/flows/database]]
│   ├── manually → build, then `deploy` in the app → ./turbo.json
│   ├── Workers → the API has no public address, the web Worker owns the domain ← see [[docs/flows/web-request]] → apps/api/wrangler.jsonc
│   └── a build's revision → the commit is shown in the site's title block ← see [[docs/flows/pages]]
├── 4. dependencies → Renovate groups the catalog into one pull request, and keeps TypeScript and Vitest majors back until their blockers clear → ./renovate.json
├── 5. contributing → the issue forms and the pull request checklist
│   ├── bug → .github/ISSUE_TEMPLATE/bug.yml
│   ├── feature → .github/ISSUE_TEMPLATE/feature.yml
│   ├── no blank issues → .github/ISSUE_TEMPLATE/config.yml
│   └── the checklist → .github/pull_request_template.md
└── 6. what to know → production values and the day-to-day commands are in the operations doc → docs/operations.md
```

## jobs

| Job | Runs | Needs |
| --- | --- | --- |
| Lint | `pnpm check`, `sherif`, the i18n build, `knip` | |
| Typecheck | `pnpm typecheck` | |
| Test | `pnpm test` | |
| Build | `pnpm build` | |
| E2E | `pnpm test:e2e` | Build |
| Bundle size | `pnpm build`, `pnpm size` | Build |

## deploy

Task dependencies are in `turbo.json`: a build, typecheck and test first run the dependencies' builds, `cf-typegen` and the declaration types; `deploy` waits for build, typecheck and test. The ADR log (`docs/decisions.md`) records why the setup is so.
