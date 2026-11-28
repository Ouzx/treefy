# treefy hand-off

Nov 28, 2026

## Goal

Pick up treefy where the web UI's fourth round ended: main, pushed on 2026-11-28, its last code commit `c6fc55d`. Done means three things: the user's open decision is settled (update the installed plugin or not, which the hooks and review sessions need), they pick what to build next from [the ideas](ideas.md) or [the ten to borrow first](borrow.md), and it is built, checked and pushed.

Start the next session in `~/Projects/treefy` (private repo Ouzx/treefy). Its `AGENTS.md` maps the repo, its commands and its rules. The plan, the decisions and the status live in `design/` ([its index](README.md)); this round is [web-ui.md](web-ui.md).

## Context and decisions

The user's bottleneck is reviewing what agents write. treefy answers it with flows: each repo keeps its flows as tree docs, and a review starts from the flow a change touches. The user is the only user for now.

| Rule | Since |
| --- | --- |
| Commit straight to treefy's main and push each finished piece; no PRs in treefy | 2026-11-24 |
| No work-project internals (names, PR numbers, code) in the treefy repo or its artifacts | 2026-11-24 |
| Ask before installing anything into the user's setup (the plugin, the VS Code extension) and before editing the sloth skill | 2026-11-24 |
| sloth: the least code that works; self-review once at the end, before asking for a review | always |
| Quiet until done: no interim status lines from side sessions; one report at the end | always |
| Reports: a tree or table first, short, changes in flow order, naming what must be read | always |

The web UI choices of 2026-11-25 are in [web-ui.md](web-ui.md). In short: scroll sync is gone, the flow drives, the review has four panels, marks are kept per change, and there are a Wizard, notes and settings.

## Done so far

Everything is committed and pushed; the working tree is clean.

```text
treefy main
├── e1ddf0a notes and tours: the store, the API, the CLI
│   ├── store → .git/treefy in the outermost repo around a folder → src/git.ts#home
│   ├── server → GET, POST, DELETE /api/notes and GET /api/tour → web/server.ts
│   └── CLI → treefy notes [--all | --json], --resolve <id> --reply <text>, treefy tour [--write <file>]
├── 3fb05f8 the web UI round
│   ├── review in four panels: root tree, flow, changes, files → web/app/ui/Review.tsx#Panels
│   ├── marks per change, a chime on each check, reviewed changes folded → web/app/lib/marks.ts
│   ├── trees as blocks, a node with its notes, in lines and dots or text rails → web/app/ui/Tree.tsx
│   ├── the map, the Wizard, the notes drawer, the settings dialog
│   └── docs: docs/web.md, docs/notes.md (new), README.md, the skill's Notes and tours section
├── c0de47c to e7733f0 the second feedback round, in design/web-ui.md
│   ├── back and forward, a chime per kind of check, a legend of the dots, a smooth panel drag → web/app/main.tsx
│   ├── a calmer tree, names first, and a soft dark theme → web/app/lib/tree.ts#parts, web/app/styles.css
│   ├── the files as VS Code's explorer lists them → web/app/ui/FileTree.tsx, web/app/lib/files.ts#fileTree
│   └── code highlighted by Shiki, the changed words of a line marked → web/app/lib/highlight.ts, web/app/lib/words.ts#wordMarks
├── 6404249 to f6e2c32 the third round, in design/web-ui.md
│   ├── guardrail hooks: an edit gets its file's nodes, a stop waits on open flags and a tour → mod/guard.ts
│   ├── review sessions: a floating window, kept in .git/treefy, read by treefy notes → web/app/ui/Session.tsx, web/notes.ts#active
│   ├── a PR atlas from gh and the branches, and four shapes for both atlases → web/prs.ts#prGraph, web/app/lib/graph.ts#plan
│   └── code colored as it paints, the Docs list on the shared tree, Flags and Map explained → web/app/lib/highlight.ts#useTokens
└── d8fd6e1 to c6fc55d the fourth round, in design/web-ui.md
    ├── Docs and PRs as tabs, each its own atlas, the shape picker beside the legend → web/app/ui/Atlas.tsx
    ├── instant: files kept and read ahead; the server answers from what it built last, every repo read ahead → web/server.ts#keep
    ├── mentions: words picked or a right-click put any place in the session, notes on several places → web/app/ui/Mention.tsx
    ├── connect a folder: treefy web serves any number of repos, the list in ~/.config/treefy → web/server.ts#serve
    ├── file and folder icons from Material Icon Theme, picked as VS Code picks them → web/app/lib/files.ts#iconFor
    └── a line height setting, the session in its own colors, and what to borrow from other tools → design/borrow.md
```

