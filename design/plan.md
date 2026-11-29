# treefy's plan

Where you want treefy to go, as you put it on 2026-11-28. [future.md](future.md) is the research behind it: what to take from Zed, the desktop app's toolkit, shipping, the site and the preview, each with its sources, its phases and the decisions still yours. This page is the short version: what is decided, what is done, what comes next.

> We are not aiming to be an editor: we want a full PR and codebase management toolset for agentic development, with ease. Speed and simplicity, as Zed aims for.

```text
treefy's plan: PR and codebase management for agentic development, fast and simple
├── its home → orkide-solutions, as the submodule treefy beside Orkide's projects; done on 2026-11-28
├── 0. a project derived from Orkide → done on 2026-11-28 (ADR-036)
│     its own repo with its history; pnpm, Vitest and Ultracite, Bun the runtime only
│     packages/core, apps/cli, apps/local (was web/), apps/vscode, apps/desktop, apps/web, apps/api; the mod and skills at the root
├── 1. the desktop app → done on 2026-11-29: plain GPUI, in apps/desktop, docs/desktop.md
│   ├── the slice → GPUI beat the web app on scroll, idle CPU, memory and moves; both missed cold launch (f7e8ddd)
│   │     the integrated GPU and a single instance bring the launch within budget
│   ├── the full app → every web view, the local server as its sidecar, review marks in .git/treefy, text selection, treefy:// links, a trust prompt for unknown folders, a panic hook
│   ├── set beside the tested version (126f370, runnable at worktrees/treefy-baseline) → the local web app identical; the desktop app equal or better, but no backdrop blur, as GPUI has none
│   └── the core → still TypeScript, through the CLI; no Rust port, since the slice showed no bottleneck
├── 2. the web view → done on 2026-11-29: a preview only, /try/hyper-sync, /try/ouzx-me and /try/treefy from R2 (ADR-041)
│   ├── the samples → tree docs on their real mains (hyper-sync 4da0a98, ouzx-me 67506bc); their sample PRs live in two private scratch repos
│   └── scripts/preview/publish.sh rebuilds and uploads the snapshots at each release
├── 3. the landing page → done on 2026-11-29: https://treefy.ouzx.me, English only (ADR-037), in the web app's look (ADR-039), one public page (ADR-040)
│     stats from a small backend (ADR-038): downloads and /install.sh are counted, then sent to GitHub releases; /admin only for the stats
├── 4. the mod and the extension → raised to match the app on 2026-11-29: M1 to M6, M8, M9; E1 to E5, E7; review marks in the gutter and the pane; treefy mcp and treefy check <word>
│     not installed into your setup; the Rust core's WebAssembly waits on a Rust core
└── 5. shipping → done on 2026-11-29: the CLI as one binary for each OS, install.sh with checksums, the desktop app for each OS, all unsigned, on GitHub releases (docs/release.md)
      the repo went public (MIT, CITATION.cff); v0.1.0, then v0.1.1, v0.1.2 and v0.1.3 for the full review's fixes
```

## Decided

| What | How | When |
| --- | --- | --- |
| The aim | A full PR and codebase management toolset for agentic development, with ease; not an editor | 2026-11-28 |
| Inspiration | VS Code, and now Zed, are where solved problems are looked up, not models to match or rivals | 2026-11-28 |
| Where treefy lives | In the private workspace `orkide-solutions`, as the submodule `treefy`, its own repo `Ouzx/treefy` | Moved 2026-11-28 |
| What comes first | A new project derived from Orkide, with treefy's parts as its apps; not before you say | 2026-11-28 |
| The new project's shape | treefy's history comes along, it stays in treefy's own repo, and it follows Orkide from then on: pnpm and Vitest instead of Bun's runner | 2026-11-28 |
| The main app | A Rust desktop app on plain GPUI; GPUI Kit is Longbridge's, not Zed's, so it is left out | 2026-11-28 |
| The web view | A preview of prebuilt snapshots only, ported into the Orkide project; no repo by link there, as Workers run no git | 2026-11-28 |
| Any repo by its link | The desktop app's; the local web app connects one already, cloned by `gh` | 2026-11-28 |
| The preview's samples | hyper-sync and ouzx-me: each given tree docs and PRs that follow treefy, snapshotted, and those PRs deleted after | 2026-11-28 |
| The license | MIT, with a `CITATION.cff` that asks for a citation without making it a condition | 2026-11-28 |
| The site's address and language | `treefy.ouzx.me`, in English only | 2026-11-28 |
| The site's designer prompt | Approved as drafted, beside the workspace's briefs in `worktrees/.prototypes/treefy-landing/prompt.md` | 2026-11-28 |
| The site | A landing page in the web app's design language, no blog or content management; stats at most, from a small backend | 2026-11-28 |
| Who builds the site | One Opus 5.5 agent at max effort, after you've read its prompt | 2026-11-28 |
| The mod and the extension | Wait until the web app is as you want it | 2026-11-28 |
| The price | Free, now and always | 2026-11-28 |
| Shipping | The desktop app built for each OS and put on GitHub releases, nowhere else; the site and the preview deployed | 2026-11-28 |
| Telemetry | Planned, later | 2026-11-28 |
| For now | The web app only, local-first, as the place each feature is tried before the desktop app | 2026-11-28 |
| The toolkit | Plain GPUI, by the slice's numbers: it beat the web app on scroll, idle CPU, memory and moves; the launch is met with the integrated GPU and one instance | 2026-11-29 |
| Where the desktop app lives | `apps/desktop`, a Rust crate beside the CLI and the local app; it runs the local server as its sidecar | 2026-11-29 |
| Public | The repo is public at v0.1.0 (MIT); nothing is signed, and the Mac and Windows downloads say so | 2026-11-29 |
| The mod and the extension | Raised on 2026-11-29, ahead of the earlier "wait"; still not installed into your setup until you say | 2026-11-29 |

## Still yours to decide

1. **Starting agents from treefy.** Pick: later. The app covers the web UI now, so it can be taken up whenever you say.
2. **Signing.** The Mac and Windows downloads are unsigned. Apple's and Microsoft's certificates cost money and time; skip them unless the warnings turn people away.
3. **Telemetry.** Planned, later: the site counts visits and downloads, the apps count nothing.

## Next

Steps 0 to 5 are done. What is left is yours to call, none of it urgent:

| What | Where it stands |
| --- | --- |
| Open on your side | A GitHub OAuth app with `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` for `/admin`; an `ANALYTICS_API_TOKEN`; the two private scratch repos `Ouzx/treefy-sample-hyper-sync` and `Ouzx/treefy-sample-ouzx-me` deleted (`gh auth refresh -s delete_repo` first); installing the new plugin (`claude plugin update treefy`) and the extension (reinstall from `apps/vscode`); the workspace root's pointer to treefy, bumped when you ask; the two demo PRs on the work repos from Nov 25, unchanged |
| Later | Starting agents from treefy; telemetry; signing, if ever |
| Notes the reviews left, not fixed | The mod's own file reads are not contained (local display only); on Windows a stale single-instance port can be squatted (blocks launches, opens nothing); two launches within milliseconds can leave two instances; four writers of the session file can lose a note in a one-round-trip race |
| Untested on real hardware | macOS link delivery and quit; `register.cmd`; the Windows token folder's ACL; snap browser detection |

The phases, with their sizes, are in [future.md](future.md#phases); Homebrew, winget and Flathub are out, so are GPUI Kit and a sandbox for any repo in the preview.
