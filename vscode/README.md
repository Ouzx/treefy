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

The core in `../src` is bundled into `dist/` (not committed), so build first:

```bash
cd vscode
bun run build
```

Then in VS Code run **Developer: Install Extension from Location...** and pick this `vscode` folder. VS Code uses the folder in place: after a rebuild, run **Developer: Reload Window**. Open a Markdown file and run **Markdown: Open Preview to the Side**.

Or package it and install the `.vsix`:

```bash
cd vscode
bunx @vscode/vsce package --no-dependencies --skip-license
code --install-extension treefy-0.1.0.vsix
```

## Develop

```bash
cd vscode
bun install
bun test
bun run check
```

`bun install` brings the test tools only (happy-dom, vscode-textmate, vscode-oniguruma); the extension has no runtime dependencies.
