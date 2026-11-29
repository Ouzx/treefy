# treefy hand-off

Nov 29, 2026

## Goal

The goal is met: treefy is public at v0.1.3, with its landing page at https://treefy.ouzx.me, the preview, the CLI as one binary, and the mod raised. Later on 2026-11-29 the user dropped the desktop app and the VS Code extension (ADR-042): the app's window is a browser's app window that `treefy app` opens. v0.2.0, the CLI alone, and the plugin 0.3.0 are released, and the README and the landing page show the app (ADR-042's update). Then the app got its name and its place: `treefy app` (no more `treefy web`), installed with the CLI with a menu entry and a desktop shortcut on Linux, macOS and Windows (`install.ps1`); started from a menu with no repo it asks for one; the v0.1.x releases are deleted (ADR-043, v0.3.0 and the plugin 0.4.0). Last, the Claude plugin was cut down to two things, the trees in Claude's replies drawn in its desktop and phone apps, and the skill: the review lives in the app, and agents get treefy from the CLI or `treefy mcp` (ADR-044). Pick up from main. Done for the next session means whatever the user picks from [the plan](plan.md)'s Next, built, checked and pushed.

treefy is `~/Projects/orkide-solutions/treefy`, the submodule `treefy` of the private workspace Ouzx/orkide-solutions; its own repo is Ouzx/treefy, public. Start at the workspace's root, as its `CLAUDE.md` asks, and work inside `treefy/`; or start in `treefy/` itself. [CLAUDE.md](../CLAUDE.md) maps the repo, its commands and its rules. Where it is going is [the plan](plan.md); the decisions and status are in `design/` ([its index](README.md)).

## Context and decisions

The user's bottleneck is reviewing what agents write. treefy answers it with flows: each repo keeps its flows as tree docs, and a review starts from the flow a change touches. The first aim is effortless PR and codebase management, almost instant. The user is the only user for now.

| Rule | Since |
| --- | --- |
| Commit straight to treefy's main and push each finished piece; no PRs in treefy | 2026-11-24 |
| No work-project internals (names, PR numbers, code) in the treefy repo or its artifacts | 2026-11-24 |
| Ask before installing anything into the user's setup, or removing it, and before editing the sloth skill (its own repo, Ouzx/sloth, since 2026-11-29) | 2026-11-24 |
| A round at once: build every point of a round, then one report; no pause per piece | 2026-11-28 |
| Motion on every control, as small as it can be; the atlas moves like Obsidian's graph; reduced motion respected | 2026-11-28 |
| Local first: the web app is a showcase on 127.0.0.1, no SaaS, in a browser's app window; no desktop app or VS Code extension (ADR-042) | 2026-11-29 |
| sloth: the least code that works; self-review once at the end, before asking for a review | always |
| Reports: a tree or table first, short, changes in flow order, naming what must be read | always |

## Done so far

main holds v0.1.3 (`17a6e58`), then the browser's app window and the drop of the desktop app and the extension. Nov 28 and 29 took the plan from a web app to a shipped product, then down to one app:

