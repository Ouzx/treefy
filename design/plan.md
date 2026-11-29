# treefy's plan

Where you want treefy to go, as you put it on 2026-11-28. [future.md](future.md) is the research behind it: what to take from Zed, the desktop app's toolkit, shipping, the site and the preview, each with its sources, its phases and the decisions still yours. This page is the short version: what is decided, what is done, what comes next.

> We are not aiming to be an editor: we want a full PR and codebase management toolset for agentic development, with ease. Speed and simplicity, as Zed aims for.

```tree
treefy's plan: PR and codebase management for agentic development, fast and simple
├── its home → orkide-solutions, as the submodule treefy beside Orkide's projects; done on 2026-11-28
├── 0. a project derived from Orkide → done on 2026-11-28 (ADR-036)
│     its own repo with its history; pnpm, Vitest and Ultracite, Bun the runtime only
│     packages/core, apps/cli, apps/local (was web/), apps/web, apps/api; the mod and skills at the root
├── 1. the desktop app → built on plain GPUI, then dropped on 2026-11-29 at your call, with the VS Code extension (ADR-042)
│     47,857 lines of Rust re-drawing a 22,745-line Preact UI, kept in step by fixtures, with its own toolchain, CI and packages for five platforms: more cost than gain
│     the app's window is a browser's now: treefy app opens a Chromium-family browser's app window, else a default-browser tab
├── 2. the web view → done on 2026-11-29: a preview only, /try/hyper-sync, /try/ouzx-me and /try/treefy from R2 (ADR-041)
│   ├── the samples → tree docs on their real mains (hyper-sync 4da0a98, ouzx-me 67506bc); their sample PRs live in two private scratch repos
│   └── scripts/preview/publish.sh rebuilds and uploads the snapshots at each release
├── 3. the landing page → done on 2026-11-29: https://treefy.ouzx.me, English only (ADR-037), in the web app's look (ADR-039), one public page (ADR-040)
│     stats from a small backend (ADR-038): downloads and /install.sh are counted, then sent to GitHub releases; /admin only for the stats
├── 4. the mod → raised to match the app on 2026-11-29 (M1 to M6, M8, M9), then cut down that day to the trees in Claude's desktop and phone apps, and the skill (ADR-044)
│     the review lives in the app; agents get treefy from the CLI, as the skill says, or from treefy mcp, VS Code's agents and Claude's alike
└── 5. shipping → done on 2026-11-29: the CLI as one binary for each OS, install.sh with checksums, unsigned, on GitHub releases (docs/release.md)
      the repo went public (MIT, CITATION.cff); v0.1.0, then v0.1.1, v0.1.2 and v0.1.3 for the full review's fixes, each with the desktop app's packages too
      v0.2.0, the CLI alone, on 2026-11-29
```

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
| The site's designer prompt | Approved as drafted, beside the workspace's briefs in `worktrees/.prototypes/treefy-landing/prompt.md` | 2026-11-28 |
| The site | A landing page in the web app's design language, no blog or content management; stats at most, from a small backend | 2026-11-28 |
| Who builds the site | One Opus 5.5 agent at max effort, after you've read its prompt | 2026-11-28 |
| The mod | Wait until the web app is as you want it | 2026-11-28 |
| The price | Free, now and always | 2026-11-28 |
| Shipping | The CLI built for each OS and put on GitHub releases, nowhere else; the site and the preview deployed | 2026-11-29 |
| Telemetry | Planned, later | 2026-11-28 |
| For now | The web app only, local-first | 2026-11-28 |
| The desktop app and the extension | Dropped: they cost more than they gained. The app's window is a browser's; VS Code's agents get the tools from `treefy mcp` (ADR-042) | 2026-11-29 |
| Public | The repo is public at v0.1.0 (MIT); nothing is signed, and the README says so | 2026-11-29 |
| The mod | Raised to match the app (M1 to M6, M8, M9), then cut down to two things: the trees in Claude's replies, drawn in its desktop and phone apps, and the skill. The review lives in the app; agents use the CLI or `treefy mcp`; trees are fenced as `tree` (ADR-044) | 2026-11-29 |
| Starting agents from treefy | Out of the plan: treefy reviews what agents write; Claude's apps, VS Code and Zed start them | 2026-11-29 |
| The app | Named "the app", opened by `treefy app`, and installed with the CLI: a menu entry and a desktop shortcut on Linux and macOS (`install.sh`) and Windows (`install.ps1`); the app and the CLI collect no data (ADR-043) | 2026-11-29 |

## Still yours to decide

1. **Signing.** The Mac and Windows binaries are unsigned. Apple's and Microsoft's certificates cost money and time; skip them unless the warnings turn people away.
2. **Telemetry.** Planned, later: the site counts visits and downloads, the apps count nothing.

## Next

Steps 0 to 5 are done, the desktop app and the extension are dropped (ADR-042), the plugin does one thing (ADR-044), and v0.3.0, the CLI and the app, is out. The rest is yours to call, none of it urgent:

| What | Where it stands |
| --- | --- |
| Open on your side | A GitHub OAuth app with `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` for `/admin`; an `ANALYTICS_API_TOKEN`; the two private scratch repos `Ouzx/treefy-sample-hyper-sync` and `Ouzx/treefy-sample-ouzx-me` deleted (`gh auth refresh -s delete_repo` first); the two demo PRs on the work repos from Nov 25, unchanged |
| Later | Telemetry; signing, if ever |
| Notes the reviews left, not fixed | Four writers of the session file can lose a note in a one-round-trip race |
| Untested on real hardware | Snap browser detection |

The phases, with their sizes, are in [future.md](future.md#phases); Homebrew, winget and Flathub are out, so is a sandbox for any repo in the preview.