- Checks: 148 core tests and 89 web tests pass, `tsc` is clean in both, and `treefy review` shows no flags for each commit. The mod, untouched in the fourth round, last passed its 53 tests in the third.
- The fourth round was tried in a headless browser on treefy itself: mentions from Files, a change's lines, a doc's tree and sections, the docs atlas in two shapes; the line height at 1.3×; the icons; a kept review painted first, then the fresh one 90 ms later. The connect tool was checked by its side agent on made-up repos; the work workspace and one of its repos were then connected through the API and timed. The icons and connect-folders work came from side agents in worktrees, taken onto main by cherry-pick, their worktrees removed. Not tried: a right-click on a PR (treefy has none), the PR atlas drawing the work repo's real PRs.
- The third round was tried in the browser on a scratch clone of treefy: sessions written, read and resolved through the CLI, a new session and a resumed one; the PR atlas in all four shapes with made-up PRs through a stand-in `gh`, and on treefy itself, which has none. The hooks ran only in the mod's test kit and against real git through a script.
- The second round was tried in the desktop app's browser pane on treefy itself, dark and light: back and forward, Alt+←, the legend and Escape closing it, the drag, the one-line tree and Details, the Docs tree, both file trees and their keys, Shiki and word marks, and the production build from `web/dist`. The chimes were not heard.
- Tried in a browser on treefy itself and on the work workspace: the panels, checking and folding, root-tree states, the map, the Wizard with and without a tour, and settings. Also a note written in the app, read and resolved from the CLI, with the answer back in the app. Dark mode, text-rail trees and phone width work too.
- A real tour is saved for a work demo branch, in the work workspace's `.git/treefy/tours/`. It is local only.
- The work workspace's session memory (`treefy-project`) records this round.
- On 2026-11-26 the design docs, this hand-off and the two demo pages moved from claude.ai into `design/`.

## Remaining work

1. **The plugin.** The installed `treefy@treefy` (user scope) is still at `8e5c9f5`, version 0.1.0: v2, from before the web UI. So agents have neither the guardrail hooks, nor `treefy notes` for review sessions, nor `treefy tour`, nor the skill's newer sections. On a yes: bump `.claude-plugin/plugin.json` to 0.2.0, commit and push, update the treefy marketplace and then the plugin, and check that `~/.claude/plugins/installed_plugins.json` shows the new commit.
2. **What to build next.** The user picks from [the ideas](ideas.md) or [the ten to borrow first](borrow.md). Of the ideas' top seven, guardrail hooks are built; the rest are doubts, since your last look, promote a note to a rule, pre-review, one inbox, and plan first. Of borrow's ten, prefetch on intent and skipping what's off screen are built in part (files and the review, not yet Overview's hovers). Build it the same way: plan, build, self-review, check it in a browser, commit and push, then report once.
3. **The demo page** [`demos/web.html`](demos/web.html) still shows the old UI. Rebuild it with `bun web/snapshot.ts --out design/demos/web.html <repo>...` from treefy and a made-up sample repo, with no work data, when the user wants it.
4. **Three gaps a real PR showed** (proposed, not started):
   - A tree doc's `Up:` line links prose docs, and treefy flags those links as stale.
   - A change that only edits imports is flagged as unexplained. For now `docs/web.md` names Review.tsx, Tree.tsx and Wizard.tsx whole, besides their symbols.
   - A review compares against origin's default branch, but some repos open PRs into another one, such as `dev`.
