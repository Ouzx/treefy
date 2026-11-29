# treefy hand-off

Nov 28, 2026

## Goal

Pick up treefy where the web UI's eighth round ended, on main, pushed on 2026-11-28. Before it, treefy moved into the orkide-solutions workspace, its code unchanged. Done means two things:

- the user has settled the open decisions in [the plan](plan.md) (the research behind each is in [future.md](future.md));
- what they pick next is built, checked and pushed.

treefy is now `~/Projects/orkide-solutions/treefy`, the submodule `treefy` of the private workspace Ouzx/orkide-solutions; its own repo is still Ouzx/treefy. Start the next session at the workspace's root, as its `CLAUDE.md` asks, and work inside `treefy/`; or start it in `treefy/` itself. treefy's `AGENTS.md` maps the repo, its commands and its rules. Where it is going is [the plan](plan.md); the decisions and the status live in `design/` ([its index](README.md)); the rounds are in [web-ui.md](web-ui.md).

## Context and decisions

The user's bottleneck is reviewing what agents write. treefy answers it with flows: each repo keeps its flows as tree docs, and a review starts from the flow a change touches. The first aim is effortless PR and codebase management, almost instant. The user is the only user for now.

| Rule | Since |
| --- | --- |
| Commit straight to treefy's main and push each finished piece; no PRs in treefy | 2026-11-24 |
| No work-project internals (names, PR numbers, code) in the treefy repo or its artifacts | 2026-11-24 |
| Ask before installing anything into the user's setup (the plugin, the VS Code extension) and before editing the sloth skill | 2026-11-24 |
| The web app only: no VS Code extension or mod changes until the user says | 2026-11-28 |
| A round at once: build every point of a round, then one report; no pause per piece | 2026-11-28 |
| Motion on every control, as small as it can be; the atlas moves like Obsidian's graph; reduced motion respected | 2026-11-28 |
| Local first: the web app is a showcase on 127.0.0.1, no SaaS; the desktop app is the plan ([future.md](future.md)) | 2026-11-28 |
| sloth: the least code that works; self-review once at the end, before asking for a review | always |
| Reports: a tree or table first, short, changes in flow order, naming what must be read | always |

## Done so far

Everything is committed and pushed. The working tree holds only the untracked `.claude/` folder (local launch config and session worktrees).

