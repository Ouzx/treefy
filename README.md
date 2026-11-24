# treefy

Interactive views for the plain-text trees Claude writes (`├──`, `└──`, `│`). The tree stays plain text that reads fine anywhere.

Planned, all built on one dependency-free TypeScript core:

- **Claude Code mod**: renders trees in Claude's replies on every Claude Code surface (terminal, desktop app, VS Code panel, mobile app).
- **treefy skill and CLI**: teaches Claude the tree format, and puts each pull request's flow, with its changes marked, into the PR body.
- **VS Code extension**: renders trees in Markdown files.

Status: the core is built (`src/`): parser, typed spans, Tidy and Diff, to the spec in [FORMAT.md](FORMAT.md). The plan is in the [design doc](https://claude.ai/artifact/LpBVBTbXmpb5neRCZfLd4v).

```bash
bun test
```
