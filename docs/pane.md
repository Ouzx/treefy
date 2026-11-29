# The review pane

```text
The review pane: a change's flows beside its code, each side following the other (mod/register.tsx, mod/pane.tsx)
├── 1. /treefy-review [branch | worktree | commit] → mod/pane.tsx#open
│     the change read as `treefy review` reads it (packages/core/src/review.ts#review), and what else there is to review (packages/core/src/review.ts#catalog)
│   ├── a word that names nothing → the pane and the command say so
│   └── git's output cut short, or git ended by a signal → the review fails whole, never shown in part → mod/io.ts#ioOf
├── 2. the pane, drawn from its state → mod/pane.tsx#draw
│     what it shows and where it stands, kept in `$.state` (mod/state.d.ts)
│   ├── the variant at the top: pick one to read its review → mod/pane.tsx#choose
│   │   └── a read that fails → the review stays, the error beside the picker → mod/pane.tsx#pane
│   ├── wide, 120 columns or more → the root tree, a column of its own → mod/pane.tsx#navOf
│   ├── narrow → a picker of the review's flows above the tree, each by its breadcrumb → packages/core/src/review.ts#crumbs
│   ├── the flow's tree diff, each line wrapped to the column → mod/pane.tsx#treeRows
│   │     in the tree view's rails and looks (mod/view.tsx); a node's flags, and its section once opened, under its line
│   ├── the code: each file's hunks, named by the nodes that explain them → mod/pane.tsx#codeRows
│   │     a hunk the window cuts draws under a header of its own (mod/pane.tsx#chunk)
│   │     what your review of the change holds, as the app set it: a hunk marked reviewed shows ✓, one that reads otherwise than what you marked shows ↻ and says so → packages/core/src/marks.ts#hunkMarks
│   │     read from review.json in .git/treefy with the review, and again every few seconds as the app writes it (mod/pane.tsx#marksOf, mod/pane.tsx#catchUp, mod/store.ts#storeOf, mod/store.ts); the mod never writes it
│   └── a control character in the repo's text → drawn as a mark, so every surface takes the pane → mod/pane.tsx#clean
│         a picker's values are places in its list, since a value can't hold one (mod/pane.tsx#pane)
├── 3. scroll a side, and the other follows to the matching part → mod/pane.tsx#scrolled
│   ├── the tree's top node → its code to the top of the code, else that of the nearest node above it
│   └── the code's top line → the node whose symbol holds it or the nearest line above it, else its hunk's nodes, else those of the nearest hunk above it
├── 4. a press jumps
│   ├── a node → its section opens or closes, and its hunks go to the top of the code → mod/pane.tsx#pressNode
│   ├── a hunk → its nodes go to the top of the tree, in the flow its first link names when the one shown has none → mod/pane.tsx#pressHunk
│   └── a line of the root tree → the tree it attaches opens or closes, and its flow shows → mod/pane.tsx#pressNav
├── 5. Ask about this → a draft about what is selected, in the prompt → mod/pane.tsx#draft
│     a node with its code: its symbol's lines, else its hunks'
├── 6. Open in treefy → the app at this review, in its window: the app connects the repo and shows it → mod/prs.ts#openApp
│     POST /api/projects with the repo's path, then POST /api/open with its name and review?entry=<the entry's id> ← see [[docs/web]]
│     the app not running → started in the repo, in the background, and waited for (mod/prs.ts#START); not installed → a toast says how; its refusal → a toast with its words
└── 7. the tabs → the change, the review session, the tour and the PRs, each a press away → mod/pane.tsx#pane
    ├── Session → the session the app shows, whose turn the change is, then each note with what it asks, its place, its words and the reply → mod/catchup.tsx#sessionLines
    │     read with the review, and again every few seconds, as the app's person writes (mod/pane.tsx#catchUp)
    │     whose turn, as the app says it: yours when the change is new to you, the agent answered since you looked, or nothing waits on the agent; the agent's while a must-fix is open (mod/catchup.tsx#turnOn, packages/core/src/marks.ts#turnOf, mod/catchup.tsx)
    │     when you looked and what you said of it are your review's, read as the marks are
    ├── Tour → the review's tour a step at a time; Show in review opens the step's node → mod/catchup.tsx#tourLines
    └── PRs → the repo's PRs from the app, as stacks, each with its checks, conflicts and whose turn → mod/prs.ts#prLines
          from the project the app serves at the repo's folder (mod/prs.ts#readPrs); whose turn from GitHub, git and the notes (mod/prs.ts#prTurn, mod/prs.ts)
          each ask with the key the app keeps for its port in a file only you can read (mod/prs.ts#keyOf) ← see [[docs/web]]
        ├── Merge when ready → its words first, then auto-merge for the head seen, once confirmed → mod/prs.ts#prPress
        ├── Restack → what it would move first, then that, by its tag, once confirmed
        └── the app not running, or serving no repo there → it says how to start it, or to connect the repo
```

## the pane, drawn from its state

Each column draws only the rows its window shows, from a first row of its own kept in `$.state`. The pane's `ui.scroll` hook moves those rows and keeps the pane's own window still, so the pane is never taller than its body.

## wide, 120 columns or more

The root tree is the catalog's root: `index.md`, else `docs/index.md`, else the top of the biggest attach tree. A node whose own text links to a tree doc opens that tree in place under it; it starts open when it leads to a change (packages/core/src/links.ts#leads). A tree already open higher up the same path stays a plain link, so loops end. `±` marks every line on a path to a change, across links, and the trees the root can't reach follow it.

## scroll a side, and the other follows to the matching part

As VS Code's Markdown preview follows its source: the side under the wheel moves, and the other puts the match of its new top line at its top. The scroll keys move the side moved last. Neither side scrolls past its last row.

A node's code is a hunk; a node that names a symbol has its symbol's lines in the hunk (mod/pane.tsx#model). So a hunk several nodes explain, as a new file is, parts among them: a node goes to its symbol's first line (to the top of the hunk when the symbol starts before its first change), and a line of the code brings the node whose symbol holds it or the nearest line above it.

## the tabs

The Session tab's turn is the app's: the change's revision, the notes on it, and when you last looked and what you said, which your review keeps in `.git/treefy`. A PR's turn on the PRs tab reads only the store and GitHub, since a PR's change is not read here: a must-fix open on the change is the agent's move, a failing check or a conflict too, and an approval on GitHub makes a PR ready. Merge and restack go through the app's own actions (`/api/prs/merge`, `/api/prs/restack`), with their checks: the head you saw, a restack's tag.
