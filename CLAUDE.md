# treefy

treefy is a PR and codebase review toolset for agentic development: a repo's flows kept as tree docs (plain-text trees, `├──` `└──` `│`) beside the code they explain, a review that reads a change by those flows and flags what doesn't match, and the tools around it. What it is and how people use it is in [README.md](README.md), the tree format in [FORMAT.md](FORMAT.md), where it is going in [the plan](design/plan.md), and the decisions and status in [design/](design/README.md). To continue earlier work, start from the hand-off, [design/handoff.md](design/handoff.md).

**The mission:** your agents write the code, you review it. What every change to treefy is measured by is the node Who it is for in [docs/index.md](docs/index.md): read it before you add anything.

The repository (`Ouzx/treefy`, public under MIT since v0.1.0) is derived from **Orkide** (ADR-036): Orkide's monorepo with treefy's history merged in, Orkide the `upstream` remote with push disabled. treefy lives in the workspace `orkide-solutions` as its submodule `treefy`, and keeps its git folder in its checkout. Commit and push here first; the workspace's root records the new pointer only when the user asks.

## Map

```tree
treefy: Orkide's monorepo, treefy's parts its apps and packages beside the site's Workers
├── packages/core/ → @treefy/core: parse, tidy, diff, tree docs, links, symbols and the review, platform-agnostic (packages/core/src/index.ts)
│     git and files come in through its Io; its tests and the fixture repos they make in packages/core/test/
├── apps/cli/ → @treefy/cli: every command (apps/cli/commands.ts), each in apps/cli/verbs/, and treefy mcp, which serves the same ones; a command returns what it says and never prints
├── apps/local/ → @treefy/local: the app, treefy app: the server over git and gh and the Preact app (app/), shown in a browser's app window
│     each in feature modules: a module's files, tests and styles in modules/<name>/, what two or more use in shared/ (ADR-105)
│     the entry points stay at the top: server.ts (the HTTP adapter and the dispatch), snapshot.ts, sample.ts, build.ts, icons.ts; app/main.tsx, app/store.ts, app/styles.css
├── .claude-plugin/, hooks/, mod/ → the Claude plugin: the trees in Claude's replies, drawn in its desktop and phone apps; the plugin installs from the repo itself
├── skills/ → the treefy skill, which the plugin carries
├── apps/web/, apps/api/, packages/* → Orkide's Astro and Hono Workers and their packages, as treefy-web and treefy-api: the landing page and the previews at treefy.ouzx.me
├── docs/ → every doc is a tree doc under the root tree docs/index.md: treefy's flows, Orkide's in docs/flows/, and the records (decisions.md, operations.md, media-prompts.md, …)
└── design/ → treefy's design history as tree docs, version by version, attached by design/README.md; the hand-off; two demo pages
```

## Which rules hold where

- **`apps/web`, `apps/api` and Orkide's packages** follow the workspace root's `CLAUDE.md`: its stack and its rules (feature modules, derived types, Paraglide strings, RFC 9457 errors, opt-in HTTP caching, `@orkide/logger`, pages a pure function of their URL, the hashed CSP, analysis on request). Keep their layout and `@orkide/*` names so Orkide's fixes keep merging: `git fetch upstream`, merge `upstream/main` into an integration branch, a merge commit, never a squash or a rebase. treefy's Cloudflare resources are its own, listed in `docs/operations.md`; never point a binding at Orkide's, ouzx.me's or AbanTCon's. `main` deploys through Workers Builds; run a cf command against production (without `--local`) only when the owner asks for that change. The site is in English only, without a prefix (ADR-037).
- **treefy's parts** (`packages/core`, `apps/cli`, `apps/local`, `mod/`, `skills/`) keep treefy's own rules, below. Orkide's Paraglide, CSP, edge-caching and logger rules don't apply to them: the CLI writes to the console, the local app has its own strings, stylesheet and server. Ultracite lints and formats them with the Orkide rules that don't fit turned off for their folders, each with its reason (`oxlint.config.ts`); treefy's Markdown (the tree docs under `docs/` and `design/`, `FORMAT.md`, `skills/`) is left as written (`oxfmt.config.ts`).
- **Everything** uses the workspace's tooling: pnpm with the strict catalog (outside versions in `pnpm-workspace.yaml`, internal ones `"@treefy/core": "workspace:*"` by hand), Vitest, turbo, Ultracite, Conventional Commits through commitlint (scopes: the package names, as `core`, `cli`, `local`, `web`, `api`, plus `agents`, `ci`, `deps`, `docs`, `mod`, `release`, `repo`).

## Bun's role

Bun is the runtime that runs the CLI and the local server (`bun apps/cli/treefy.ts …`, `bun --hot` in dev), and will compile the CLI into one binary later. It is not the test runner, and the code calls none of its APIs (`Bun.*`, `bun:test`, `HTMLRewriter`): the tests run on Node through Vitest, the CLI's own tests start it in Bun, and the code uses `node:` APIs (the server is `node:http`, behind a small adapter to fetch's `Request` and `Response`). Bun links treefy's packages through the `paths` of `apps/cli/tsconfig.json` and `apps/local/tsconfig.json`, so the CLI runs from a plain clone with no `node_modules`; keep those paths, and the mod's relative import of `packages/core/src`, working.

