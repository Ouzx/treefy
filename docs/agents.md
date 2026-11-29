# Agents' tools

```text
Agents' tools: the verbs any agent calls on the repo it names, from a shell, an MCP client, Claude Code or VS Code (apps/cli/tools.ts)
├── 1. the verbs → notes, resolve, tour, review and docs, each described once for every surface → apps/cli/tools.ts
│     the notes and tours they read and write ← see [[docs/notes]]; the review they print ← see [[docs/review]]
├── 2. a shell → treefy notes, notes --resolve, tour, review and docs, in the folder it runs in → apps/cli/treefy.ts
│     the same functions as the tools, each on a folder, for every surface on Node (apps/cli/verbs.ts#notesText, apps/cli/verbs.ts#tourOf, apps/cli/verbs.ts#reviewText, apps/cli/verbs.ts#docs)
│     what the review and the docs print, the mod's tools too (apps/cli/body.ts#reviewMarkdown, apps/cli/body.ts#docsMarkdown)
├── 3. an MCP client → treefy mcp: a server over stdio, one JSON-RPC message a line, answered in order → apps/cli/treefy.ts#mcp
│   ├── initialize, ping, tools/list and tools/call; a notification → no answer; any other method → -32601
│   ├── a call → its verb on its repo, an absolute path of any folder in it → apps/cli/verbs.ts#tool
│   └── a verb that fails → its error is the answer, marked isError, for the model to read
├── 4. Claude Code → the mod: the same verbs as tools, and the review where the agent works → mod/register.tsx#register
│   ├── tools → mcp__treefy__notes and the rest, in the prompt from the start, through the session's git and files: no shell line, no Bun → mod/tools.ts#runTool
│   │     the store read and written as the server keeps it (mod/store.ts#storeOf); a verb that fails → its error, for the model to read
│   ├── a band above the prompt → the open notes, the flags and whether the change has its tour; a press opens the pane → mod/catchup.tsx#bandLine
│   │     the notes read every few seconds, the flags and the tour once, then at each stop (mod/catchup.tsx#glance)
│   │     nothing waiting → no band
│   ├── the desktop app's right-click menu → Add to the review session: the words picked, or the code, as a note → mod/catchup.tsx#noteFrom
│   │     in the session the app shows, on the change the pane shows; with no session yet, a new one, which the app then shows
│   ├── a tour writer → an agent type the stop starts for a change with no tour ← see [[docs/change]]
│   └── the review pane ← see [[docs/pane]]
└── 5. VS Code → the extension, in a window whose folder is in a git repo → apps/vscode/src/extension.ts#activate
    ├── tools → treefy_notes and the rest for VS Code's agents, the CLI's verbs run in the extension host; treefy mcp under Bun, for any agent it starts
    │     the CLI beside the extension's folder, or the one the treefy.cli setting names
    ├── the flow in the editor → a lens over each symbol or file a node names, opening the node → apps/vscode/src/flows.ts#namedIn
    │     on hover, the path from the root tree to the node; beside the files, the flows that name the open one
    │     each file's nodes read once a version, the flows once and again when a tree doc is saved
    ├── the review session → each note on lines a comment thread there, with its suggestion and the agent's reply → apps/vscode/src/threads.ts#threadsOf
    │     resolved or reopened there; read again every few seconds, as the app's person writes
    ├── review marks → the changes you marked in the review of the change here, in the gutter of each open file: a tick for reviewed, a bang for changed since you marked it → apps/vscode/src/gutter.ts#gutterOf
    │     read from review.json in .git/treefy through the core, so no server need run, and again every few seconds as the app writes it (packages/core/src/marks.ts#hunkMarks, apps/vscode/src/extension.ts)
    │     a repo with no marked change is left alone: no git runs, nothing is set
    ├── the status bar → the open notes and the flags; a press opens the desktop app at the change here → apps/vscode/src/status.ts#statusOf
    │     by its link (apps/vscode/src/web.ts#deepLink); the flags read at the start and after each save, in a repo with tree docs
    └── the app in a panel → treefy web's page in a frame, the server started for the window when it isn't running → apps/vscode/src/web.ts#webviewHtml
          the frame the page's frame-ancestors lets VS Code's webviews alone draw ← see [[docs/web]]
          its link carrying the run's key, from the file only you can read, as a frame keeps no cookie (apps/vscode/src/web.ts#keyOf)
```

## the verbs

Each verb takes `repo`, the absolute path of a folder in the repo the agent works in: a submodule or a worktree of one shares the workspace's store, so a note left at the workspace's top reaches an agent in a worktree under `worktrees/`. The descriptions are what each model reads, so one file holds them for every surface.
