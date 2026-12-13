# treefy v3: agents write through treefy, and a plain review

```tree
treefy v3: an agent never writes tree docs or the store as plain files, and any PR reviews here, tree docs or not; the owner's plan of 2026-12-13, in the order it ships, each step a release of its own
├── 0. Before it → the review's bugs first, the landing page landed, the codebase in modules, so new work lands in the new layout
│   ├── The leader dots → a node card's title draws them as the tree does
│   ├── The side-by-side jump → a hunk's changed rows drawn whole, old beside new; every cut its expander
│   ├── The landing page → the cloud session's commit, ADR-101, applied and checked here
│   └── Modules → each big file split by what it does, the docs' references moved with them
├── 1. Tours, pre-reviews and doubts inline → their content on stdin or as an argument, checked against the review before it's saved; no scratch file; the same over MCP
│     done in v0.23.0: tour and prereview take --write -, doubt and MCP already took theirs inline
├── 2. Doc verbs → treefy doc edit (a whole tree on stdin, checked, drawn as Tidy draws it), treefy doc add, treefy section set
│     a failed format check writes nothing; a flag is reported with its fix and the doc still written, so a flow can come before its code
│     node verbs (add, edit, move, remove) only if agents struggle with doc edit
│     done in v0.24.0 (ADR-106)
├── 3. treefy init and the guard → init writes the root tree and a first flow, sets up the store, checks the plugin's hooks, and leaves a repo with tree docs alone
│     the guard refuses an agent's Edit or Write on a tree doc or the store, naming the verb to use; it ships after the verbs, never before
├── 4. The store kept by treefy → treefy clean lists what's stale and deletes only with --yes; the app prunes the cache and files of changes gone 30 days, never marks or notes
│     treefy remove deletes the store after a confirmation, never a tree doc; the store has a format version, and treefy migrates it
├── 5. The skill cut down → the verbs carry the format's rules, so the skill says which verb, not how to draw; trees in replies keep a short example
│     about two thirds less to read on each load (191 lines, ~5,000 tokens, today)
└── 6. A plain review → a Diff tab, the last at the top: any PR file by file, with the keys, marks, calls, the session, since-your-review and expanders, no tree docs needed
      then the site, the README and its pictures say it: better PR reviews than GitHub's, flows or not
```

The owner's plan, written on 2026-12-13 after the ninth review round, with the order and the changes agreed in the same talk: the guard after the verbs, a format check that blocks while a flag only reports, the verbs before the node verbs.

## Before it

The review found two bugs: a node card's title printed the tree's leader dots as they are, and a side-by-side card left a hunk's changed rows out with no expander at the cut. The landing page was rebuilt in a cloud session and waits as a patch. The codebase is split into modules before the new features, so they're written into the new layout.

## Doc verbs

`doc edit` covers what agents do most: rewrite a tree. A node addressed by its label is ambiguous where two share one, and one addressed by its place moves on every insert, so the finer verbs wait until they're needed.

What each does, the tests' source:

- `treefy doc add <path> "<title>"`, the tree on stdin: writes `# <title>`, then the tree in a `tree` fence as Tidy draws it.
- `treefy doc edit <path>`, the tree on stdin: the doc's tree block becomes it, as Tidy draws it, inside the doc's own fence lines; the title, the words and the sections stay byte for byte.
- `treefy section set <path>#<label>`, the words on stdin: the node's section, `## <label>`, gets them; a new one goes where the tree's order puts it, before the first section of a node that comes after it, else at the end; nothing on stdin removes it.
- The tree on stdin may be fenced or plain, one tree only. A doc is never half written: each refuses, writing nothing and saying why, for no tree on stdin, more than one, or a diff tree (write it as it should read); `doc add` for a file already there; `doc edit` and `section set` for a file that isn't a tree doc; `section set` with words for a label no node of the doc has (removing a section whose heading names no node is allowed, which is how such a section goes).
- Once written, each lists the flags the review raises on that doc, as `treefy review` would read the change, each with its fix: a reference that names nothing (point it at what exists, or drop it), a section that names no node (rename it to a node's label, or remove it), a doc the root doesn't reach (link it from a node of one it does). These never refuse: a flow can be written before its code.
- The text work is the core's and platform-agnostic (packages/core/src/edit.ts); the verbs read and write, and give the MCP server the same as tools, `doc` and `section`.

## treefy init and the guard

A guard that refuses edits before the verbs exist would leave an agent no way to change a doc, so it ships after them.

## A plain review

Review already has every part: the All list, the file list, a mark per change, the agent's calls, the session, since-your-review, expanders and the keys. The Diff tab lays them out file by file, as GitHub does, and offers a flow for the files it shows, a way into tree docs.
