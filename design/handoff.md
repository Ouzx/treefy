# treefy hand-off

Nov 26, 2026

## Goal

Pick up treefy where the web UI's feedback round ended: main `3fb05f8`, pushed on 2026-11-25. Done means three things: the user's open decision is settled (update the installed plugin or not), their design review of the web UI is in, and its next round is built, checked and pushed.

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
│   ├── store → .git/treefy in the outermost repo around a folder → web/notes.ts#home
│   ├── server → GET, POST, DELETE /api/notes and GET /api/tour → web/server.ts
│   └── CLI → treefy notes [--all | --json], --resolve <id> --reply <text>, treefy tour [--write <file>]
└── 3fb05f8 the web UI round
    ├── review in four panels: root tree, flow, changes, files → web/app/ui/Review.tsx#Panels
    ├── marks per change, a chime on each check, reviewed changes folded → web/app/lib/marks.ts
    ├── trees as blocks, a node with its notes, in lines and dots or text rails → web/app/ui/Tree.tsx
    ├── the map, the Wizard, the notes drawer, the settings dialog
    └── docs: docs/web.md, docs/notes.md (new), README.md, the skill's Notes and tours section
```

- Checks: 147 root tests and 39 web tests pass, `tsc` is clean in both, and `treefy review` shows no flags.
- Tried in a browser on treefy itself and on the work workspace: the panels, checking and folding, root-tree states, the map, the Wizard with and without a tour, and settings. Also a note written in the app, read and resolved from the CLI, with the answer back in the app. Dark mode, text-rail trees and phone width work too.
- A real tour is saved for a work demo branch, in the work workspace's `.git/treefy/tours/`. It is local only.
- The work workspace's session memory (`treefy-project`) records this round.
- On 2026-11-26 the design docs, this hand-off and the two demo pages moved from claude.ai into `design/`.

## Remaining work

1. **Ask about the plugin.** The installed `treefy@treefy` (user scope) is still at `8e5c9f5`, version 0.1.0. That is v2, from before the web UI, so agents have neither `treefy notes` nor `treefy tour`, nor the skill's Notes and tours section. On a yes: bump `.claude-plugin/plugin.json` to 0.2.0, commit and push, update the treefy marketplace and then the plugin, and check that `~/.claude/plugins/installed_plugins.json` shows the new commit.
2. **The user's design review** of v1, v2 and the web UI. Build their next round the same way: plan, build, self-review, check it in a browser, commit and push, then report once.
3. **The demo page** [`demos/web.html`](demos/web.html) still shows the old UI. Rebuild it with `bun web/snapshot.ts --out design/demos/web.html <repo>...` from treefy and a made-up sample repo, with no work data, when the user wants it.
4. **Three gaps a real PR showed** (proposed, not started):
   - A tree doc's `Up:` line links prose docs, and treefy flags those links as stale.
   - A change that only edits imports is flagged as unexplained.
   - A review compares against origin's default branch, but some repos open PRs into another one, such as `dev`.
5. **Known limits**, fix if they bite: two note saves within a few milliseconds can lose one (`notes.json` is read and rewritten whole). A snapshot of a submodule alone holds tours with workspace paths. Nobody has heard the chime yet.
6. **Only when the user says:** close the two work demo PRs. Their numbers and commands are in the work workspace's session memory (`treefy-project`), since work names stay out of this repo. Re-uploading sloth on claude.ai is the user's own step.

## How to verify

Run from `~/Projects/treefy`. Each part keeps its own tests, so the root run skips `web/`, `mod/` and `vscode/`.

```bash
bun test                                  # core and CLI: 147
(cd web && bun test)                      # server, notes, snapshot: 39
(cd vscode && bun test)                   # the VS Code extension
bun run test:mod                          # the mod, through claude plugin test
bunx tsc --noEmit && (cd web && bunx tsc --noEmit -p .)
(cd web && bun run build)                 # the server serves web/dist, so rebuild after UI changes
bun cli/treefy.ts review                  # Flags: None before each commit
bun cli/treefy.ts web                     # the outermost repo around here, on 127.0.0.1:8733
```

To look at the UI in the desktop app's browser pane, `preview_start` reads `.claude/launch.json` in the session's folder. One entry per repo, each with its own port: `bun ~/Projects/treefy/web/server.ts --repo <repo> --port 8733`. Then the review page is `http://localhost:8733/#review?entry=<entry id>`.

## Watch out for

- **One global stylesheet.** A new class can collide with an old one: `.mk` once drew circles on every code line, and the tree's marker is now `.tm`. Search before naming a class.
- **A stale page.** The server serves `web/dist`: rebuild after a UI change, and reload with a new query string (`?v=N`), since a change of hash alone keeps the old script.
- **The store's walk-up.** The workspace's submodules keep `.git` inside their checkout, so `home()` walks up with `git rev-parse --show-superproject-working-tree`. Without it, the server and an agent in a submodule would use different stores.
- **The word "hunk" in PR bodies.** The app says "change", but the PR body keeps the core's wording, because `treefy check` matches answers by each flag's text.
- **Litter in the session's folder.** The Playwright tools write `.playwright-mcp/` into it, and `.claude/launch.json` isn't ignored in the workspace. Delete both when done.
- **Tidy trees.** A tree in a doc must stay as Tidy draws it (`tidy(parse(tree))` gives it back unchanged), and every code reference must resolve.
- **Don't touch:** the work repos' branches and PRs, except as the remaining work says; and the user's installed plugins, until they say yes.