```tree
treefy main, after v0.1.3, public (MIT)
├── before: the web UI's rounds one to eight, and its full reviews → design/web-ui.md, e1ddf0a to 126f370
├── step 0: an Orkide-derived pnpm monorepo in its own repo, with its history (ADR-036)
│     packages/core, apps/cli, apps/local (was web/), apps/web, apps/api; mod, skills and docs at the root
├── step 1: the landing page, https://treefy.ouzx.me → apps/web, apps/api (f0c4cb8, 67f0ff9)
│     English only (ADR-037), stats (ADR-038), the web app's skin (ADR-039), one public page (ADR-040)
│     downloads and /install.sh are counted, then redirected to GitHub releases; /admin only for stats
├── step 2: the samples got tree docs on their real mains → hyper-sync 4da0a98, ouzx-me 67506bc
│     their sample PRs are in two private scratch repos, Ouzx/treefy-sample-hyper-sync and Ouzx/treefy-sample-ouzx-me, still to delete
├── step 3: the preview → /try/hyper-sync, /try/ouzx-me, /try/treefy from R2 with their own CSP (ADR-041)
│     scripts/preview/publish.sh rebuilds and uploads them → docs/operations.md
├── the desktop app → built on plain GPUI, then dropped on 2026-11-29 at the user's call, with the VS Code extension (ADR-042)
│     it cost more than it gained: 47,857 lines of Rust re-drawing a 22,745-line Preact UI, with its own toolchain, CI and packages for five platforms
│     the app's window is a browser's app window now, one server however often treefy app starts (1489c82); the mod's Open in treefy asks that server (ebb42f4)
├── the mod, raised → M1 to M6, M8, M9; marks in the pane (1d3aa40); treefy mcp, treefy check <word> (20d0db9)
│     VS Code's agents, and any MCP client's, get the tools from treefy mcp
│     then cut down: the trees in Claude's desktop and phone apps, and the skill; the pane, the band, the tools and the hooks deleted (ADR-044)
│     and redrawn as the app draws them, in Claude's colors: rails and dots, step badges, code chips, diffs in the theme's own colors (plugin 0.5.0)
│     with one link back: Review in treefy on the desktop opens the app at the session's change, `treefy app --review` (plugin 0.6.0, CLI 0.4.0)
├── shipping → docs/release.md
│   ├── the CLI as one binary for each OS, cross-compiled on one runner; install.sh with checksums; unsigned
│   ├── public at v0.1.0, then v0.1.1, v0.1.2 and v0.1.3 for the review's fixes (cbde1a7, cc28469, 17a6e58), each with the desktop app's packages too
│   └── v0.2.0, the CLI alone (02274c9), with the plugin at 0.3.0
└── the full review (two reviewers) and three re-review rounds, ending with nothing worth fixing → docs/security.md
    ├── the local API needs a per-run key: a cookie, a Bearer, a key file only you read; the browser opens through a 0600 redirect page, or the bare address for a snap browser (b7146de, 0de1d75, 4d7ca3c)
    ├── a working tree's file is read only inside the caller's root, links resolved (283e371); a hunk's line can't smuggle a section; core.fsmonitor is off (32fde08)
    └── search streams and cancels (a7fbc7d); the watcher keeps folder watches and opens its event stream once they are set (b831df9); the connect panic is fixed (6a5fe05, 8b43db2)
```

## Side sessions

None are running. The earlier ones (reviews, design system, Zed research, borrow, ideas) are archived; their results are in [web-ui.md](web-ui.md), [future.md](future.md), [borrow.md](borrow.md) and [ideas.md](ideas.md).

## Remaining work

Steps 0 to 5 of [the plan](plan.md) are done, and the desktop app and the extension are dropped. Nothing else is in flight. What is left:

1. **Released on 2026-11-29:** v0.2.0, the CLI alone, then v0.3.0, the CLI and the app with their installers; the v0.1.x releases and tags are deleted. On the user's machine, the CLI 0.2.0 replaced the desktop app (its menu entry now runs `treefy app`, its `treefy://` handler is gone), the VS Code extension is uninstalled and the plugin is 0.3.0.
2. **Yours to do:**
   - a GitHub OAuth app, with `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` as secrets, so `/admin` signs in (steps in [docs/operations.md](../docs/operations.md));
   - an `ANALYTICS_API_TOKEN`, so the stats page reads;
   - delete the two scratch repos (`gh auth refresh -s delete_repo`, then `gh repo delete`);
   - the two demo PRs on the work repos from Nov 25, unchanged;
   - the plugin on your machine, which keeps the pane and the tools until it is updated (an agent asks before updating it).
3. **Later, in the plan:** telemetry; signing, if ever. Starting agents from treefy is out of the plan.
4. **Notes the reviews left, not fixed:** four writers of the session file can lose a note in a one-round-trip race.
5. **Untested on a real snap:** snap browser detection.
6. **Older limits, from the web UI's reviews,** still open if they bite: a parent moved forward with `reset --hard` drops its child from the stack; branches named `docs`, `web` or `test` drop out of the PR atlas; a repo with no commit shows only an error; `z` undoes in whatever repo is open; a branch made with `git branch part1 feat~2` still draws on top of `feat`; a hand-broken `repos.json` stops `treefy app` without naming the file; Shiki's grammars and the icons make the app's script large.
7. **Parked until you say:** a language server for exact definitions; the demo page [`demos/web.html`](demos/web.html), which still shows the old UI; prefetch on hover beyond Overview.

## How to verify

Run from `~/Projects/orkide-solutions/treefy`. [CLAUDE.md](../CLAUDE.md) has the map and every command; [docs/release.md](../docs/release.md) the release.

