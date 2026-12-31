# The treefy format

A tree is plain text drawn with box characters. treefy reads its structure from the columns and its meaning from a few inline marks, and never changes a word. This is the spec the core in `packages/core/src/` implements; every rule has a test in `packages/core/test/`.

```tree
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
| `Legend:` at the left edge, then a marker | Names the markers: `Legend: ① shipped · ② in review`. Each marker outside parentheses starts an entry; trailing `·` `;` `,` `\|` are separators; a marker named twice, on one line or on two, keeps both names. `Legend:` followed by anything else is an ordinary root. A marker the legend names `must read` (or `must-read`, any case) marks must-read nodes: each whose line or notes carry it, and every node under them (`mustRead`); a review shows their changes first, and Check all leaves them out (`mustReads`). It goes on the highest node that needs it, never again on a node under that one. |
| Tabs, no-break spaces, fence lines | Tabs read as 4 spaces and no-break spaces as spaces; fence lines are skipped; trailing spaces don't count. |
| `+`, `-` or a space before each line, inside a `diff` fence | An added, removed or unchanged line; the rest parses as usual, within its own version (see Diff trees). |

Fences are read as CommonMark reads them (`blocks`): a fence opens on 3 or more backticks or tildes after at most 3 spaces (after backticks, the rest of the line holds none), closes on the same character at least as many times after at most 3 spaces, and its lines lose the fence's indent; CRLF reads as LF. A fenced block holds a tree when one of its lines has a branch after only `│` and spaces, past any diff mark (`isTree`), whatever its tag: `text`, `diff` or another. A block with a fence inside it (a Markdown example) is code, and so is a `diff` fence with a line that has no mark (git diff output, with its headers and `@@` lines).

A tree is fenced as `tree`, the language treefy writes and asks agents to write. Its lines decide it, not the language: a `text` fence, as older docs use, or any other holds a tree as well, and a `diff` fence holds a diff tree. The words after `tree` on the fence line name the tree (```` ```tree Why uploads retry ````): a viewer shows them as its title, and they are no part of the tree. A diff tree is named the same way after `diff` (```` ```diff review wt/upload ````), so `diff` stays the language a highlighter reads first.

## Inline marks

Marks change how text looks, never the words. Nothing marks inside code or quotes. A line reads as `[step or option] [label leader] condition (→ outcome)* [← cross-link]`.

| Mark | Written as | Span |
| --- | --- | --- |
| Code | a word in backticks | `code`, its text without the backticks |
| Code reference | `src/job.ts:120`, `job.ts#retry`, or a whole file, `src/job.ts`; bare or in backticks | `coderef` when bare, `code` in backticks; both carry `path`, and `line` or `symbol` when given. The path ends in an extension that starts with a letter; a whole file's path also holds a `/` (`./package.json`). `:120-130` keeps line 120. A bare path that holds `(`, `)`, `[`, `]`, `@` or `+` stays text, so a link never points at part of a path; in backticks any path links. |
| Part | ``#`if (!batch.length)` ``: `#` and the first words of a statement or a block, in backticks | `part`, carrying the `words`: a case's own lines in the code its node, or the nearest one above it that names any, names (see Parts). Not after a letter, a digit or a backtick: ``C#`x` `` is text and code |
| Wikilink | `[[docs/retry]]`, `[[docs/backup#send it\|sending]]` | `wikilink`, carrying `doc`, after a `#` the `node`, and after a `\|` the `display` words: another tree doc, or a node in it by its label (see Tree docs) |
| Outcome | `condition → outcome → next` | an `arrow`, then an `outcome` group per part; the condition stays plain |
| Cross-link | `text ← see the retry branch` | an `xref` group from the first `←` to the end |
| Leader | `fast_path ...... real copy` | a `label` group, then the `leader` dots. Node lines only: the first 3+ dots with spaces around them and text before them |
| Step | `1.` at the start of a node, then a space | `step` |
| Option | `A.` at the start of a node, then a space: one capital A to H, as a choice laid out for a decision (`A. Keep 3 quick tries → …`, `B. Back off`) | `option`. `A retry`, `I. M. Pei` and `AB.` stay text |
| Aside | `(in its window)` not attached to a word | an `aside` group, parentheses included. `confirm(input)` and `[x](y)` keep their parens as text; arrows inside an aside don't split the line |
| Quote | `"nothing sent"` | `quote`, quotes included |
| Alternatives | `landed: read it │ not landed: send it` | `alt`, the bar with a space each side |
| Marker | ① to ⑳ | `marker`, named by the legend |
| Chip | `state#ON_DELIVERY`, `http#"PATCH /orders/{id}"`, `http#404`, `event#order.shipped`, `table#orders.status`, `role#ORDERS_MANAGE`, `env#DATABASE_URL`, `job#nightly-cleanup`, `tag#"two words"` | `chip`: a word its writer says the kind of, one of those eight, never guessed; any other word before a `#` stays text, as a route or a state in plain words does. The value goes up to the next space, double quote or parenthesis, without the signs that end a sentence; in double quotes it is taken as written. Not after a letter, a digit, `_`, `.`, `/`, `-` or `#`. A viewer shows the value, with a sign and a tooltip for the kind (`chipOf`), and an `http` one's methods (`GET\|POST /sent` has two), its path and the path's parameters (`{id}`, `:id`, `[id]`, `<id>`, `*`) each for what it is, whole where it is neither; the text, a copy and a node's label keep it as written |
| Reference | `#42`, `90210`; a pull request, branch or repo as `pr#42`, `branch#wt/upload`, `repo#owner/name`; a pull request with its source branch as `pr#42@wt/upload`; a commit as `commit#1a2b3c4` | `ref`: `#` and digits, or a number of 4 or more digits; or `pr#` and digits, `branch#` or `repo#` and a name of letters, digits, `_`, `.`, `/` and `-` that ends in a letter, digit or `_`; after `pr#` and digits, `@` and such a name that starts with a letter, digit or `_`; or `commit#` and 7 to 40 of the digits and the letters `a` to `f` |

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
- The fewest marked lines (a longest common subsequence), or close to the fewest between two trees of thousands of lines that differ by more than a thousand; in each run of changes, removed lines come first.
- Each line is drawn as it reads in its own version, so the unmarked and `+` lines are exactly the tidied tree after.
- A line that keeps its words and depth but sits under a new parent reads as unchanged, as in a line diff.

Reading a diff tree, an unchanged or added line finds its parent among the lines that are not removed, and a removed line among the lines that are not added; a gap goes with the next node of its own version. So dropping the removed lines leaves exactly the tree after the change.

## Tree docs

A tree doc is a Markdown file whose first block after its title is a tree (`treeDoc`): it holds a flow, and the words each node needs.

````markdown
# Uploads

```tree
Upload job: send each batch before its window closes
├── 1. Pick the batch ... the oldest first
└── 2. Send it ... up to five at once
    └── Failed → [[docs/retry]]
```

## Pick the batch

From the fast pool, else the slow one: `src/upload.ts#nextBatch`.

## Send it

`src/upload.ts#send` returns before the upload when the batch is empty.
````

A tree is what a person reads first, so its lines hold words alone: a title short and plain, what the node does in one short sentence after it. The code and the docs a node points at go in its section, where the review finds them as it does on a line; a doc written before this rule reads as it did. One link stays on the line or its notes: the `[[doc]]` that attaches a tree under the node (Attaching, below), as `[[docs/retry]]` here. A section says what the title doesn't, never the title again.

| Part | Rule |
| --- | --- |
| Title | The first line that isn't blank: `# ` and the title. Anything else before the tree, and it is not a tree doc. |
| Tree | The fenced block right after the title, holding a tree. It still reads as one on GitHub. |
| Section | Each `## ` heading after the tree opens a section, up to the next one; deeper headings and fenced blocks stay in it. Its heading names a node by the node's label. |
| Root's words | Words between the tree and the first section belong to the root: a section with the heading `''`. |
| Label | A node's words before its leader dots, an arrow or a cross-link, without its step number, option letter, markers, asides or its part, spaces collapsed (`label`): `1. send it ... up to 5 → done` is `send it`. A heading names the first node, top to bottom, with its label. |
| Node id | The root's index, then each child's index, joined by dots: `0.1.2` (`nodes`). It is the node's place, so it moves as others do. |
| Node name | `<doc>#<label>`, how a node is named from outside its doc, by a command, a tour or a link; `<doc> › <label>`, as treefy prints it, reads the same. Where two nodes have a label, the ones above tell them apart, `docs/upload.md#Retry › Send it`, and `:1`, `:2` in the tree's order where nothing does (`namesOf`, `idNamed`). A link, a heading and a tour's or a note's place name the first node with the label. |
| Wikilink | `[[path]]` names a tree doc by its path from the repo or workspace root, `.md` left out, as Obsidian writes it; else the one doc whose path ends with it (`resolveLink`). `[[path#label]]` names a node in it; `\|` gives the words to show (`\\|` in a Markdown table). |
| Another repo | A link that names no doc here, whose first folder is the name of a repo linked to the project (`treefy link`), names a doc in that repo: the rest of its path, read the same way from that repo's top (`repoOf`). `[[billing/docs/pay]]` is `docs/pay.md` in the repo linked as `billing`. Such a link attaches nothing: a viewer opens that repo's doc instead. In a branch's review, or a worktree's on a branch, that repo is read in its worktree with the branch checked out, when it has one, else in its linked folder. A link whose first folder is a name the repo itself goes by (its top folder's, or the project's) is a doc here, that folder dropped: `[[shop/docs/pay]]` in shop is `docs/pay.md` (`resolveLink`); it attaches as any link here does, never goes to a repo linked by that name, and never asks to link it. The links are kept per project, out of its repo, and given to the review as data. |
| Attaching | A node whose own text, its line or its notes, holds a wikilink attaches that tree, or the one node after `#`: viewers open it in place under the node (`attached`). A link in a cross-link, after `←`, stays a plain link and attaches nothing. A tree already open higher up the same path shows as a plain link, so loops end. |
| Root | The top the whole app is navigated from, by convention: `index.md`, else `docs/index.md` (`rootDoc`). It reaches every doc its nodes attach, at any depth (`reach`); a review flags the tree docs it can't reach, and without a root doc nothing checks reach. Where there is none, a view shows first the top of the biggest attach tree (`rootOf`): a doc no other doc attaches, an attaching link back from a doc it reaches not counting. A doc that changed lights up every doc whose nodes lead to it, across links (`leads`), as `changed` does inside one tree. |

`docDiff(before, after)` compares two versions of a tree doc (either can be missing: a doc added or deleted). Its `tree` is the diff tree `diff` writes, a line kept under another node marked as well; its `pairs` say which removed nodes are added ones too, by their ids in it, and its `moved` which of those aren't where they were (below); its `sections` pair by heading, as the fewest marked (a longest common subsequence), one whose node got another name going on under that, and one that another node has now, as the first of its name, removed from the one and added to the other, each with its lines led by ` `, `+` or `-`, a `change` (`+` added, `-` removed, `~` changed, none when the same), and the `node` it belongs to in the diff tree: a section of the version after finds it among the lines not removed, a removed section among the lines not added. A section that only stands elsewhere in its doc is no change: it's compared with itself, where it is now, unless two of its version share its heading.

A node renamed, reworded or moved is one node, and still two lines of the diff tree. `pairs` is the one place that says which (`pairsOf`), surest first:

| Paired | When |
| --- | --- |
| By its name | The same, or the same but for its chips, backticks and capitals (`state#PAID` and `PAID`): under one node, whose own name may have changed, in their order; else the only two left of it in the doc. A doc's root is its root, whatever it says. |
| By what else it says | Only among those left under one node, and only by what no other node there says. The same section, notes and words after its name: half of their runs of three words, ten or more. The same children: half of them, two or more. The same code: half of it, where the name kept half its words, or only got some or lost some. |
| By its changed name alone | Its words only added to or only taken from, two or more kept and half of the longer name; or seven kept that are two thirds of it. Never where both name code, or both say more, and none of it is the same. |
| Not at all | Two whose names have chips that share no word: another state is another case. Two that a third would fit as well. |

A name said to be the same would hide what moved with it, so nothing moves unsaid (`movesOf`). A line written as it was, a node's or a note's, stays unmarked only where the node it's under is the one it was under, or where that one went and a new one took its place; else it is removed there and added here, a node's two lines in `pairs`. `moved` lists, by its id now, each pair whose node is under another node, went past one beside it, or has a section that wasn't its. One written as it was says so by itself, and those it went past aren't listed for it.

## Review

`review(io, root, target, linked?)` reads a change beside the tree docs that explain it, `linked` the repos linked to the project, each one's folder by its name (see Another repo); `treefy review` prints it, and `--json` prints it as JSON with the `catalog`. `io` is how it reaches the repo: `git(args)` runs git and resolves what it prints when git exits 0 or 1 (its "no"), and rejects otherwise, or when it can't give all of it (a runner that cuts long output); `read(path)` gives a regular file's text, and `size(path)`, which it may leave out, its size in bytes, so an untracked file too big to show is never read. The CLI and the app's server each pass theirs; the tests pass the CLI's, on fixture repos.

| Target | Compares |
| --- | --- |
| `{ kind: 'branch', name, bases? }` | The branch's head against its base: the newest commit it shares with origin's default branch or its local copy (`main` or `master` when origin names none, or one that is gone). In the repo and every initialized submodule with a branch by that name, as one review; a submodule's paths start with its path. The tree docs it leaves alone are read as the integration branch's tip holds them, when that moved past the base, as a merge would leave them. `bases` names, by repo (`''` for the top, else the submodule's path as the review names it), the branch its PR merges into: that repo's base is then the newest commit it shares with origin's copy of that branch, else the local one, else as without, and its tip is the one the docs are read from. |
| `{ kind: 'worktree', path }` | The worktree's files against its `HEAD`: its uncommitted changes, untracked files included. Read without writing its index, where an agent may be committing. An untracked file over 1 MB, and each past the first 300, is listed with no lines read, its `unread` saying why. |
| `{ kind: 'commit', rev, from? }` | The commit against its first parent; a first commit against nothing. With `from`, the commits after it up to `rev`, as one change: from where the two meet, their merge base, else from `from`. |

`targetOf(io, root, word)` reads a word as `branch:`, `worktree:` (any folder in it) or `commit:` and a name; else as a branch here or in a submodule, a worktree by its folder or the end of it, or a commit. With no word: the current branch when it has commits of its own, else the uncommitted changes here.

```tree
Review ... target, repos, docs, files, links, flags
├── Repo ......... path ('' for the repo reviewed), base, head ('' for the working tree)
├── DocChange .... path, from?, status, title, tree, sections, attach: a tree doc the change touched, or one that explains a hunk ("unchanged")
│   └── Attach ... node (its id in the tree), doc, at? (the label after #): a node that opens another tree in place, as of its own version
├── FileChange ... path, from?, status, binary?, blob?, size?, hunks, unread?: every other changed file
│                    (blob: the new blob id of a file shown with no lines, a binary, one too big or an untracked link with no file to read;
│                    size: an untracked file's past the first 300; unread: why an untracked file's lines weren't read)
│   └── Hunk ... old, oldLines, new, newLines, context, lines (each led by ` `, `+`, `-`, or `\` for no newline at the end)
├── Part ......... doc, node, ref, file, side, first, last, changed: a case's own lines (Parts); left out when there are none
├── Link ......... file, hunk (-1 for a file with no hunks), doc, node (its id in the doc's tree), ref, by ("symbol" or "path"), lines?
│                    (by symbol: the symbol's first and last line, in the file after the change, side "+", or before it, "-")
└── Flag ......... kind, text (the flag in a line), and what it is about

Catalog ... root?, variants, flows
├── Variant ... id, target, label, repos, docs: a branch with changes (across the repo and its submodules), or a worktree with uncommitted changes
└── Flow ...... path, title, tree, attach, named?, variants (ids): every tree doc in the working trees, and the ones only a variant has
                 (named: the code its sections name, by the paths as written, each time one does; left out when none does)
```

The docs' own state, whatever changed, is `standing(io, root, linked?)`, what the working trees' docs hold and name, and every reference and section of theirs that names nothing, and `factsOf(catalog)`, the ones a root can't reach and the ones changed in more than one place; `treefy health` prints both.

`docsNaming(io, root, paths)` lists the tree docs the working trees hold, across the repo and its submodules, and given files (paths from the top) only the docs whose nodes name one, with those nodes and references, read as the review reads them; `treefy docs` prints it.

`status` is `added`, `deleted`, `modified` or `renamed` (`from` holds the old path), and for a doc also `unchanged`. A renamed doc is read at its new path alone, and its references before the change from its old folder. `patch` reads `git diff` output; a hunk's lines are counted from its header, so a line that reads like a header is content.

### Links

A hunk links to the nodes whose code it changes; each node's references are on its line, its notes and its sections, outside their fenced blocks.

| Rule | |
| --- | --- |
| By symbol | A node names `path#symbol`, and the hunk adds a line inside the symbol in the file after the change, or removes one inside it in the file before. Added lines are matched against the nodes after the change, removed lines against the nodes before it. |
| By path | A hunk no symbol claims links to the nodes that name its whole file, or a line in it. |
| A node's changes | A tree's lone root stands for its whole flow: in a review, picking it covers every change its tree explains. Any other node covers its own line's changes, none of the nodes under it (ADR-059). |
| A reference's file | Its path from the repo's top, else from the doc's folder, else the one file whose path ends with it. |
| A symbol's lines | `symbolLines`, a heuristic across languages: the outermost line that defines it (at one indent, a signature with no body, a TypeScript overload or a C prototype, gives way to a later one with a body), on a keyword (`function`, `def`, `fn`, `fun`, `func`, `class`, `const`, ...), else after its type (`public int send(`, `<T> T first(`, `char *name(`; not after `return` or `await`), else with its name at the start of a line, else a heading; its block runs while the lines below are indented deeper, closers and a lone `{` at its own indent included, and C's preprocessor lines and a C++ class's labels (`public:`), written at the left of a block, passed over while its braces are open; the comments, decorators and attributes right above it at its indent, no blank line between, are part of it. A call is no definition: on one line, or over several or handed a callback, its parentheses close with no body (`{`) or type (`:`) after them; nor is a call after Go's `go` or `defer`. `Job.run` finds `run` inside `Job`. |

### Parts

A node often stands for a function, and the nodes under it for its cases. A case names its part of the code by the code's own words, never a line number, as lines move: ``Nothing to send → done #`if (!batch.length)` ``. It explains no hunk by itself, the function's node does; it says where to look.

| Rule | |
| --- | --- |
| Where it's looked for | In the function or the file its own node names, on its line, its notes or its section; else, as where that is code beside its function, in what the nodes above it name, to the nearest that names any on its line or in a note. |
| What it finds | The one line that starts with the words, after what closes the statement before it (`} else if (x)` starts with `else if (x)`); with none, the one line of code that holds them, never a comment. Spaces and line breaks don't count, and a word is never found inside a longer one (`partLines`). |
| Its lines | The statement or the block that starts there, closers included, to where its next branch begins: an `if`'s are not its `else`'s. |
| Its version | The file after the change; a removed node's, before it. `changed` says whether the change adds or removes a line there. |
| No place, or two | A `stale` flag, never a guess. |

### Flags

| Kind | Flagged when | About |
| --- | --- | --- |
| `unexplained` | A hunk of a code file links to no node. Tests (a `test`, `tests`, `__tests__`, `__snapshots__` or `spec` folder, `App.Tests/` too; a name with `test` or `spec` before its extension after a `.`, `_` or `-`, as `job.test.ts`, `job_test.go` or `job-spec.js`; or a name that starts with `test_`, as `test_job.py`; in any case), Markdown, `.gitmodules` and a submodule's pointer (a change whose lines are all `Subproject commit`) need none; nor do stylesheets, generated files (a lockfile, or marked `linguist-generated` in `.gitattributes`), a hunk of import lines alone, or a manifest's hunk that only moves versions. Those are listed apart, each file's hunks with why (`needless`: `tests`, `docs`, `submodules`, `styles`, `generated`, `imports`, `versions`). A file with no hunks counts whole. In a file a must-read node names, `must` is set and no answer in a PR body closes the flag. | `file`, `hunks`, `must` |
| `unbacked` | A node added, removed or changed (its line, a note or its section) has no link to it or below it, nor, where nothing below it names code, to the nearest node above that does. Navigation needs none: a node that names no code, nor anything below it, and attaches other trees. Nor does a node that still says the same in its place, on its line, in its notes and its section: what its links name got another name, or a word became a chip or code, or stopped being one, while its markers, its links and each chip's kind are the same. A node in `moved` isn't in its place. A node renamed, reworded or moved (`pairs`) is one change, said on its new words; but where its line says another thing under another node, each of its two lines needs its own code. Below a flagged node, nothing more is. | `doc`, `node` |
| `stale` | A reference after the change names a file, symbol, line, tree doc or node that isn't there, or the words of a part that start no one place in its code; in a doc the change touched, or, in one it left alone, naming a file or tree doc it touched, where it held before the change. A link into a linked repo is checked in that repo's working tree; a repo not linked, or a folder that is gone, holds no doc. | `doc`, `node`, `ref` |
| `orphan` | A section after the change names no node. | `doc`, `heading` |
| `unreachable` | The root doc (`index.md`, else `docs/index.md`) can't reach a tree doc after the change: one the change touched, or one the root reached before it. The workspace is the repos reviewed, as they are after the change, and the other initialized repos as their working trees hold them. Without a root doc, none. | `doc` |
| `overlap` | Another worktree changes a node or a section this change changes, in another way: on its branch since its base, or not committed yet; the flag names each. Changes of one doc that make one by themselves are none, nor is a branch whose last commit is a week older than the change's, but for what lies uncommitted there. A worktree whose head holds the change's own head (its branch, or one stacked on it) is not another, nor one git can't read. | `doc`, `worktree`, `branch` |

Each flag has an id (`flagIds`), a short hash of its kind and what it is about, so it stays while a count or a reason changes, and is the same from a workspace's top and in the flag's own repo. An answer an agent keeps to one (`treefy flag set`) is found by that id in the same piece of work, and holds while the flag's words do (`keptAnswers`).

What there is to check in a change is each run of changed lines and each node whose words changed, its line, its notes or its section, whatever code of it changed too, each by a mark that follows what it says (`checksOf`, `wordMarks`). A node in `pairs` has a mark for its line before and one for its line after, both named as it is now, and is must-read where either is (`mustRead`). The nodes whose chips alone changed (`onlyChips`), which still say the same in their place, are none of these but one check together, by one mark (`chipsIn`), which names no path: a workspace has the same one as the repo in it that holds them all.

## Model

```tree
Tree ... legend (marker → name), roots
└── Node ... spans, notes, children, gap?, diff?
    ├── Note ... spans, diff?
    └── Gap .... diff?

Line ... kind, diff?, rails, spans: one source line, for text views

TreeDoc ... title, tree, sections
└── Section ... heading, body
DocDiff ... tree (a diff fence), sections
└── SectionChange ... heading, node?, change?, lines
```

`diff` is `+` or `-` on a line of a diff tree, and absent on an unchanged line or a plain tree.

Every viewer computes the same things the same way, from `packages/core/src/view.ts`: `count` (how many lines a closed line holds), `markers` (on a line and its notes), `matches` (search: a line and its notes, code without backticks, any case) and `changed` (a line inside a node was added or removed).
