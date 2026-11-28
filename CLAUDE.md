# treefy

treefy is a PR and codebase review toolset for agentic development: a repo's flows kept as tree docs (plain-text trees, `├──` `└──` `│`) beside the code they explain, a review that reads a change by those flows and flags what doesn't match, and the tools around it. What it is and how people use it is in [README.md](README.md), the tree format in [FORMAT.md](FORMAT.md), where it is going in [the plan](design/plan.md), and the decisions and status in [design/](design/README.md). To continue earlier work, start from the hand-off, [design/handoff.md](design/handoff.md).

The repository (`Ouzx/treefy`, private) is derived from **Orkide** (ADR-036): Orkide's monorepo with treefy's history merged in, Orkide the `upstream` remote with push disabled. treefy lives in the workspace `orkide-solutions` as its submodule `treefy`, and keeps its git folder in its checkout (absorbed into the workspace's `.git/modules/`, treefy's overlap check would flag every change). Commit and push here first; the workspace's root records the new pointer only when the user asks.

## Map

```text
treefy: Orkide's monorepo, treefy's parts its apps and packages beside the site's Workers
├── packages/core/ → @treefy/core: parse, tidy, diff, tree docs, links, symbols and the review, platform-agnostic (packages/core/src/index.ts)
│     git and files come in through its Io; its tests and the fixture repos they make in packages/core/test/
├── apps/cli/ → @treefy/cli: treefy diff, files, docs, review, check, web, notes and tour (apps/cli/treefy.ts); the PR body (apps/cli/body.ts)
├── apps/local/ → @treefy/local: treefy web, the server over git and gh (server.ts, data.ts, notes.ts, snapshot.ts, io.ts) and the Preact app (app/)
├── apps/vscode/ → @treefy/vscode: the VS Code extension
├── .claude-plugin/, hooks/, mod/ → the Claude Code mod: trees in replies, and the review pane; the plugin installs from the repo itself
├── skills/ → the treefy skill, and sloth's one source (~/.agents/skills/sloth links to skills/sloth)
├── apps/web/, apps/api/, packages/* → Orkide's Astro and Hono Workers and their packages, as treefy-web and treefy-api; the landing page comes here
├── docs/ → treefy's flows as tree docs under the root tree docs/index.md, beside Orkide's docs (decisions.md, operations.md, …)
└── design/ → treefy's design, version by version; the hand-off; two demo pages
```

`apps/desktop` (Rust) is being built on its own branch and will join as an app of its own.

## Which rules hold where

- **`apps/web`, `apps/api` and Orkide's packages** follow the workspace root's `CLAUDE.md`: its stack and its rules (feature modules, derived types, Paraglide strings, RFC 9457 errors, opt-in HTTP caching, `@orkide/logger`, pages a pure function of their URL, the hashed CSP, analysis on request). Keep their layout and `@orkide/*` names so Orkide's fixes keep merging: `git fetch upstream`, merge `upstream/main` into an integration branch, a merge commit, never a squash or a rebase. treefy's Cloudflare resources don't exist yet: every `TODO-treefy-*` value in the wrangler files is filled in when they are created for the first deploy, never by pointing at Orkide's. No `--remote` wrangler command. The site is in English only, without a prefix (ADR-037).
- **treefy's parts** (`packages/core`, `apps/cli`, `apps/local`, `apps/vscode`, `mod/`, `skills/`) keep treefy's own rules, below. Orkide's Paraglide, CSP, edge-caching and logger rules don't apply to them: the CLI writes to the console, the local app has its own strings, stylesheet and server. Ultracite lints and formats them with the Orkide rules that don't fit turned off for their folders, each with its reason (`oxlint.config.ts`); treefy's Markdown (the tree docs, `FORMAT.md`, `design/`, `skills/`) is left as written (`oxfmt.config.ts`).
- **Everything** uses the workspace's tooling: pnpm with the strict catalog (outside versions in `pnpm-workspace.yaml`, internal ones `"@treefy/core": "workspace:*"` by hand), Vitest, turbo, Ultracite, Conventional Commits through commitlint (scopes: the package names, as `core`, `cli`, `local`, `vscode`, `web`, `api`, plus `agents`, `ci`, `deps`, `docs`, `release`, `repo`).

## Bun's role

Bun is the runtime that runs the CLI and the local server (`bun apps/cli/treefy.ts …`, `bun --hot` in dev), and will compile the CLI into one binary later. It is not the test runner, and the code calls none of its APIs (`Bun.*`, `bun:test`, `HTMLRewriter`): the tests run on Node through Vitest, the CLI's own tests start it in Bun, and the code uses `node:` APIs (the server is `node:http`, behind a small adapter to fetch's `Request` and `Response`). Bun links treefy's packages through the `paths` of `apps/cli/tsconfig.json` and `apps/local/tsconfig.json`, so the CLI runs from a plain clone with no `node_modules`, as the plugin's skill runs it; keep those paths, and the mod's relative import of `packages/core/src`, working.

## Commands

| Command | What it runs |
| --- | --- |
| `pnpm install` | Every package, Orkide's and treefy's, from one lock |
| `pnpm check` / `pnpm fix` | Ultracite (oxlint and Oxfmt) over the repo; run the tests again after a fix |
| `pnpm typecheck` | tsc in every package |
| `pnpm test` | Vitest in every package, through turbo: the core's, the CLI's, the local app's, the extension's, Orkide's |
| `pnpm --filter @treefy/core test` (or `cli`, `local`, `vscode`) | One package's tests |
| `pnpm test:mod` | The mod's tests, through `claude plugin test` on a temporary copy |
| `pnpm build` | Every package: the local app into `apps/local/dist` (Vite), the extension into `apps/vscode/dist`, the Workers |
| `bun apps/cli/treefy.ts review` | The flags of what changed: a branch's own commits, else the uncommitted changes; `review commit:HEAD~1..HEAD` after a commit |
| `bun apps/cli/treefy.ts web` | The local app on 127.0.0.1:8733, built first when its build is older than its code |
| `cd apps/local && pnpm dev` | The local app in dev: `bun --hot server.ts --dev`, the UI's source through Vite with hot reload |
| `bun apps/local/snapshot.ts --out page.html <repo>` | A snapshot page, after `pnpm build` in `apps/local` |
| `pnpm dev` | Every app's dev server, Orkide's Workers included |

## Rules

- The tree docs under `docs/` are treefy's docs. Read the ones that cover the code before you change it, change their nodes and sections in the same commit, and commit only once `bun apps/cli/treefy.ts review` lists no flags on treefy's code (Orkide's apps and packages have no tree docs; their changes are flagged as no node explains them). A tree in a doc stays as Tidy draws it, and each code reference names a file and symbol that exist.
- Test first: each rule of the format or of the review gets a test.
- Commit straight to `main` and push each finished piece; no pull requests. The `pre-push` hook runs typecheck and tests.
- Nothing from the user's work projects goes in this repo: no names, PR numbers or code. Samples are made up. `~/.config/treefy/repos.json` lists work repos: never copy from it.
- Ask the user before installing the plugin or the extension into their setup, and before editing `skills/sloth`.
- The local app has one stylesheet, so check that a new class name isn't taken. After a UI change, rebuild, and reload the page with a new query string.
- The extension's package is `@treefy/vscode`; `vsce` takes only a plain name, so packaging a `.vsix` needs a plain `name` in a copy of its manifest.
