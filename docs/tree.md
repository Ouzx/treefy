# Reading a tree

```tree
Reading a tree: plain text with box characters becomes nodes with typed marks, every word kept (packages/core/src/index.ts)
├── 1. Each line, classified → packages/core/src/parse.ts#lines
│   ├── Node ........ `├──` or `└──` after only `│` and spaces
│   ├── Note ........ no branch, indented: more of the node above
│   ├── Gap ......... blank, or only `│`
│   ├── Legend ...... `Legend:` and a marker at the left edge
│   │   └── A marker it names must read → must-read nodes: each it is on, and every node under it → packages/core/src/view.ts#mustRead
│   ├── Root ........ any other line at the left edge
│   └── Diff mark ... in a diff fence, `+`, `-` or a space before each line
├── 2. The marks on each line → packages/core/src/spans.ts
│   ├── A line reads `[step or option] [label ...] condition → outcome ← cross-link`
│   │     a step `1.`, an option `A.` to `H.`, at the start of a node
│   ├── Code, code references, a case's part of the code, asides, quotes, alternatives, markers, refs and wikilinks
│   └── Chips ... a word its writer says the kind of, `state#ON_DELIVERY`, `http#"GET /orders"`; nothing is found by itself → packages/core/src/spans.ts#chipOf
├── 3. Lines into nodes → packages/core/src/parse.ts#parse
│   ├── A node's parent: the nearest open node whose branch sits further left
│   ├── In a diff tree, each line finds its parent in its own version
│   └── Node ids: the root's index, then each child's index → packages/core/src/view.ts#nodes
├── 4. The canonical form → packages/core/src/tidy.ts#tidy
│   └── 4-column rails, notes at the rail plus 5, leader dots lined up
├── 5. Two versions as one diff tree → packages/core/src/diff.ts#diff
│   └── Lines compared by kind, depth and words; the fewest marked → packages/core/src/diff.ts#merge
│         two lists of thousands compared by the changes between them, not each line with every other (packages/core/src/diff.ts#search)
└── 6. Tree docs → packages/core/src/doc.ts#treeDoc
    ├── A title, the tree, then a section for each node that needs more words
    ├── A section names its node by the node's label → packages/core/src/doc.ts#label
    ├── Two versions → the tree diff and each section's change → packages/core/src/doc.ts#docDiff
    │     a line kept as it was under another node is a removed one there and an added one here, so no move goes unsaid (packages/core/src/pairs.ts#movesOf)
    │     a section goes on under its node's new name, its lines compared; another node's now, it went from the one and came to the other
    │     a new title and other names for the markers go before the root's words, so they're shown and checked with it: must-read taken away never passes unseen (packages/core/src/doc.ts#docDiff, packages/core/src/doc.ts#wordsIn)
    │     a section that only stands elsewhere in its doc is no change; of two under one heading none is told from the other, and they stay a change (packages/core/src/doc.ts#docDiff)
    ├── One node under another name ... a removed line and an added one, paired, the surest first; in doubt they stay two
    ├── A node's own links attach other trees, opened in place → packages/core/src/links.ts
    │     the root is index.md, else docs/index.md (packages/core/src/links.ts#rootDoc); a link after ← attaches nothing
    ├── A node's name, from outside its doc
    └── Changed in one place, the rest byte for byte
```

Whole files, for a change outside the symbols the nodes name:

- `packages/core/src/diff.ts`
- `packages/core/src/doc.ts`
- `packages/core/src/fences.ts`
- `packages/core/src/pairs.ts`
- `packages/core/src/parse.ts`
- `packages/core/src/same.ts`
- `packages/core/src/tidy.ts`
- `packages/core/src/view.ts`

FORMAT.md is the spec; every rule there has a test in `packages/core/test/`.

## The canonical form

Parsing a tidied tree gives the same tree back, leader dots aside. Tidy takes plain trees: Diff writes diff trees already in this form.

## Tree docs

A section's heading is its node's label: the node's words before its leader dots, an arrow or a cross-link, without its step number, option letter, markers or asides. Words between the tree and the first section belong to the root.

## One node under another name

A node's name is its words, so one that got another name is a removed line and an added one, and nothing in them says they're one node. `packages/core/src/pairs.ts#pairsOf` does, once, as the two versions are read (`packages/core/src/doc.ts#docDiff`): sections, Review, the Wizard, the checks, must-read and the flags all go by it, and the diff tree still has both lines.

1. **The same name**, its chips, backticks and capitals aside (`state#PAID` and `PAID`): under one node, whose own name may have changed, else the only two left of it in the doc.
2. **A name that changed in its words**, only among those left under one node, by what no other node there says (`packages/core/src/pairs.ts#alike`): the same section or notes, half of them and a sentence or more; the same children, half of them and two or more; or the same code, where the name kept half its words or only got some or lost some. With none of those, by the name alone: words only added or only taken away, half of it at least, or most of a long one, and nothing else of the two that says otherwise.

Two whose chips are other states, tables or routes are two cases, whatever else is alike. Where two would fit, neither does.

Where each stands is read from both trees (`packages/core/src/pairs.ts#movesOf`), as a name said to be the same would hide what moved with it. A line kept as it was, a node's or a note's, but under another node than before, is a removed line there and an added one here; only where the node it was under went, and the one it's under is new, does it stay, as both are read whole. A pair has moved, `moved`, where it's under another node, went past one beside it, or has a section that wasn't its.

What a node says before the change and after it, in its place, is read by its words alone (`packages/core/src/same.ts#saidIn`), so one whose chips alone changed is known (`packages/core/src/same.ts#onlyChips`): it's no change of words. It has the same markers, links and kinds of chips too, and never moved.

## A node's name, from outside its doc

`<doc>#<label>`, with the labels above it where two share one, and a number where nothing tells them apart (packages/core/src/nodes.ts#namesOf, packages/core/src/nodes.ts#idNamed). A node's id is its place, which every node added before it moves; its name lasts, so commands, links and tours go by it.

## Changed in one place, the rest byte for byte

The tree, the title, the legend, a section or a link (packages/core/src/edit.ts); one node, with its section (packages/core/src/nodes.ts); and what others link to, the links after it (packages/core/src/follow.ts).

A section is read by its heading, the first node's with that label, so a change that would hand one to another node is refused, and two sections under one label are read, written and taken away as one.
