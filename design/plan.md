# treefy's plan

Where you want treefy to go, as you put it on 2026-11-28. [future.md](future.md) is the research behind it: what to take from Zed, the desktop app's toolkit, shipping, the site and the preview, each with its sources, its phases and the decisions still yours. This page is the short version: what is decided, what is done, what comes next.

> We are not aiming to be an editor: we want a full PR and codebase management toolset for agentic development, with ease. Speed and simplicity, as Zed aims for.

```text
treefy's plan: PR and codebase management for agentic development, fast and simple
├── its home → orkide-solutions, as the submodule treefy beside Orkide's projects; done on 2026-11-28
├── 0. a project derived from Orkide → the site, the preview and the desktop app as its apps, today's treefy moved in; not started
├── 1. the desktop app → the main app, in Rust; plain GPUI, as Zed is built
│   ├── a slice first → one agent branch's review, timed against today's web app
│   │   ├── fast enough → the app is built on GPUI
│   │   └── too slow, or GPUI blocks the work → Tauri around today's app, and GPUI waits
│   └── the core → today's TypeScript core first, through the CLI; ported to Rust only if the slice shows it is the bottleneck
├── 2. the web view → a preview only: a public repo by its GitHub link, or a sample such as treefy itself
│     ported into the Orkide project, since Workers run no Bun and no git; until the desktop app covers it, it stays your UI
├── 3. the landing page → no blog, no content management; at most a small backend that counts who, where, when and what
│     in the web app's design language, by one Opus 5.5 max agent once you've read its prompt
├── 4. the mod and the extension → raised to match the app, once the web app is as you want it
└── 5. shipping → binaries for each OS on GitHub releases only; the CLI as one binary too
```

## Decided

| What | How | When |
| --- | --- | --- |
| The aim | A full PR and codebase management toolset for agentic development, with ease; not an editor | 2026-11-28 |
| Inspiration | VS Code, and now Zed, are where solved problems are looked up, not models to match or rivals | 2026-11-28 |
| Where treefy lives | In the private workspace `orkide-solutions`, as the submodule `treefy`, its own repo `Ouzx/treefy` | Moved 2026-11-28 |
| What comes first | A new project derived from Orkide, with treefy's parts as its apps; not before you say | 2026-11-28 |
| The main app | A Rust desktop app on plain GPUI; GPUI Kit is Longbridge's, not Zed's, so it is left out | 2026-11-28 |
| The web view | A preview: public repos by a GitHub link, and samples such as treefy itself; ported into the Orkide project | 2026-11-28 |
| The site | A landing page in the web app's design language, no blog or content management; stats at most, from a small backend | 2026-11-28 |
| Who builds the site | One Opus 5.5 agent at max effort, after you've read its prompt | 2026-11-28 |
| The mod and the extension | Wait until the web app is as you want it | 2026-11-28 |
| The price | Free, now and always | 2026-11-28 |
| Shipping | The desktop app built for each OS and put on GitHub releases, nowhere else; the site and the preview deployed | 2026-11-28 |
| Telemetry | Planned, later | 2026-11-28 |
| For now | The web app only, local-first, as the place each feature is tried before the desktop app | 2026-11-28 |

## Still yours to decide

1. **The license.** Open source and free to use. Pick: MIT with a `CITATION.cff`, which asks for a citation without making it a condition. If you want attribution to travel with every copy, pick Apache-2.0 with a `NOTICE` file instead.
2. **The new project's shape.**
   - Whether treefy's history comes along.
   - Which repo it lives in.
   - Whether its tests move from Bun's runner to Vitest.
3. **The domain.** Pick: `treefy.ouzx.me`.
4. **The site's languages.** Pick: English only, as ouzx.me went.
5. **The preview's budget.** Pick: sample snapshots now, any public repo later, capped at about $20 a month.
6. **Starting agents from treefy.** Pick: later, once the app covers the web UI.

## Next

1. **The project derived from Orkide:** the site, the preview and the desktop app as its apps, today's treefy moved in; once you say.
2. **The landing page:** one designer agent, from its prompt once you've read it.
3. **The GPUI slice:** one review in a GPUI window, fed by `treefy review --json`, timed against the web app.

The phases, with their sizes, are in [future.md](future.md#phases); since then, signing, Homebrew, winget and Flathub are out, and so is GPUI Kit.
