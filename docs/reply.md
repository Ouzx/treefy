# A tree in a reply

```tree
A tree in a reply: each tree block Claude writes draws as a view to fold, search and copy, drawn as the app draws trees, in Claude's desktop and phone apps (mod/register.tsx)
├── 1. find the trees → mod/register.tsx#parts
│   ├── cut the reply as CommonMark cuts it → packages/core/src/fences.ts#blocks
│   ├── a closed fence that holds a tree → a part of its own → packages/core/src/parse.ts#isTree
│   └── no tree → the engine draws the reply as it came
├── 2. draw each tree → mod/register.tsx#register
│   ├── desktop and phone → the hook draws the view, its state in `$.state`, one per block (mod/state.d.ts)
│   │     its Copy goes to the clipboard of the surface it was pressed on (mod/register.tsx#copy)
│   ├── Review in treefy, on the desktop → the treefy app at the session's change: `treefy app --review`, in the background → mod/register.tsx#reviewIn
│   │     the installed treefy, on the PATH or where its installer puts it; none → how to install it (mod/register.tsx#REVIEW)
│   └── the terminal and the editors → the reply as Claude draws it, its trees plain text
├── 3. the view → mod/view.tsx
│   ├── a row .............. a line each, cut at its end: its rails, its step, its name, what it says, its code (mod/view.tsx#parts)
│   ├── rails and dots ..... a picture per row in the host's ink, each dot saying what its node is (mod/view.tsx#svg)
│   ├── fold ............... click a name; Open to 1 / 2 / 3 / All; a closed line shows how many lines it holds
│   ├── path ............... the lines above the picked one; a picked line too long for its row opens in full under it
│   ├── search ............. matches lit, their rows tinted, their parents opened, the rest faded; Enter for the next
│   ├── marker filter ...... a legend chip keeps only its marker's lines
│   ├── changes ............ in a diff tree, rows in the theme's diff colors, a removed line's words struck through
│   ├── Text, Tidy, Copy ... the source in Claude's own code block, its canonical form, the clipboard
│   └── room ............... at most 64 rows and 1,800 elements; the rest a press away as text
└── 4. a view the engine refuses → the whole reply as plain text (mod/register.tsx#register)
```

## desktop and phone

Both draw the view from the hook, with the same elements. A `Client` would keep the desktop's state itself, but the desktop draws a Client's buttons as filled native buttons, leaves out its links and draws its pictures without the host's ink, and keys reach it only after a click on its bare space; so there is none, and no keys: the search field takes Enter for the next match.

## the terminal and the editors

The plugin draws only where Claude's apps show a reply, the desktop and the phone. The terminal and the editors, VS Code among them, keep the reply as Claude writes it: a tree reads there as the text in its fence.

## a row

One line of text a row, cut at its end, so every row is as tall as its rails and they meet. A row reads as the app's drawn style reads a line: its step as a badge, its markers, its name up to its leader dots or first arrow, what a fold hides, then what the line says, quieter, after a `·`, and last its code as chips, which give way first in a narrow row. The name is the button that folds and picks the line; the desktop draws a button's words plainly, whatever Text they hold, so names show there in the text's own weight. Notes are rows of their own, smaller and quieter, lined up with the name.

## rails and dots

Each row's rails are a picture of a fixed size, 28 pixels tall for a node: the lines that pass it, the elbow from its parent's line, the line down to its children, and its dot. The dot says what the node is: the root filled, a node a ring, one with its children folded ringed twice, an added one green, a removed one a red ring, a folded one with a change inside amber. A step's badge sits beside it, in Claude's clay on the picked line, which also gets a bar at its left. The desktop draws each picture as an image whose `currentColor` is its text color; the phone draws each in a web view, where the picture picks a color by the color scheme.

## a view the engine refuses

A view the engine refuses, such as a control character in a tree, draws the reply as it came, whole: replaying `next` would keep only its last part.