```text
treefy main
├── e1ddf0a to c6fc55d rounds one to four, in design/web-ui.md
│   ├── notes and tours, the four-panel review, marks per change, the Wizard → web/app/ui/Review.tsx#Panels
│   ├── review sessions, guardrail hooks, both atlases → web/app/ui/Session.tsx, mod/guard.ts
│   └── instant answers, mentions, connected repos, icons, line height → web/server.ts#keep
├── 0429194 to d5367a1 round five: all of borrow.md, 40 features
│   ├── live: git or a tracked file changing shows on the page by itself → web/watch.ts
│   ├── the server's copies kept on disk, so a restart answers at once → web/server.ts#keep
│   ├── code colored in a worker, a chunk at a time → web/app/worker.ts
│   ├── Files: every file, the outline, blame, history of lines, code search, definitions and uses → web/app/ui/Files.tsx
│   ├── review: side by side, moved blocks, whitespace, noise filter, more context, since your last review
│   ├── turns: must-fix, question and FYI notes; approve or request changes; y, u and O; undo by toast or z
│   ├── commits picked on a branch; a range of commits as one target → src/git.ts
│   └── PRs: checks, conflicts before the PR, stacks, merge when ready, restack, clean up, a PR in a worktree → web/prs.ts
├── f687ae1 to 43b373e round six
│   ├── the app's size as CSS zoom, 90% to 140%, viewport units as --vh and --vw → web/app/store.ts
│   ├── the content centered or filling its pane, ⇧L → web/app/ui/Settings.tsx
│   ├── full-width diff colors, uses in context, a right-click opens a file at its line → web/app/ui/Mention.tsx
│   └── code colored at once: the worker warmed with the review's own files when idle → web/app/main.tsx
├── 3ae0988 to 4b37cd5 Overview and the atlas
│   ├── Overview's inbox: every branch, worktree and PR by whose move it waits on → web/app/lib/inbox.ts#sortOf
│   ├── lanes: the base and each branch as git's graph → web/lanes.ts#lanes
│   └── the atlas: branches as hubs, each line its color, a PR's marks, fit to view, unfocus → web/app/ui/Atlas.tsx
├── b3162fd the future: a desktop app built as Zed is, one core, a landing page → design/future.md
└── 403636a to 47719b2 round seven
    ├── :shortcodes: in subjects and PR titles as emoji, from GitHub's list → web/emoji.ts#emojify
    ├── sticky change headers that fold, the Wizard's bar blurred, dialogs that scroll, a pie check, tints under the words
    ├── d0fdb37 the design system merged, bb99d10 the newer rules on its tokens → web/app/styles.css
    │   └── one type scale, a 4px grid, colors measured to AA in both themes, one set of motion (web/app/ui/bits.tsx#useFold)
    └── 4693388 to 47719b2 the full review's seven fixes, a commit each, test first
        ├── Markdown escapes code spans and the text after an inline tag → web/app/lib/md.ts
        ├── restack keeps every commit, and a split's bottom stays the bottom → web/prs.ts
        ├── merge when ready only for the head reviewed here → web/app/lib/prs.ts#headOf
        ├── every review read is read again on a change; tours too → web/app/store.ts
        ├── an ask during a build waits for the next one → web/server.ts#keep
        └── a suggestion is written in place, its mode and links kept → web/server.ts#serve
└── 8da6735 to 1ccd9ee the second full review's seven fixes
    ├── a worktree: link names only this repo's worktrees, so git never runs another repo's config → src/review.ts#targetOf
    ├── restack keeps a commit its parent left by git branch -f or switch -C → web/prs.ts
    ├── git status without the index lock, so an agent's add or commit never fails on it → web/data.ts#project
    ├── the stop hook asks no tour of an empty change → mod/guard.ts#asks
    ├── a lane for uncommitted changes alone opens its worktree → web/app/lib/inbox.ts#laneEntry
    ├── a suggestion never written into .git → web/server.ts#serve
    └── the UI built again when its code changed since its build → web/build.ts#fresh
```

Round eight, in [web-ui.md](web-ui.md): a change folds from its header without moving the view; a tree indent setting; Markdown rendered in Files, its trees drawn as trees; Connect takes a folder from the system's dialog or a GitHub link, cloned once by `gh`; metro reworked (columns in time, rows reused on both sides of a trunk, what meets a dragged station follows it). Bun's repo served once as the heavy sample, its Zig-to-Rust port PR of about a million lines drawn in 1.7 s, then was removed on the user's word: it has no tree docs. The preview's samples are to be hyper-sync and ouzx-me.

- Checks (round seven): 156 core, 266 web and 54 mod tests pass, `tsc` is clean in both, and `treefy review` shows no flags but worktree overlaps for each commit. The mod and the extension were left alone since round four.
- Round seven was tried in the desktop app's browser pane, at 1440×900 and at 1200×750 (the user's 120% on a 2K screen):
  - a change's header held under the pane's header, and folding from there scrolls the card back into view;
  - the shortcuts dialog scrolls to its last row;
  - the Wizard's bar is 39 px clear of the session's button;
  - the pie at five fractions, and the toast drawn as a mock (no real marks were touched).
- After the design merge: the sticky header and fold, the Wizard's bar and the dialog checked again; Overview's inbox and lanes and the PR atlas on the tokens. After the fixes: the review, the Wizard and prose with code spans load, with no server errors.
- Round six's atlas was checked on the work workspace's 101 PRs at 100% and 120%.

## Side sessions

All finished. The first five are archived; treefy-review-2 keeps its worktree until it is archived too.

| Session | What it left |
| --- | --- |
| treefy-review (full code review) | Archived; its seven fixes on main, its eleven notes not fixed |
| treefy-review-2 (second full review) | Its seven fixes on main; sixteen notes not fixed, in `review-2.md` in the side sessions' notes folder |
| treefy-design (design system) | Merged (`d0fdb37`, `bb99d10`); the contrast table it measured is in its report |
| treefy-future (Zed research) | [future.md](future.md), with nine decisions for the user |
| treefy-borrow, treefy-ideas | [borrow.md](borrow.md), [ideas.md](ideas.md) |

