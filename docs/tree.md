# Reading a tree

```tree
Reading a tree: plain text with box characters becomes nodes with typed marks, every word kept (packages/core/src/index.ts)
├── 1. each line, classified → packages/core/src/parse.ts#lines
│   ├── node ........ `├──` or `└──` after only `│` and spaces
│   ├── note ........ no branch, indented: more of the node above
│   ├── gap ......... blank, or only `│`
│   ├── legend ...... `Legend:` and a marker at the left edge
│   │   └── a marker it names must read → must-read nodes: each it is on, and every node under it → packages/core/src/view.ts#mustRead
│   ├── root ........ any other line at the left edge
│   └── diff mark ... in a diff fence, `+`, `-` or a space before each line
├── 2. the marks on each line → packages/core/src/spans.ts
│   ├── a line reads `[step or option] [label ...] condition → outcome ← cross-link`
│   │     a step `1.`, an option `A.` to `H.`, at the start of a node
│   └── code, code references, asides, quotes, alternatives, markers, refs and wikilinks
├── 3. lines into nodes → packages/core/src/parse.ts#parse
│   ├── a node's parent: the nearest open node whose branch sits further left
│   ├── in a diff tree, each line finds its parent in its own version
│   └── node ids: the root's index, then each child's index → packages/core/src/view.ts#nodes
├── 4. the canonical form → packages/core/src/tidy.ts#tidy
│   └── 4-column rails, notes at the rail plus 5, leader dots lined up
├── 5. two versions as one diff tree → packages/core/src/diff.ts#diff
│   └── lines compared by kind, depth and words; the fewest marked → packages/core/src/diff.ts#merge
└── 6. tree docs → packages/core/src/doc.ts#treeDoc
    ├── a title, the tree, then a section for each node that needs more words
    ├── a section names its node by the node's label → packages/core/src/doc.ts#label
    ├── two versions → the tree diff and each section's change → packages/core/src/doc.ts#docDiff
    └── a node's own links attach other trees, opened in place → packages/core/src/links.ts
          the root is index.md, else docs/index.md (packages/core/src/links.ts#rootDoc); a link after ← attaches nothing
```

Whole files, for a change outside the symbols the nodes name:

- `packages/core/src/diff.ts`
- `packages/core/src/doc.ts`
- `packages/core/src/fences.ts`
- `packages/core/src/parse.ts`
- `packages/core/src/tidy.ts`
- `packages/core/src/view.ts`

FORMAT.md is the spec; every rule there has a test in `packages/core/test/`.

## the canonical form

Parsing a tidied tree gives the same tree back, leader dots aside. Tidy takes plain trees: Diff writes diff trees already in this form.

## tree docs

A section's heading is its node's label: the node's words before its leader dots, an arrow or a cross-link, without its step number, option letter, markers or asides. Words between the tree and the first section belong to the root.