```bash
pnpm install                                # in the main checkout only, never bun install
pnpm check && pnpm typecheck
pnpm test                                   # every package through turbo: core, CLI, local app, Orkide's
pnpm test:mod                               # the mod, through claude plugin test
pnpm build                                  # the local app into apps/local/dist, the Workers
bun apps/cli/treefy.ts review               # no flags on treefy's code before each commit
bun apps/cli/treefy.ts review commit:HEAD~1..HEAD   # a commit's own flags, after committing
bun apps/cli/treefy.ts app --no-open        # the local app on 127.0.0.1:8733
scripts/preview/publish.sh --no-upload ...  # rebuild and check the preview's snapshots (docs/operations.md)
```

To look at the web UI in the desktop app's browser pane, `preview_start` with the `treefy-web` entry of `.claude/launch.json`; for the user's screen, emulate 1200x750. The local API now asks every route for a per-run key: a browser gets it by the page `treefy app` opens (a 0600 redirect page); a `curl` needs the key from the key file only you read (Bearer or cookie), or it gets a refusal.

## Watch out for

- **Installs in a worktree rewrite the shared hooks.** `pnpm install` runs lefthook's prepare, which writes `.git/hooks` shared by every worktree. After installing in a worktree, run `lefthook install` again in the main checkout. Never `bun install`: it rewrites the lockfile's world.
- **No windows on the user's screen.** `treefy app` opens an app window: in a test or a check, pass `--no-open` and look through a headless browser or the browser pane.
- **The per-run key.** Any call to the local API, in a test or a script, needs the run's key; a request without it is refused, a hunk or a file read outside the caller's root too.
- **The baseline.** `worktrees/treefy-baseline` is the tested version (126f370) kept runnable to set the web app beside; leave it until the user says.
- **Hot reload misses server modules.** `bun --hot` often keeps an old copy of a module the server imports. After a server change, restart the preview server (`preview_stop`, then `preview_start`).
- **The app's size is CSS zoom.** `vh` and `vw` don't follow zoom, so use `calc(N * var(--vh))` and `var(--vw)`. Divide a place taken from the pointer by `zoomOf()`.
- **Sticky inside a card.** `overflow: hidden` on an ancestor stops `position: sticky`; `.chg` uses `overflow: clip`.
- **A hidden pane pauses `requestAnimationFrame`.** Code that must run after a render uses `setTimeout`.
- **Playwright's browser is shared** with side sessions. Never close pages you didn't open, and never await a click or a wait without a timeout.
- **A kept copy first.** The server answers from what it built last and builds again behind it, so a `curl` right after a change shows the old answer; ask again with `after=<x-treefy-tag>`.
- **A branch's own review.** Once a branch has commits, `treefy review` with no argument reviews the committed ones; check a commit with `review commit:HEAD~1..HEAD` after it.
- **One global stylesheet.** A new class can collide with an old one; search before naming a class. The server serves `apps/local/dist`: rebuild after a UI change and reload with a new query string (`?v=N`).
- **treefy inside the workspace.** The outermost repo around treefy is orkide-solutions, so `treefy app` there serves the whole workspace; to see treefy alone, connect its folder with **Connect a folder**. `treefy review` reviews the repo you're in. treefy keeps its `.git` in its checkout; the overlap check skips the absorbed form, so absorbing it is safe.
- **Two commits for one change.** Commit and push in `treefy/` (straight to main); the workspace's root records the new pointer with `git add treefy` only when the user asks. The root holds the user's own uncommitted changes; never stage those.
- **Releases.** A tag `v*` must name the version `@treefy/cli` holds. The preview's snapshots are rebuilt at each release (`scripts/preview/publish.sh`). Nothing is signed. A push to main deploys the Workers.
- **Connected repos.** `~/.config/treefy/repos.json` lists the work workspace and its repos. Their names, branches and PRs never go into this repo, a commit message or a design doc; the repo is public.
- **Tidy trees.** A tree in a doc must stay as Tidy draws it, and every code reference must resolve. A change only CSS explains belongs under *the look*, which names `apps/local/app/styles.css`.
- **Orkide's tooling.** `pnpm fix` leaves treefy's Markdown alone; some oxlint rules are off for treefy's folders because their fixes change behaviour. Run the tests again after a fix. Orkide's apps and packages have no tree docs, so the review flags their changes as no node explaining them.
- **Don't touch:** the work repos' branches and PRs, the user's installed plugins, the sloth repo, until the user says.
