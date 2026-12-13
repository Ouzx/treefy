# treefy hand-off

```tree
treefy hand-off: where the work stands on 2026-11-30 for the next session, with how to verify it and what to watch out for
├── Goal → treefy is public at v0.21.1 (CLI, app and plugin); pick up from main
├── Context and decisions → the user's bottleneck is reviewing what agents write; the rules that hold, each since when
├── Done so far → the night of Nov 29 to 30 on main after v0.4.0, and before that the plan from a web app to a shipped product
├── Side sessions → the landing's Open in treefy, in a worktree of its own (Dec 2); the earlier ones are archived
├── Remaining work → steps 0 to 5 of the plan are done; what is left, with where to start ← see [[design/plan]]
│   ├── 1. v0.21.1 is out → a tour step's circle is its check, done or not again; v0.21.0: Ctrl+P and Ctrl+Shift+P open the box; projects: and repos:; emptied sessions leave the list; Shift+W/S expand, Alt+W/S change flows; the tours updated; v0.20.0: the seventh round: a changed card whole first, Shift+Q; Alt+W/S expand; the description the first stop; Shift+←/→ the tree's line; prs:, branches:, commits: in the box, ` twice; v0.19.1: the arrows scroll the side the keys are on, H shuts the legend; v0.19.0, the sixth round: another repo's code read in its worktree on the review's branch, a repo beside on that branch linked by itself; a 404 that says why and links its repo; a press outside a layer only closes it; the tree motions named, their side marked; the Wizard's last card in view
│   ├── 2. Parked by the owner → the app's title bar drawn in the window's own title bar
│   ├── 3. Round 6, v0.10.0 on Dec 1 → a key for every button, images in Files, the PR first (ADR-054); each repo under its own root, Your turn for live work only, no lost notes (ADR-055)
│   ├── 4. Found in round 6, fixed on Dec 1 → menus stay inside a phone's screen; gh points at each product's own repo
│   ├── 5. Not checked on real machines → the app window, the folder dialog and the keys on macOS and Windows, `install.ps1`, snap browser detection
│   ├── 6. Yours to do → nothing left: sign-in and the stats token are set (Dec 1) ← see [[docs/operations]]
│   ├── 7. Later, in the plan → telemetry; signing, if ever
│   ├── 8. Round 6's calls, the owner's to keep or change → R, Alt+T, the 10 MB image cap, idle after 14 days, stale branches hidden
│   ├── 9. Older limits, from the web UI's reviews → still open if they bite
│   └── 10. Parked until you say → a language server, the demo page, prefetch on hover beyond Overview
├── How to verify → the commands to run from the repo's root ← see [[docs/release]]
└── Watch out for → worktrees, windows, the per-run key, hot reload, zoom, keys, stylesheets, releases, connected repos, tidy trees
```

Nov 30, 2026

## Goal

treefy is public, at v0.21.1 for the CLI, the app and the Claude plugin, with its landing page at https://treefy.ouzx.me and the previews. The night of Nov 29 to 30 brought two rounds of the owner's review of the app, two of the plugin, a redesigned landing page and a new mark, a review loop over all of it, and v0.5.0. The owner's review of v0.5.0 the next day brought round 3 (the plugin's row highlight and wrapping, the app's fixes, back and forward with scroll, the landing used rather than watched, rails of one weight everywhere), Orkide's flows as tree docs so the whole repo is covered, and v0.6.0, released on Nov 30 with the previews rebuilt (`/try` holds hyper-sync and tea-timer). Round 4 the same day: the version in Settings, a launch that replaces a server of another version (ADR-043's update), one fold for Review's flow tree, and a code card's header in two zones; v0.7.0. Round 5: the PR first (ADR-051): the picker, Review's header and Overview lead with a change's PR, the atlas marks branches with no PR yet, the flow tree snaps to its strip live as it is dragged; v0.8.0. Then three accuracy fixes from a review of the whole app: a branch main moved past reads the tree docs it left alone as main holds them, a call over several lines is no definition and a symbol holds the comments above it, and a new folder's files are watched; v0.8.1. Then read first (ADR-052), v0.9.0: must-read nodes, an agent's doubts and a fresh agent's pre-review lead the review, must-read changes checked one at a time, and the plugin's guard is back (0.10.0). Round 6 (ADR-054, ADR-055), v0.10.0 on Dec 1: a key for every button, images in Files, the PR first in the picker, the box and the PRs tab; each repo under its own root tree, Your turn for live work only, no lost notes. Pick up from main. Done for the next session means whatever the owner picks from [the plan](plan.md)'s Next, or from the open items below, built, checked and pushed.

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

The night of Nov 29 to 30, on main after v0.4.0 (`34058a1` to `af98fb1`), each round merged into main:

```tree The night of Nov 29 to 30
The night of Nov 29 to 30: the owner's review of the app and the plugin, a new landing, a new mark
├── 1. The plugin, twice → mod/, docs/reply.md (ADR-044's updates)
│   ├── 0.7.0 → a view for reading: a tree whole at first, folded by its badges, a line marked as where you read (f4fb726)
│   │     legend markers its only filters; its fence's name the card's title; Review in treefy beside it on the desktop
│   └── 0.8.0 → a press anywhere on a row marks it, filters start with All (93069bf)
│         options A. to H. at the start of a node, in the format, the core, the plugin and the app (5053cb1, dc3d579)
├── 2. The skill → a decision's options as A., B., C., answered by letter (53034e0)
│     after long work done alone, a session story tree, unasked (6d52bb2)
├── 3. The app, round 1 → merged in 0d19ee0
│   ├── The app window → no browser menu or browser shortcuts, told by ?app (7e1cec6, ADR-045)
│   ├── Connecting → Browse… in the system's dialog, a GitHub link dialog, submodules offered as repos of their own (5df514b)
│   ├── No root tree → Initialize treefy now leaves the agent a note to set treefy up (3bc395e)
│   ├── A name's references and uses from the right-click menu; a peek reads like VS Code's (5b29831)
│   ├── The tour → an optional walk through the app on tea-timer, a made-up repo bundled with it (37dd683)
│   └── No text picked by a drag or a header's clicks; the box fits; glass on what floats (7570502)
├── 4. The app, round 2 → merged in b6f5cb2
│   ├── Keys laid out as a game's, drawn one way; Esc and a click outside on the top layer alone (a9f70b4, ADR-046)
│   └── A binary file reads as its size; Open on your computer hands the OS documents and media only (111ad68, c7ae48e)
├── 5. The landing, redesigned → merged in 29afd89 (ADR-047)
│     rem that grows with the screen, glass and backdrops (c50556b); treefy at work in the hero, a change read by its flows (633b63b)
│     the old hero's strings and the video gone (6669599); its tests (953e4a5); the README's walk recorded sharp (5122121)
├── 6. The mark → reads as a t, its first branch shorter than the second, everywhere it's drawn (af98fb1)
└── 7. The README and the docs → refreshed for v0.5.0 on wt/docs-refresh
      the README leads with the idea, who it's for, short answers and the install; every tree doc's references checked
```

Before that, Nov 28 and 29 took the plan from a web app to a shipped product, then down to one app:

```tree
treefy main, up to v0.4.0, public (MIT)
├── Before: the web UI's rounds one to eight, and its full reviews → design/web-ui.md, e1ddf0a to 126f370
├── Step 0: an Orkide-derived pnpm monorepo in its own repo, with its history (ADR-036)
│     packages/core, apps/cli, apps/local (was web/), apps/web, apps/api; mod, skills and docs at the root
├── Step 1: the landing page, https://treefy.ouzx.me → apps/web, apps/api (f0c4cb8, 67f0ff9)
│     English only (ADR-037), stats (ADR-038), the web app's skin (ADR-039), one public page (ADR-040)
│     downloads and /install.sh are counted, then redirected to GitHub releases; /admin only for stats
├── Step 2: the samples got tree docs on their real mains → hyper-sync 4da0a98, ouzx-me 67506bc
│     their sample PRs are in two private scratch repos, deleted on Nov 30 once the previews were rebuilt
├── Step 3: the preview → /try/hyper-sync, /try/ouzx-me, /try/treefy from R2 with their own CSP (ADR-041)
│     scripts/preview/publish.sh rebuilds and uploads them → docs/operations.md
├── The desktop app → built on plain GPUI, then dropped on 2026-11-29 at the user's call, with the VS Code extension (ADR-042)
│     it cost more than it gained: 47,857 lines of Rust re-drawing a 22,745-line Preact UI, with its own toolchain, CI and packages for five platforms
│     the app's window is a browser's app window now, one server however often treefy app starts (1489c82)
├── The app → named, treefy app, and installed with the CLI: a menu entry, a desktop shortcut on macOS and Windows (ADR-043)
├── The mod, raised → M1 to M6, M8, M9; treefy mcp, treefy check <word> (20d0db9)
│     VS Code's agents, and any MCP client's, get the tools from treefy mcp
│     then cut down: the trees in Claude's desktop and phone apps, and the skill; the pane, the band, the tools and the hooks deleted (ADR-044)
│     and redrawn as the app draws them, in Claude's colors (plugin 0.5.0)
│     with one link back: Review in treefy on the desktop opens the app at the session's change, `treefy app --review` (plugin 0.6.0, CLI 0.4.0)
├── Shipping → docs/release.md
│   ├── The CLI as one binary for each OS, cross-compiled on one runner; install.sh and install.ps1 with checksums; unsigned
│   ├── Public at v0.1.0, then v0.1.1 to v0.1.3 for the review's fixes; those releases deleted on 2026-11-29
│   └── v0.2.0, the CLI alone (02274c9); v0.3.0, the CLI and the app; v0.4.0, treefy app --review
└── The full review (two reviewers) and three re-review rounds, ending with nothing worth fixing → docs/security.md
    ├── The local API needs a per-run key: a Bearer the tab keeps (no cookie since v0.15.1, ADR-068), a key file only you read; the browser opens through a 0600 redirect page, or the bare address for a snap browser (b7146de, 0de1d75, 4d7ca3c)
    ├── A working tree's file is read only inside the caller's root, links resolved (283e371); a hunk's line can't smuggle a section; core.fsmonitor is off (32fde08)
    └── Search streams and cancels (a7fbc7d); the watcher keeps folder watches and opens its event stream once they are set (b831df9); the connect panic is fixed (6a5fe05, 8b43db2)
```

## Side sessions

The landing's Open in treefy (Dec 2), in a worktree of its own: the Claude demo and the hero stage still show Review in treefy; the stage's story waits on the owner's call. The earlier ones (reviews, design system, Zed research, borrow, ideas) are archived; their results are in [web-ui.md](web-ui.md), [future.md](future.md), [borrow.md](borrow.md) and [ideas.md](ideas.md).

## Remaining work

Steps 0 to 5 of [the plan](plan.md) are done. What is left, with where to start:

1. **v0.21.1 is out** (Dec 13): a Wizard step's circle in the list is its check, pressed done or not again, and a step read with nothing to mark can be undone by it, Ctrl and Space or Backspace twice (ADR-100). Before it, **v0.21.0** (Dec 13, the owner's eighth round, ADR-098 and ADR-099, with updates to ADR-094 and ADR-097): Ctrl or ⌘ and P open the box, with Shift at its commands; `projects:` and `repos:` switch the project from it; a review session emptied of its notes leaves the list; Shift+W/S open the expander nearest what you read and Alt+W/S change flows; the app's tours teach the tree motions and the newer keys. The landing refresh, built in a cloud session as commit `a2b9fbd`, waits unpushed: its git there is older than the pre-push hook's tests allow, and it numbered its decision ADR-093, now taken; it lands rebased on `main` with the next free number, ADR-101 once v0.21.1 took ADR-100. Before it, **v0.20.0** (Dec 10, the owner's seventh round, ADR-093 to ADR-097): a card changed since your review reads whole first, its toggle floating at its top right and Shift+Q flipping it; Alt+W and Alt+S open the expander nearest what you read; the node card, or the Wizard step's own words, is the first stop among the changes, where D lands; Shift with the side arrows moves the line between the tree and the changes; the box finds changes by kind, `prs:`, `branches:`, `commits:`, and `` ` `` twice opens it at `prs:`. Kept as they were, as they clash: Shift+W/S change flows, Shift+E every node in full. Before it, **v0.19.1** (Dec 10): the arrows scroll the side the tree motions are on, Review's tree or changes, the Wizard's steps or cards, Files' tree once W and S walk it; H shuts the legend it opened (ADR-092's update). Before it, **v0.19.0** (Dec 10, the owner's sixth round, ADR-089 to ADR-092): a step's or a node's code in another repo is read there, in its worktree on the review's branch, and a repo the docs or a step name that sits beside the project with a worktree on that branch is linked with no press; code that can't be read shows a faint 404 that says why, with the press that links its repo; a press outside a layer or a popover only closes it; Help's Shortcuts names the tree motions, and after a key a line of the accent marks the side they act on; the Wizard's last card scrolls into view above its buttons (ADR-072's update). The `/try` page and the previews were rebuilt at v0.19.0 and uploaded on Dec 10, after the owner's go; they had been the v0.9.0 snapshots since Nov 30. hyper-sync's sample PRs went with their scratch repo, so its five changes show as branches. Before it, **v0.18.1** (Dec 9, the fixes of two full-repo reviews of v0.18.0, ADR-085 to ADR-088): all 16 Fix findings fixed and verified: an undo goes back where its step was taken before it writes, and another project forgets the steps; Settings' Clear is undoable; Review's and the Wizard's keys leave the page alone under the commits picker, the Interdiff sheet and a pressed popover, but not a hovered call; a change picked by N, Read first, the map or the find has the keys; Enter on a root tree row opens it only with the focus ring; Enter twice on a list holds must-read changes; F on a card of several changes notes its file; Overview's W and S pass a folded section; the app's key files go with a signal and a launch hands over only to its own user's server; a repo with no commit opens and reviews; `## Repos to link` names only links to no tree doc; Windows paths with forward slashes; code far from the view is undrawn (a 303-file review read to its end scrolls at 23 ms a frame, a press 60 ms, were 55 and 300), a hidden pane's lists measure once shown, a re-reviewed big file is diffed once, `treefy review` resolves each reference once (40% faster). The reviews' Notes and simplifications are left, listed in their reports. **v0.18.0** (Dec 9, the owner's fifth review round, ADR-081 to ADR-084): in Review and the Wizard, Enter twice marks the whole node or step, Backspace twice unmarks it, Shift+Enter and Shift+Backspace go to the next or the one before, landing among its changes when you were there, never while a field is open; the Wizard walks its steps with W and S, D into the step's cards and A out, as Review; at an end W or S can't pass, what's picked blinks and one line says where to go; the keys move the same way on every page and in every dialog and menu (Q and E tabs, W and S rows, A and D a row's value, the arrows scroll the dialog on top), the atlases' W and S walking their lists and the arrows the camera; the agent's marks wholly orchid with bold glyphs, a ✗ solid, and hovering its lines' numbers lights the block and opens the call under it; a note's place chips go to the place and light its lines; ↓ and ↑ move through the find's list; a tour's step in a repo not linked offers to link it in Settings. **v0.17.0** (Dec 9, the owner's fourth review round, ADR-077 to ADR-080): with Double Space on, one Space does nothing and two mark or unmark; W and S stop at a node's first and last change, a check never moves on out of the node, and a press or scroll among the changes puts the keys there; Shift+Space brings back a card it folded from below; Ctrl+F on Review and in the Wizard finds in their own contents (flows, sections, every changed line, steps); the agent's marks, the lines they cover and their popover in orchid (`--agent`); the legend on every page (a Legend button, H) and first in Help with a tab per place; the repos a project's docs link into and that aren't linked counted once, on Settings' badge and Overview, linked with one press or dismissed, and named by `treefy review` for agents; the composer shows a note's links before it's sent; Help, the legend button, the PRs map and narrow panes fixed on small screens. **v0.16.1** (Dec 9, ADR-076): treefy's window opens in a browser profile of its own, beside its keys, so it is never the owner's everyday Chrome: none of its extensions, and either closes alone; its Wayland app id is unchanged, checked in a hidden KWin. **v0.16.0** (Dec 9, the owner's third review round, ADR-071 to ADR-075): code is drawn only near the view by one list (`VList`), so a 5,000-line card shows its lines in under 40 ms, folds in under 25 and scrolls at 60 fps with no blank row, measured in a production build; what W A S D pick lands in view (a NUL in a change's key had hidden every card from the reveal); the agent's calls and doubts are marks read on hover, dashed squares with a spark beside the person's round checks; the tree as narrow as its names, a third at most; the node card always carries its check; Settings (System, Project) and Help (Shortcuts, Tours) in tabs; a note remembers where it was written and goes back there; a link to the repo itself, and a linked repo read in its worktree on the branch; a tab's width and shared indentation as settings; 23 border collisions fixed. **v0.15.1** (Dec 8, the full-repo reviews' fixes, ADR-067 to ADR-070): two reviews of v0.14.0, verified, and every finding fixed: the app reads a branch from its PR's base in each repo, as GitHub does; the run key is no longer a cookie, the tab keeps it; resolving a note keeps an agent's reply; submodule worktrees are watched and listed by their checkout; a renamed tree doc, a stacked range and a fork's PR read right; a binary's mark follows its content, a repeated hunk has its own; an untracked file over 1 MB, or past the first 300, isn't read and says why; `treefy check` lists 40 flags at most. **v0.15.0** (Dec 8, the owner's second review round, ADR-061 to ADR-066): Space only marks, Ctrl and Space unmarks, Shift and Space folds; W and S walk a node's changes a card at a time, D goes back where you left them and A to the tree where you were; redo; F1, F2, F3 and Ctrl+F; the flow's tree as wide as its rows, up to half; light's tints whole, a call on lines framing them; repos linked per project (`treefy link`, Settings, the `link` tool); a BTW note; one token sheet the app and the site import; long files drawn plain, colored once, and Peek's double click; a tour's end opens the tours again. **v0.14.0** (Dec 8, the owner's review round, ADR-058 to ADR-060): W A S D move and the arrows scroll the pane you read, a page with Shift; what the keys pick comes into view, a press on a card picks it, undo goes back to what it took back; the keys' dialog searches, and a second tour teaches the keys; the tree stays one line a node, its words in one node card beside it with its own check; a tree's root stands for its whole flow; the Wizard follows a written tour with what it left out; hunks are GitHub's (joined a line apart, git's defaults pinned). A branch's PR base came in v0.15.1. **v0.13.0** (Dec 8, the owner's Wizard round): a file's changes in a row read as one card, checked as one, unless the new setting splits a file by its changes; the pre-review's calls are said once in a card, none its node says, a call on lines under them as a comment, and the agent's call mark is dashed and says whose it is; a card's edges open as far as the file's start and end, and between two changes from either end; a long card folds at once, and a check keeps the card below in place; SQL is colored; the uses peek is laid out as VS Code's references; a note's lines open in Files, lit; the bars' menus blur ([docs/web.md](../docs/web.md)). Native support for one change across several repos is still the owner's to discuss. **v0.12.1** (Dec 7): `treefy ready` checks the whole change as the core reviews it from the workspace's top, a branch in every repo that has it, each repo's flags against its own PR, one tour and one pre-review with a step in each repo; a worktree named by its path reads as treefy run in it; a stacked PR is read since origin's base ([docs/pr.md](../docs/pr.md)). **v0.12.0** (Dec 7): `treefy ready` lists at once what's left before a change is ready to merge, each with its command: flags its open PR's body doesn't answer (a stacked PR's since its base), a body whose flows are out of date, a tour or pre-review missing or older than the last commit, a current pre-review's ✗ calls, open notes; the skill (plugin 0.12.0) has an agent update the docs and run it each time it finishes a PR's work ([docs/pr.md](../docs/pr.md)). **v0.11.4** (Dec 3, the owner's feedback round): the bell chimes and says so in the app, never through the OS, and toasts sit quietly at the bottom left in treefy's look; Space marks what the keys walked to; the root tree's panel opens with a review, and a checked node folds its flags with its section; a change's check sits at its header's right by default (a setting puts it back left), and reviewed code stays clear; a pre-review's call or a node's flag is mentioned as itself; a PR's review opens it on GitHub from its header ([docs/web.md](../docs/web.md)). **v0.11.3** (Dec 2): a lone tree named `review`, or `review <branch | worktree | commit>`, opens that change's review in the app; the skill (plugin 0.11.2) names a change's tree so. **v0.11.2** (Dec 2): `treefy draw`, so Open in treefy, opens the app at a file when given one or when a lone tree's fence names it by its path (a tree doc in Docs, any other file in Files), the tree alone otherwise; the skill (plugin 0.11.1) names a tree copied from a tree doc by its path. **v0.11.1** (Dec 2, after the owner tried v0.11.0): markers draw as the plugin's pills everywhere in the app, before a line's words, and the Draw page gets the plugin's legend filters. **v0.11.0** (Dec 2): the plugin draws a tree as far as Claude's apps take it, a reply's trees sharing their room (some 300 to 450 rows, was 64); its button is Open in treefy, which hands the tree to `treefy draw` and the app's Draw page, a tree on a page of its own, where any tree pasted in the app draws too; and the skill ends every task beyond a quick answer with a session story (ADR-044, [docs/web.md](../docs/web.md), [docs/reply.md](../docs/reply.md)). The landing still shows Review in treefy until the side session lands. Before it, **v0.10.1** (Dec 1, round 6's fixes; v0.10.0 the same day with round 6): tagged, its release built by the workflow; of the previews only `/try/treefy` was rebuilt with it (`scripts/preview/publish.sh <out> <treefy clone>`). `/try` and `/try/hyper-sync` keep v0.9.0's snapshots: hyper-sync's sample PRs lived in a scratch repo deleted on Nov 30, so a rebuild would show none until new sample PRs exist. Before it, v0.9.0 on Nov 30. On the owner's machine the CLI and the plugin are 0.18.1 (Dec 9), the CLI installed by `install.sh`. The next release bumps `@treefy/cli` and tags it ([docs/release.md](../docs/release.md)).
   - **The real Claude apps (checked Dec 1):** the desktop draws the trees. The phone doesn't yet: over Remote Control, from the desktop app's session and from `claude remote-control` alike, Claude's mobile app attaches no drawing surface (a probe plugin logged `$.session.surfaces()` as `[]` and no render asked), so the trees read as their text there. That is Claude's side; the plugin draws for `mobile` once the app asks. Still unchecked on the desktop: the marker pill's tooltip in its frame.
   - **Settled:** no GitHub topics (the owner, Dec 1); the hero's loop runs with no pause, as the owner wants it (WCAG 2.2.2 knowingly given up, ADR-050); the two demo PRs on the work repos, the scratch repos and the old `ouzx-me.html` preview are gone (closed or deleted on Nov 30).
2. **Dropped (Dec 1):** the app's title bar drawn in the window's own title bar; a browser's app window can't draw there ([the plan](plan.md), Decided on Dec 1).
3. **Round 6, v0.10.0 on Dec 1:** a key for every button left without one, images drawn in Files (before and after, `/api/image`, capped at 10 MB), and the PR first in the picker, the box and the PRs tab (ADR-054); each repo's docs under its own root tree, stale branches and main's own commits out of Your turn, and one writer of a store file at a time, so no note is lost (ADR-055).
4. **Found in round 6, fixed in v0.10.1:** every menu, the change picker among them, slides back inside a phone's screen (it ran off the right edge at 375 px); in a product's checkout `gh` resolved to the `upstream` remote, so the PR atlas showed Orkide's PRs: fixed on Dec 1 with `gh repo set-default` in treefy, abantcon and ouzx-me, and a step in the workspace's derive-project skill.
5. **Not checked on real machines:** macOS and Windows are out of scope for now (the owner, Dec 1); snap browser detection on a real snap.
6. **Yours to do:** nothing left. `/admin` signs in through an OAuth App and the `ANALYTICS_API_TOKEN` is set (both Dec 1, [docs/operations.md](../docs/operations.md)).
7. **Decided on Dec 1:** no telemetry, no signing. Starting agents from treefy is out of the plan.
8. **Round 6's calls, kept (decided Dec 1):** R reads the PRs again on the PR side (it approves in Review); Alt+T starts a new session (it types † on a Mac outside the app); images over 10 MB are not drawn; a branch is idle after 14 days without a commit, counted back from the repo's newest; stale branches are hidden from Overview's sections, not listed apart; with no root doc anywhere the app now marks nothing loose, as the review flags nothing (fixed on Dec 1).
9. **Older limits, from the web UI's reviews,** still open if they bite: a parent moved forward with `reset --hard` drops its child from the stack; branches named `docs`, `web` or `test` drop out of the PR atlas; a repo with no commit shows only an error; ⌘Z undoes in whatever repo is open; a branch made with `git branch part1 feat~2` still draws on top of `feat`; a hand-broken `repos.json` stops `treefy app` without naming the file; Shiki's grammars and the icons make the app's script large.
10. **Parked until you say:** a language server for exact definitions; the demo page [`demos/web.html`](demos/web.html), which still shows the old UI; prefetch on hover beyond Overview.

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

To look at the web UI in the desktop app's browser pane, `preview_start` with the `treefy-web` entry of `launch.json` in `.claude`; for the user's screen, emulate 1200x750. The local API now asks every route for a per-run key: a browser gets it by the page `treefy app` opens (a 0600 redirect page); a `curl` needs the key from the key file only you read, as a Bearer, or it gets a refusal.

## Watch out for

- **Installs in a worktree rewrite the shared hooks.** `pnpm install` runs lefthook's prepare, which writes `.git/hooks` shared by every worktree. After installing in a worktree, run `lefthook install` again in the main checkout. Never `bun install`: it rewrites the lockfile's world.
- **No windows on the user's screen.** `treefy app` opens an app window: in a test or a check, pass `--no-open` and look through a headless browser or the browser pane.
- **The per-run key.** Any call to the local API, in a test or a script, needs the run's key; a request without it is refused, a hunk or a file read outside the caller's root too.
- **The baseline.** `worktrees/treefy-baseline` is the tested version (126f370) kept runnable to set the web app beside; leave it until the user says.
- **Hot reload misses server modules.** `bun --hot` often keeps an old copy of a module the server imports. After a server change, restart the preview server (`preview_stop`, then `preview_start`).
- **The app's size is CSS zoom.** `vh` and `vw` don't follow zoom, so use `calc(N * var(--vh))` and `var(--vw)`. Divide a place taken from the pointer by `zoomOf()`.
- **Keys.** One keymap, `apps/local/app/lib/keys.ts` (ADR-046): a key moves there and every drawing follows. Prose writes a key as `[[action]]`, never a bare letter, and `Keys` draws it; a control with a key says it in its `Tip`. Something that floats is a layer (`useLayer`, or `pushLayer` outside a component), so Esc closes it alone.
- **Sticky inside a card.** `overflow: hidden` on an ancestor stops `position: sticky`; `.chg` uses `overflow: clip`.
- **A hidden pane pauses `requestAnimationFrame`.** Code that must run after a render uses `setTimeout`.
- **Playwright's browser is shared** with side sessions. Never close pages you didn't open, and never await a click or a wait without a timeout.
- **A kept copy first.** The server answers from what it built last and builds again behind it, so a `curl` right after a change shows the old answer; ask again with `after=<x-treefy-tag>`.
- **A branch's own review.** Once a branch has commits, `treefy review` with no argument reviews the committed ones; check a commit with `review commit:HEAD~1..HEAD` after it.
- **One global stylesheet.** A new class can collide with an old one; search before naming a class. The server serves `apps/local/dist`: rebuild after a UI change and reload with a new query string (`?v=N`).
- **treefy inside the workspace.** The outermost repo around treefy is orkide-solutions, so `treefy app` there serves the whole workspace; to see treefy alone, connect its folder with **Browse…** in the project switcher. `treefy review` reviews the repo you're in. treefy keeps its `.git` in its checkout; the overlap check skips the absorbed form, so absorbing it is safe.
- **Two commits for one change.** Commit and push in `treefy/` (straight to main); the workspace's root records the new pointer with `git add treefy` only when the user asks. The root holds the user's own uncommitted changes; never stage those.
- **Releases.** A tag `v*` must name the version `@treefy/cli` holds. The preview's snapshots are rebuilt at each release (`scripts/preview/publish.sh`). Nothing is signed. A push to main deploys the Workers.
- **Connected repos.** `repos.json` in `~/.config/treefy` lists the work workspace and its repos. Their names, branches and PRs never go into this repo, a commit message or a design doc; the repo is public.
- **Tidy trees.** A tree in a doc must stay as Tidy draws it, and every code reference must resolve. A change only CSS explains belongs under *the look*, which names `apps/local/app/styles.css`.
- **Orkide's tooling.** `pnpm fix` leaves treefy's Markdown alone; some oxlint rules are off for treefy's folders because their fixes change behaviour. Run the tests again after a fix. Orkide's apps and packages have no tree docs, so the review flags their changes as no node explaining them.
- **Don't touch:** the work repos' branches and PRs, the user's installed plugins, the sloth repo, until the user says.
