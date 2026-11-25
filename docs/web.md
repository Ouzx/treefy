# The web UI

```text
The web UI: review a change by its flows in a browser, from a local server or a snapshot page (web/app/main.tsx, web/app/index.html)
├── 1. treefy web [--port N] [--no-open] → the repo here on 127.0.0.1:8733, opened in the browser → cli/treefy.ts
│   ├── no build yet → the UI's packages installed and built into web/dist, once → web/server.ts#ensureBuild
│   ├── the server → the build, and an API over git through the core → web/server.ts#serve
│   │   ├── /api/project ... where HEAD is, the catalog, and what there is to review → web/data.ts#project
│   │   ├── /api/review .... a commit's review kept, a branch's or a worktree's made again each time
│   │   ├── /api/file ...... a file on one side of a review, or in the working tree → web/data.ts#file
│   │   └── /api/log ....... the commits that changed a path → web/data.ts#log
│   └── another machine's or another site's request → refused: 127.0.0.1 only, its own Host, same-origin; no path leaves the repo (web/data.ts#safe)
├── 2. a snapshot page → the built app and a repo's data in one HTML file, with no server → web/snapshot.ts
│     every review, the files they read and the tree docs' history; home and temp paths written as ~
├── 3. the app reads through one Source → the server's API, or the snapshot the page holds → web/app/source.ts, web/app/types.ts
│   ├── where it stands → the view, the change, the selection; reviewed marks and flag answers kept in this browser → web/app/store.ts
│   ├── the shell → the project and change switchers, the tabs, ⌘K and the shortcuts → web/app/ui/Shell.tsx
│   ├── Overview → each change with its numbers and flags, the repo's health, a small atlas → web/app/ui/Overview.tsx
│   ├── Review → the change, its progress, and three ways to read it → web/app/ui/Review.tsx#ReviewView
│   │   ├── flows beside code → the outline, the flow's tree diff and the code, each side following the other → web/app/ui/Review.tsx#Split
│   │   ├── map → each hunk against the nodes that explain it, by symbol or by path → web/app/ui/Review.tsx#MapView
│   │   └── flags → an answer for each, and the PR body that carries them and passes treefy check → web/app/ui/Review.tsx#FlagsView, cli/body.ts#unanswered
│   ├── Atlas → every tree doc around the root, lit along the paths to a change → web/app/ui/Atlas.tsx
│   ├── Docs → a tree doc read whole: its tree, sections, links in, code and history → web/app/ui/Docs.tsx, web/app/ui/outline.tsx
│   ├── Files → a file, each line under the nodes whose symbol holds it → web/app/ui/Files.tsx
│   └── the look → Geist, black and white with one blue, light and dark → web/app/styles.css, web/app/ui/icons.tsx, web/app/ui/bits.tsx
└── 4. trees drawn as the mod draws them, sections as safe Markdown, code highlighted → web/app/lib/tree.ts#rows
      the rest of the app's helpers (web/app/lib/derive.ts, web/app/lib/highlight.ts, web/app/lib/md.ts, web/app/lib/util.ts, web/app/env.d.ts)
      and its package (web/package.json, web/bun.lock, web/tsconfig.json, web/bunfig.toml, web/.gitignore)
```

## treefy web [--port N] [--no-open]

The first run builds the UI into `web/dist`, which git ignores, so a rebuild never shows up as a change to review. In `web/`, `bun run dev` serves the app's source with hot reload instead.

## a snapshot page

Build the UI (`cd web && bun run build`), then `bun web/snapshot.ts --out page.html <repo>...`. The page holds each repo's reviews (its branches and worktrees, and twelve commits by default: `--commits N`), the files they read, and the tree docs' history. It runs wherever a browser does, a claude.ai artifact included, and reads nothing more.

## the app reads through one Source

A Source has five reads: the projects, a project, a review, a file and a log. The server answers them over HTTP, and a snapshot from what it holds. The tree layout, the PR body and its flag rules are the core's and the CLI's own code, bundled, so the app never disagrees with `treefy review` or `treefy check`.

## flows beside code

Pressing a node opens its section and brings its code to the top. Pressing a hunk brings up its nodes, and switches flows when another one explains it. Scrolling either side moves the other to the matching part. `j` and `k` walk the changed nodes, `n` and `p` the hunks, and `x` marks a node reviewed.
