# treefy's future

```tree
treefy's next form: PR and codebase management for agentic work, in a desktop app that feels instant, with a page to try it
├── Where treefy stands → the parts and their sizes on 2026-11-28, the plans as the brief gave them
├── 1. Zed, and what treefy takes from it → take GPUI, which is Apache-2.0; its editor crates are GPL, and its Delta now reviews agents' work too
│   ├── Copy → git through the CLI, actions and keymaps, the Git Graph's drawing, watching with notify
│   ├── Adapt → GPUI Kit's diff and tree, springs for motion, the atlas on a canvas, ACP for agents
│   └── Avoid → the editor and multibuffer, the extension system, crates.io's gpui 0.2.2
├── 2. The desktop app → GPUI with GPUI Kit, in a Rust workspace beside the TS parts
│   ├── 1. A slice → one agent branch's review, fed by today's treefy review --json, timed against the web app
│   │   ├── Meets the budget on the beast → the app is built on GPUI
│   │   └── Misses it, or GPUI blocks the work → Tauri wraps today's app, and GPUI waits
│   ├── 2. The core → ported to Rust behind shared fixtures; WebAssembly for the web preview, the mod and the extension
│   ├── 3. git → the CLI for everything, wrapped as Zed wraps it; gitoxide only for reads that measure hot
│   ├── 4. GitHub → gh's token, else a GitHub App; GraphQL to list, REST with ETags to poll, async merges for stacks
│   ├── 5. State → .git/treefy stays the contract with agents, and the review marks move into it
│   └── 6. Agents → files, the CLI and treefy mcp for any agent; starting agents over ACP comes later
├── 3. Shipping binaries → each OS built on its own runner; the app shipped as Zed ships, the CLI through dist
│   ├── 1. macOS signed and notarized, Linux tarballs with install.sh → $99 a year
│   ├── 2. Auto-update with a checked signature, and a Homebrew tap
│   ├── 3. Windows, signed by the route you pick; winget and Scoop → $0 to $309 a year
│   └── 4. AUR, Snap, Homebrew's own casks once the repo qualifies; Flathub last
├── 4. The landing page and the preview → treefy-site, derived from Orkide, at treefy.ouzx.me
│   ├── Stats → Orkide's counts without cookies, named events, and a salt that dies with its day
│   ├── 1. Sample snapshots → served from R2, a click away
│   └── 2. Any public repo → a link that builds a snapshot in a Cloudflare sandbox, kept by its branches' tips
│       └── No tree docs there → changes, PRs and lanes, every change unexplained ← the samples show the flows
├── 5. The mod and the extension → when you say: tools, a band and the session in the mod; flows, threads and tools in VS Code
├── 6. Phases → decide; the site, the slice and the core side by side; then the app, shipping, any repo, the mod
│   ├── A slice that misses its budget → the app's phase changes toolkit, and the others stand
│   └── A choice this plan can't make → listed at the end, each with my pick
└── Decisions waiting on you → nine, each with my pick and the other way
```

What treefy becomes after the web UI: a desktop app that feels instant, built the way Zed is built; one core under every part; a landing page in your Orkide workspace, with a link that tries treefy on any public repo; and a mod and an extension that match the app. Written on 2026-11-28 as research and a plan: nothing here is built or decided. Every link was read that day, by this session or its research agents, and a source's own date is given where it matters. Each part keeps apart its **findings** (facts, each with its source), its **assumptions** (reasoning nobody checked) and its **recommendation** (proposals). Sizes are as in [the ideas](ideas.md): S one session, M a few, L a round like the web UI's, XL a version like v2.

## Where treefy stands

Facts, from the repo on 2026-11-28:

| Part | Lines, tests apart | What it is |
| --- | --- | --- |
| Core, `src/` | 1,603 (tests 1,399) | Parse, tidy and diff trees; tree docs, links, symbols; the review over git, through an `Io` that runs git and reads files |
| CLI, `cli/` | 241 | `treefy diff, files, docs, review, check, web, notes, tour`, on Bun |
| Server, `web/` (`*.ts`) | 1,966 | The API over git and `gh`, the kept copies, the notes store, the snapshot builder |
| App, `web/app/` | 11,980, and 1,468 of CSS | Preact: Overview, Review, Wizard, PRs, Files, Docs, the box, the review session |
| Mod, `mod/` | 1,217 | Trees in replies, the review pane, the edit and stop hooks |
| Extension, `vscode/src/` | 338 | Trees in the Markdown preview, colors in the editor |

- Most of [borrow](borrow.md)'s 40 features were built on 2026-11-28, from `cce9d52` to `a7ad67e`.
- Everything is local: the server on 127.0.0.1, state in `.git/treefy` and the browser, GitHub through `gh`. A snapshot page is one HTML file holding the app and a repo's reviews; [the demo](demos/web.html) is 2.6 MB.
- There is no license yet; which one is an open item since [v1](v1.md).

Your plans, as the brief gave them: the web view becomes a preview, for trying treefy on public repos or on a sample; treefy joins `~/Projects/orkide-solutions` as an Orkide project with a landing page, no blog or CMS, and at most a tiny backend for statistics; the mod and the extension catch up with the app; and the main product becomes a Rust desktop app, with Zed as the model.

## Zed, and what treefy takes from it

### Findings

**How GPUI is built** (facts):

