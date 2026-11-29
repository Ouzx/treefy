# A tree in a reply

```tree
A tree in a reply: each tree block Claude writes draws as a view to fold, search and copy, in Claude's desktop and phone apps (mod/register.tsx)
├── 1. find the trees → mod/register.tsx#parts
│   ├── cut the reply as CommonMark cuts it → packages/core/src/fences.ts#blocks
│   ├── a closed fence that holds a tree → a part of its own → packages/core/src/parse.ts#isTree
│   └── no tree → the engine draws the reply as it came
├── 2. draw each tree for its surface → mod/register.tsx#register
│   ├── desktop → a Client keeps the view's state and takes keys → mod/client.tsx#Tree
│   │     its Copy a post, put on the clipboard by the hook (mod/register.tsx#register, mod/register.tsx#copy)
│   ├── phone → the view's state in `$.state`, one per block (mod/state.d.ts)
│   └── the terminal and the editors → the reply as Claude draws it, its trees plain text
├── 3. the view → mod/view.tsx#view
│   ├── fold ............... click a line, or press left and right; Open to 1 / 2 / 3 / All
│   ├── search ............. matches highlighted, their parents opened, the rest faded (mod/view.tsx#keys)
│   ├── path ............... the lines above the selected one; click a part to jump there
│   ├── marker filter ...... a legend chip keeps only its marker's lines
│   ├── changes ............ in a diff tree, added lines green, removed lines red and struck through
│   └── Text, Tidy, Copy ... the source as written, its canonical form, the clipboard
└── 4. a view that fails → the whole reply as plain text
```

## the terminal and the editors

The plugin draws only where Claude's apps show a reply, the desktop and the phone. The terminal and the editors, VS Code among them, keep the reply as Claude writes it: a tree reads there as the text in its fence.

## a view that fails

A surface that faults on a view (more than a Client may hold) is remembered by `ui.fault`, and the reply draws as plain text from then on. A view the engine refuses, such as a control character in a tree, draws the reply as it came, whole: replaying `next` would keep only its last part.
