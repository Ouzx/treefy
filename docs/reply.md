# A tree in a reply

```tree
A tree in a reply: each tree block Claude writes draws as a view to read and fold, drawn as the app draws trees, in Claude's desktop and phone apps (mod/register.tsx)
├── 1. Find the trees → mod/register.tsx#parts
│   ├── Cut the reply as CommonMark cuts it → packages/core/src/fences.ts#blocks
│   ├── A closed fence that holds a tree → a part of its own → packages/core/src/parse.ts#isTree
│   └── No tree → the engine draws the reply as it came
├── 2. Draw each tree → mod/register.tsx#register
│   ├── Desktop and phone → the hook draws the view, its state in `$.state` for the session, one per block (mod/state.d.ts)
│   │     the reply's parts one under another, space between them, so trees in a row stand apart
│   ├── Open in treefy, on the desktop → the tree on a page of its own in the treefy app: `treefy draw`, the tree on its input, in the background → mod/register.tsx#openIn
│   │     the installed treefy, on the PATH or where its installer puts it; too old to draw → how to update it; none → how to install it (mod/register.tsx#DRAW)
│   │     a tree its fence names by a file's path (```tree docs/upload.md```) → that file in the app instead: a tree doc in Docs, any other in Files
│   │     one named review, or review and a branch, worktree or commit → that change's review in the app
│   │     on Windows with no sh: started apart by PowerShell with the tree in a file, always drawn (mod/register.tsx#drawOnWindows)
│   └── The terminal and the editors → the reply as Claude draws it, its trees plain text
├── 3. The view → mod/view.tsx
│   ├── Header ........... the tree's name, the words after tree on its fence line (a diff tree's after diff), as its title, underlined (packages/core/src/parse.ts#titleOf, mod/view.tsx#header); Open in treefy beside it
│   ├── A row ............ a line each, its words wrapped, never cut: its rails, its step or option, its markers, its name, what it says, its code (mod/view.tsx#parts, mod/view.tsx#view)
│   ├── Rails and dots ... in the host's ink: a row's lines laid under it, run down beside its wrapped words, one weight where they meet (mod/view.tsx#ink)
│   │     its dot a picture of its own, saying what its node is (mod/view.tsx#dotSvg)
│   ├── Steps ............ a step's number, a square tinted in its own hue; the dots under it in that hue, the nearest step's (packages/core/src/hues.ts#STEP_HUES), the palette the app's trees share (ADR-152)
│   │     only the dots: the lines stay in the host's ink; a hue never the marker's of the same number
│   ├── Options .......... an option's letter, A. to H., a square tinted in the letter's own hue, its dots too, as a step's (mod/view.tsx#badgeSvg)
│   ├── Fold ............. every line open at first; a node's number or letter badge folds it, or the dot of one with neither
│   ├── Highlight ........ a click on a row, beside its words, highlights it, in Claude's clay (mod/view.tsx#SEL); again, to clear it
│   │     its words lie over that press, so they can be selected, to copy or to quote to Claude (ADR-147)
│   │     a row tints under the pointer; one row a tree, its notes with it, for the session (mod/state.d.ts)
│   │     its step's or option's badge solid in its hue (mod/view.tsx#badgeSvg)
│   ├── Markers .......... a pill ringed in the marker's hue, its number in the host's ink; in a row, its legend name a tooltip (mod/view.tsx#pillSvg)
│   │     a Legend line's markers are its filters, by name, All first; the picked one again, back to All (mod/view.tsx#view)
│   │     a marker no line uses has no filter (mod/view.tsx#model)
│   ├── Code ............. a file and its symbol or line as a chip after the words, its folders in its picture's words alone → mod/view.tsx#view
│   ├── References ....... pr#42, branch#wt/upload, repo#owner/name, commit#1a2b3c4: an icon and the name in one blue, no chip (mod/view.tsx#prose)
│   │     a pull request with its source branch, pr#42@wt/upload: its number, then the branch's icon and name
│   │     a row that holds one draws each word as an item, so the words still wrap as words
│   ├── Chips ............ a value in mono, a picture of its kind before it, which says what it is; an HTTP method in a hue of its own, its path beside it; a reference to code one too → mod/view.tsx#chipSvg, mod/view.tsx#pictured, mod/view.tsx#METHOD
│   ├── Changes .......... in a diff tree, rows in the theme's diff colors, a removed line's words struck through
│   └── Room ............. as many rows as the reply's room holds, its trees taking it in order; the rest a press away as text (mod/view.tsx#ROOM)
│         the room is what Claude's apps draw: 20,000 elements and 100,000 characters a drawing, some kept for the rest of the reply
└── 4. A view the engine refuses → the whole reply as plain text (mod/register.tsx#register)
```

