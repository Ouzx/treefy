# The repo

```tree
The repo: Orkide's monorepo with treefy's history merged in, treefy's parts its apps and packages beside the site's Workers (./pnpm-workspace.yaml)
│     MIT-licensed, a citation asked for, not required (./LICENSE, ./CITATION.cff); the agents' guide CLAUDE.md, AGENTS.md linking to it
├── 1. Installed → pnpm install: one lock for every package, each outside version from the catalog, the packages linked by workspace:* → ./pnpm-lock.yaml
├── 2. treefy's parts → in apps/ and packages/; the mod, the hooks and the skills at the root, the plugin's source being the repo ← see [[docs/reply]]
│     the plugin's manifest: its name, version, license and the mod's state (.claude-plugin/plugin.json)
│   ├── The core → parse, tidy, diff, tree docs, links, symbols and the review, platform-agnostic: git and files come in through its Io → packages/core/package.json
│   │     the code in its own types, no Node's (packages/core/tsconfig.json); its tests on Node, with an Io of their own (packages/core/test/tsconfig.json)
│   │     each test file's fixture repos removed after it (packages/core/test/clean.ts)
│   ├── The look → the design tokens the app and the site both import, in rem, the app holding 16px a rem (packages/look/tokens.css, packages/look/marks.css) → packages/look/package.json
│   ├── The CLI → the treefy command, run by Bun: bun apps/cli/treefy.ts → apps/cli/package.json
│   │     from a plain clone too, the plugin's: Bun links the packages through the paths of its tsconfig, no node_modules needed (apps/cli/tsconfig.json)
│   │     or one binary for each OS, the app inside it, compiled by Bun: pnpm --filter @treefy/cli build:bin ← see [[docs/release]] → apps/cli/build-bin.ts
│   │     its verbs each a module beside its test, what two use in shared/, treefy.ts parsing and dispatching (ADR-105) (apps/cli/treefy.ts, apps/cli/shared/repo.ts)
│   │     treefy diff <before> <after>: a diff block for each tree that changed, its trees each fenced block's, or the whole file's (apps/cli/verbs/diff.ts#compare, apps/cli/verbs/diff.ts#trees)
│   │     treefy doc add, doc edit and section set: a tree doc written through treefy, its tree, title or a section's words, checked, then its flags (apps/cli/verbs/doc.ts#docOf, apps/cli/verbs/doc.ts#sectionOf) ← see [[docs/agents]]
│   │     treefy doc merge: the tree docs a merge or a rebase left in conflict, merged by their nodes and staged; what both sides changed is left, named, and so is a doc that isn't as git left it, someone's work begun (ADR-179, apps/cli/verbs/doc.merge.ts#mergeHere, apps/cli/verbs/doc.merge.ts#asGitLeft)
│   │     treefy init: a repo with no tree doc gets its root tree, a first flow and the store; whether the treefy plugin is on (apps/cli/verbs/init.ts#initOf) ← see [[docs/agents]]
│   │     treefy clean and remove: the store kept, what's stale listed and deleted with --yes, the store removed once confirmed (apps/cli/verbs/clean.ts#cleanOf, apps/cli/verbs/clean.ts#removeOf) ← see [[docs/notes]]
│   └── The app → treefy app: the server over git and gh, and the Preact app it serves ← see [[docs/web]]
│         Git and the files on disk, as the server and the CLI reach them (apps/local/shared/io.ts)
├── 3. Tested → Vitest on Node in every package, a few workers each, as turbo runs them all at once (packages/core/vitest.config.ts, apps/local/vitest.config.ts)
│     a test fails by the code alone, on no machine for being slow or busy: one that holds what it does to a time holds the work of its own thread, beside some that's always the same (packages/core/test/fixture.ts#cost)
│     the app's speed budget alone goes by the clock, the middle of ten reads with ten times to spare (apps/local/budget.test.ts)
│     what comes when it comes, as a watcher's word, is waited for five times as long on CI (packages/core/test/fixture.ts#slow)
│     the CLI's tests run it in Bun (apps/cli/vitest.config.ts); the mod's through claude plugin test, pnpm test:mod (./package.json)
│     pnpm check, pnpm typecheck, pnpm test and pnpm build: turbo runs each package's own, Orkide's beside treefy's
│     before each push the git hooks run CI's steps here, each whatever failed before it, as `pnpm checks` does by hand: lint, the catalog, knip, typecheck, test with coverage, build, size; the app's look and speed when what it's built from changed since they passed; the mod's tests and typecheck where claude is (./lefthook.yml, ./scripts/app-checks.sh, ./scripts/mod-checks.sh)
│     the treefy packages' tests with coverage, each with thresholds just under today's numbers (packages/core/vitest.config.ts, apps/cli/vitest.config.ts, apps/local/vitest.config.ts)
│     on CI, one backstop job, a clean install, build and test, for a hook skipped; the site's end-to-end run by hand on a local stack (./.github/workflows/ci.yml, ./.github/actions/local-stack/action.yml)
│     linted and formatted by Ultracite on Orkide's rules, some off for treefy's folders, each with its reason (./oxlint.config.ts)
│     commits in Conventional Commits, their scopes the packages', the mod's and the repo's own (./commitlint.config.ts)
│     unused files and dependencies found by knip, told the mod's entries and the words the CLI's tests run (./knip.jsonc)
│     treefy's Markdown left as written: Oxfmt's printer breaks its tables and its fences in fences (./oxfmt.config.ts)
└── 4. Orkide's merges → Orkide's main merged into an integration branch, a merge commit, never a squash; who wins in each area ← see [[docs/decisions]] → ./pnpm-workspace.yaml
```

