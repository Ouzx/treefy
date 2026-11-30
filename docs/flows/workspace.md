# The workspace

```tree
Workspace: a pnpm monorepo run by Turborepo, with every external version in one catalog and each package a platform-agnostic library except the two Workers and the UI
├── 1. Layout → two apps and packages, linked by `workspace:*` and never added through the catalog ← see [[docs/flows/api-request]], [[docs/flows/web-request]] → ./pnpm-workspace.yaml
│   ├── The API → apps/api/package.json
│   ├── The web app → apps/web/package.json
│   ├── auth → packages/auth/package.json
│   ├── content → packages/content/package.json
│   ├── db → packages/db/package.json
│   ├── email → packages/email/package.json
│   ├── i18n → packages/i18n/package.json
│   ├── logger → packages/logger/package.json
│   ├── api-client → packages/api-client/package.json
│   ├── validators → packages/validators/package.json
│   └── ui → packages/ui/package.json
├── 2. Versions → every external dependency lives in the catalog, in strict mode; none is pinned inside a package; installs of unreviewed scripts are blocked → ./pnpm-workspace.yaml
│   ├── One lock → every package resolved together, installed frozen on CI → ./pnpm-lock.yaml
│   ├── The Astro checker → the one exception: it gets a private TypeScript 6, because it drives an API TypeScript 7 does not ship → ./.pnpmfile.cjs
│   └── The sonner patch → styles ship as a file, not a runtime style tag the CSP would block ← see [[docs/flows/skin]] → patches/sonner.patch
├── 3. Tasks → Turborepo orders build, typecheck, test, type generation and deploy, and caches what it can → ./turbo.json
├── 4. TypeScript → one strict base, with a variant for libraries, React and Workers
│   ├── The base → packages/config/tsconfig/base.json
│   ├── A library → packages/config/tsconfig/library.json
│   ├── React → packages/config/tsconfig/react.json
│   ├── A Worker → packages/config/tsconfig/worker.json
│   ├── The package → packages/config/package.json
│   └── The root's own scripts → ./tsconfig.json
├── 5. Rules → everything except the UI package runs on Workers, browsers and React Native, so no DOM or Node-only APIs there
│   ├── Unused code → Knip, with the parked shadcn set ignored → ./knip.jsonc
│   ├── Lint and format ← see [[docs/flows/commit-checks]] → ./oxlint.config.ts
│   └── Generated files are never edited → the Better Auth tables, the Paraglide output, the Wrangler types, the migrations and the skin's tokens
├── 6. Toolchain → Node from one file, the pnpm version pinned in the root manifest → `./.node-version`
├── 7. Editor → the extensions the project recommends, and format on save through Oxc
│   ├── Extensions → .vscode/extensions.json
│   └── Settings → .vscode/settings.json
└── 8. Ignored → build output, local secrets (the example file stays), test reports, design originals and generated types → ./.gitignore
```

## Layout

| Package | Runs on | Holds |
| --- | --- | --- |
| `@orkide/api` | Workers | the Hono app, the queue, the cron, the Durable Object |
| `@orkide/web` | Workers (Astro) | pages, the admin, the beacon |
| `@orkide/auth` | Workers, browsers | Better Auth and the roles |
| `@orkide/content` | everywhere | the Tiptap extensions, the renderer, slugs |
| `@orkide/db` | Workers | the schema and the client |
| `@orkide/email` | Workers | email templates |
| `@orkide/i18n` | everywhere | the messages and the runtime |
| `@orkide/logger` | Workers | structured logging |
| `@orkide/api-client` | everywhere | the typed client |
| `@orkide/validators` | everywhere | Zod schemas and limits |
| `@orkide/ui` | browsers | the skin and the kit |

The same tools' manifests and configs sit in each package: `packages/auth/tsconfig.json`, `packages/content/tsconfig.json`, `packages/db/tsconfig.json`, `packages/email/tsconfig.json`, `packages/i18n/tsconfig.json`, `packages/logger/tsconfig.json`, `packages/api-client/tsconfig.json`, `packages/validators/tsconfig.json` and `packages/ui/tsconfig.json`.

## Versions

New external dependencies go in with `pnpm --filter <pkg> add <dep>` (`--save-catalog` for a new one); internal ones are written by hand. Renovate bumps the catalog in one pull request ([[docs/flows/ci-deploy]]).

## Rules

The generated files are listed in the root rules, with the command that regenerates each.
