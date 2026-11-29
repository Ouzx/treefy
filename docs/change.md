# Changing code

```text
Changing code: the tree docs that cover it are read first and change with it, so they stay the app's docs (skills/treefy/SKILL.md)
├── 1. read the docs first → the tree docs and nodes that name the files to touch, submodules included → packages/core/src/review.ts#docsNaming
│   ├── no files named → every tree doc, with its title
│   └── the plugin hands them over → at the agent's first edit of a file, its nodes, else a nudge to name it in its flow → mod/guard.ts#handOver
│         and each edit's row names the nodes it touched, a card under it on the phone (mod/register.tsx#register)
├── 2. change them with the code → each node, section and reference the change makes wrong, in the same change
│   ├── a process touched with no tree doc → one drafted from the code and its old doc
│   │     attached under a node the root tree reaches
│   └── a rule more than one flow follows → its own tree doc, linked, not copied
└── 3. check them → `treefy review` flags what doesn't match → fixed, or answered in the PR ← see [[docs/pr]]
    └── the plugin checks before a stop → open flags hold the agent's stop once → mod/guard.ts#standing
        └── no tour of a branch's change → treefy's tour writer starts, once a session, and the stop goes on → mod/guard.ts#WRITER
            └── the engine won't start it → the stop asks the agent for the tour, with treefy's tour tool → mod/guard.ts#tourAsk
```

## the plugin hands them over

The mod's hook on Edit, Write, MultiEdit and NotebookEdit (mod/register.tsx#register) looks the file up while the edit waits, and hands over what `treefy docs` lists for it with the edit's result, once per file in a session; a /clear starts a new one. Where no node names the file, it nudges instead, except for Markdown and tests, which need no node. A file outside a repo with tree docs gets nothing, and an edit the person refuses uses up nothing.

## check them

| Flag | Fix |
| --- | --- |
| A change no node explains | Point the node that explains it at the code, or add that node |
| A node change with no code behind it | Point the node at its code |
| A stale reference | Point it at what is there now |
| A section that names no node | Head it with its node's label |
| A tree doc the root can't reach | Attach it under a node |

What is right as it is, such as a rename, a doc catching up with old code, or another worktree changing the same doc, is answered in the PR body.

## the plugin checks before a stop

A stop after the session changed files in a repo with tree docs reviews that repo as `treefy review` does with no word. Open flags hold the stop. A branch other than the default one (origin's, else main) with no tour saved for its change, when there is one, starts the tour writer, a subagent that reads the change with treefy's review tool and saves a tour with its tour tool, so the session it came from goes on: a branch whose work was pushed to main has none of its own, and an empty change asks no tour. On the default branch, where people commit straight to it, flags alone count. The stop that follows a block goes through, so the agent is never held twice in a row, and a later stop checks only what changed since.
