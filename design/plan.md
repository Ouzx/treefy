# treefy's plan

```tree
treefy's plan: PR and codebase management for agentic development, fast and simple
├── Its home → orkide-solutions, as the submodule treefy beside Orkide's projects; done on 2026-11-28
├── 0. A project derived from Orkide → done on 2026-11-28 (ADR-036)
│     its own repo with its history; pnpm, Vitest and Ultracite, Bun the runtime only
│     packages/core, apps/cli, apps/local (was web/), apps/web, apps/api; the mod and skills at the root
├── 1. The desktop app → built on plain GPUI, then dropped on 2026-11-29 at your call, with the VS Code extension (ADR-042)
│     47,857 lines of Rust re-drawing a 22,745-line Preact UI, kept in step by fixtures, with its own toolchain, CI and packages for five platforms: more cost than gain
│     the app's window is a browser's now: treefy app opens a Chromium-family browser's app window, else a default-browser tab
├── 2. The web view → done on 2026-11-29: a preview only, /try/hyper-sync, /try/ouzx-me and /try/treefy from R2 (ADR-041)
│   ├── The samples → tree docs on their real mains (hyper-sync 4da0a98, ouzx-me 67506bc); their sample PRs live in two private scratch repos
│   └── scripts/preview/publish.sh rebuilds and uploads the snapshots at each release
├── 3. The landing page → done on 2026-11-29: https://treefy.ouzx.me, English only (ADR-037), in the web app's look (ADR-039), one public page (ADR-040)
│     stats from a small backend (ADR-038): downloads and /install.sh are counted, then sent to GitHub releases; /admin only for the stats
├── 4. The mod → raised to match the app on 2026-11-29 (M1 to M6, M8, M9), then cut down that day to the trees in Claude's desktop and phone apps, and the skill (ADR-044)
│     the review lives in the app; agents get treefy from the CLI, as the skill says, or from treefy mcp, VS Code's agents and Claude's alike
├── 5. Shipping → done on 2026-11-29: the CLI as one binary for each OS, install.sh with checksums, unsigned, on GitHub releases (docs/release.md)
│     the repo went public (MIT, CITATION.cff); v0.1.0, then v0.1.1, v0.1.2 and v0.1.3 for the full review's fixes, each with the desktop app's packages too
│     v0.2.0, the CLI alone; v0.3.0, the CLI and the app installed together (ADR-043); v0.4.0, treefy app --review
├── 6. Your review of what shipped → the night of 2026-11-29 to 30, then v0.5.0, v0.6.0 after round 3, v0.7.0 after round 4, v0.8.0 after round 5, v0.8.1 for three accuracy fixes and v0.9.0 for read first, on 2026-11-30; v0.10.0 for round 6 on 2026-12-01
│     the app, two rounds: its window an app's (ADR-045), keys as a game's and layers (ADR-046), connecting, the tour, binary files
│     the plugin 0.7.0 to 0.9.0: a view for reading, options A. to H., wrapped rows, a row highlighted by a click; the skill's options and session stories
│     the landing redesigned around a change read by its flows (ADR-047); the mark a t; the README and the docs refreshed
│     round 3: rails of one weight, the app's back and forward with scroll, the landing used not watched (ADR-048 to ADR-050); Orkide's flows as tree docs
├── Decided → what is settled, as a table: the aim, the inspiration, the shape, the license, the price, shipping, the plugin, the keys, the landing, read first
├── Decided on Dec 1 → signing, telemetry, topics, the title bar, macOS and Windows, round 6's calls
└── Next → what is left, none of it urgent: v0.10.0 and the open items
```

Where you want treefy to go, as you put it on 2026-11-28. [future.md](future.md) is the research behind it: what to take from Zed, the desktop app's toolkit, shipping, the site and the preview, each with its sources, its phases and the decisions still yours. This page is the short version: what is decided, what is done, what comes next.

> We are not aiming to be an editor: we want a full PR and codebase management toolset for agentic development, with ease. Speed and simplicity, as Zed aims for.

## Decided

