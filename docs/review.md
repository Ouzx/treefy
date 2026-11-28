# Reviewing a change

```text
Reviewing a change: the flows it touches beside its code, each hunk tied to the nodes that explain it, and what a machine can flag first (src/review.ts)
├── 1. what to review → src/review.ts#targetOf
│   ├── a branch ..... its commits since it left its base, in the repo and each submodule that has it
│   ├── a worktree ... its uncommitted changes, untracked files included, read without writing its index
│   │     only one of this repo's or a submodule's, sharing its git folder: another repo's config could run a command
│   ├── a commit ..... against its parent; the first commit against nothing
│   │     or a range, commit:<from>..<to>: the commits after <from> up to <to>, as one change (src/review.ts#idOf, src/review.ts#parts)
│   └── no word → the current branch when it has commits of its own, else the uncommitted changes here
├── 2. the base → src/review.ts#baseOf
│   └── the newest commit the branch shares with origin's default branch or its local copy (main or master when origin names none)
├── 3. the changes, file by file → src/git.ts
├── 4. the tree docs → src/review.ts#load
│   ├── changed → both versions, their tree and section diffs → src/doc.ts#docDiff
│   ├── unchanged → kept when a node explains a hunk
│   └── the workspace before and after → its root, what it reaches and what each node attaches → src/review.ts#shelve
│         the other repos' docs as their working trees hold them, so links across repos resolve (src/review.ts#around)
├── 5. links: each hunk to the nodes that explain it → src/review.ts#linksOf
│   ├── by symbol ... a hunk inside the symbol a node or its section names → src/symbols.ts
│   │     added lines against the nodes after the change, removed lines against the nodes before it
│   └── by path ..... else the nodes that name its whole file, or a line in it
├── 6. flags: what a machine can tell before anyone reads
│   ├── a change no node explains → src/review.ts#unexplained
│   ├── a node change with no code behind it → src/review.ts#unbacked
│   ├── a stale reference → src/review.ts#stale
│   ├── a section that names no node → src/review.ts#orphans
│   ├── a tree doc the root can't reach → src/review.ts#unreachable (the root: src/links.ts#rootDoc)
│   └── two worktrees changing one tree doc → src/review.ts#overlaps
├── 7. what there is to review here → src/review.ts#catalog
│   ├── each branch with changes, across the repo and its submodules
│   ├── each worktree with uncommitted changes
│   └── every flow, with its tree, what it attaches and the variants that change it; and the root
└── 8. treefy review prints it → cli/treefy.ts#text
      `--json` adds the catalog; the CLI passes git and the files on disk (cli/io.ts), the mod its own
```

## what to review

A word names the target: `branch:`, `worktree:` or `commit:` and its name; else a branch here or in a submodule, a worktree by its folder or the end of it, or a commit, in that order. A `worktree:` folder must be a worktree of this repo or one of its submodules, one that shares its git folder: the review runs git there, and a folder of another repo (one a change commits, or one an agent made) has its own config, whose `core.fsmonitor` would run as git reads its status.

## a branch

A branch name reviews as one group in the repo and every submodule that has a branch by that name, so one task's `wt/<topic>` across repos reads as one change. Paths in a submodule start with the submodule's path.

## by symbol

A definition opens on its keyword (`function`, `def`, `fn`, `fun`, `func`, `class`, `const` and the like), after its type (`public int send(`), or on its name at the start of a line, and its block runs while the lines below it are indented deeper, closers at its own indent included. A bare `void` before a name is JavaScript's operator on a call (`void open(n)`) unless typed parameters or a block follow it on its line, and a line that only calls something, a `;` or a list's `,` after it, defines nothing. The same rules list a file's definitions for an outline: what opens on a keyword or after its type at the top, a class's members inside it, never a function's locals. `Job.run` finds `run` inside `Job`. A heuristic across languages: a node that names a symbol it can't find is a stale reference.

## a change no node explains

Tests (a `test`, `tests`, `__tests__`, `__snapshots__` or `spec` folder, or a `.test.` or `.spec.` name), Markdown, `.gitmodules` and a submodule's pointer need no node: a pointer is a change whose lines are all `Subproject commit`, wherever the review runs.

## a node change with no code behind it

A node is backed by a link to it or to a node below it. A node with no code reference below it is backed by its nearest node above that has one. Below a flagged node nothing more is flagged, so a new branch of nodes reads as one flag.

## two worktrees changing one tree doc

Another worktree's changes are its branch's commits since its base and what it hasn't committed, read without writing its index. A worktree whose head holds the reviewed head (its own branch, or one stacked on it) is not another, and one git can't read is left out.

## a stale reference

A doc the change left alone is checked only where it names a file or a tree doc the change touched.

## a tree doc the root can't reach

The root is `index.md`, else `docs/index.md`; it reaches every doc its nodes attach, at any depth. Flagged: a doc the change touched that the root can't reach after it, and one the root reached before the change and can't after. Without a root doc, nothing is flagged: guessing a root from the links alone kept picking a stray doc.
