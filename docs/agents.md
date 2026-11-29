# Agents' tools

```text
Agents' tools: the verbs any agent calls on the repo it names, from a shell, an MCP client, Claude Code or VS Code (apps/cli/tools.ts)
├── 1. the verbs → notes, resolve, tour, review and docs, each described once for every surface → apps/cli/tools.ts
│     the notes and tours they read and write ← see [[docs/notes]]; the review they print ← see [[docs/review]]
├── 2. a shell → treefy notes, notes --resolve, tour, review and docs, in the folder it runs in → apps/cli/treefy.ts
│     the same functions as the tools, each on a folder (apps/cli/treefy.ts#notesText, apps/cli/treefy.ts#tourOf, apps/cli/treefy.ts#reviewText, apps/cli/treefy.ts#docs)
└── 3. an MCP client → treefy mcp: a server over stdio, one JSON-RPC message a line, answered in order → apps/cli/treefy.ts#mcp
    ├── initialize, ping, tools/list and tools/call; a notification → no answer; any other method → -32601
    ├── a call → its verb on its repo, an absolute path of any folder in it → apps/cli/treefy.ts#tool
    └── a verb that fails → its error is the answer, marked isError, for the model to read
```

## the verbs

Each verb takes `repo`, the absolute path of a folder in the repo the agent works in: a submodule or a worktree of one shares the workspace's store, so a note left at the workspace's top reaches an agent in a worktree under `worktrees/`. The descriptions are what each model reads, so one file holds them for every surface.
