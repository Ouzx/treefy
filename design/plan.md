# treefy's plan

Where you want treefy to go, as you put it on 2026-11-28. [future.md](future.md) is the research behind it: what to take from Zed, the desktop app's toolkit, shipping, the site and the preview, each with its sources, its phases and the decisions still yours. This page is the short version: what is decided, what is done, what comes next.

> We are not aiming to be an editor: we want a full PR and codebase management toolset for agentic development, with ease. Speed and simplicity, as Zed aims for.

```text
treefy's plan: PR and codebase management for agentic development, fast and simple
├── its home → orkide-solutions, as the submodule treefy beside Orkide's projects; done on 2026-11-28
├── 1. the desktop app → the main app, in Rust; GPUI, as Zed is built, since Zed has solved what treefy needs
│   ├── a slice first → one agent branch's review, timed against today's web app
│   │   ├── fast enough → the app is built on GPUI
│   │   └── too slow, or GPUI blocks the work → Tauri around today's app, and GPUI waits
│   └── the core → ported to Rust, with today's tests as the contract
├── 2. the web view → a preview only: treefy tried on a public repo through a link, or on a sample such as treefy itself
│     kept as it is: TSX and Preact over Bun; until the desktop app covers it, it stays your UI
├── 3. the landing page → no blog, no content management; at most a small backend that counts who, where, when and what
│     derived from Orkide, so its stats come from Orkide's counts, without cookies
├── 4. the mod and the extension → raised to match the app, now that treefy is an app and not only a rule
│     parked until you say; the stop hook's fix of 2026-11-28 was the one exception
└── 5. shipping → binaries for each OS, built and signed as Zed ships its own; the CLI as one binary too
```

## Decided

| What | How | When |
| --- | --- | --- |
| The aim | A full PR and codebase management toolset for agentic development, with ease; not an editor | 2026-11-28 |
| Where treefy lives | In the private workspace `orkide-solutions`, as the submodule `treefy`, its own repo `Ouzx/treefy` | Moved 2026-11-28 |
| The main app | A Rust desktop app, built the way Zed builds its own, GPUI first | 2026-11-28 |
| The web view | A preview: public repos by a link, and samples such as treefy itself; its UI stays TSX over Bun | 2026-11-28 |
| The site | A landing page, no blog or content management; stats at most, from a small backend | 2026-11-28 |
| The mod and the extension | To be raised to match the app, when you say | 2026-11-28 |
| Shipping | Binaries for each OS | 2026-11-28 |
| For now | The web app only, local-first, as the place each feature is tried before the desktop app | 2026-11-28 |

## Still yours to decide

The picks below are the research's, from [future.md](future.md#decisions-waiting-on-you); none is decided.

1. **A license, and whether the repo goes public.** Pick: MIT or Apache-2.0, public by the first release.
2. **The toolkit.** Pick: the GPUI slice first; GPUI if it meets the budgets.
3. **One core.** Pick: the core in Rust, with WebAssembly for the web preview, the mod and the extension.
4. **The site's repo.** treefy is in the workspace now; the landing page would be a second project there, `treefy-site`, derived from Orkide.
5. **The domain.** Pick: `treefy.ouzx.me` first.
6. **Windows signing.** Pick: the Microsoft Store's free signing first.
7. **The preview's budget.** Pick: sample snapshots now, any public repo later, capped at about $20 a month.
8. **Telemetry in the app.** Pick: none at first.
9. **Starting agents from treefy.** Pick: later, once the app covers the web UI.

## Next

Once the decisions are in, three pieces can run side by side, each in its own session:

1. **The site:** `treefy-site` derived from Orkide, the landing page, its stats, and sample snapshots.
2. **The GPUI slice:** one review in a GPUI window, fed by today's `treefy review --json`, timed against the web app.
3. **The core in Rust:** today's tests as shared fixtures, the port, and one `treefy` binary.

The app itself follows the slice, then shipping, then the preview of any public repo, then the mod and the extension. The phases, with their sizes, are in [future.md](future.md#phases).
