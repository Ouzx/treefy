# Changing code

```tree
Changing code: the tree docs that cover it are read first and change with it, so they stay the app's docs (skills/treefy/SKILL.md)
├── 1. Read the docs first → the tree docs and nodes that name the files to touch, submodules included; a doc that never writes one's name isn't read further → packages/core/src/review/catalog.ts#docsNaming
│   └── No files named → every tree doc, with its title
├── 2. Change them with the code → each node, section and reference the change makes wrong, in the same change
│   ├── A process touched with no tree doc → one drafted from the code and its old doc
│   │     attached under a node the root tree reaches
│   ├── A rule more than one flow follows → its own tree doc, linked, not copied
│   └── One node alone → its section and the links to it follow
└── 3. Check them → what doesn't match is fixed, or answered
```

The skill tells an agent each step, and each is a command of the installed CLI: `treefy docs <file>...` before the change, `treefy review` after it. An agent on an MCP client calls the same commands, through `treefy mcp`. So the agent reviews its own change first, and the person then reviews it in the app.

## One node alone

`treefy node` adds, changes, renames, moves or deletes one, so a small change to a flow is a small diff of its doc (packages/core/src/nodes.ts, packages/core/src/follow.ts). The words are kept calm for the person who reads them, as [[docs/agents#A calm page]] has it.

## Check them

`treefy review` flags what doesn't match, and `treefy flags` lists them, each with its id (apps/cli/verbs/flag.ts).

| Flag | Fix |
| --- | --- |
| A change no node explains | Point the node that explains it at the code, or add that node |
| A node change with no code behind it | Point the node at its code |
| A stale reference | Point it at what is there now |
| A section that names no node | Head it with its node's label |
| A tree doc the root can't reach | Attach it under a node |

What is right as it is, such as a rename, a doc catching up with old code, or another worktree changing the same doc, is answered: `treefy flag set` keeps the answer by the flag's id, and the PR's body gives it ([[docs/pr]]).
