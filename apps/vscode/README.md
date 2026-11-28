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

Its packages are the build and test tools only (Vite, Vitest, happy-dom, vscode-textmate, vscode-oniguruma); the extension has no runtime dependencies.