## Commands

| Command | What it runs |
| --- | --- |
| `pnpm install` | Every package, Orkide's and treefy's, from one lock |
| `pnpm check` / `pnpm fix` | Ultracite (oxlint and Oxfmt) over the repo; run the tests again after a fix |
| `pnpm typecheck` | tsc in every package |
| `pnpm test` | Vitest in every package, through turbo: the core's, the CLI's, the local app's, Orkide's; treefy's with coverage and its thresholds |
| `pnpm --filter @treefy/core test` (or `cli`, `local`) | One package's tests |
| `pnpm checks` | Everything the pre-push hook runs, each step whatever failed before it: once, after the last edit and before the push, which then replays what passed |
| `pnpm --filter @treefy/local test:visual` / `test:speed` | The app's heavy checks, never in CI: by the pre-push hook when `apps/local`, `packages/core` or `packages/look` changed since they passed (skipped, saying why, with no Chromium or no baselines), or by hand: every view and Help at 390 to 1440 px, light and dark, nothing past the window's edge and as it looked (this machine's screenshots in `apps/local/e2e/.shots`, the first run records them); a 7,000-line card's open, scroll and fold within budget |
| `pnpm test:mod` | The mod's tests, through `claude plugin test` on a temporary copy |
| `pnpm build` | Every package: the local app into `apps/local/dist` (Vite), the Workers |
| `bun apps/cli/treefy.ts review` | The flags of what changed: a branch's own commits, else the uncommitted changes; `review commit:HEAD~1..HEAD` after a commit |
| `bun apps/cli/treefy.ts check --commit <message file>` | What the commit-msg hook runs: the flags of what's staged, each fixed or answered under "Flags answered:" |
| `bun apps/cli/treefy.ts app` | The local app on 127.0.0.1:8733, built first when its build is older than its code |
| `cd apps/local && pnpm dev` | The local app in dev: `bun --hot server.ts --dev`, the UI's source through Vite with hot reload |
| `bun apps/local/snapshot.ts --out page.html <repo>` | A snapshot page, after `pnpm build` in `apps/local` |
| `pnpm dev` | Every app's dev server, Orkide's Workers included |

## Rules

- Every doc under `docs/` and `design/` is a tree doc, reached from the root tree `docs/index.md`. They are treefy's docs, and Orkide's flows under `docs/flows/` (with Orkide's other docs) cover the site's Workers and packages (Orkide ADR-036; change them in Orkide when the change is Orkide's, here when it is treefy's own). Read the ones that name a file before you change it, and change their nodes and sections in the same commit: the commit-msg hook refuses a commit while a flag of what it holds is neither fixed nor answered in its message, under a "Flags answered:" paragraph naming the flag's place (ADR-114). A new process or record gets a tree doc, or a node and a section in the right one: a new ADR is a node plus a section in `docs/decisions.md` (ADR-053). A tree in a doc stays as Tidy draws it, and each code reference names a file and symbol that exist.
- Test first: each rule of the format or of the review gets a test.
- Commit straight to `main` and push each finished piece; no pull requests.
- The git hooks run the checks, automatic, so none waits on anyone remembering (ADR-114): pre-push runs CI's steps, every one whatever failed before it, the messages first (`pnpm --filter @orkide/i18n build`, which the lint reads), then `pnpm check`, `pnpm exec sherif`, `pnpm exec knip`, typecheck, the tests with coverage, build and `pnpm size`, the app's `test:visual` and `test:speed` when `apps/local`, `packages/core` or `packages/look` changed since they passed, and the plugin's mod tests and typecheck (`scripts/mod-checks.sh`, said and passed where `claude` isn't installed). Run `pnpm checks` after the last edit, fix all it names, then push (ADR-145). Never skip a hook, by `--no-verify` or `LEFTHOOK=0`, a tag's push included: CI is one backstop job, a clean install, build and test. After the push, check its run with `gh run list` and fix what fails; tag a version only once that run is green.
- Nothing from the user's work projects goes in this repo: no names, PR numbers or code. Samples are made up. `~/.config/treefy/repos.json` lists work repos: never copy from it.
- When you ship treefy (a release tag, or a push to `main` that deploys a new version), install that same version on the owner's PC right away: once the release workflow is done, `TREEFY_VERSION=<version> sh scripts/install.sh` from the checkout, then `claude plugin marketplace update treefy && claude plugin update treefy@treefy`. Check that `treefy --version` and the plugin both say it. That plugin is the terminal's: the desktop app loads the copy synced from the owner's claude.ai account, which follows by itself only with **Sync automatically** on there. Read its version in `~/.config/Claude/local-agent-mode-sessions/*/*/rpm/plugin_*/.claude-plugin/plugin.json`, and when it's behind, say so and ask the owner to press **Check for updates**; never call a plugin fix installed before. A running `treefy app` is replaced on its next launch; stop only its server, never the owner's Chrome. Anything else installed into their setup still needs their OK.
- The local app has one stylesheet, `app/styles.css`, its parts in the modules they dress, imported in the order the cascade needs: a new class name is global, so check it isn't taken, and a new part goes in at its place in that order. After a UI change, rebuild, and reload the page with a new query string.
