# The repo

```text
The repo: Orkide's monorepo with treefy's history merged in, treefy's parts its apps and packages beside the site's Workers (./pnpm-workspace.yaml)
│     MIT-licensed, a citation asked for, not required (./LICENSE, ./CITATION.cff); the agents' guide CLAUDE.md, AGENTS.md linking to it
├── 1. installed → pnpm install: one lock for every package, each outside version from the catalog, the packages linked by workspace:* → ./pnpm-lock.yaml
├── 2. treefy's parts → in apps/ and packages/; the mod, the hooks and the skills at the root, the plugin's source being the repo ← see [[docs/reply]]
│     the plugin's manifest: its name, version, license and the mod's state (.claude-plugin/plugin.json)
│   ├── the core → parse, tidy, diff, tree docs, links, symbols and the review, platform-agnostic: git and files come in through its Io → packages/core/package.json
│   │     the code in its own types, no Node's (packages/core/tsconfig.json); its tests on Node, with an Io of their own (packages/core/test/tsconfig.json)
│   │     each test file's fixture repos removed after it (packages/core/test/clean.ts)
│   ├── the CLI → the treefy command, run by Bun: bun apps/cli/treefy.ts → apps/cli/package.json
│   │     from a plain clone too, the plugin's: Bun links the packages through the paths of its tsconfig, no node_modules needed (apps/cli/tsconfig.json)
│   │     or one binary for each OS, the web app inside it, compiled by Bun: pnpm --filter @treefy/cli build:bin ← see [[docs/release]] → apps/cli/build-bin.ts
│   ├── the local web app → the server over git and gh, and the Preact app it serves ← see [[docs/web]]
│   │     Git and the files on disk, as the server and the CLI reach them (apps/local/io.ts)
│   ├── the desktop app → Rust on GPUI, the local server its sidecar; its scripts run cargo, a CI job of its own ← see [[docs/desktop]]
│   │     its crate and toolchain, as Zed pins it (apps/desktop/Cargo.toml, apps/desktop/Cargo.lock, apps/desktop/rust-toolchain.toml, apps/desktop/rustfmt.toml)
│   │     its package for turbo, and what git leaves out, its build (apps/desktop/package.json, apps/desktop/turbo.json, apps/desktop/.gitignore)
│   └── the extension → trees in VS Code's Markdown preview, colored in the editor, and the review where code is edited ← see [[docs/agents]]
│         the preview's trees (apps/vscode/src/extension.ts#extendMarkdownIt, apps/vscode/src/preview.ts)
│         built by Vite: the extension as CommonJS for the extension host, Node's built-ins and VS Code's API left to it, the preview a plain script (apps/vscode/vite.config.ts)
│         its look and its grammar (apps/vscode/preview.css, apps/vscode/syntaxes/treefy.tmLanguage.json)
│         and its package (apps/vscode/package.json, apps/vscode/tsconfig.json, apps/vscode/.vscodeignore)
│         tested on Node, a stand-in for VS Code's API in its place (apps/vscode/vitest.config.mts, apps/vscode/test/vscode.ts)
└── 3. tested → Vitest on Node in every package, a few workers each, as some tests time themselves (packages/core/vitest.config.ts, apps/local/vitest.config.ts)
      the time a test may take is the main machine's, five times that on CI, which is slower and runs every package at once (packages/core/test/fixture.ts#slow)
      the CLI's tests run it in Bun (apps/cli/vitest.config.ts); the mod's through claude plugin test, pnpm test:mod (./package.json)
      pnpm check, pnpm typecheck, pnpm test and pnpm build: turbo runs each package's own, Orkide's beside treefy's
      on CI, the desktop app in a job of its own, on its toolchain with the libraries GPUI links and Bun for its harness tests' sidecar; the other jobs leave it out (./.github/workflows/ci.yml, ./.github/actions/local-stack/action.yml)
      linted and formatted by Ultracite on Orkide's rules, some off for treefy's folders, each with its reason (./oxlint.config.ts)
      commits in Conventional Commits, their scopes the packages', the mod's and the repo's own (./commitlint.config.ts)
      unused files and dependencies found by knip, told the mod's entries and the words the CLI's tests run (./knip.jsonc)
      treefy's Markdown left as written: Oxfmt's printer breaks its tables and its fences in fences (./oxfmt.config.ts)
```

## the CLI

Bun stays the runtime of the CLI and the local server: `bun apps/cli/treefy.ts`, and `bun --hot` in dev. It is not their test runner, and the code calls none of its APIs, so the tests run them on Node through Vitest, and the CLI's own tests start it in Bun.

## treefy's parts

The plugin installs from the repo itself (`.claude-plugin/marketplace.json`'s source is `./`), so `mod/`, `hooks/`, `skills/` and `.claude-plugin/` stay at the root. The mod imports the core by its relative path (`packages/core/src`), as Claude Code loads it with no packages installed, and the CLI's two files with no packages of their own, the tools' descriptions and what the review prints (`apps/cli/tools.ts`, `apps/cli/body.ts`); `pnpm test:mod` copies those four folders, the core's source and those two files to a temporary folder and runs `claude plugin test` there.
