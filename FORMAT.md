# The treefy format

A tree is plain text drawn with box characters. treefy reads its structure from the columns and its meaning from a few inline marks, and never changes a word. This is the spec the core in `src/` implements; every rule has a test in `test/`.

```text
Legend: ① first fix · ② second fix
Upload job outcome
├── 1. success → mark files copied
│   ├── real copy ....... VERIFIED
│   └── spare / empty ... log line only
└── 2. failed → alert
    └── ② nothing sent → slots handed back ← see the nightly retry
          (spare → placeholder; real → requeued)
```

## Lines

| Line | Meaning |
| --- | --- |
| `├──` or `└──` after only `│` and spaces | A node. Its parent is the nearest open node whose branch sits further left. Its text starts at the first character after the branch and its spaces. |
| No branch, indented | A note: a continuation of the deepest open node whose text starts at or left of the note's first character. A note left of every node's text belongs to the root. |
| Blank, or only `│` | A gap before the next node. A gap followed by a note, a new tree or the end is dropped. |
| Starts at the left edge | A new tree; the line is its root. Branches before any root line hang on a bare root with no text. |
| `Legend:` at the left edge, then a marker | Names the markers: `Legend: ① shipped · ② in review`. Each marker outside parentheses starts an entry; trailing `·` `;` `,` `\|` are separators; a marker named twice keeps both names. `Legend:` followed by anything else is an ordinary root. |
| Tabs, no-break spaces, fence lines | Tabs read as 4 spaces and no-break spaces as spaces; fence lines are skipped; trailing spaces don't count. |
| `+`, `-` or a space before each line, inside a `diff` fence | An added, removed or unchanged line; the rest parses as usual, within its own version (see Diff trees). |

Fences are read as CommonMark reads them (`blocks`): a fence opens on 3 or more backticks or tildes after at most 3 spaces (after backticks, the rest of the line holds none), closes on the same character at least as many times after at most 3 spaces, and its lines lose the fence's indent; CRLF reads as LF. A fenced block holds a tree when one of its lines has a branch after only `│` and spaces, past any diff mark (`isTree`), whatever its tag: `text`, `diff` or another. A block with a fence inside it (a Markdown example) is code, and so is a `diff` fence with a line that has no mark (git diff output, with its headers and `@@` lines).

## Inline marks

Marks change how text looks, never the words. Nothing marks inside code or quotes. A line reads as `[step] [label leader] condition (→ outcome)* [← cross-link]`.

| Mark | Written as | Span |
| --- | --- | --- |
| Code | a word in backticks | `code`, its text without the backticks |
| Code reference | `src/job.ts:120`, `job.ts#retry`, or a whole file, `src/job.ts`; bare or in backticks | `coderef` when bare, `code` in backticks; both carry `path`, and `line` or `symbol` when given. The path ends in an extension that starts with a letter; a whole file's path also holds a `/` (`./package.json`). `:120-130` keeps line 120. A bare path that holds `(`, `)`, `[`, `]`, `@` or `+` stays text, so a link never points at part of a path; in backticks any path links. |
| Wikilink | `[[retry rules]]`, `[[backup#send it]]` | `wikilink`, carrying `doc` and, after a `#`, `node`: another tree doc by its file name, or a node in it by its label (see Tree docs) |
| Outcome | `condition → outcome → next` | an `arrow`, then an `outcome` group per part; the condition stays plain |
| Cross-link | `text ← see the retry branch` | an `xref` group from the first `←` to the end |
| Leader | `fast_path ...... real copy` | a `label` group, then the `leader` dots. Node lines only: the first 3+ dots with spaces around them and text before them |
| Step | `1.` at the start of a node, then a space | `step` |
| Aside | `(in its window)` not attached to a word | an `aside` group, parentheses included. `confirm(input)` and `[x](y)` keep their parens as text; arrows inside an aside don't split the line |
| Quote | `"nothing sent"` | `quote`, quotes included |
| Alternatives | `landed: read it │ not landed: send it` | `alt`, the bar with a space each side |
| Marker | ① to ⑳ | `marker`, named by the legend |
| Reference | `#42`, `90210` | `ref`: `#` and digits, or a number of 4 or more digits |

Every other character is a `text` span. Spans keep every character: `textOf(spans)` gives the line back.

## Canonical form (Tidy)

- The legend first, as `Legend: ① name · ② name`, then each tree, with one blank line between trees.
- 4-column indents: `│` plus 3 spaces under a node with siblings below it, else 4 spaces; branches `├── ` and `└── `.
- Note lines at the node's rail plus 5 spaces; a root's rail is column 0.
- A gap as a lone `│` at the node's rail.
- Leader dots padded so the descriptions of siblings line up; the longest label gets 3 dots.
- No trailing spaces. Every word stays as written.

Parsing a tidied tree gives the same tree back, leader dots aside. Tidy takes plain trees; Diff writes diff trees already in this form.

## Diff trees

`diff(before, after)` writes a `diff` fence: the tidied tree after the change, with each removed line where it was.

```diff
 Upload job outcome
 ├── 1. success → mark files copied
 │   ├── real copy ....... VERIFIED
-│   └── spare / empty ... no action
+│   └── spare / empty ... log line only
 └── 2. failed → alert
+    └── nothing sent → slots handed back
```

- Lines compare by kind, depth and words, not by rails, branch shape or leader dots: a sibling added below a line doesn't mark it, and re-padded dots are not changes.
- The fewest marked lines (a longest common subsequence); in each run of changes, removed lines come first.
- Each line is drawn as it reads in its own version, so the unmarked and `+` lines are exactly the tidied tree after.
- A line that keeps its words and depth but sits under a new parent reads as unchanged, as in a line diff.

Reading a diff tree, an unchanged or added line finds its parent among the lines that are not removed, and a removed line among the lines that are not added; a gap goes with the next node of its own version. So dropping the removed lines leaves exactly the tree after the change.

## Model

```text
Tree ... legend (marker → name), roots
└── Node ... spans, notes, children, gap?, diff?
    ├── Note ... spans, diff?
    └── Gap .... diff?

Line ... kind, diff?, rails, spans: one source line, for text views
```

`diff` is `+` or `-` on a line of a diff tree, and absent on an unchanged line or a plain tree.

Every viewer computes the same things the same way, from `src/view.ts`: `count` (how many lines a closed line holds), `markers` (on a line and its notes), `matches` (search: a line and its notes, code without backticks, any case) and `changed` (a line inside a node was added or removed).
