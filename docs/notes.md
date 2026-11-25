# Notes and tours

```text
Notes and tours: the person's notes to their agent on a change, and the agent's walk through it for them, kept where the server and the CLI meet (web/notes.ts)
├── 1. the store → the outermost repo around a folder, a folder in its git folder → web/notes.ts#home
│   ├── notes.json ...... every note, oldest first → web/notes.ts#notes
│   ├── tours/<entry> ... one tour each, the entry's id encoded as the file's name → web/notes.ts#tour
│   └── a write → whole or not at all: a temp file, renamed over the old one → web/notes.ts#put
├── 2. notes: the person to their agent
│   ├── 1. left in the app on an entry, at a node and/or lines → POST /api/notes → web/server.ts#serve
│   │   └── not a note → 400, nothing saved → web/server.ts#flaw
│   │         a key it doesn't know, a path out of the repo, no date, a text too long; not sent as JSON → 415
│   ├── 2. saved by id: a new one added, a known one replaced whole → web/notes.ts#saveNote
│   ├── 3. treefy notes → the open notes on where the agent works, as Markdown → web/notes.ts#here, web/notes.ts#listing
│   │     a word names another entry, --all every one, --json as JSON
│   ├── 4. acted on → treefy notes --resolve <id> --reply <what was done> → web/notes.ts#resolveNote
│   └── 5. the app shows each note with its reply → GET /api/notes; DELETE removes one
│         a snapshot page keeps its notes in the browser, in memory where it has no storage (web/app/source.ts#snapshot)
└── 3. tours: the agent to its reviewer
    ├── 1. written as Markdown → treefy tour --write <tour.md> → web/notes.ts#tourFor
    │   ├── each anchor checked against the entry's review and the catalog → a tree doc, a node by its label, a file
    │   └── any problem → every one listed, nothing saved
    ├── 2. saved under its entry → web/notes.ts#saveTour
    ├── 3. treefy tour → printed back, each path from the root, to edit and write again → web/notes.ts#tourText
    └── 4. the Wizard plays it → GET /api/tour, or the tours a snapshot page holds → web/snapshot.ts
```

## the store

The home is the outermost repo around a folder, from `git rev-parse --git-common-dir`. A submodule's git folder under `<x>/.git/modules/` makes `<x>` the home, the first one being the outermost; otherwise the common dir's folder is the repo, which for a linked worktree is its main checkout. A submodule that keeps its git folder in its checkout, as adding an existing clone leaves it, is found by `--show-superproject-working-tree`, and its superproject's home is its home. So `treefy web` at a workspace's top and an agent in a submodule, or in a worktree of one under `worktrees/`, use the same store: `.git/treefy` in the home's git folder, which no commit or status shows.

Anchors' paths start at the home's root, which `treefy web` serves.

## treefy notes

Where the agent works is the entry `treefy review` reviews in its repo's top folder (its branch when it has commits of its own, else its uncommitted changes), plus its branch and its worktree, so a note left on either reaches it. A word names an entry as `treefy review` takes one, in the home: a commit by any of its names is kept as its whole hash, as the app names its entries, and a path to a worktree, which starts with `.` or `/`, may be a submodule's.

## written as Markdown

````markdown
# <title>

<intro: optional Markdown>

## <step title>
at: <doc path> › <node label>
code: <path>[:<a>[-<b>] | #<symbol>]

<the step's words: Markdown>
````

The `at:` and `code:` lines are optional, each once, right under the step's heading; `at:` may name a doc alone. A fenced block is words, whatever its lines say, so a `##` in a code sample starts no step.

## each anchor checked against the entry's review and the catalog

A doc is a tree doc of the review or of the catalog's flows, and a node label is one of its nodes' (the review's diff tree holds the removed nodes too). A file is one the review changed or one its head holds. An agent writes paths from its own repo's top: a path is the one that is it, else the one that ends with `/<path>`. Several that end with it are listed, to write one of them from the root; an exact path wins, so a path the top repo has is always the top repo's.
