# treefy

A guide for agents working in this repo. What treefy is and how people use it is in [README.md](README.md), and the tree format in [FORMAT.md](FORMAT.md). Where it is going is [the plan](design/plan.md); the decisions and the status are in [design/](design/README.md). To continue earlier work, start from the hand-off, [design/handoff.md](design/handoff.md).

treefy lives in the private workspace `orkide-solutions`, as its submodule `treefy` (`~/Projects/orkide-solutions/treefy`). It isn't built on Orkide, so the workspace's stack and rules don't apply here; this file's do. Commit and push here first; the workspace's root records the new pointer only when the user asks.

## Map

```text
treefy: one TypeScript core, and the parts that use it
├── packages/core/src/ → the core: parse, tidy, diff, tree docs, links, symbols, and the review over git (packages/core/src/index.ts)
├── apps/cli/ → treefy diff, files, docs, review, check, web, notes and tour (apps/cli/treefy.ts); the PR body (apps/cli/body.ts)
├── .claude-plugin/, hooks/, mod/ → the Claude Code mod: trees in replies, and the review pane
├── skills/ → the treefy skill, and sloth's one source
├── apps/local/ → treefy web: the server and what it reads (server.ts, data.ts, notes.ts, snapshot.ts); the app is apps/local/app/ (Preact)
├── apps/vscode/ → the VS Code extension
├── docs/ → the flows, as tree docs under the root tree docs/index.md
├── design/ → the design, version by version; the hand-off; two demo pages
└── packages/core/test/ → the core's tests, and the fixture repos they make
```

## Commands

| Command | What it runs |
| --- | --- |
| `bun test` | The core's and the CLI's tests; the other parts are skipped (see `bunfig.toml`) |
| `cd apps/local && bun test` | The server's, the notes store's and the snapshot's tests |
| `bun run test:mod` | The mod's tests, through `claude plugin test` |
| `cd apps/vscode && bun test` | The extension's tests |
| `bunx tsc --noEmit`, then `cd apps/local && bunx tsc --noEmit -p .` | The types, at the root and in the web app |
| `cd apps/local && bun run build` | The app, into `apps/local/dist`, which the server serves |
| `bun apps/cli/treefy.ts review` | The flags of what changed in the working tree |

## Rules

- The tree docs under `docs/` are the docs. Read the ones that cover the code before you change it, change their nodes and sections in the same commit, and commit only once `bun apps/cli/treefy.ts review` lists no flags.
- A tree in a doc stays as Tidy draws it, and each code reference names a file and symbol that exist.
- Test first: each rule of the format or of the review gets a test.
- Commit straight to `main` and push each finished piece; no pull requests. A subject is a gitmoji, the area, then what changed, in lower case: `:sparkles: (web) …`, `:bug: (core) …`, `:memo: (docs) …`.
- Nothing from the user's work projects goes in this repo: no names, PR numbers or code. Samples are made up.
- Ask the user before installing the plugin or the extension into their setup, and before editing `skills/sloth`.
- The web app has one stylesheet, so check that a new class name isn't taken. After a UI change, rebuild, and reload the page with a new query string.
