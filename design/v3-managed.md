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
│     done in v0.25.0 (ADR-107)
├── 4. The store kept by treefy → treefy clean lists what's stale and deletes only with --yes; the app prunes the cache and files of changes gone 30 days, never marks or notes
│     treefy remove deletes the store after a confirmation, never a tree doc; the store has a format version, and treefy migrates it
│     done in v0.26.0 (ADR-108)
├── 5. The skill cut down → the verbs carry the format's rules, so the skill says which verb, not how to draw; trees in replies keep a short example
│     about two thirds less to read on each load (191 lines, ~5,000 tokens, today)
│     done in v0.27.0 (ADR-109): 98 lines, half, as the PR's commands and the tour's format stay
└── 6. A plain review → a Diff tab, the last at the top: any PR file by file, with the keys, marks, calls, the session, since-your-review and expanders, no tree docs needed
      then the site, the README and its pictures say it: better PR reviews than GitHub's, flows or not
      the Diff tab done in v0.28.0 (ADR-110), with the verdict; the site, the README and its pictures on 2026-12-14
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

A guard that refuses edits before the verbs exist would leave an agent no way to change a doc, so it ships after them, and with the two verbs it would otherwise leave no way to: a doc's title, and the root's words.

What each does, the tests' source:

- `treefy init`, in a repo with no tree doc: writes `docs/index.md`, the root tree, its tree a root naming the repo and one node linking the first flow, an overview beside it in docs, and that flow: its title Overview, its tree a root and one node naming the README when there is one; makes the store's folder; says what it wrote and what to do next (each flow with `treefy doc add`, linked from the root with `treefy doc edit`).
- In a repo that has a tree doc, it writes nothing and says so: how many, and the root.
- Either way it says whether the treefy plugin is on in Claude Code (`claude plugin list`), as the guard is the plugin's; with no `claude`, that it wasn't found.
- `treefy doc edit <path> --title "<title>"` sets the title too, or alone with nothing on stdin; `treefy section set <path>#`, an empty label, sets the root's words, the ones between the tree and the first section, none removing them.
- The guard, the plugin's: an agent's Edit or Write (MultiEdit, NotebookEdit too) of a tree doc, or of a file in the store (`.git/treefy/` of the outermost repo), is refused before it runs, the refusal naming the verb to use instead: for a doc, `treefy doc edit`, `section set` and `doc add` and MCP's doc and section; for the store, `treefy notes`, `tour`, `prereview` and `doubt`. A tree doc is a Markdown file that reads as one (`treeDoc`), or a Write whose new text does. Anything else passes as before; the person's own edits are never the guard's.
- The skill gets one line now, that tree docs are written through the verbs; cutting it down is step 5.

## The store kept by treefy

