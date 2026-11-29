# A tree in a reply

```tree
A tree in a reply: each tree block Claude writes draws as a view to read and fold, drawn as the app draws trees, in Claude's desktop and phone apps (mod/register.tsx)
├── 1. find the trees → mod/register.tsx#parts
│   ├── cut the reply as CommonMark cuts it → packages/core/src/fences.ts#blocks
│   ├── a closed fence that holds a tree → a part of its own → packages/core/src/parse.ts#isTree
│   └── no tree → the engine draws the reply as it came
├── 2. draw each tree → mod/register.tsx#register
│   ├── desktop and phone → the hook draws the view, its state in `$.state` for the session, one per block (mod/state.d.ts)
│   │     the reply's parts one under another, space between them, so trees in a row stand apart
│   ├── Review in treefy, on the desktop → the treefy app at the session's change: `treefy app --review`, in the background → mod/register.tsx#reviewIn
│   │     the installed treefy, on the PATH or where its installer puts it; none → how to install it (mod/register.tsx#REVIEW)
│   └── the terminal and the editors → the reply as Claude draws it, its trees plain text
├── 3. the view → mod/view.tsx
│   ├── header ........... the tree's name, the words after tree on its fence line, as its title, underlined (mod/view.tsx#titleOf, mod/view.tsx#header); Review in treefy beside it
│   ├── a row ............ a line each, cut at its end: its rails, its step or option, its markers, its name, what it says, its code (mod/view.tsx#parts)
│   ├── rails and dots ... a picture per row in the host's ink, each dot saying what its node is (mod/view.tsx#svg)
│   ├── options .......... an option's letter, A. to H., a square tinted in the letter's own hue (mod/view.tsx#optionSvg)
│   ├── fold ............. every line open at first; a node's number or letter badge folds it, or the dot of one with neither
│   ├── reading .......... click anywhere on a row: the one line marked as where you read, in Claude's clay; again to clear it
│   ├── markers .......... a pill in the marker's hue with its number (mod/view.tsx#pillSvg); a Legend line's markers are its filters, by name
│   │     All first; a marker no line uses has no filter (mod/view.tsx#model)
│   ├── code ............. a quiet mono chip per reference: its mark, its folder dim, its file, its line or symbol (mod/view.tsx#REF)
│   ├── changes .......... in a diff tree, rows in the theme's diff colors, a removed line's words struck through
│   └── room ............. at most 64 rows and 1,800 elements; the rest a press away as text
└── 4. a view the engine refuses → the whole reply as plain text (mod/register.tsx#register)
```

## desktop and phone

Both draw the view from the hook, with the same elements. A `Client` would keep the desktop's state itself, but the desktop draws a Client's buttons as filled native buttons, leaves out its links and draws its pictures without the host's ink; so there is none. What a reader did, the lines folded, the line marked and the filter, lasts for the session, in `$.state`.

## the terminal and the editors

The plugin draws only where Claude's apps show a reply, the desktop and the phone. The terminal and the editors, VS Code among them, keep the reply as Claude writes it: a tree reads there as the text in its fence.

## header

A tree named on its fence line, ```` ```tree Why uploads retry ````, shows its name as the title of its card, underlined; with no name, no title. On the desktop **Review in treefy** sits at the header's other end. A tree with neither has no header.

## a row

One line of text a row, cut at its end, so every row is as tall as its rails and they meet. A row reads as the app's drawn style reads a line: its step or option as a badge, its markers as pills, its name up to its leader dots or first arrow, what a fold hides, then what the line says, quieter, after a `·`, and last its code as chips. What the line says and its code take only the room the name leaves, the code giving way first: in a narrow row the name is cut last. The name is words, not a button, so it keeps its marks' looks on the desktop too. Notes are rows of their own, smaller and quieter, lined up with the name, their markers as pills before their words.

## rails and dots

Each row's rails are a picture of a fixed size, 28 pixels tall for a node: the lines that pass it, the elbow from its parent's line, the line down to its children, and its dot. The dot says what the node is: the root filled, a node a ring, one with its children folded ringed twice, an added one green, a removed one a red ring, a folded one with a change inside amber. A step's badge is a picture of its own beside it, a rounded square, in Claude's clay on the marked line. The desktop draws each picture as an image whose `currentColor` is its text color; the phone draws each in a web view, where the picture picks a color by the color scheme.

## options

When a tree lays out choices for a decision, each option's node starts with its letter, `A.` to `H.` (FORMAT.md). The letter draws as a square like a step's badge, but tinted in its own hue with the letter in it, each letter another hue and none of them the diff's green, red or amber, nor Claude's clay; so it reads apart from a step's grey square and from a marker's pill. On the marked line it turns solid. It folds its node as a step's badge does.

## fold

A tree shows every line when it first draws. A picture can't be pressed, so a press sits over the badge, or over the dot, drawn as nothing but the pointer's tint: a button placed over the picture, its label a figure space. A leaf has neither. A closed line shows how many lines it holds, and `±` when something inside changed.

## reading

A press anywhere on a row marks it as where you are reading, or where you left off: its row tinted in Claude's clay with a bar at its left, its badge in clay. The press is a button laid over the row's whole width, drawn as nothing but the pointer's tint, as the fold presses are; it lies beneath them, so a badge or a dot still folds. One line a tree; a press on the marked line clears it.

## markers

The markers ① to ⑳ draw as pills: the marker's number by a dot, in one of six hues by that number (none of them the diff's green, red or amber), so a pill reads apart from a step's grey square. Markers anywhere in a line or a note draw before its words. A tree with a `Legend:` line gets its markers as filters above the rows, each a pill and its legend name, its first letter in upper case (the source stays as written), after **All**, which shows the whole tree and is picked while no marker is. A marker picked keeps only its lines and the lines above them, opening those, and its pill turns solid; again, or All, to show the whole tree. A legend's marker that no line uses gets no filter, as it would leave nothing to show. Without a Legend line, or with none of its markers used, no filters.

## a view the engine refuses

A view the engine refuses, such as a control character in a tree, draws the reply as it came, whole: replaying `next` would keep only its last part.
