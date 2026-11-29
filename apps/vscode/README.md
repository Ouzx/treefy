# treefy for VS Code

Renders the plain-text trees in Markdown files (`├──`, `└──`, `│`, in any fence) as interactive views in the Markdown preview, and colors them in the editor. The text stays the source of truth: the preview draws from it and never changes it.

In the preview, each tree block can:

- **Fold**: click a line to open or close it; "Open to 1 / 2 / 3 / All" sets every line. A closed line shows how many lines it holds. Keys `←` `→`.
- **Move**: `↑` `↓` `Home` `End` select lines; the path from the root sits above the tree, and a click on a part jumps there.
- **Search**: `/` goes to the search box; matches are highlighted, their parents open and the rest fades. `Enter` jumps to the next match, `Esc` clears.
- **Filter by marker**: a legend chip keeps only the lines with its marker.
- **Text**: the source in monospace with the same colors. **Copy**: the source as plain text.
- **Changes**: in a `diff` tree, added lines show green and removed lines red and struck through.

Code references such as `src/job.ts:120` open the file at that line, from the workspace root.

In a window whose folder is in a git repo:

- **The flow in the editor**: a lens over each symbol (or file) a tree-doc node names, opening that node; on hover, the path from the root tree down to it; in the Explorer, **treefy: flows of this file**.
- **The review session**: each note on lines of a file, in the session open in `treefy web`, is a comment thread there with its suggestion and the agent's reply; resolve or reopen it from the thread.
- **Review marks**: the changes you marked reviewed in `treefy web` or the desktop app show in the gutter of the open file, a tick for reviewed and a bang for a change that reads otherwise than what you marked. They are read from `.git/treefy` (no server needed) and follow the app as you mark.
- **The status bar**: the open notes and the flags of the change here; a press opens treefy's desktop app at it.
- **Tools for VS Code's agents**: `treefy_notes`, `treefy_resolve`, `treefy_tour`, `treefy_review` and `treefy_docs`, and `treefy mcp` as an MCP server, run under Bun.
- **treefy: Show the web app**: the app `treefy web` serves, in a panel; the server starts when it isn't running.

`treefy mcp` and the panel's server run the CLI beside this folder (`../cli/treefy.ts`); set `treefy.cli` to use another.

## Install from this folder

The core (`@treefy/core`, in `packages/core`) is bundled into `dist/` (not committed) by Vite, so build first:

```bash
cd apps/vscode
pnpm build
```

Then in VS Code run **Developer: Install Extension from Location...** and pick this `apps/vscode` folder. VS Code uses the folder in place: after a rebuild, run **Developer: Reload Window**. Open a Markdown file and run **Markdown: Open Preview to the Side**.

To package a `.vsix`, see the repository's README: the workspace names this package `@treefy/vscode`, and `vsce` takes only a plain name.

## Develop

```bash
pnpm install
pnpm --filter @treefy/vscode test
pnpm --filter @treefy/vscode typecheck
```

Its outside packages are the build and test tools only (Vite, Vitest, happy-dom, vscode-textmate, vscode-oniguruma, VS Code's types); treefy's core, CLI and local app are bundled into it.