| What | How | When |
| --- | --- | --- |
| The aim | A full PR and codebase management toolset for agentic development, with ease; not an editor | 2026-11-28 |
| Inspiration | VS Code, and now Zed, are where solved problems are looked up, not models to match or rivals | 2026-11-28 |
| Where treefy lives | In the private workspace `orkide-solutions`, as the submodule `treefy`, its own repo `Ouzx/treefy` | Moved 2026-11-28 |
| What comes first | A new project derived from Orkide, with treefy's parts as its apps; not before you say | 2026-11-28 |
| The new project's shape | treefy's history comes along, it stays in treefy's own repo, and it follows Orkide from then on: pnpm and Vitest instead of Bun's runner | 2026-11-28 |
| The main app | The web app, in the window `treefy app` opens; the Rust desktop app on GPUI was built, then dropped (ADR-042) | 2026-11-29 |
| The web view | A preview of prebuilt snapshots only, ported into the Orkide project; no repo by link there, as Workers run no git | 2026-11-28 |
| Any repo by its link | The local web app's, cloned by `gh` | 2026-11-29 |
| The preview's samples | hyper-sync and ouzx-me: each given tree docs and PRs that follow treefy, snapshotted, and those PRs deleted after | 2026-11-28 |
| The license | MIT, with a `CITATION.cff` that asks for a citation without making it a condition | 2026-11-28 |
| The site's address and language | `treefy.ouzx.me`, in English only | 2026-11-28 |
| The site's designer prompt | Approved as drafted, beside the workspace's briefs in `prompt.md` in `worktrees/.prototypes/treefy-landing` | 2026-11-28 |
| The site | A landing page in the web app's design language, no blog or content management; stats at most, from a small backend | 2026-11-28 |
| Who builds the site | One Opus 5.5 agent at max effort, after you've read its prompt | 2026-11-28 |
| The mod | Wait until the web app is as you want it | 2026-11-28 |
| The price | Free, now and always | 2026-11-28 |
| Shipping | The CLI built for each OS and put on GitHub releases, nowhere else; the site and the preview deployed | 2026-11-29 |
| Telemetry | None in the app or the CLI: they collect no data (ADR-043); the site's counts of visits and downloads are enough | 2026-12-01 |
| For now | The web app only, local-first | 2026-11-28 |
| The desktop app and the extension | Dropped: they cost more than they gained. The app's window is a browser's; VS Code's agents get the tools from `treefy mcp` (ADR-042) | 2026-11-29 |
| Public | The repo is public at v0.1.0 (MIT); nothing is signed, and the README says so | 2026-11-29 |
| The mod | Raised to match the app (M1 to M6, M8, M9), then cut down to two things: the trees in Claude's replies, drawn in its desktop and phone apps, and the skill. The review lives in the app; agents use the CLI or `treefy mcp`; trees are fenced as `tree` (ADR-044) | 2026-11-29 |
| Starting agents from treefy | Out of the plan: treefy reviews what agents write; Claude's apps, VS Code and Zed start them | 2026-11-29 |
| The app | Named "the app", opened by `treefy app`, and installed with the CLI: a menu entry on Linux, macOS and Windows, with a desktop shortcut on macOS and Windows (`install.sh`, `install.ps1`); the app and the CLI collect no data (ADR-043) | 2026-11-29 |
| The app window | The app's own menus and keys only, in the window `treefy app` opens; a browser's tab and the previews keep the browser's (ADR-045) | 2026-11-29 |
| The keys | One keymap laid out as a game's: the number row for the views, W A S D to move, Q and E the tabs, Space the main thing, the rest around the left hand; every key drawn one way; Esc closes the top layer alone (ADR-046) | 2026-11-30 |
| The plugin's view | For reading: a tree whole at first, folded by its badges, long lines wrapped, a row highlighted by a click, a legend's markers its filters; options `A.` to `H.` in the format, drawn as letter chips (ADR-044's updates) | 2026-11-30 |
| The landing | treefy at work in the hero, the page built around a change read by its flows, scaled with the screen, glass where something shows through; no video (ADR-047) | 2026-11-30 |
| What treefy says it is | A change is read by its flows, in the order the agent's tour gives, not as files A to Z; answers short enough to read; the review session is how you talk to your own agent, not an AI feature | 2026-11-30 |
| Read first | Review effort follows trust: must-read nodes (a legend's `must read`), the agent's doubts (`treefy doubt`) and a fresh agent's pre-review (`treefy prereview`, ✓ ? ✗) lead, must-read changes checked one at a time; the plugin's guard back, through the installed CLI (ADR-052) | 2026-11-30 |

## Decided on Dec 1

The owner left these calls to the agent; each as decided:

1. **Signing.** None: macOS and Windows are out of scope for now, and their certificates cost money and time. The binaries stay unsigned, as the README says.
2. **Telemetry.** None in the app or the CLI; the site's counts of visits and downloads are enough.
3. **GitHub topics.** None, as the owner said.
4. **The app's title bar in the window's own title bar.** Dropped: `treefy app` opens a browser's app window, which can't draw into its title bar (only an installed web app can, through the window-controls overlay).
5. **macOS and Windows.** Out of scope for now: the app window, the folder dialog, the keys and `install.ps1` stay untested there.
6. **Round 6's calls.** Kept as built: R reads the PRs again on the PR side, Alt+T starts a new session, images over 10 MB aren't drawn, a branch is idle after 14 days, stale branches are hidden from Overview's sections. With no root doc anywhere, the app now marks nothing loose, as the review flags nothing.

## Next

Steps 0 to 5 are done, the desktop app and the extension are dropped (ADR-042), the plugin draws trees and guards the tree docs (ADR-044, ADR-052), and your review of the app, the plugin and the landing is built (step 6), then read first (ADR-052), released as v0.9.0, and round 6 (ADR-054, ADR-055), released as v0.10.0, then its fixes as v0.10.1, and the Dec 2 round (the plugin's room, Open in treefy, the Draw page, `treefy draw`, session stories) as v0.11.0, then markers as pills and the Draw page's filters as v0.11.1, and a tree named by a file's path opening that file as v0.11.2, one named review opening its change as v0.11.3, and the owner's Dec 3 round (quiet toasts, the check at the right, calls and flags in mentions, a PR opened on GitHub) as v0.11.4, and `treefy ready`, what's left before a change is ready to merge, which the skill runs when a PR's work is done, as v0.12.0, then checking the whole change across a workspace's repos as v0.12.1, and the owner's Wizard round (one card per file, the agent's calls inline, context to the file's edges, the uses peek as VS Code's) as v0.13.0, then the review round (keys that move and scroll, a one-line tree, one node card, the root standing for its flow, hunks as GitHub's) as v0.14.0, and the second review round (Space only marks, cards a stop each, redo, the tree as wide as its rows, a call framing its lines, repos linked per project, one token sheet, long files drawn plain first) as v0.15.0, and the fixes of two full-repo reviews (a PR's base, the key out of cookies, a note's reply kept, submodule worktrees) as v0.15.1, and the third round (code drawn near the view only, the pick always in view, agent calls on hover, a narrower tree, tabs, notes that go back) as v0.16.0, and its window in a browser profile of its own as v0.16.1, and the fourth round (Double Space both ways, the keys kept in the node, the page's own find, the agent's own color, the legend everywhere, repos to link counted once) as v0.17.0, and the fifth round (Enter and Backspace for a whole node, the Wizard walking as Review, the keys alike on every page and dialog, the agent's marks wholly orchid, a note's places that go to their lines) as v0.18.0, and the fixes of two full-repo reviews of it as v0.18.1, and the sixth round (another repo's code read on the review's branch, linked by itself when it sits beside on that branch, a 404 for what can't be read, a press outside a layer that only closes it, the tree motions and the side they act on) as v0.19.0, and the arrows scrolling that side, with H shutting the legend, as v0.19.1, and the seventh round (a changed card whole first, its toggle floating, Shift+Q; Alt+W and Alt+S opening the gap nearest; the description the changes' first stop; Shift with the side arrows moving the tree's line; the box's prs:, branches: and commits:, ` twice) as v0.20.0, and the eighth round (Ctrl+P and Ctrl+Shift+P, projects: in the box, emptied sessions out of the list, Shift+W/S expanding with the flows on Alt, the tours brought up to date) as v0.21.0, and a tour step's circle its check, done or not again, as v0.21.1, and the fixes of a visual review in the owner's own Chrome, with Uncheck all for a tour, as v0.21.2, and the ninth round (the number row for the tabs of what's on top and Q and E for the tabs inside, a third backtick for the projects, a PR's branch and target in the switcher, a styled page for a tab with no key, tooltips whose keys do what they say, the app's heavy checks run by hand, the README's pictures from today's app) as v0.28.0, and the tenth round (keys for one hand, the whole file with a minimap, your verdict and Viewed sent to GitHub, the git hooks doing CI's work, treefy next and the open notes handed over as a session starts; design/round-10.md) as v0.35.0, then a PR's flows past GitHub's limit in comments, checked a doc at a time (ADR-128), as v0.36.0, and the plugin's steps in their own hue with pr#, branch# and repo# drawn with their icons as v0.37.0, and round 17 (Diff's bar icons alone, its PR in a new tab and its message over the cards, a review message apart from the PR's, a PR's source branch in the plugin) as v0.38.0, then its follow-ups (the PR view's close button, keys for the description and the whole file, around the changes by default again) as v0.38.1, and round 19 (the merge order and every repo of a workspace, the ready check before an agent stops, images in notes) as v0.39.0, and round 20 (the order arranged by agents, one search in both dialogs, faster push checks) as v0.40.0, and two reviews of the whole code with their fixes, and far less work done again, as v0.41.0, and a lighter treefy beside a game (ADR-150) and the merged PRs' validation tree as v0.42.0, and one review for a workspace and the repos in it (ADR-151), with the owner's fixes of Dec 24, as v0.42.1 and v0.42.2, and how each PR's merging stands, Refresh, and a doc's references placed in its own repo, as v0.43.0, and the app's trees in the plugin's colors (ADR-152) as v0.44.0, and Esc closing a peek on a word picked as v0.44.1, and the calm overhaul in three rounds (ADR-153 to ADR-170) as v0.45.0, and round four (each page left as it is, Overview for every repo of a workspace, what counts as read and what goes to GitHub, ADR-171) as v0.46.0, and three of its backgrounds taken out and the right-click's menu kept open after Back as v0.46.1, and what a review of the whole app from outside found, with the PR a press away in the bar, as v0.47.0, and the lag, the pictures and a step's part (ADR-173, ADR-174) as v0.49.1. The rest is yours to call, none of it urgent:

| What | Where it stands |
| --- | --- |
| v0.10.0 | Out on 2026-12-01 with round 6: a key for every button, images in Files, the PR first in the picker, the box and the PRs tab (ADR-054); each repo under its own root, Your turn for live work only, no lost notes (ADR-055). Before it, v0.9.0 on 2026-11-30 after v0.6.0 (round 3 and Orkide's flows), v0.7.0 (round 4), v0.8.0 (round 5, the PR first), v0.8.1 (three accuracy fixes: old branches read main's tree docs, calls over several lines, new folders watched) and read first (must-read nodes, doubts, a fresh agent's pre-review, the guard back; plugin 0.10.0), tagged and built by the release workflow, the previews rebuilt with `/try` on two samples ([docs/release.md](../docs/release.md)) |
| The app, still open | A verdict on a real GitHub, and the public pages, which show the old app: [the hand-off](handoff.md), Start here |
| Untested on real machines | macOS and Windows out of scope for now; snap browser detection on a real snap |
| Open on your side | Nothing for `/admin`: its OAuth App and the `ANALYTICS_API_TOKEN` are set (Dec 1); the two demo PRs on the work repos from Nov 25 were closed on Nov 30 |
| Later | Nothing planned: no telemetry, no signing (decided Dec 1) |
| Notes the reviews left, not fixed | None: the session file's race is fixed (ADR-055) |

The phases, with their sizes, are in [future.md](future.md), under Phases; Homebrew, winget and Flathub are out, so is a sandbox for any repo in the preview.