The app's files that other docs name by symbol only, whole, for a change outside those symbols:

- `apps/local/app/shared/appwin.ts`
- `apps/local/app/modules/review/picked.ts`
- `apps/local/app/shared/editor.ts`
- `apps/local/app/shared/intent.ts`
- `apps/local/app/shared/keys.ts`
- `apps/local/app/shared/layers.ts`
- `apps/local/app/shared/outlineOf.ts`
- `apps/local/app/modules/perf/timer.ts`
- `apps/local/app/shared/prs.ts`
- `apps/local/app/shared/shiki.ts`
- `apps/local/app/shared/sound.ts`
- `apps/local/app/shared/tree.ts`
- `apps/local/app/shared/weigh.ts`
- `apps/local/app/shared/words.ts`
- `apps/local/app/shared/Crumbs.tsx`
- `apps/local/app/shared/FileSide.tsx`
- `apps/local/app/modules/perf/Perf.tsx`
- `apps/local/app/shared/outline.ts`
- `apps/local/app/shared/where.ts`
- `apps/local/modules/app/assets.ts`
- `apps/local/build.ts`
- `apps/local/shared/emoji.ts`
- `apps/local/modules/app/open.ts`

## The CLI

Bun stays the runtime of the CLI and the local server: `bun apps/cli/treefy.ts`, and `bun --hot` in dev. It is not their test runner, and the code calls none of its APIs, so the tests run them on Node through Vitest, and the CLI's own tests start it in Bun.

## treefy's parts

The plugin installs from the repo itself (`.claude-plugin/marketplace.json`'s source is `./`), so `mod/`, `hooks/`, `skills/` and `.claude-plugin/` stay at the root. The mod imports the core by its relative path (`packages/core/src`), as Claude Code loads it with no packages installed; `pnpm test:mod` copies those four folders and the core's source to a temporary folder and runs `claude plugin test` there. The PR body is the core's (`packages/core/src/body.ts`), as the CLI writes it and the app reads it; how a review prints stays the CLI's (`apps/cli/shared/body.ts`).

## Orkide's merges

treefy takes Orkide's `main` as the workspace's `sync-upstream` skill does: fetched from the local Orkide checkout into `upstream/main`, merged into `wt/sync-upstream` with `git merge --no-ff`, checked, then merged into `main`. Never a squash or a rebase: the next merge starts from this one's history.

- **Last merged:** Orkide `d5d50b4` (2026-12-18): the dependency update, the bundle budget, the move to the cf CLI (ADR-129, Orkide's ADR-049) and the remote-import fix. No range was recorded with `-s ours`.
- **treefy wins:** its site (the landing, its pages, `brand.ts`, `capture.ts`, `media.ts`, the README and its pictures), its CI (one backstop job, ADR-114), its tree docs (Orkide's code facts carried into them), its decision log (Orkide's ADRs renumbered), and every Cloudflare name, id, domain and value in `apps/api/cloudflare.config.ts` and `apps/web/cloudflare.config.ts`.
- **Kept dropped:** what treefy removed stays removed: the blog, portfolio and contact pages and their docs, the owner setup token (`SETUP_TOKEN`, Orkide's ADR-043), the derive script, Turnstile's site key, Orkide's README photographs, and the catalog entries only those used (`feed`, `@tiptap/react`, `@tiptap/extensions`).
- **Orkide wins:** fixes, helpers, packages and tooling (`turbo.json`, `knip.jsonc`'s entries, the scripts in `apps/api/scripts`, `renovate.json`), with treefy's own lines kept inside them.
- **The catalog:** Orkide's, plus treefy's own entries (`preact`, `@preact/signals`, `shiki`, `marked`, `@vitest/coverage-v8` pinned to Vitest's version). After a catalog change, rebuild the lock from scratch and check that pnpm installed one variant each of `drizzle-orm` and `hono`.
- **The cf config:** the API's secrets outside production are the keys of `apps/api/.dev.vars.example`, and `src/secrets.d.ts` types the same ones; production declares only `BETTER_AUTH_SECRET` and `OWNER_EMAIL`, which stands for Orkide's `ADMIN_EMAILS` and `CONTACT_INBOX_EMAIL` (ADR-172). The queue keeps treefy's batch of 10 (it draws no link previews).
