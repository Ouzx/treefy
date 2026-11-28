# The review pane

```text
The review pane: a change's flows beside its code, each side following the other (mod/register.tsx, mod/pane.tsx)
├── 1. /treefy-review [branch | worktree | commit] → mod/pane.tsx#open
│     the change read as `treefy review` reads it (packages/core/src/review.ts#review), and what else there is to review (packages/core/src/review.ts#catalog)
│   ├── a word that names nothing → the pane and the command say so
│   └── git's output cut short, or git ended by a signal → the review fails whole, never shown in part → mod/pane.tsx#ioOf
├── 2. the pane, drawn from its state → mod/pane.tsx#draw
│     what it shows and where it stands, kept in `$.state` (mod/state.d.ts)
│   ├── the variant at the top: pick one to read its review → mod/pane.tsx#choose
│   │   └── a read that fails → the review stays, the error beside the picker → mod/pane.tsx#pane
│   ├── wide, 120 columns or more → the root tree, a column of its own → mod/pane.tsx#navOf
│   ├── narrow → a picker of the review's flows above the tree, each by its breadcrumb → mod/pane.tsx#crumbs
│   ├── the flow's tree diff, each line wrapped to the column → mod/pane.tsx#treeRows
│   │     in the tree view's rails and looks (mod/view.tsx); a node's flags, and its section once opened, under its line
│   ├── the code: each file's hunks, named by the nodes that explain them → mod/pane.tsx#codeRows
│   │     a hunk the window cuts draws under a header of its own (mod/pane.tsx#chunk)
│   └── a control character in the repo's text → drawn as a mark, so every surface takes the pane → mod/pane.tsx#clean
│         a picker's values are places in its list, since a value can't hold one (mod/pane.tsx#pane)
├── 3. scroll a side, and the other follows to the matching part → mod/pane.tsx#scrolled
│   ├── the tree's top node → its code to the top of the code, else that of the nearest node above it
│   └── the code's top line → the node whose symbol holds it or the nearest line above it, else its hunk's nodes, else those of the nearest hunk above it
├── 4. a press jumps
│   ├── a node → its section opens or closes, and its hunks go to the top of the code → mod/pane.tsx#pressNode
│   ├── a hunk → its nodes go to the top of the tree, in the flow its first link names when the one shown has none → mod/pane.tsx#pressHunk
│   └── a line of the root tree → the tree it attaches opens or closes, and its flow shows → mod/pane.tsx#pressNav
└── 5. Ask about this → a draft about what is selected, in the prompt → mod/pane.tsx#draft
      a node with its code: its symbol's lines, else its hunks'
```

## the pane, drawn from its state

Each column draws only the rows its window shows, from a first row of its own kept in `$.state`. The pane's `ui.scroll` hook moves those rows and keeps the pane's own window still, so the pane is never taller than its body.

## wide, 120 columns or more

The root tree is the catalog's root: `index.md`, else `docs/index.md`, else the top of the biggest attach tree. A node whose own text links to a tree doc opens that tree in place under it; it starts open when it leads to a change (packages/core/src/links.ts#leads). A tree already open higher up the same path stays a plain link, so loops end. `±` marks every line on a path to a change, across links, and the trees the root can't reach follow it.

## scroll a side, and the other follows to the matching part

As VS Code's Markdown preview follows its source: the side under the wheel moves, and the other puts the match of its new top line at its top. The scroll keys move the side moved last. Neither side scrolls past its last row.

A node's code is a hunk; a node that names a symbol has its symbol's lines in the hunk (mod/pane.tsx#model). So a hunk several nodes explain, as a new file is, parts among them: a node goes to its symbol's first line (to the top of the hunk when the symbol starts before its first change), and a line of the code brings the node whose symbol holds it or the nearest line above it.