## Remaining work

1. **The plan's decisions.** All but one are made, in [the plan](plan.md); starting agents from treefy waits.
   - Then the next step: a project derived from Orkide, with the site, the preview and the desktop app as its apps and today's treefy moved in. Not before the user says.
   - The landing page's designer prompt, approved, is in the workspace, `worktrees/.prototypes/treefy-landing/prompt.md`. One Opus 5.5 max agent runs it once the project exists.
   - The samples: hyper-sync and ouzx-me given tree docs and PRs that follow treefy, snapshotted for the preview, those PRs deleted after.
2. **The reviews' notes**, if the user wants them: sixteen from the second (a parent moved forward with `reset --hard origin/x` drops its child from the stack; branches named `docs`, `web` or `test` drop out of the PR atlas; a repo with no commit shows only an error), and eleven from the first, among them:
   - `z` undoing in whatever repo is open;
   - a disconnected repo's watcher never stopping;
   - `g w` also firing Review's `w`;
   - git's exit code 1 counted as success;
   - fsmonitor making the server rebuild forever;
   - binary files marked by path only.
3. **Two limits the restack fix leaves.** A branch made with `git branch part1 feat~2` still draws on top of `feat`, since git's history can't tell it from a branch started off an older commit; only a PR's base can say which is the bottom. A parent that was reset, not amended or rebased, has the commits it dropped replayed by a restack: kept, but it may stop on a conflict.
4. **The overlap check in an absorbed submodule**: fixed on 2026-11-29: the review skips the worktree git lists by the repo's own git folder (`packages/core/src/review.ts#overlaps`), so treefy could be absorbed into the workspace's `.git/modules/` now.
5. **Prefetch on hover** beyond Overview: the PR list, the box, `j` and `n`, the Wizard.
6. **Parked until the user says:** a language server for exact definitions, and the demo page [`demos/web.html`](demos/web.html), which still shows the old UI. The mod (0.2.0) and the extension (0.2.0) were raised on 2026-11-29 on `wt/mod`, with `treefy mcp` and `treefy check <body> <word>` (agents' tools in [docs/agents.md](../docs/agents.md)); neither is installed in the user's setup yet, and the review marks (E4 in the gutter, M3 in the pane) read `.git/treefy` since 2026-11-29 (`wt/marks`).
7. **Known limits**, fix if they bite:
   - two note saves within a few milliseconds can lose one;
   - a hand-broken `repos.json` stops `treefy web` without naming the file;
   - review marks are kept by project name;
   - Shiki's grammars and the icons make the app's script large.

## How to verify

Run from `~/Projects/orkide-solutions/treefy`. Since 2026-11-28 the repo is derived from Orkide (ADR-036): pnpm, turbo and Vitest run every package, Orkide's and treefy's, and Bun runs the CLI and the local server only. [CLAUDE.md](../CLAUDE.md) has the map and every command.

```bash
pnpm install
pnpm check && pnpm typecheck
pnpm test                                 # core 131, CLI 25, local app 276, extension 38, and Orkide's
pnpm test:mod                             # the mod, through claude plugin test: 54
pnpm build                                # the local app into apps/local/dist (Vite), so rebuild after UI changes
bun apps/cli/treefy.ts review             # no flags on treefy's code before each commit
bun apps/cli/treefy.ts review commit:HEAD~1..HEAD   # a commit's own flags, after committing
bun apps/cli/treefy.ts web --no-open      # the outermost repo around here, on 127.0.0.1:8733
```

To look at the UI in the desktop app's browser pane, `preview_start` with the `treefy-web` entry of `.claude/launch.json`. Then the review page is `http://localhost:8733/?v=N#review?entry=<entry id>`. For the user's screen, emulate 1200×750: their 2K screen at 120% browser zoom.

## Watch out for

- **Hot reload misses server modules.** `bun --hot` often keeps an old copy of a module the server imports (`apps/local/prs.ts` once). After a server change, restart the preview server (`preview_stop`, then `preview_start`), not just reload.
- **The app's size is CSS zoom.** `vh` and `vw` don't follow zoom, so use `calc(N * var(--vh))` and `var(--vw)`. Divide a place taken from the pointer by `zoomOf()`.
- **Sticky inside a card.** `overflow: hidden` on an ancestor stops `position: sticky`; `.chg` uses `overflow: clip`.
- **A hidden pane pauses `requestAnimationFrame`.** Work queued on a frame never runs while the browser pane is hidden, so code that must run after a render uses `setTimeout`.
- **Playwright's browser is shared** with side sessions. Never close pages you didn't open, and never await a click or a wait without a timeout (one hung for 30 minutes).
- **A kept copy first.** The server answers from what it built last and builds again behind it, so a `curl` right after a change shows the old answer; ask again with `after=<x-treefy-tag>` for the new one.
- **A branch's own review.** Once a branch has commits, `bun apps/cli/treefy.ts review` with no argument reviews the committed ones, not what is about to be committed; check a commit with `review commit:HEAD~1..HEAD` after it.
- **Taking a side branch onto main.** Cherry-pick in order, or merge when the branch rewrote a shared file, such as the stylesheet: one resolution, not one per commit. Resolve `docs/web.md` and `apps/local/server.test.ts` by hand, since both sides add nodes and tests at the same places. Two branches once added the same route (`/api/commits`); the review's became `/api/picks`.
- **One global stylesheet.** A new class can collide with an old one; search before naming a class.
- **A stale page.** The server serves `apps/local/dist`: rebuild after a UI change (`pnpm build` in `apps/local`), and reload with a new query string (`?v=N`).
- **treefy inside the workspace.** Since the move, the outermost repo around treefy is orkide-solutions. So `treefy web` (and the preview's `bun --hot apps/local/server.ts --dev`) serves the whole workspace, treefy one of its submodules, as the work workspace is served; agents' notes and tours are kept in the workspace's `.git/treefy`. To see treefy alone, connect its folder with **Connect a folder**, which serves a submodule as a repo of its own. `treefy review` is unchanged: it reviews the repo you're in.
- **treefy keeps its `.git` in its checkout**, not absorbed into the workspace's `.git/modules/` like Orkide's projects. Absorbed, git lists the checkout as `.git/modules/treefy`; since 2026-11-29 the overlap check skips that entry, so absorbing it is safe for the review.
- **Two commits for one change.** Commit and push in `treefy/` (straight to main, as `AGENTS.md` says); the workspace's root records the new pointer with `git add treefy` only when the user asks. The root also holds the user's own uncommitted changes; never stage those.
- **The move's loose ends.** `~/.agents/skills/sloth` now points at `~/Projects/orkide-solutions/treefy/skills/sloth`. Claude Code keeps memory by folder: treefy's memories were copied to the workspace root's and to `treefy/`'s. Pocket-box gets treefy with `git submodule update --init treefy` once the root's pointer is pushed.
- **Connected repos.** `~/.config/treefy/repos.json` lists the work workspace and its repos, so every `treefy web` here serves them. Their names, branches and PRs never go into this repo, a commit message or a design doc.
- **Tidy trees.** A tree in a doc must stay as Tidy draws it, and every code reference must resolve. A change only CSS explains belongs under *the look*, which names `apps/local/app/styles.css`; elsewhere it is flagged as a node changed with no code behind it.
- **Orkide's tooling.** Formatting with `pnpm fix` leaves treefy's Markdown alone (Oxfmt breaks its tables and nested fences); some oxlint rules are off for treefy's folders because their fixes change behaviour (`.at()` on a `DOMRectList`, an array made a `Set`, `sort-keys` on ordered tables). Run the tests again after a fix. Orkide's apps and packages have no tree docs, so the review flags their changes as no node explaining them.
- **Don't touch:** the work repos' branches and PRs, the user's installed plugins, `skills/sloth`, the extension and the mod, until the user says.