Whole files, for a change outside the symbols the nodes name:

- `hooks/hooks.json`

## Desktop and phone

Both draw the view from the hook, with the same elements. A `Client` would keep the desktop's state itself, but the desktop draws a Client's buttons as filled native buttons, leaves out its links and draws its pictures without the host's ink; so there is none. What a reader did, the lines folded, the row highlighted and the filter, lasts for the session, in `$.state`.

## The terminal and the editors

The plugin draws only where Claude's apps show a reply, the desktop and the phone. The phone doesn't ask yet: over Remote Control, Claude's mobile app attaches no drawing surface (checked on 2026-12-01: `$.session.surfaces()` is empty and no render asks), so a reply there reads as its text until the app asks. The terminal and the editors, VS Code among them, keep the reply as Claude writes it: a tree reads there as the text in its fence.

## Header

A tree named on its fence line, ```` ```tree Why uploads retry ````, shows its name as the title of its card, underlined; a diff tree is named after `diff` (```` ```diff review wt/upload ````); with no name, no title. On the desktop **Open in treefy** sits at the header's other end: it hands the tree, its fence and name with it, to `treefy draw`, which shows it on a page of its own in the treefy app, treefy's mark and the tree in full, starting the app when none runs. A tree named by a file's path from the repo's top, as an agent names a tree doc's tree it copies (```` ```tree docs/upload.md ````), opens that file in the app instead, in the session's repo: a tree doc on its page in Docs, any other file in Files. A tree named `review`, or `review` and a branch, a worktree or a commit, as an agent names the tree of a change, opens that change's review: the change `treefy review` reads in the session's folder, else the one the word names. A treefy too old to draw says to update it. A tree with neither has no header.

## A row

A row reads as the app's drawn style reads a line: its step or option as a badge, its markers as pills, its name up to its leader dots or first arrow, what a fold hides, then what the line says, quieter, after a `·`, and last its code as chips. Nothing is cut: the name and what it says are one paragraph that wraps onto the next lines, and the code follows them, or takes the line under them when there's no room, a long path wrapping in its chip. The title wraps too. The dot, the badge and the pills line up with the row's first line. The name is words, not a button, so it keeps its marks' looks on the desktop too. Notes are rows of their own, smaller and quieter, lined up with the name, their markers as pills before their words, and wrap as rows do.

## Rails and dots

A row's first line is 32 pixels tall for a node, 22 for a note, so the rows breathe. Its lines (the lines that pass it, the elbow from its parent's line, the line down to its children) are one picture laid under the row from its top and far taller than any row, cut at the row's foot: however many lines a row's words wrap to, the rails run down beside them and meet the next row's. The ink is one group faded as a whole, so a parent's line keeps one weight all the way down, where a middle branch turns off it too; a branch draws only its turn and its run to the dot, and a change's green or red is on that branch alone, never on its parent's line. The dot is a picture of its own, as tall as the first line, and says what the node is: the root filled, a node a ring, one with its children folded ringed twice, an added one green, a removed one a red ring, a folded one with a change inside amber. A step's badge is a picture of its own beside it, a rounded square. The desktop draws each picture as an image whose `currentColor` is its text color; the phone draws each in a web view, where the picture picks a color by the color scheme.

## Steps

A step's number draws as a rounded square tinted in the step's own hue, the number in it, so a tree told in numbered stages reads as sections. The dots of the lines under a step take its hue too, the nearest step's where steps nest; the lines and the elbows stay in the host's ink, and an added, removed or changed line keeps its diff colour. Eight hues by the number, none of them the diff's green, red or amber nor Claude's clay, and none the hue of the marker with the same number, so step 1 doesn't read as filter ①.

