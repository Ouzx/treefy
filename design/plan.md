# treefy's plan

Where you want treefy to go, as you put it on 2026-11-28. [future.md](future.md) is the research behind it: what to take from Zed, the desktop app's toolkit, shipping, the site and the preview, each with its sources, its phases and the decisions still yours. This page is the short version: what is decided, what is done, what comes next.

> We are not aiming to be an editor: we want a full PR and codebase management toolset for agentic development, with ease. Speed and simplicity, as Zed aims for.

```text
treefy's plan: PR and codebase management for agentic development, fast and simple
├── its home → orkide-solutions, as the submodule treefy beside Orkide's projects; done on 2026-11-28
├── 0. a project derived from Orkide → the site, the preview and the desktop app as its apps, today's treefy moved in with its history; done on 2026-11-28
│     in treefy's own repo, on Orkide's tooling from then on: pnpm and Vitest
├── 1. the desktop app → the main app, in Rust; plain GPUI, as Zed is built
│   ├── a slice first → one agent branch's review, timed against today's web app
│   │   ├── fast enough → the app is built on GPUI
│   │   └── too slow, or GPUI blocks the work → Tauri around today's app, and GPUI waits
│   └── the core → today's TypeScript core first, through the CLI; ported to Rust only if the slice shows it is the bottleneck
├── 2. the web view → a preview only: prebuilt snapshots of two sample repos, hyper-sync and ouzx-me
│     ported into the Orkide project; a public repo by its link is the desktop app's, as Workers run no git; until the desktop app covers it, it stays your UI
├── 3. the landing page → no blog, no content management; at most a small backend that counts who, where, when and what
│     in the web app's design language, by one Opus 5.5 max agent once you've read its prompt
├── 4. the mod and the extension → raised to match the app on 2026-11-29, on wt/mod: future.md's M1 to M9 but M7, E1 to E7 but E4 and E6
│     the review marks wait on .git/treefy; the Rust core's WebAssembly waits on the core
└── 5. shipping → binaries for each OS on GitHub releases only; the CLI as one binary too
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

## Still yours to decide

1. **Starting agents from treefy.** Pick: later, once the app covers the web UI.

## Next

1. **The project derived from Orkide:** done on 2026-11-28 (ADR-036): treefy's parts are its apps and packages, on pnpm, Vitest and Vite; the site, the preview and the desktop app join as apps.
2. **The landing page:** one designer agent, from its approved prompt, once the project exists.
3. **The samples:** hyper-sync and ouzx-me given tree docs and PRs that follow treefy, then snapshotted for the preview; those PRs deleted after.
4. **The GPUI slice:** one review in a GPUI window, fed by `treefy review --json`, timed against the web app.

The phases, with their sizes, are in [future.md](future.md#phases); since then, signing, Homebrew, winget and Flathub are out, so are GPUI Kit and a sandbox for any repo in the preview.
