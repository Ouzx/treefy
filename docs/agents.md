# Agents' tools

```text
Agents' tools: the verbs any agent calls on the repo it names, from a shell, an MCP client (VS Code's agents among them) or Claude Code (apps/cli/tools.ts)
├── 1. the verbs → notes, resolve, tour, review and docs, each described once for every surface → apps/cli/tools.ts
│     the notes and tours they read and write ← see [[docs/notes]]; the review they print ← see [[docs/review]]
├── 2. a shell → treefy notes, notes --resolve, tour, review and docs, in the folder it runs in → apps/cli/treefy.ts
│     the same functions as the tools, each on a folder, for every surface on Node (apps/cli/verbs.ts#notesText, apps/cli/verbs.ts#tourOf, apps/cli/verbs.ts#reviewText, apps/cli/verbs.ts#docs)
│     what the review and the docs print, the mod's tools too (apps/cli/body.ts#reviewMarkdown, apps/cli/body.ts#docsMarkdown)
├── 3. an MCP client → treefy mcp: a server over stdio, one JSON-RPC message a line, answered in order → apps/cli/treefy.ts#mcp
│   ├── initialize, ping, tools/list and tools/call; a notification → no answer; any other method → -32601
│   ├── a call → its verb on its repo, an absolute path of any folder in it → apps/cli/verbs.ts#tool
│   └── a verb that fails → its error is the answer, marked isError, for the model to read
└── 4. Claude Code → the mod: the same verbs as tools, and the review where the agent works → mod/register.tsx#register
    ├── tools → mcp__treefy__notes and the rest, in the prompt from the start, through the session's git and files: no shell line, no Bun → mod/tools.ts#runTool
    │     the store read and written as the server keeps it (mod/store.ts#storeOf); a verb that fails → its error, for the model to read
    ├── a band above the prompt → the open notes, the flags and whether the change has its tour; a press opens the pane → mod/catchup.tsx#bandLine
    │     the notes read every few seconds, the flags and the tour once, then at each stop (mod/catchup.tsx#glance)
    │     nothing waiting → no band
    ├── the desktop app's right-click menu → Add to the review session: the words picked, or the code, as a note → mod/catchup.tsx#noteFrom
    │     in the session the app shows, on the change the pane shows; with no session yet, a new one, which the app then shows
    ├── a tour writer → an agent type the stop starts for a change with no tour ← see [[docs/change]]
    └── the review pane ← see [[docs/pane]]
```

VS Code's agents get the verbs as any MCP client's do: from `treefy mcp`, named as a server in `mcp.json` in the repo's `.vscode` folder, or in the user's own MCP settings. Each call names its repo, so one server serves every folder.

```json
{
  "servers": {
    "treefy": { "type": "stdio", "command": "treefy", "args": ["mcp"] }
  }
}
```

## the verbs

Each verb takes `repo`, the absolute path of a folder in the repo the agent works in: a submodule or a worktree of one shares the workspace's store, so a note left at the workspace's top reaches an agent in a worktree under `worktrees/`. The descriptions are what each model reads, so one file holds them for every surface.