- Zed's stable release, v1.30.2 of 2026-11-25, ships for macOS, Windows and Linux on arm64 and x64, Wayland and X11 ([v1.30.2](https://github.com/zed-industries/zed/releases/tag/v1.30.2)).
- GPUI draws every frame on the GPU: Metal on macOS, Direct3D 11 with DirectWrite on Windows ([#34374](https://github.com/zed-industries/zed/pull/34374)), and wgpu over Vulkan or GLES on Linux, which replaced Blade on 2026-02-13 ([#46758](https://github.com/zed-industries/zed/pull/46758)). A frame is a scene of quads, paths, shadows and glyphs, each drawn by a shader; at 120 Hz the budget is 8.33 ms ([scene.rs](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/src/scene.rs), [120 FPS](https://zed.dev/blog/120fps)).
- Layout is Taffy, flexbox and grid, behind a Tailwind-like `div()` builder. Views are entities that render; `uniform_list` and `list` draw only the rows in view; `canvas` paints paths, SVG and images ([README](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/README.md), [uniform_list.rs](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/src/elements/uniform_list.rs)).
- The `App` owns every entity, and a `Context` notifies, observes, subscribes and emits ([contexts.md](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/docs/contexts.md)). Work runs on a foreground and a background executor; a task is cancelled when dropped; tests run on a deterministic scheduler with a fake clock ([executor.rs](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/src/executor.rs), [test.rs](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/src/test.rs)).
- Actions are bound to keys per context in a JSON keymap, and the command palette lists what the focused element can do ([key_dispatch.md](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/docs/key_dispatch.md)).
- Motion: animations with easing, and since 2026-08-17 springs that keep their speed when retargeted ([spring.rs](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/src/spring.rs)). GPUI honours a reduce-motion flag but never reads the system's; GPUI Kit's base crate does ([reduce_motion.rs](https://github.com/longbridge/gpui-kit/blob/main/crates/base/src/reduce_motion.rs)). Hot reload came on 2026-10-17 ([#65738](https://github.com/zed-industries/zed/pull/65738)).
- Screen readers: AccessKit landed on 2026-05-27 ([#56065](https://github.com/zed-industries/zed/pull/56065)), but Zed still starts without it unless `ZED_EXPERIMENTAL_A11Y=1` is set ([main.rs](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/zed/src/main.rs)), and Windows screen readers get nothing ([#41138](https://github.com/zed-industries/zed/issues/41138)).

**How mature it is** (facts):

- The `gpui` on crates.io is 0.2.2, from 2025-10-22, still on Blade and without AccessKit ([crates.io](https://crates.io/crates/gpui)). The README says "pre-1.0" and "There will often be breaking changes", and points to Zed's source to learn from ([README](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/gpui/README.md)). Weekly releases are being set up ([discussion](https://github.com/zed-industries/zed/discussions/55271), 2026-10-30), and none has shipped. Meanwhile Longbridge publishes weekly `gpui-pre` snapshots ([gpui-pre](https://crates.io/crates/gpui-pre)), and lineages can't be mixed.
- 582 commits touched GPUI in the past year, from 153 authors. Recent breaks moved the app's entry point into a crate of its own, renamed the scroll event and removed hand-written `IntoElement` impls ([#49277](https://github.com/zed-industries/zed/pull/49277), [#65805](https://github.com/zed-industries/zed/pull/65805), [#64864](https://github.com/zed-industries/zed/pull/64864)).
- GPUI Kit, formerly gpui-component, Apache-2.0, 0.11.0 on 2026-11-23: 75+ components, among them a virtualized read-only diff in split or unified view with sticky file headers and notes under lines, a tree, a virtual table, a dock and a command palette ([gpui-kit](https://github.com/longbridge/gpui-kit), [its diff](https://github.com/longbridge/gpui-kit/blob/main/crates/component/src/diff/mod.rs)).
- Upstream GPUI rebuilds the whole frame. Longbridge measured 2.7–6.0 ms of main-thread CPU a frame on Linux while something scrolls or spins, and 0.4–0.8 ms in its retained fork, `gpui-fast` ([gpui-fast](https://github.com/longbridge/gpui-fast); the vendor's own numbers).
- Apps on it besides Zed: Longbridge Pro; Cap, which left Tauri and cut CPU from 76.6% to 17.5% and memory from 3,724 to 440 MiB in its editor ([Cap](https://cap.so/blog/rebuilding-cap-in-gpui), 2026-10-21); and Discord, rewriting its clients ([InfoQ](https://infoq.com/news/2026/11/discord-rust-rewrite-gpui-zed), 2026-11-19).

**Zed's parts that matter to treefy** (facts):

- **Git through the CLI only**, since 2026-06-02: libgit2 couldn't read reftable repositories, and removing it dropped about 30,000 lines of C ([#53453](https://github.com/zed-industries/zed/pull/53453)). Every call gets `--no-optional-locks`, `-c core.fsmonitor=false` and `--no-pager`, with hooks and credential helpers blanked in untrusted repos, and one long-lived `git cat-file --batch` serves file reads ([repository.rs](https://github.com/zed-industries/zed/blob/main/crates/git/src/repository.rs)). Batching diff bases through it took 996 diffs from 25.4 s to 314 ms ([#67026](https://github.com/zed-industries/zed/pull/67026)).
- **The git panel** stages files and hunks, commits, stashes, pushes and pulls, switches branches and worktrees, and shows blame, a file's history and conflicts; the project's diff reads split or unified, with word marks, and a branch's diff takes the base you pick ([Git docs](https://zed.dev/docs/git)).
- **A Git Graph** since 2026-01-23: `git log --format=%H%x00%P%x00%D` streamed in chunks, each row drawn with `paint_path` in a `uniform_list` ([#44434](https://github.com/zed-industries/zed/pull/44434)).
- **Watching**: a background scanner over `notify` and the `ignore` crate, at 100 ms latency ([worktree.rs](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/worktree/src/worktree.rs)).
- **Multibuffers**: excerpts of many files in one scrolling view; an agent's changes open in one, to keep or reject each hunk ([agent panel](https://zed.dev/docs/ai/agent-panel)).
- **Agents** run as separate processes over ACP, Claude through `claude-agent-acp` ([external agents](https://zed.dev/docs/ai/external-agents)).
- **Extensions** are WebAssembly run by wasmtime, with hooks for languages, slash commands and context servers, and none for UI ([extension.wit](https://github.com/zed-industries/zed/blob/0f009536a0262b3c0e1e10d25ad87162bab43a7f/crates/extension_api/wit/since_v0.8.0/extension.wit)).
- **Delta**, from Zed's makers: "a multiplayer environment for coding with agents and reviewing what they build" ([introducing Delta](https://zed.dev/blog/introducing-delta), 2026-08-12), in public beta since 2026-09-16 under the title "Replace PRs with Delta": threads instead of pull requests, a review that guides you through a branch's changes with the original agent's context, comments anchored to code as it evolves, on macOS, Linux, Windows and the web ([public beta](https://zed.dev/blog/delta-public-beta)). GitButler, too, started a GPUI client "built for watching what coding agents change" on 2026-10-23 ([but-gpui](https://github.com/gitbutlerapp/gitbutler/tree/master/crates/but-gpui)).

**Licenses** (facts): 37 of Zed's 255 crates are Apache-2.0: GPUI and its platform crates, `sum_tree`, `collections`, `util`, `scheduler`, `http_client` and a few more. The other 218 are GPL-3.0-or-later, `git`, `rope`, `multi_buffer`, `editor`, `ui`, `git_ui`, `worktree`, `picker` and `command_palette` among them. No AGPL is left since `collab` moved to the GPL on 2026-05-28 ([#57948](https://github.com/zed-industries/zed/pull/57948)). Linking GPL code makes the whole program GPL ([GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#GPLStaticVsDynamic)).

### Assumptions

- Delta and GitButler's GPUI client aim at the job treefy does: reviewing what agents write. treefy's difference is the flows: a review starts from the repo's tree docs, on plain git and GitHub, locally, and any agent reads and writes it through files.
- Zed's editor crates would help treefy little even under the GPL: they are unpublished, tied to Zed's monorepo, and change weekly.

### Recommendation

| Zed's | In treefy | Why |
| --- | --- | --- |
| GPUI | Take it, pinned to one lineage: `gpui-pre` at the version GPUI Kit pins, upgraded once a month | Zed's speed, under Apache-2.0 |
| GPUI Kit's diff, tree, virtual table and palette | Take them, restyled | Most of a review's widgets exist |
| Git through the CLI with its guards, one `cat-file --batch`, one job at a time per repo | Copy the method; the code is GPL | treefy already runs git; Zed shows how to make it fast |
| The Git Graph's drawing | Copy the method | The PRs view's lanes, drawn row by row |
| Actions, key contexts, a JSON keymap, a palette of what the focus can do | Copy | treefy's keys and box, native |
| Springs, `Animation`, and GPUI Kit's presence and stagger | Adapt, reading the system's reduce-motion setting | Your micro-interactions, at little frame cost |
| The atlas | A canvas element, its force simulation on the background executor, stopped once it settles | Anything that moves costs CPU every frame |
| `notify` and `ignore`, about 100 ms | Copy | Reviews refresh as agents write |
| ACP | Later, to start an agent from a note (part 2) | The protocol Zed, JetBrains and the agents share |
| The editor, multibuffer, display map and extension system | Avoid | GPL, and an editor's machinery |
| crates.io's `gpui` 0.2.2 | Avoid | Thirteen months old |

## The desktop app

### Findings: GPUI against the others

| Toolkit | Now | Speed, measured | Screen readers | For treefy |
| --- | --- | --- | --- | --- |
| GPUI with GPUI Kit | Zed's main, `gpui-pre` weekly; Kit 0.11.0 | First frame in 91–105 ms against Tauri's 289–626 ms, and 39–41 MiB against 75–267 MiB ([Podbag](https://podbag.dev/blog/gpui-tauri-desktop-ui/), 2026-11-26); 100,000 rows scrolled at a p99 of 8.29 ms, the best of five toolkits, using the most CPU ([bake-off](https://github.com/zed-industries/zed/discussions/63832), 2026-09-06) | AccessKit, experimental | A Rust rewrite of the UI; Kit has the widgets a review needs |
| Tauri 2 | 2.12.7, 2026-11-18; a Chromium runtime is in Tauri 3's alpha ([tauri-runtime-cef](https://crates.io/crates/tauri-runtime-cef)) | 307–739 MB in one five-module test, 660 MB for a 240-node canvas ([Zenn](https://zenn.dev/mizugeeks/articles/1019cf2353d343?locale=en), 2026-08-15) | The browser's | Today's Preact app runs almost unchanged; on Linux it runs on WebKitGTK, whose NVIDIA and DMA-BUF problems and slow canvas paths Tauri's own docs list ([Linux graphics](https://v2.tauri.app/develop/debug/linux-graphics/)) |
| egui | 0.37.0, 2026-10-15, a breaking release every few months ([changelog](https://github.com/emilk/egui/blob/main/CHANGELOG.md)) | p99 11.68 ms on the same 100,000 rows | AccessKit, on by default | The easiest graphs; the least polish and motion |
| Iced | 0.14.0, 2025-12-07 ([release](https://github.com/iced-rs/iced/releases/tag/0.14.0)) | No comparable numbers | None upstream ([#552](https://github.com/iced-rs/iced/issues/552)) | No virtual list; selectable text unreleased |
| Slint | 1.19.1, 2026-11-24; GPLv3, a royalty-free license that asks for attribution, or commercial ([license](https://github.com/slint-ui/slint/blob/master/LICENSE.md)) | The least memory and the slowest first frame, 190 ms, in the bake-off | AccessKit | A DSL close to TSX; graphs only as paths |
| Dioxus | 0.7.10; its desktop is a webview, its native renderer Blitz is in beta ([Blitz](https://github.com/DioxusLabs/blitz)) | None found | The webview's | Tauri's problems, plus a rewrite |
| Makepad | 1.0.0 on crates.io, 2025-05-13 ([makepad](https://github.com/makepad/makepad)) | None public | None found | Its own shader language, thin docs |

From apps (facts): GitButler, a Tauri and Svelte app, builds its GPUI client on its Rust core in-process ([but-gpui](https://github.com/gitbutlerapp/gitbutler/tree/master/crates/but-gpui)). Cap left Tauri for GPUI and paid for it with widgets of its own, a patch for idle redraws, a macOS 26 freeze and lost hot reload ([Cap](https://cap.so/blog/rebuilding-cap-in-gpui)). OpenCode's desktop app left Tauri for Electron because WebKit was slower than Chromium ([post](https://dev.to/brendonovich/moving-opencode-desktop-to-electron-4hip)). Sublime Merge, Fork and Tower draw natively ([Sublime Merge](https://www.sublimetext.com/blog/articles/sublime-merge), [Fork](https://fork.dev/about), [Tower](https://www.git-tower.com/blog/how-we-built-tower-3-for-windows/)).

Every benchmark above ran on macOS. The beast, your main machine, runs Fedora on Wayland with Intel and NVIDIA graphics (checked 2026-11-28): the setup Tauri's Linux notes warn about, on GPUI's youngest renderer.

### Findings: the parts under the UI

**Git** (facts):

- gitoxide (`gix`) 0.91.0, 2026-11-22, has status, tree diffs with renames, three-way merges, revision walks, fetch and new worktrees; it lacks rebase, push, removing worktrees, reftable and line history, and its blame "isn't competitive with Git" ([crate-status](https://github.com/GitoxideLabs/gitoxide/blob/main/crate-status.md)).
- libgit2's objects can't be shared across threads ([threading](https://github.com/libgit2/libgit2/blob/main/docs/threading.md)). Zed ([#53453](https://github.com/zed-industries/zed/pull/53453)) and Jujutsu ([changelog](https://github.com/jj-vcs/jj/blob/main/CHANGELOG.md)) have both removed it; GitHub Desktop drives the git CLI ([dugite](https://github.com/desktop/dugite)); Sublime Merge reads with its own code and leaves anything that writes to git ([Sublime Merge](https://www.sublimetext.com/blog/articles/sublime-merge)).
- Git 3.0 is due in spring 2027, with SHA-256 and reftable as defaults ([GitLab](https://about.gitlab.com/blog/whats-new-in-git-2-56-0/)).
- Measured on the beast by a research agent: `git --version` starts in 0.9 ms, `git status` on treefy takes 1.8 ms, and a `gh` call costs 38–43 ms before any network.

**GitHub** (facts):

- `gh` is a privileged OAuth app, so its token works under an organization's OAuth restrictions ([privileged apps](https://docs.github.com/en/apps/oauth-apps/using-oauth-apps/privileged-oauth-apps)). For an app of its own, GitHub prefers a GitHub App ([differences](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps)), whose device flow needs no secret; user tokens last 8 hours and refresh for 6 months ([user tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)).
- 5,000 requests an hour per user, and a conditional request answered `304` doesn't count ([best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)); GraphQL has 5,000 points an hour ([GraphQL limits](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api)).
- Stacks have a REST API under the `2026-03-10` version, and read-only GraphQL fields ([stacks](https://docs.github.com/en/rest/pulls/stacks)). The async merge API, generally available since 2026-09-30, is required for stacks and covers the merge queue; turning on auto-merge is GraphQL only ([changelog](https://github.blog/changelog/2026-09-30-github-async-merge-api-generally-available)).
- octocrab 0.54.9 has async merges, ETags and a stacks module, though that module may predate the `2026-03-10` version ([changelog](https://github.com/XAMPPRocky/octocrab/blob/main/CHANGELOG.md)).

**The core** (facts):

- `bun build --compile` makes a binary of 109–112 MB per platform, which starts in 3–13 ms (measured by a research agent), and macOS needs a JIT entitlement to sign it ([Bun](https://bun.com/docs/compiler/executables)).
- Prisma 7 left Rust for TypeScript because of what passing data between JS and Rust cost, because two languages kept contributors out, and because of a binary per OS; it kept a 1.6 MB WebAssembly compiler ([Prisma](https://www.prisma.io/blog/from-rust-to-typescript-a-new-chapter-for-prisma-orm)). TypeScript 7 was ported to Go rather than rewritten, to keep its structure, and builds 8–12 times faster ([TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), 2026-07-08).
- wasm-bindgen lives on in its own organization since the rustwasm one closed ([Inside Rust](https://blog.rust-lang.org/inside-rust/2025/07/21/sunsetting-the-rustwasm-github-org)).

**State** (facts): Zed keeps its workspace in SQLite through a GPL crate of its own ([sqlez](https://github.com/zed-industries/zed/blob/main/crates/sqlez/Cargo.toml)); GitButler is moving its metadata to SQLite ([Cargo.toml](https://github.com/gitbutlerapp/gitbutler/blob/master/Cargo.toml)); sled's README says to use SQLite if reliability comes first ([sled](https://github.com/spacejam/sled)).

**Agents** (facts):

- The Claude Agent SDK is TypeScript and Python only and runs the Claude Code binary; other languages run `claude -p` ([Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)). `--bare` will become the default for `-p`, and bare mode reads no claude.ai login ([headless](https://code.claude.com/docs/en/headless)).
- Claude Code's hooks have 34 events: `SessionStart` and `UserPromptSubmit` can add context, `Stop` can block, and a hook can be an HTTP call ([hooks](https://code.claude.com/docs/en/hooks)).
- MCP's 2026-07-28 revision is stateless and deprecates Roots, so a tool takes the repo's path as an argument ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)); `rmcp` is its Rust SDK ([SDKs](https://modelcontextprotocol.io/docs/sdk)).
- ACP, the Agent Client Protocol, is JSON-RPC over stdio, version 1 stable, governed by Zed and JetBrains. Claude and Codex speak it through adapters; Gemini CLI, Copilot, Cursor and others directly; and a new session names the MCP servers it gets ([ACP](https://github.com/agentclientprotocol/agent-client-protocol), [session setup](https://agentclientprotocol.com/protocol/session-setup)).
- VS Code runs Copilot, Claude and Codex in an Agent Host that clients reach over AHP, an open protocol whose channels include each session's changesets, with Rust client crates ([VS Code blog](https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture), 2026-08-26; [implementations](https://microsoft.github.io/agent-host-protocol/guide/implementations.html)).
- Claude and Codex on GitHub's Agent HQ open draft PRs and take follow-ups from `@Claude` or `@Codex` comments ([GitHub](https://github.blog/news-insights/product-news/pick-your-agent-use-claude-and-codex-on-agent-hq/), 2026-02-04).

### Assumptions

- The app is several rounds of work, not one: every view is redrawn in Rust, and the 2,250 lines of logic in `web/app/lib` (word marks, moves, weights, the graph's layout) move with it, since GPUI renders from Rust data.
- The slice's budgets can be met: GPUI's numbers above come from macOS, and the slice is the first measure on Linux.
- Scored for treefy from the findings above, 1 to 5, higher is better (a judgment, not a measure):

  | | Speed | Effort | Platforms | Screen readers | Big diffs | Graphs | Trees |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | GPUI with Kit | 5 | 2 | 4 | 2 | 5 | 4 | 4 |
  | Tauri 2 | 3 | 5 | 3 | 4 | 3 | 3 | 4 |
  | egui | 4 | 3 | 4 | 3 | 3 | 5 | 3 |
  | Iced | 4 | 2 | 4 | 1 | 2 | 4 | 2 |
  | Slint | 4 | 3 | 4 | 4 | 3 | 2 | 3 |
  | Dioxus | 3 | 3 | 3 | 4 | 3 | 3 | 4 |
  | Makepad | 4 | 1 | 4 | 1 | 3 | 5 | 3 |

### Recommendation

**GPUI with GPUI Kit, after a slice that proves it on the beast.** The slice is one agent branch's review: the flow, the changes in Kit's diff with tree-sitter colors off the main thread, the files, the box, and the atlas with 500 nodes on springs. It reads today's `treefy review --json`, so it needs no port. It is measured against the web app on the made-up huge repo of the speed budget (`cafc4b8`):

- launch to the review painted: under 300 ms cold, 100 ms warm;
- a 10,000-line change scrolls with no frame over 16 ms;
- idle CPU near zero once the atlas settles;
- under 200 MB;
- every move under 100 ms, as [borrow](borrow.md)'s S7 sets for the web.

If GPUI meets them, the app is built on it. If it misses them, or blocks the work, Tauri wraps today's app and GPUI waits. What to watch: GPUI changes weekly (pin it, upgrade monthly), its screen-reader support is new, and anything that moves costs CPU every frame (stop what has settled, cap animation rates, or switch to `gpui-fast`).

**One Rust workspace, beside the TS parts:**

```tree
treefy: one Rust workspace, beside the TS parts that stay
├── crates/core → parse, tidy, diff, docs, links, symbols, the review; pure but for an Io of git and files
├── crates/git → runs git as Zed does; gitoxide only where a read measures hot
├── crates/github → gh's token, else a GitHub App; GraphQL and REST through octocrab
├── crates/cli → the treefy binary: today's commands, plus snapshot, serve and mcp
├── crates/app → the GPUI app
├── crates/wasm → the core for the web preview, the mod and the extension
└── web/, mod/, vscode/, skills/ → as today, reading the same JSON
```

**The core, ported test-first:**

1. The core's tests become fixtures of input and expected output, which the TS tests and the Rust tests both run; a rule of the format or of the review is a fixture before it is code.
2. `crates/core` passes them all. `Io` becomes a trait, so the CLI runs git, the app runs git or gitoxide, and the WebAssembly build calls back into its host for both.
3. The `treefy` binary takes today's commands. People with only the plugin get it through the npm installer dist makes (part 3), so `bunx treefy` keeps working.
4. The web preview, the mod (`$.wasm.compile`, part 5) and the extension call the WebAssembly build, one coarse call per review, never one per node, which is where Prisma's cost lay. The TS core goes when the last of them has moved.

The JSON the core writes today (`Catalog`, `Review`, `Flag`) stays the contract, so the Preact app reads the Rust core's output as it is. A Bun sidecar (110 MB a platform, and a second runtime) and a JS engine inside the app are both skipped.

**Git**: the CLI for everything, wrapped as Zed wraps it (no optional locks, no fsmonitor, no pager; hooks and credential helpers off in repos you haven't trusted), one `cat-file --batch` per repo for file reads, one job at a time per repo. gitoxide only for a read that measures hot, such as the commit walk behind the lanes, and never for writes. Watching with `notify` 9 and a debouncer, on the worktrees and `.git`, as Zed does.

**GitHub**: borrow `gh auth token` while `gh` is there; otherwise a GitHub App's device flow, its token in the system keychain. One GraphQL query per repo lists the PRs with their checks, reviews and merge state; REST with ETags polls for news at no cost. Merges go through the async merge API, which handles stacks and the merge queue, and auto-merge through GraphQL. No webhooks: a desktop app has no address to receive them.

**State**: `.git/treefy` stays the one contract between the app, the CLI, the mod, the extension and agents, each file with a version field and written whole through a rename. Review marks move into it from the browser, so every surface shows the same ones. The app's settings join `repos.json` in `~/.config/treefy/`. Kept copies stay files named by hash; SQLite (rusqlite, bundled) comes only when something needs queries, such as a ledger of past reviews.

**Agents**:

- Any agent keeps the files and the CLI (`treefy notes`, `treefy tour --write`) and gains `treefy mcp`: the same verbs as an MCP server over stdio, each taking the repo's path.
- Claude Code gets them as the mod's own tools (part 5), and hooks that put the open notes in its context when a session starts or a prompt is sent, and hold its stop while a must-fix is open.
- Agents in the cloud, on Agent HQ, get the session's notes as a PR review, since they take follow-ups from PR comments.
- treefy hosts no agents at first: Claude's apps, VS Code and Zed already do. Later, ACP to start an agent on a note, and an AHP client to watch VS Code's sessions and review their changesets as they land (decision 9).

Uncertain: whether an app may start your logged-in Claude Code for you under the rule on claude.ai logins, and whether `-p` will need an API key once `--bare` is its default.

## Shipping binaries

### Findings

**Building** (facts):

- GPUI compiles its Metal shaders with `xcrun metal` only on a Mac, and its HLSL with the Windows SDK only on Windows ([gpui_apple's build.rs](https://github.com/zed-industries/zed/blob/main/crates/gpui_apple/build.rs), [gpui_windows's build.rs](https://github.com/zed-industries/zed/blob/main/crates/gpui_windows/build.rs)), and Apple's SDK may only be used on Apple hardware ([Xcode license](https://www.apple.com/legal/sla/docs/xcode.pdf)). So each OS builds on its own runner, and only architectures cross within one: Zed builds both its DMGs on one Apple-silicon runner ([release.yml](https://github.com/zed-industries/zed/blob/main/.github/workflows/release.yml)).
- GitHub's runners cover macOS arm64 and x64, Windows x64 and arm64, and Linux x64 and arm64 ([runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)). They are free on a public repo; on a private one a minute costs $0.006 on Linux, $0.010 on Windows and $0.062 on macOS ([pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing)).
- Zed's Linux build needs glibc 2.31 or newer: it bundles on Ubuntu 20.04 and ships the libraries it links, except glibc, ALSA and GLib ([Linux docs](https://github.com/zed-industries/zed/blob/main/docs/src/linux.md), [bundle-linux](https://github.com/zed-industries/zed/blob/main/script/bundle-linux)).
- macOS 26 is the last release for Intel Macs ([Engadget](https://www.engadget.com/computing/macos-tahoe-is-the-end-of-the-line-for-intel-macs-113036626.html)).
- Zed's release builds take 12–22 minutes a macOS or Linux target and about 33 for Windows, on 16–32 vCPUs with a shared cache ([a run](https://github.com/zed-industries/zed/actions/runs/44760813619), 2026-11-20).

**Signing** (facts):

- macOS: the Apple Developer Program is $99 a year ([Apple](https://developer.apple.com/programs/whats-included/)). An app from outside the App Store needs a Developer ID signature, the hardened runtime and notarization, and macOS 15 removed the Control-click way around it ([notarizing](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution), [Apple news](https://developer.apple.com/news/?id=saqachfa)). Zed signs with `codesign --options runtime`, notarizes the DMG with `notarytool submit --wait` and staples it ([bundle-mac](https://github.com/zed-industries/zed/blob/main/script/bundle-mac)).
- Windows: Azure Artifact Signing, formerly Trusted Signing, costs $9.99 a month, but signs for individuals only in the US and Canada, and for organizations in a short list of countries ([quickstart](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart), [pricing](https://azure.microsoft.com/en-us/pricing/details/artifact-signing/)); Zed uses it ([sign.ps1](https://github.com/zed-industries/zed/blob/main/crates/zed/resources/windows/sign.ps1)). An OV certificate with cloud signing runs about $309 a year at SSL.com ([eSigner](https://ssl.com/guide/esigner-pricing-for-code-signing/)). SmartScreen warns about OV, EV and unsigned files alike until they earn reputation, which can take "several weeks and hundreds of clean installs" ([SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)). The Microsoft Store is free for individuals and signs MSIX packages itself ([Windows blog](https://blogs.windows.com/windowsdeveloper/2025/09/10/free-developer-registration-for-individual-developers-on-microsoft-store/)).
- Linux: nothing checks a tarball's signature; apt and Flathub check GPG ([SecureApt](https://wiki.debian.org/SecureApt)).

**Updating** (facts):

- Zed's updater polls its server hourly, downloads the whole DMG, tarball or installer, and applies it on restart. It checks no checksum or signature, and packagers turn it off with `ZED_UPDATE_EXPLANATION` ([auto_update.rs](https://github.com/zed-industries/zed/blob/main/crates/auto_update/src/auto_update.rs)).
- Velopack (MIT, 1.2.161) updates from GitHub Releases or any HTTP host with delta packages, but makes only AppImages on Linux and needs .NET 8 to package ([deltas](https://docs.velopack.io/packaging/deltas), [cross-compiling](https://docs.velopack.io/packaging/cross-compiling)). Sparkle, 2.10.1, serves macOS alone ([Sparkle](https://github.com/sparkle-project/Sparkle/releases)).

**Distributing** (facts):

- dist, formerly cargo-dist, v0.34.0 on 2026-11-01, makes shell, PowerShell, npm, Homebrew-formula and MSI installers, and lists app bundles, DMGs, casks, Flatpak and winget as future ones ([installers](https://github.com/axodotdev/cargo-dist/blob/main/book/src/installers/index.md)). It fits the CLI, not the app.
- A private repo's release files need a token to download, so an updater and an install script need a public host ([about releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)); R2 has free egress ([R2](https://developers.cloudflare.com/r2/pricing/)).
- Homebrew casks must pass Gatekeeper ([acceptable casks](https://docs.brew.sh/Acceptable-Casks)). Homebrew's own casks want a repo at least 30 days old with 75 stars, 30 forks or 30 watchers (225, 90 and 90 when the author submits it), while a tap of your own needs no review, and a cask can carry Linux builds ([acceptance policy](https://docs.brew.sh/Package-Acceptance-Policy)).
- winget takes a PR, tested automatically and reviewed by a moderator; new packages were merged in a median of 37 hours in November, and winget-releaser files later versions ([winget](https://learn.microsoft.com/en-us/windows/package-manager/package/repository), [winget-releaser](https://github.com/vedantmgoyal9/winget-releaser)).
- Flathub builds from source, offline; it must approve any escape from its sandbox, which an app running `git` and `gh` needs; and since 2026-09-21 it asks authors to disclose AI-generated code and may reject an app for it ([requirements](https://docs.flathub.org/docs/for-app-authors/requirements), [submission](https://docs.flathub.org/docs/for-app-authors/submission)).
- AUR packages of prebuilt binaries take the `-bin` suffix ([AUR guidelines](https://wiki.archlinux.org/title/AUR_submission_guidelines)). An AppImage updates itself from a `.zsync` file published beside it ([AppImage updates](https://docs.appimage.org/packaging-guide/optional/updates.html)).

**What Zed does** (facts): a `v*` tag builds every target and drafts a GitHub Release; there are stable, preview a week ahead, and nightly twice a day ([release.yml](https://github.com/zed-industries/zed/blob/main/.github/workflows/release.yml), [nightly](https://github.com/zed-industries/zed/blob/main/.github/workflows/release_nightly.yml)). macOS gets a DMG per architecture with a signed `git` inside; Linux a tarball per architecture that `install.sh` puts in `.local` under the home folder ([install.sh](https://github.com/zed-industries/zed/blob/main/script/install.sh)); Windows, since 2025-10-15, a per-user Inno Setup installer ([Zed for Windows](https://zed.dev/blog/zed-for-windows-is-here)). Zed publishes to winget and, since 2026-11-18, to the Snap Store; others keep the Homebrew cask, Scoop, Flathub, Arch, the AUR and Nix ([after_release.yml](https://github.com/zed-industries/zed/blob/main/.github/workflows/after_release.yml)).

### Recommendation

The app ships Zed's way, from scripts of its own; the `treefy` CLI ships through dist, which makes exactly its installers, npm's included (part 2). In order:

| Step | What ships | With | A year | Size |
| --- | --- | --- | --- | --- |
| 1 | macOS: a signed, notarized DMG per architecture, both built on the arm64 runner. Linux: x64 and arm64 tarballs built against glibc 2.31 in an `ubuntu:20.04` container, with `install.sh` and `SHA256SUMS`. An "update available" notice | GitHub Actions; `codesign`, `notarytool`, `stapler` | $99 | M |
| 2 | Auto-update the way Zed does it, plus the check Zed skips: a minisign signature on each download. A Homebrew tap for macOS and Linux | Zed's method, or Velopack if its outputs suit | $0 | M |
| 3 | Windows x64 and arm64, a per-user installer; winget and a Scoop bucket | Inno Setup; signing by the route you pick (decision 6) | $0–309 | M |
| 4 | AUR `-bin`, then Snap, then Homebrew's own casks once the repo qualifies; an AppImage if people ask; Flathub last | PKGBUILD in CI, snapcraft, appimagetool | $0 | S to L |

Files go to GitHub Releases if the repo is public, else to R2 behind the site's `/dl` route, which counts them too (part 4).

## The landing page and the preview

### Findings

**The workspace** (facts, read in `~/Projects/orkide-solutions` without changing it):

- It is a workspace of submodules: `orkide`, the public template, and `abantcon` and `ouzx-me`, each derived from it with the `derive-project` skill: a full-history clone with Orkide as `upstream`, push disabled, and its own repo and Cloudflare resources.
- The stack: pnpm and Turborepo; `apps/api` (Hono) and `apps/web` (Astro with React islands), two Workers joined by a Service Binding; D1 with Drizzle, R2, Workers Cache, Queues, Analytics Engine; Paraglide in English and Turkish. A push to `main` deploys through Workers Builds.
- Orkide already counts visitors without cookies (`orkide/apps/api/src/modules/stats/`): a SHA-256 of the IP and user agent, salted with a secret and the day; the country from Cloudflare; the path, the referrer's host and web vitals, written to Analytics Engine and rolled up daily into D1.
- Pages are a pure function of their URL and cached at the edge, so nothing per visitor goes into the HTML.

**Statistics without cookies** (facts):

- A beacon sent by JavaScript, or reading the user agent, can bring the ePrivacy rule on device access into play, which "does not systematically mean" consent is needed ([EDPB Guidelines 2/2023](https://edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf), 2024-10-07).
- France's CNIL exempts audience measurement from consent when it serves only the site's own publisher, yields anonymous statistics, crosses no other data or sites, and keeps data at most 25 months ([CNIL](https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience), 2025-07-04).
- The UK has allowed statistics-only storage and access without consent since 2026-02-05, with an opt-out ([DLA Piper](https://privacymatters.dlapiper.com/?p=7775)). The EU Council's position of 2026-10-21 would exempt anonymous, aggregated first-party measurement; it isn't law yet ([PPC Land](https://ppc.land/eu-council-agrees-4-month-cookie-re-ask-wait-for-digital-omnibus-talks/)). Türkiye's KVKK revised its cookie guide in July 2025 with a section on first-party analytics, whose conditions the research couldn't confirm ([Erdem & Erdem](https://www.erdem-erdem.av.tr/en/insights/the-personal-data-protection-authority-updated-the-guide-on-cookie-practices)).
- Plausible hashes a daily salt, the site, the IP and the user agent, and deletes the salt every 24 hours, so no hash can be recomputed later ([Plausible](https://plausible.io/data-policy)). Analytics Engine keeps rows three months ([limits](https://developers.cloudflare.com/analytics/analytics-engine/limits/)).
- A GitHub release asset carries one running `download_count`, with no dates or platforms ([assets API](https://docs.github.com/en/rest/releases/assets)).
- Zed's telemetry is on by default, sent in batches, with a command that shows what was sent ([Zed](https://zed.dev/docs/telemetry)). Homebrew sends after a notice, with no user ID or IP ([Homebrew](https://docs.brew.sh/Analytics)).

**A preview of a public repo** (facts):

- A Worker has 128 MB, up to 5 minutes of CPU and no `git` ([limits](https://developers.cloudflare.com/workers/platform/limits/), [Node.js APIs](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)). A tarball holds no history, so there is no merge base to review a branch against.
- treefy's snapshot builder needs real git: `for-each-ref`, `log` over ranges, `show`, `diff`, `merge-tree`, `rev-list` (`apps/local/snapshot.ts`, `apps/local/shared/data.ts`, `apps/local/modules/prs/prs.ts`).
- Cloudflare's Containers and Sandboxes have been generally available since 2026-04-13 ([changelog](https://developers.cloudflare.com/changelog/post/2026-04-13-containers-sandbox-ga/)). Workers Paid includes 25 GiB-hours of memory and 375 vCPU-minutes a month, then $0.0000025 a GiB-second and $0.000020 a vCPU-second ([pricing](https://developers.cloudflare.com/containers/pricing/)). A sandbox starts in a median 648 ms ([Cloudflare](https://blog.cloudflare.com/faster-agent-sandboxes/), 2026-09-30) and stays awake 10 minutes after its last use unless told otherwise ([options](https://developers.cloudflare.com/sandbox/configuration/sandbox-options/)).
- `git clone --bare --filter=blob:none` fetches the history without file contents, until they are read ([git-clone](https://git-scm.com/docs/git-clone)). GitHub may ask for a sign-in on public clones during unusual traffic ([changelog](https://github.blog/changelog/2026-10-19-some-git-over-https-may-temporarily-require-authentication), 2026-10-19).
- GitHub's terms bar its hosted runners from work unrelated to the repo's own project and from use as part of a serverless app ([terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)), so Actions can't build strangers' repos.
- In a browser, `api.github.com` and `raw.githubusercontent.com` answer any origin, but tarballs and git's own HTTP don't, so nothing clones without a proxy. Without a token the API allows 60 requests an hour per IP ([rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)), and a compare returns at most 250 commits and 300 files ([commits API](https://docs.github.com/en/rest/commits/commits#compare-two-commits)). A research agent checked the CORS headers with `curl`.
- Tools that open any public repo from a link swap a word in its URL: github1s spends the visitor's own API quota ([github1s](https://github.com/conwnet/github1s)), gitingest builds on its server and caches ([gitingest](https://github.com/coderamp-labs/gitingest)), and DeepWiki indexes ahead ([DeepWiki](https://docs.devin.ai/work-with-devin/deepwiki)).

| Way to preview | First time, then cached | Cost per 1,000 | Limits | Size |
| --- | --- | --- | --- | --- |
| A sandbox builds a snapshot, kept in R2 | 5–60 s, then under 0.3 s | about $1.4, up to $6 for big repos; about $0 cached | 4 vCPU and 12 GiB a sandbox; 5,000 GitHub requests an hour per app | M |
| A Worker builds it from GitHub's API | 2–8 s, then under 0.3 s | about $0.03 | 300 files and 250 commits a compare; about 250 builds an hour per app; git emulated | L |
| A live server per visitor | 5–60 s, then live | $4–14, unbounded if held open | its write routes to switch off | L |
| All in the browser | 1–10 s | about $0 | 60 requests an hour per visitor; no clone without a proxy | L |

The costs are the research agent's estimates from the prices above.

### Assumptions

- Most public repos have no tree docs, so a preview of one shows the changes, the PRs and the lanes, with every change reading "code no node explains". A repo with tree docs, such as treefy or a made-up sample, shows the whole idea.
- treefy's own snapshot goes public only when its repo does (decision 1).

### Recommendation

1. **Two repos in the workspace** (S). `treefy-site`, derived from Orkide with `derive-project`, holds the landing page, the stats and the preview's API, at `treefy.ouzx.me` first. The app's repo joins the workspace as the submodule `treefy` (decision 4). One repo for both would bring Orkide's pnpm, Ultracite and upstream merges over the Rust and Bun code.
2. **The page's promise** is what sets treefy apart from Delta and GitButler: a review that starts from the repo's flows, on plain git and GitHub PRs, locally, with any agent.
3. **Stats** (S): Orkide's module as it is, plus named events. Who, where, when and what:
   - who: the day's visitor hash, never a person; the device class, the OS and the browser's family;
   - where: the country, the referrer's host, and the UTM source, medium and campaign on landing;
   - when: the event's time;
   - what: the path, and one of these events.

   | Event | When | Its fields |
   | --- | --- | --- |
   | `view` | A page loads | — |
   | `download` | `/dl/:os/:arch` redirects to the release | version, OS, architecture, where the button was |
   | `release_total` | A daily job | each asset's change in `download_count` |
   | `preview_request` | A try-it link opens | repo, whether the cache had it |
   | `preview_build` | A build ends | repo, ok or why it failed, queue and build times, branches, files |
   | `preview_open` | The preview first paints | repo, time to paint |
   | `preview_engaged` | The first real move in it | repo, what was opened, seconds to it |
   | `copy_command` | The install or run command is copied | which one |

   Never the IP, the user agent, the full referrer or the query string; repos only in totals, since a repo's name can name a person.
4. **A salt that dies with its day** (S, in Orkide first, since every product needs it). Today's hash can be recomputed by whoever holds the secret, and it lives three months in Analytics Engine. A random salt kept for one day and then deleted, as Plausible does, or unique visitors counted outside Analytics Engine, makes the numbers anonymous rather than pseudonymous, which is what CNIL's exemption asks.
5. **The preview, in two steps:**
   1. *Sample snapshots* (S, about $0): the made-up sample repo and the repos you choose, built with today's `apps/local/snapshot.ts` and served from R2. "Try it" opens one at once, beside the command to run treefy on your own repo.
   2. *Any public repo* (M, about $1.4 per 1,000 fresh builds, under a monthly cap): `treefy.ouzx.me/github.com/<owner>/<repo>`. The Worker asks GitHub, with an app's token, for the repo's branch tips, and serves the snapshot kept for those tips from R2. Otherwise, after Turnstile and a per-IP limit, a queue starts a sandbox that clones `--bare --filter=blob:none`, runs the snapshot builder unchanged within 120 s, writes the page to R2 and is destroyed. Public repos only, a size cap, the newest 30 branches, no hooks, submodules or LFS.

   A Worker that builds from GitHub's API waits until builds feel too slow; a live server per visitor and a build in the browser are skipped.
6. **App telemetry**: none at first. If you want it later: asked at first run, no install ID, a local log of what was sent, and `DO_NOT_TRACK=1` honoured.

## The mod and the extension

You said on 2026-11-28 that the mod and the extension wait until you say so; this part is the plan for when you do.

### Findings

**The mod today** (facts, from the repo): it draws each tree in Claude's replies as a view; `/treefy-review` opens a pane with a change beside its flows; the first edit of a file hands the agent the nodes that name it; and a stop after changes is held once while flags are open or no tour is saved (`mod/register.tsx`, `mod/guard.ts`). The installed plugin is still 0.1.0, from v2, so agents have neither the hooks nor `treefy notes` ([the hand-off](handoff.md)).

**What a mod can do now** (facts, from Claude Code 2.1.330's plugin-authoring reference):

| Surface or call | What it gives treefy |
| --- | --- |
| A pane (`$.ui.open`, a `ui.render` hook on `Pane`) | Already the review's |
| A band above the prompt (`AbovePrompt`) | One row, always in view |
| A tool call's row (`ToolUse`), a card under it on the phone | Words or a card under an edit |
| The desktop app's right-click menu (`ContextMenu`) | A row such as "Add to the review session" |
| The status line (`$.ui.status`), toasts, sounds (`$.audio.play`) | Counts, news, the chimes |
| Tools the model calls (`$.tool.register`, listed as `mcp__treefy__<name>`; `isDeferred: false` puts them in the prompt) | Notes and tours without a shell line |
| Agent types (`$.agent.register`) and `agent.report`, a subagent's report before the parent reads it | A tour writer; flags on a worktree agent's report |
| System prompt sections (`prompt.compose`) | The repo's root tree, short |
| Timers (`$.clock.every`), files (`$.fs`), processes (`$.process.spawn`) | Watching the session's file; running `treefy` |
| WebAssembly (`$.wasm.compile`, with wasm-bindgen's glue) | The Rust core, inside the mod |
| Worktrees (`vcs.isolate`, `vcs.list`, `vcs.status`, `vcs.release`) and `vcs.diff` | Agents' worktrees, with their review state |

**The extension today** (facts): it draws trees in the Markdown preview and colors them in the editor, nothing more (the extension's `package.json`).

**What VS Code offers** (facts):

- Tools for its agents: declared under `contributes.languageModelTools` and registered with `vscode.lm.registerTool`; other extensions see them too ([Language Model Tool API](https://code.visualstudio.com/api/extension-guides/ai/tools)).
- An MCP server an extension brings: `contributes.mcpServerDefinitionProviders` and `vscode.lm.registerMcpServerDefinitionProvider` ([MCP developer guide](https://code.visualstudio.com/api/extension-guides/ai/mcp)).
- Comment threads in the editor and the Comments panel, from a comment controller ([API reference](https://code.visualstudio.com/api/references/vscode-api#comments)), as GitHub's own PR extension draws its review threads ([its changelog](https://github.com/microsoft/vscode-pull-request-github/blob/main/CHANGELOG.md)).
- Claude and Codex run inside VS Code's chat through their own SDKs ([third-party agents](https://code.visualstudio.com/docs/agents/agent-types/third-party-agents)). The API that lists other extensions' sessions, `chatSessionsProvider`, is still proposed, so a published extension can't use it ([its d.ts](https://cdn.jsdelivr.net/npm/@codingame/monaco-vscode-api@30.0.1/vscode-dts/vscode.proposed.chatSessionsProvider.d.ts)).

### Recommendation

Both start once the core is in Rust and `.git/treefy` holds the marks (part 2), and only when you say so.

| # | The mod | Size | Why |
| --- | --- | --- | --- |
| M1 | Tools the agent calls, in its prompt from the start: notes, resolve, write a tour, review, docs | S | Notes and tours without a shell line or Bun on the agent's path; the CLI stays for every other agent |
| M2 | A band above the prompt: open notes, flags, whether a tour is saved; a press opens the pane | S | The session sits where the agent works, and updates as you write |
| M3 | The pane catches up: the session with its answers, the tour a step at a time, whose turn it is, the marks the app set | M | One review, whether in the app, the terminal or the desktop app |
| M4 | "Add to the review session" in the desktop app's right-click menu | S | A claim in a reply becomes a note in one move |
| M5 | Under an edit's row, the nodes it touched; a card on the phone | S | Which flow an edit belongs to, as it lands |
| M6 | A tour-writer agent type that the stop hook starts, instead of asking the main agent | S | Tours get written without derailing the session |
| M7 | The Rust core through `$.wasm.compile` | S | One core; the mod stops carrying the TS sources |
| M8 | A link that opens the desktop app at this review | S | From the chat to the whole app in one press |
| M9 | The repo's PRs in the pane as stacks, each with its checks, conflicts and whose turn it is; merge when ready and restack from there, after a confirm | M | PR actions without leaving the chat; the atlas itself stays in the app, since a terminal can't draw it well |

| # | The extension | Size | Why |
| --- | --- | --- | --- |
| E1 | The flow in the editor: CodeLens over each symbol a node names, the path from the root on hover, a side tree of the flows that name the open file ([ideas](ideas.md) G8) | M | While you read code, its flow is a glance away |
| E2 | The review session as comment threads: notes on lines show in the editor and the Comments panel with the agent's replies, and resolve there | M | Notes meet the code where you edit it |
| E3 | Tools for VS Code's agents: `languageModelTools` for notes, tours and the review, and `treefy mcp` through an MCP server definition provider | S | Copilot, Claude and Codex in VS Code read your notes and write tours |
| E4 | Review marks in the gutter, from `.git/treefy`, and what moved since you marked | S | The app's marks, where you edit |
| E5 | A status bar item with the open notes and flags; a press opens the app | S | The count is always in view |
| E6 | The core's WebAssembly build in place of the TS sources | S | One core |
| E7 | The atlases and the PR actions in a webview: today's Preact app, served by `treefy serve` | S | The app's views inside VS Code, for whoever doesn't run the desktop app |

## Phases

| Phase | What | Size | Waits on |
| --- | --- | --- | --- |
| 0 | Your decisions, below | S | — |
| 1 | The site: `treefy-site` derived, the landing page, the stats events, the salt fix in Orkide, sample snapshots in R2 | M | decisions 4 and 5 |
| 2 | The GPUI slice on today's `review --json`, timed against the budgets | M | decision 2 |
| 3 | The core in Rust: fixtures, the port, the `treefy` binary through dist, `treefy mcp`, the WebAssembly build | M | decision 3 |
| 4 | The app: the review, Overview, PRs, Files, Docs, the Wizard and the session, over git, GitHub and `.git/treefy`. `treefy web` stays your UI until the app covers it, then becomes the preview alone | XL, several rounds | 2 passing, and 3 |
| 5 | Shipping, steps 1 to 4 | M, then L | a first build from 4; decisions 1 and 6 |
| 6 | Any public repo: the sandbox builder | M | 1; decision 7 |
| 7 | The mod and the extension | M | 3, and your word |

Phases 1, 2 and 3 can run side by side, each in its own session. If the slice misses its budget, phase 4 changes toolkit and the rest stand.

## Decisions waiting on you

1. **A license, and whether the repo goes public.** It is private and unlicensed. That decides whether Zed's GPL crates could ever be linked (only if treefy is GPL-3.0-or-later), where the binaries download from (a private repo's releases need a token), whether the site can preview treefy itself, and whether Homebrew's own casks will take it. My pick: MIT or Apache-2.0 and public by the first release, as GPUI and most Rust code are; keep it closed if you mean to sell it.
2. **The toolkit.** My pick: the GPUI slice first, then GPUI if it meets the budgets. The other way: Tauri around today's app now, which is the least work and the slowest on Linux.
3. **One core.** My pick: the core in Rust, with WebAssembly for the web preview, the mod and the extension. The other way: the TS core stays for them and a Rust copy serves the app, kept equal by the shared fixtures.
4. **The workspace.** Decided in part on 2026-11-28: treefy moved into orkide-solutions as the submodule `treefy`, and `~/.agents/skills/sloth` points at its new place. Still open: `treefy-site` derived from Orkide as a second project. My pick was two repos, the app moved in as the submodule `treefy` and `treefy-site` derived from Orkide. The move touches the sloth link (`~/.agents/skills/sloth` points into this checkout), Claude Code's memory and history for this project (kept by its path), the VS Code extension installed from its folder, and pocket-box, which clones orkide-solutions and so gets treefy too: fine for the core and the CLI, doubtful for GPUI builds on 7 GB.
5. **The domain.** My pick: `treefy.ouzx.me` first; a domain of its own once it's worth one.
6. **Windows signing.** Artifact Signing ($120 a year) if you qualify: an individual in the US or Canada, or an organization in its list. Else the Microsoft Store's free signing of an MSIX, untested with an app that runs `git` and `gh`; else an OV certificate, about $309 a year; else unsigned, with SmartScreen's warning, which signed files also get until they earn reputation. My pick: try the Store first.
7. **The preview's budget.** My pick: sample snapshots now, and the any-repo builder after the site, with a cap such as $20 a month on Workers Paid, which containers need.
8. **App telemetry.** My pick: none at first; opt-in later if you want numbers from the app itself.
9. **Starting agents from treefy.** My pick: later, after the app covers the web UI: ACP to start an agent on a note, and an AHP client to watch VS Code's sessions. The other way: never, leaving that to Claude's apps, VS Code and Zed.