## Options

When a tree lays out choices for a decision, each option's node starts with its letter, `A.` to `H.` (FORMAT.md). The letter draws as a step's number does, a square tinted in its own hue with the letter in it, each letter another hue, its dots in that hue too; so it reads apart from a marker's pill. It folds its node as a step's badge does.

## References

A pull request, a branch, a repo or a commit written by its notation, `pr#42`, `branch#wt/upload`, `repo#owner/name` or `commit#1a2b3c4` (FORMAT.md), draws as the app draws them: its icon and its name, `#42`, `wt/upload`, `owner/name`, both in one blue, with nothing under them, so it reads as a reference without a chip. A pull request written with its source branch, `pr#42@wt/upload`, draws its icon and `#42`, then a branch's icon and `wt/upload`, in the same blue, the branch's name in the row's own weight: the branch can't be looked up as a reply draws, on the phone least of all, so the reply names it. A picture can't sit inside a run of text, so a row or a note that holds one draws each of its words as an item of its own, a space apart, a mark written against a word kept with it: the words still wrap as words. A bare `#42` or a number stays text, and one in backticks stays code.

## Fold

A tree shows every line when it first draws. A picture can't be pressed, so a press sits over the badge, or over the dot, drawn as nothing but the pointer's tint: a button placed over the picture, its label a figure space. A leaf has neither. A closed line shows how many lines it holds, and `±` when something inside changed.

## Highlight

A row tints under the pointer, and a click on it beside its words (its rails, or the room after them to the row's end) highlights it: a clay tint over the row and its notes, a clay bar by its rails, its step's badge or option's letter solid in its hue. One row a tree; a click on another moves it, a click on the highlighted row clears it. The press is a button laid over the row's full width beneath the fold presses and the words: a badge or a dot still folds, and the pointer selects the words, to copy them or quote them to Claude, which a button over them never let it. Nothing is written on it: the desktop draws a Button's label, so the press has none, and its only child is a run of figure spaces, cut at the row's end. The engine has no other way to name a press without drawing the name, so a screen reader finds it unnamed.

## Markers

The markers ① to ⑳ draw as pills: a dot in one of six hues by the marker's number (none of them the diff's green, red or amber), the pill tinted and ringed in that hue, and the number in the host's ink, so it reads clearly in light and dark and apart from a step's or an option's square. Markers anywhere in a line or a note draw before its words, lined up with its first line. With a `Legend:` line, the pointer on a row's pill shows the marker's legend name as a tooltip on the desktop: the desktop draws a picture's title only in a frame of its own (`isInteractive`), so the pills sit above the row's press, and a click on a pill shows its name rather than highlighting the row. The phone has no pointer to hover with.

A tree with a `Legend:` line gets its markers as filters above the rows, each a pill and its legend name, its first letter in upper case (the source stays as written), after **All**, which shows the whole tree and is picked while no marker is. The names are never faded: the picked filter stands apart by its tinted chip and its solid pill, and the others tint under the pointer. A marker picked, by its name or its pill, keeps only its lines and the lines above them, opening those; the picked one again, or All, shows the whole tree. A legend's marker that no line uses gets no filter, as it would leave nothing to show. Without a Legend line, or with none of its markers used, no filters.

## Room

Claude's apps refuse a drawing of more than 20,000 elements and strings, and cut its texts past 100,000 characters: its strings, a button's label, a picture's alt, a code block's source and a box's key all count. A reply's trees share that room, in order, with 1,000 elements and 5,000 characters kept for the rest of the reply. A tree takes its header and filters first, then rows while the room lasts, and says how many lines are left, with Read them as text. Characters run out first: a row's press across its whole width is 160 figure spaces, about three quarters of a plain row's. That comes to about 450 rows of short lines, 340 of a flow's usual ones, 300 of lines full of marks and code. A tree after a long one draws what is left. Folding a node gives its lines' room back.

## A view the engine refuses

A view the engine refuses, such as a control character in a tree, draws the reply as it came, whole: replaying `next` would keep only its last part.