5. **Known limits**, fix if they bite: two note saves within a few milliseconds can lose one (a session's file is read and rewritten whole). The stop hook flags untracked local files, such as an editor's config, like any change. A snapshot of a submodule alone holds tours with workspace paths, and so does a connected submodule's review. A hand-broken `repos.json` stops `treefy web` with a JSON error that doesn't name the file. Review marks are kept by project name, and a second repo of one name is numbered in the order connected. Nobody has heard the chimes yet. Shiki's grammars and the icons made the app's script 1.57 MB, and a snapshot page as much bigger.
6. **Only when the user says:** close the two work demo PRs. Their numbers and commands are in the work workspace's session memory (`treefy-project`), since work names stay out of this repo. Re-uploading sloth on claude.ai is the user's own step.

## How to verify

Run from `~/Projects/treefy`. Each part keeps its own tests, so the root run skips `web/`, `mod/` and `vscode/`.

```bash
bun test                                  # core and CLI: 147
(cd web && bun test)                      # server, notes, snapshot, the app's helpers: 89
(cd vscode && bun test)                   # the VS Code extension
bun run test:mod                          # the mod, through claude plugin test
bunx tsc --noEmit && (cd web && bunx tsc --noEmit -p .)
(cd web && bun run build)                 # the server serves web/dist, so rebuild after UI changes
bun cli/treefy.ts review                  # Flags: None before each commit
bun cli/treefy.ts web                     # the outermost repo around here, on 127.0.0.1:8733
```

To look at the UI in the desktop app's browser pane, `preview_start` reads `.claude/launch.json` in the session's folder. One entry per repo, each with its own port: `bun ~/Projects/treefy/web/server.ts --repo <repo> --port 8733`. Then the review page is `http://localhost:8733/#review?entry=<entry id>`.

## Watch out for

- **A stale error.** The browser pane keeps console errors from a bundle that hot reload replaced; check the bundle's name in the trace before chasing one.
- **The dev server's config.** `.claude/launch.json` in treefy is local and untracked: it runs `bun --hot web/server.ts --dev` on port 8733 for the browser pane. The server ignores the port the pane offers, so the entry pins 8733.
- **Connected repos.** `~/.config/treefy/repos.json` lists the work workspace and one of its repos, so every `treefy web` on this machine serves them too. Their names, branches and PRs show in the app and in API output; none of it goes into this repo, a commit message or a design doc.
- **A kept copy first.** The server answers from what it built last and builds again behind it, so a `curl` right after a change shows the old answer; ask again with `after=<x-treefy-kept>` for the new one. A test server reads nothing ahead unless started with `warm`.
- **`pkill -f` on the server's arguments** matches the shell that runs it and kills your own command; keep the server's pid from `$!` instead.
- **One global stylesheet.** A new class can collide with an old one: `.mk` once drew circles on every code line, and the tree's marker is now `.tm`. Search before naming a class.
- **A stale page.** The server serves `web/dist`: rebuild after a UI change, and reload with a new query string (`?v=N`), since a change of hash alone keeps the old script.
- **The store's walk-up.** The workspace's submodules keep `.git` inside their checkout, so `home()` walks up with `git rev-parse --show-superproject-working-tree`. Without it, the server and an agent in a submodule would use different stores.
- **The word "hunk" in PR bodies.** The app says "change", but the PR body keeps the core's wording, because `treefy check` matches answers by each flag's text.
- **Litter in the session's folder.** The Playwright tools write `.playwright-mcp/` into it, and `.claude/launch.json` isn't ignored in the workspace. Delete both when done.
- **Tidy trees.** A tree in a doc must stay as Tidy draws it (`tidy(parse(tree))` gives it back unchanged), and every code reference must resolve.
- **Don't touch:** the work repos' branches and PRs, except as the remaining work says; and the user's installed plugins, until they say yes.