The store (`.git/treefy/` of the outermost repo, packages/core/src/git.ts#home) holds the review sessions and their pointer, tours, pre-reviews, doubts, your marks (`review.json`), the PR links drawn in the app (`links.json`), the linked repos (`linked.json`), the server's copies (`cache/`) and, in a store from before sessions, `notes.json`. Nothing pruned it: a tour, a pre-review and a review's copy stayed for every change ever reviewed. These rules keep what's still used and let the rest go, the smallest reading of the plan; where it left a choice, the simplest safe one, said here.

What each does, the tests' source:

- **Never touched** by `clean` or the app's prune: `review.json`, `links.json`, `linked.json`, `sessions/active` and the session it names, every session that holds a note, open or resolved, `version`, the cache's `project`, `prs` and `lanes` copies, and any file it doesn't know.
- **A change that is gone**, read from its entry's id as the core writes it (`idOf`), in the home repo and each of its submodules, as `targetOf` reads them:
  - `branch:<name>`: no repo there has `refs/heads/<name>`.
  - `worktree:<path>`: no repo there lists it in `git worktree list`; a folder deleted without `git worktree remove` is listed as prunable, and is gone too.
  - `commit:<rev>`, `commit:<from>..<rev>`: an end that no repo there holds as a commit; rare, as git keeps commits until it prunes them.
  - A PR is reviewed as its head branch, so its tour, pre-review and copies are its branch's and go with it; its number (`pr:<n>`) is only in notes' places and the PR links, never touched.
  - An id of any other kind is never gone.
- **Stale**, file by file:
  - A tour or a pre-review, a file each in `tours/` and `prereviews/`, named by its entry: that entry is gone.
  - A review's copy, `review-<hash>` in `cache/<version>/<repo>/`: the entry of the review it copies, its `target`, is gone. Another version's folder is the server's to remove, as it does when it first uses a store.
  - A doubt in `doubts.json`: no change here holds it, as the review would show it (`doubtsIn`): no branch's own commits nor worktree's uncommitted changes that the catalog lists add its lines. A doubt names no entry, so this is its change gone: merged and deleted, or thrown away.
  - A session, a file in `sessions/`: it holds no note, and isn't the active session.
- **Gone over 30 days**: stale now, and last written over 30 days ago: a file by its modified time, a doubt by its `created`, as doubts share one file. Git keeps no date of a branch's deletion; a file of a gone change is never written again, so its age is how long nothing has used it, not how long its change has been gone: a tour written 40 days before its branch was deleted goes at the next prune after.
- **`treefy clean`** lists what's stale in the store of the outermost repo around here, a line each, its path from the store and why, as "the tour of branch:wt/old, a branch that's gone", then how many and the command; it deletes nothing. `--yes` deletes them and lists the same lines under "Deleted from". A session goes under its lock, read again as still empty and not the active one; doubts leave `doubts.json` under its lock, its others kept. Nothing stale, it says so.
- **`treefy remove`** deletes the store folder whole, the cache with it, as `cache/` is in it, after a confirmation: `--yes` for scripts and agents, else on a terminal `Delete <store>, treefy's store for <root>, with its N open notes, marks, tours, pre-reviews, doubts, linked repos and copies? Tree docs stay. [y/N]`, anything but y or yes keeping it. With no terminal and no `--yes`, it refuses, deleting nothing. It never touches a tree doc, anything else in the repo, or the app's list of repos (`repos.json` in treefy's config folder). It is the one way marks and open notes go: the person's choice, confirmed. A treefy app open on the project writes its copies again as it reads: quit it first to leave nothing.
- **The format version**: the file `version` in the store, a number on its own line; this store is version 1. A store with none is version 0, every store before this one.
  - When treefy opens a store, through `home` in apps/local/shared/notes.ts (every verb, the MCP server, the app's server), an older one is migrated, then stamped. Version 0 to 1: `notes.json`, notes from before sessions, moves into the session `earlier`, under its lock, written before the old file goes, as before; it now runs there, not on every read of a session.
  - A store not made yet is left alone; `treefy init` makes and stamps it.
  - A newer store, or one whose `version` isn't a number, is read as it is and never written: each write in it (`putText`, `locked`) refuses, saying it's that version and to update treefy; `clean --yes` refuses, and the app's prune skips it. `remove` still deletes it.
- **The app's prune**: the server, when it starts serving a project whose store it hasn't pruned in this run, as it reads the project ahead (`add` in apps/local/server.ts#serve), lists what `clean` would and deletes only what's gone over 30 days; in the background, never before the project answers. Never marks or notes, as `clean`.

## A plain review

Review already has every part: the All list, the file list, a mark per change, the agent's calls, the session, since-your-review, expanders and the keys. The Diff tab lays them out file by file, as GitHub's Files changed does, and needs no tree docs: the smallest thing that does it by reusing Review's parts, its own code in apps/local/app/modules/diff/.

What it does, the tests' source:

- **Its place**: the last top tab, Diff, after Docs. `7` on the number row picks it, as `1` to `6` pick the others (apps/local/app/shared/keys.ts#KEYS, the shell's tabs and keys); the box lists it among the views; Help's keys list it, with a place of its own. Its legend is Review's, as its cards are.
- **Its route**: `#diff?entry=<id>`, a change picked as in Review: the change switcher in the top bar, the box, or a link; none picked, the one Review opens on (`leadEntry`). The card picked is the route's `file` and `hunk`, as Review's, so back, forward and a note's place come back to it; a note written here says so, `Diff › <file>`.
- **The file list**: beside the cards, on the right as Review's files panel, the change's files as a tree (`FilesPane`, `FileTree`): folders first, each file's lines, its status and how much of it is reviewed. On at first; `X` or its button hides it and shows it again, kept in this browser. A file pressed there picks its first card. On a narrow screen, the cards alone.
- **The cards**: one per file, in the order the file list shows them, folders first, so the keys walk the cards as the list reads; one per change when the settings split files by their changes, as Review's. Each is Review's `ChangeCard` whole: its check and marks, the agent's calls and doubts, since-your-review, the expanders, old beside new, the button that puts it in the review session, and undo on a worktree's review. The tree docs a change edits are its flows, so they stay Review's: the list holds the code, as Review's All does.
- **Marks shared**: a card's check marks the same marks Review's checks make for those changes, each hunk's `changeMark` at the change's revision, so reviewing in either counts in both. Its header counts `n/m files reviewed` of the files listed; a press or a look here is a look at the change, as in Review.
- **The verdict**: Review's bar in the header where Review has it, before the files reviewed: the change's turn, Approve and Request changes. `R` approves the change at its revision, `Shift` `R` asks for changes and opens the session on a must-fix, each pressed again taking it back. It is kept by the change's entry, so a verdict given in either tab is the other's, and the inbox reads it as before.
- **The keys**: the tree motions as Review's changes side takes them. `W` and `S` a card at a time, never past the ends, which say so; `Space` marks the card picked and goes on to the next one left, `Ctrl` `Space` unmarks it, Double Space as the settings say, `Shift` `Space` folds it; `Enter` twice marks every change listed, as the list's All, a must-read one left to its own check, `Backspace` twice unmarks them; `Shift` `W` and `Shift` `S` open more of the file above or below what you read; `V` old beside new; `Shift` `V` hides whitespace-only changes; `Shift` `Q` what moved since your review or the whole; `F` adds the card to the session; `Shift` `F` the filter; `R` and `Shift` `R` the verdict; the arrows scroll the cards.
- **The noise filter**: Review's funnel in the cards' header: reviewed, tests, generated and deleted hidden with a count, the card picked kept, the choice the same one Review keeps.
- **A repo with tree docs**: the same tab, no flows shown. A card's chips to the nodes that explain it open that node in Review; a change no node explains says so, as in Review.
- **A repo with none**, whose catalog lists no tree doc: a quiet line over the cards says the changes read file by file, and offers Overview's Initialize treefy now, which leaves your agent a note to set treefy up. No card says that no node explains it.
- **What it leaves out**: the flows and the root tree, the tree diff, the flags and the map, the Wizard's tour, the read-first row, a branch's commits and rounds, and the find in the page (`Ctrl` `F` searches the code, as on the views that have none). Those stay Review's and the Wizard's.
