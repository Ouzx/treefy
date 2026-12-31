# Reviewing a change

```tree
Legend: ① must read
① Reviewing a change: the flows it touches beside its code, each hunk tied to the nodes that explain it, and what a machine can flag first (packages/core/src/review.ts, packages/core/src/review/refs.ts, packages/core/src/review/types.ts)
├── 1. What to review → packages/core/src/review/target.ts#targetOf
│   ├── A branch ..... its commits since it left its base, in the repo and each submodule that has it
│   │     one none has here, only origin's copy after a fetch: that copy, read as it is, nothing checked out (ADR-121) (packages/core/src/review/target.ts#parts)
│   │     one here in some repos, with an open PR in another from origin's copy alone: that copy too, as the app asks it (ADR-142)
│   │     its submodules are those .gitmodules names, the index holds and are checked out; one git can't read stops no other (packages/core/src/review/repo.ts#submodules, packages/core/src/review/repo.ts#lookingIn)
│   ├── A worktree ... its uncommitted changes, untracked files included, read without writing its index (packages/core/src/review/repo.ts#statusOf, packages/core/src/review/repo.ts#uncommitted); in a repo with no commit yet, all its files as added
│   │     only one of this repo's or a submodule's, sharing its git folder: another repo's config could run a command
│   │     an untracked file over 1 MB, or past the first 300, is listed with no lines read, and says why (packages/core/src/review/target.ts#untracked)
│   │     or all its branch will be once it's committed, its own commits too, which is where a doubt said there has to stand (packages/core/src/review/target.ts#changeHere, ADR-168)
│   ├── A commit ..... against its parent; the first commit against nothing
│   │     or a range, commit:<from>..<to>: the commits after <from> up to <to>, as one change (packages/core/src/review/target.ts#idOf, packages/core/src/review/target.ts#parts)
│   │     from where <from> and <to> meet, their merge base (else <from>), so a stacked PR reads as its own commits
│   │     one the top repo doesn't have, in the submodule that has it (packages/core/src/review/target.ts#parts)
│   └── No word → the current branch when it has commits of its own, else the uncommitted changes here
├── 2. The base → packages/core/src/review/repo.ts#baseOf
│   ├── The newest commit the branch shares with origin's default branch or its local copy (main or master when origin names none)
│   ├── None → a branch with no history in common is all new, against git's empty tree (packages/core/src/review/repo.ts#emptyTree, packages/core/src/review/repo.ts#isEmpty); a clone that only lacks it, shallow or of one branch, says the command that fetches it → packages/core/src/review/repo.ts#rootless
│   └── Its PR's base, given per repo → the newest commit it shares with origin's copy of that branch, else the local one → packages/core/src/review/target.ts#prBase
│         a base neither has, or none given, reads as without one
├── 3. The changes, file by file → packages/core/src/git.ts
│     a file made executable, or no longer, or new as a program, is one of them, though no line says it, and a check of its own or with its first change, a tree doc too, beside its words (packages/core/src/review/load.ts#load); one git doesn't track yet by its own mode (packages/core/src/git.ts#patch, packages/core/src/review/target.ts#parts, packages/core/src/marks.ts#changeMark)
│     lines that aren't UTF-8 read as signs that stand for any letter, so their file's blob tells one from another, uncommitted too (packages/core/src/git.ts#garbled, packages/core/src/git.ts#patch, packages/core/src/review/target.ts#blobOf, packages/core/src/marks.ts#changeMark)
│     one git calls binary for an attribute alone, which the change itself may have given it, has its lines; one that is by its bytes has none (packages/core/src/review/target.ts#compared)
│     between two commits read the same way for another look, as what an approval may cover (packages/core/src/review/target.ts#between, packages/core/src/review/shown.ts#unshown)
│     a repo inside that no .gitmodules names, tracked or not yet, is its commit alone, as git keeps it, and says that its files are in no review; its check is of that commit (packages/core/src/review/target.ts#lonely, packages/core/src/review/target.ts#repoAt, packages/core/src/review/target.ts#NOWHERE, packages/core/src/review/repo.ts#modulesIn)
├── 4. The tree docs → packages/core/src/review/load.ts#load
│     what it reads from commits asked for together, so one git reads it all (packages/core/src/review/repo.ts#texts, apps/local/shared/io.ts#io), what its parts ask git for alike asked once (packages/core/src/review/repo.ts#once), and its repos and their worktrees read side by side, never more than eight gits at once (packages/core/src/review/repo.ts#atMost); a branch's or worktree's changed docs in the list of changes too (packages/core/src/review/catalog.ts#titles)
│     one changed in no word of a node or a section, as renamed alone or by its fence, is a file to check, with its lines, as nothing else says it changed (packages/core/src/review/load.ts#load)
│   ├── Changed → both versions, their tree and section diffs → packages/core/src/doc.ts#docDiff
│   │     a renamed doc is read at its new path alone, never again at its old one (packages/core/src/review/load.ts#load)
│   │     a node renamed, reworded or moved is one, before and after, for all that reads the review ← see [[docs/tree#One node under another name]]
│   │     one that is a tree doc on one side alone is a plain file on the other: its lines are read as a file's too, as no tree holds what that one says
│   ├── Unchanged → kept when a node explains a hunk
│   │     a branch main moved past reads them as main's tip holds them, as a merge would leave them (packages/core/src/review/target.ts#parts)
│   │     or its PR's base's tip, when it has one
│   └── The workspace before and after → each repo's root, what it reaches and what each node attaches → packages/core/src/review/workspace.ts#shelve
│         the other repos' docs as their working trees hold them, so links across repos resolve (packages/core/src/review/workspace.ts#around, packages/core/src/review/workspace.ts#working)
│         a link whose first folder is a name the repo goes by, its top folder's or its main worktree's, resolves in it, that folder dropped (packages/core/src/review/repo.ts#selfOf, packages/core/src/links.ts#resolveLink)
├── 5. Links: each hunk to the nodes that explain it → packages/core/src/review/links.ts#linksOf
│     each reference found once, before the hunks, by the file it names: a file's hunks walk only the references that name it
│   ├── By symbol ... a hunk inside the symbol a node or its section names → packages/core/src/symbols.ts
│   │     added lines against the nodes after the change, removed lines against the nodes before it
│   │     a renamed doc's references before the change read from its old folder
│   │     a short path looked up among the files of its name alone (packages/core/src/review/paths.ts#resolve)
│   └── By path ..... else the nodes that name its whole file, or a line in it
├── Parts: a case's own lines, in the function it's of → packages/core/src/review/parts.ts#partsOf, packages/core/src/symbols.ts#partLines
│     a case names them by the words its code starts with, in backticks after a `#`, on its line, a note or its section, as a line number moves
│     looked for in the function or the file its own node names, else, as its section may name code beside its function, in what the nodes above it name, to the nearest that names any on its line or in a note, and never past it (packages/core/src/review/parts.ts#placed), the nodes above read as the flags read them (packages/core/src/review/refs.ts#up, packages/core/src/review/flags.ts)
│     the one statement or block that starts so, to where its next branch begins, else the one line of code that holds them, never a comment about it; spaces and line breaks don't count
│     in the file after the change, a removed node's before it, with whether the change touches them (packages/core/src/review/types.ts#Part)
│   ├── Gone, or in two places → no lines, never a guess, and a stale flag with why #`if ("why" in at)`
│   └── None named → listed once a function for its agent, by next and ready, and no flag, as some cases have no one place (packages/core/src/review/parts.ts#unplaced)
├── 6. Flags: what a machine can tell before anyone reads
│   ├── A change no node explains → packages/core/src/review/flags.ts#unexplained
│   │   ├── Needs none, by rule → no flag; listed with why, hunk by hunk (packages/core/src/review/needless.ts#needless)
│   │   │     tests, plain docs, submodule pointers (.gitmodules has to name it: packages/core/src/review/needless.ts#alone), generated files, styles, import lines alone, each ending at its path (packages/core/src/review/needless.ts#importsOnly, packages/core/src/review/needless.ts#GLUE), and a group's own lines in Go, Python and Rust (packages/core/src/review/needless.ts#GROUPS, packages/core/src/review/needless.ts#grouped), version numbers alone (packages/core/src/review/needless.ts#versionsOnly); a line past 2,000 characters is neither (packages/core/src/review/needless.ts#LONG)
│   │   │     generated: a lockfile, or marked so in .gitattributes, both before the change and in it (packages/core/src/review/flags.ts#unexplained), read as git reads it, whatever its pattern (packages/core/src/review/needless.ts#generated, packages/core/src/review/needless.ts#glob)
│   │   ├── Needs none, says its agent → its flag answered in the PR body, the reason shown to the reviewer (packages/core/src/body.ts#excused, apps/local/app/shared/prs.ts#excusedIn)
│   │   ├── In a file a must-read node names → no answer in a PR body closes it: it needs its node (packages/core/src/review/flags.ts#guarded)
│   │   └── Else → missing its node: the agent's to fix
│   ├── A node change with no code behind it → packages/core/src/review/flags.ts#unbacked
│   │     a node renamed, reworded or moved is one flag at most, on its line now; one replaced by another is two (packages/core/src/pairs.ts#pairsOf)
│   │     the only two of a name, under two nodes and saying two things, may be two nodes: a flag for each line with no code behind it
│   │     one that still says the same in its place asks for none: what its links name got another name, or a word of it became a chip or code, or stopped being one, with the same markers, links and kinds of chips; nor does the doc's new title or legend, which are only shown (packages/core/src/same.ts#saidIn)
│   ├── A stale reference → packages/core/src/review/flags.ts#stale
│   │     a link into a repo linked to the project, by its first folder, checked in that repo's working tree (packages/core/src/review/workspace.ts#linkedDocs, packages/core/src/links.ts#repoOf)
│   │     in a branch's review, or a worktree's on a branch, its worktree on that branch when it has one; never a repo linked by a name the repo itself goes by
│   │     a link to a doc the change touched from any repo of the workspace, one the review leaves out too (packages/core/src/review/flags.ts#strays)
│   ├── A section that names no node → packages/core/src/review/flags.ts#orphans
│   ├── A tree doc the root can't reach → its own repo's root, else the nearest one's around it → packages/core/src/review/flags.ts#unreachable
│   │     (each repo's root: packages/core/src/links.ts#rootDoc; the docs the review leaves out: packages/core/src/review/flags.ts#cutOff)
│   └── Two worktrees changing one tree doc → packages/core/src/review/flags.ts#overlaps
│         only a node or a section both change in two ways, each named; what the two make one of by themselves is nothing to say, nor a branch a week behind (ADR-175, packages/core/src/merged.ts#mergeDocs)
│         what can't be told is asked, by name: an order of each side's own, a node moved to two places, steps each numbered their way, two new sections of one name (packages/core/src/merged.ts)
│         a submodule whose git folder is absorbed read as its checkout, on every git (packages/core/src/review/repo.ts#worktrees)
├── 7. What there is to review here → packages/core/src/review/catalog.ts#catalog
│   ├── Each branch with changes, across the repo and its submodules
│   ├── Each worktree with uncommitted changes
│   └── Every flow, with its tree, what it attaches and the variants that change it, loose when its root can't reach it
│         and the tree shown first, and each repo's root
│         and the code its sections name, read again only for a doc whose words changed (packages/core/src/review/refs.ts#namedIn, packages/core/src/review/catalog.ts#said)
├── 8. treefy review prints it → apps/cli/verbs/review.ts
│     `--json` adds the catalog; the CLI passes git and the files on disk (apps/local/shared/io.ts)
└── 9. What the person is pointed at, before they read
    ├── A pre-review's ✗ and ? → a fresh agent's calls on the change's places; its ✓ skimmed, no mark for it in Review → packages/core/src/notes.ts#tourFor ← see [[docs/notes]]
    ├── Doubts → where the agent was unsure, on the hunks that add their lines → packages/core/src/notes.ts#doubtsIn
    └── Must-read changes → each hunk tied to a must-read node, as a doc's legend marks it → packages/core/src/marks.ts#mustReads
          must-read before the change or after it, so a mark that went with a node's name hides nothing (packages/core/src/view.ts#mustRead)
          a sign on the node that sets it, in Review's tree (packages/core/src/view.ts#mustRead)
```

## What to review

A word names the target: `branch:`, `worktree:` or `commit:` and its name; else a branch here or in a submodule, a worktree of either by its folder or the end of it, or a commit, in that order. The CLI reads a worktree named by its path or folder as treefy run in it reads it, its branch once it has commits of its own, so its review, tour and `treefy ready` are the PR's (apps/cli/shared/repo.ts#targetIn); `worktree:<path>` keeps its uncommitted changes. A commit named to them is the one the checkout they run in has, HEAD a worktree's own, kept by its whole hash; a submodule's, which the workspace doesn't have, is refused, as its branch is the change to name (apps/cli/shared/repo.ts#changeAt). A `worktree:` folder must be a worktree of this repo or one of its submodules, one that shares its git folder and keeps its own inside it (`.git/worktrees/<name>`, `.git/modules/<name>`): the review runs git there, and a folder of another repo (one a change commits, or one an agent made) has its own config, whose `core.fsmonitor` would run as git reads its status. A folder can also plant a git folder of its own that names this repo's as the one it shares; once this repo turns on `extensions.worktreeConfig`, git reads that planted folder's `config.worktree`, whose `filter.<name>.clean` would run on its files, so it is refused too.

A worktree's untracked files are measured before they're read (the `Io`'s `size`): one over 1 MB is listed with no lines, as a binary is, and past the first 300 none is read for its lines. Each says why in its `unread` (`over 1 MB`, `past the first 300 untracked files`), so a `node_modules` that `.gitignore` doesn't cover yet costs a listing and an id a file, never its lines. A binary, and a file too big to read, keep their blob id (`git hash-object --no-filters`, which runs no filter), so their mark follows what they hold. One past the first 300 keeps its blob id and its size, many asked for at once (`packages/core/src/review/target.ts#blobsOf`), so a change to it is a new mark. A link is never followed: its one line is where it leads, as git will commit it, past the first 300 too (`packages/core/src/review/target.ts#linkTo`).

A range, `commit:<from>..<to>`, reads from where its ends meet, their merge base, as GitHub reads a PR, and from `<from>` when they share none: the PR stacked on another, `commit:origin/pr1..pr2`, is its own commits, whatever `pr1` got since.

## A branch

A branch name reviews as one group in the repo and every submodule that has a branch by that name, so one task's `wt/<topic>` across repos reads as one change. Paths in a submodule start with the submodule's path.

A branch no repo here has, but origin's copy does after a fetch (`refs/remotes/origin/<name>`), reviews as that copy, in each repo that has it, nothing checked out, so the app reviews a branch someone else pushed as it stands on origin (ADR-121). A branch here of that name, in any repo, comes first: origin's copy is read only when none has it, or in a repo an open PR comes from it in, which the app knows from GitHub, so a change with a PR in two repos and its branch here in one is reviewed whole (ADR-142). Its id stays `branch:<name>`, so once it is checked out the same review, its marks and its verdict, go on with the branch here; each mark remembers the head it was made on.

## Its PR's base, given per repo

A branch's base is where it left the integration branch, unless the target names its PR's base: `bases`, by repo (`''` for the top, else the submodule's path as the review names it), the branch that repo's PR merges into. That repo's base is then the newest commit the branch shares with origin's copy of it, else the local one, else as without; its tree docs the branch left alone are read as that branch's tip holds them. So a stacked PR, or one into a branch other than the one `origin/HEAD` names, lists what GitHub lists. The app's server, which knows each PR's base, passes them; a review kept for an entry is kept by its bases too.

## The changes, file by file

The hunks are the ones GitHub shows on a PR's files, and the GitHub extension for VS Code with them: git's own defaults (the Myers algorithm with its indent heuristic, three lines of context, renames found), whatever the user's or the repo's git config sets, and two hunks one unchanged line apart joined into one, as GitHub joins them (packages/core/src/review/diff-options.ts#OPTIONS). A submodule moved to another commit is among them, as GitHub shows it, even one whose `ignore` says all (packages/core/src/review/diff-options.ts#DIFF). A file that became a link, or a link a file, is one change with one hunk, all of both, where git writes it as gone and then new (packages/core/src/git.ts#retyped). A file marked `-diff` or `binary` in a `.gitattributes` has its lines all the same when it is text, where GitHub hides them: git reads that file from the folder it runs in, so a change could hide its own code, and one branch read otherwise from two worktrees. Git is asked once more, only when it called something binary, and about those files alone. One marked so in your own git config, or on a git before 2.41, stays as git says. A branch whose base is its PR's base reads the same files, statuses, renames and lines as its PR.

## By symbol

A definition opens on its keyword (`function`, `def`, `fn`, `fun`, `func`, `class`, `const` and the like), after its type (`public int send(`), or on its name at the start of a line, and its block runs while the lines below it are indented deeper, closers at its own indent included, among them the `>` a type broken over lines ends with. C's preprocessor lines and a C++ class's labels (`public:`) are written at the left of the block they're in, so they don't end it while its braces are open. A bare `void` before a name is JavaScript's operator on a call (`void open(n)`) unless typed parameters or a block follow it on its line, and a line that only calls something defines nothing: a `;` or a list's `,` after it, or, over several lines or handed a callback, no body (`{`) or type (`:`) once its parentheses close; nor does Go's `go` or `defer` before a call. The comments, decorators and attributes right above a definition at its indent, no blank line between, are part of it, so an edit to a doc comment is its symbol's change. The same rules list a file's definitions for an outline: what opens on a keyword or after its type at the top, a class's members inside it, never a function's locals. `Job.run` finds `run` inside `Job`; outside its block, only a `run` whose receiver or qualifier names `Job`: Go's `func (j *Job) run(`, JavaScript's `Job.prototype.run =`, C++'s `void Job::run(`, or one inside Rust's `impl Job` or `impl Trait for Job`. Another type's `run` is never `Job`'s, so a method deleted or renamed leaves its reference stale. A heuristic across languages: a node that names a symbol it can't find is a stale reference.

## A change no node explains

Code with no node is in one of three states (ADR-131), and only the last is a flag anyone has to act on.

- **Needs none, by rule.** By its file: tests (a `test`, `tests`, `__tests__`, `__snapshots__` or `spec` folder, or a `.test.` or `.spec.` name), Markdown, `.gitmodules`, a submodule's pointer (a change whose lines are all `Subproject commit`, wherever the review runs), stylesheets, and generated files (a lockfile by its name, or what `.gitattributes` marks `linguist-generated`, both before the change and in it: a rule the change adds counts once it's merged, or it could call its own code generated). By its lines: a hunk that changes import lines alone, the names inside an import's braces too, or a hunk of a manifest that moves the version of something it named already. A new dependency is no version bump, and a config file is code. The review lists each with its kind (`needless`), so what was waved through is always counted and one press away.
- **Needs none, says its agent.** The flag stays, answered in the PR body as `- <flag> → <reason>`; every view shows the reason with the file.
- **Missing.** Everything else. In a file a must-read node names, an answer in a PR body doesn't count, and the flag says so: that code gets its node, or the reviewer answers it themself.

An answer in the PR's body says why the code needs no node: "a log line". That no tree doc covers it yet is what the flag says already, so it counts as no answer (packages/core/src/body.ts#answered).

## A node change with no code behind it

A node is backed by a link to it or to a node below it. A node with no code reference below it is backed by its nearest node above that has one. Below a flagged node nothing more is flagged, so a new branch of nodes reads as one flag.

## Two worktrees changing one tree doc

Another worktree's changes are its branch's commits since its base and what it hasn't committed, read without writing its index. A worktree whose head holds the reviewed head (its own branch, or one stacked on it) is not another, and one git can't read is left out. For one whose head the reviewed head holds, a branch ours is stacked on, only what it hasn't committed counts: its commits are ours too. In a worktree's review, ours is the worktree's HEAD, what its uncommitted changes sit on, so a worktree cut from another's branch isn't refused for the commits it holds. Git lists a submodule whose git folder is absorbed into its superproject's (`.git/modules/<name>`) by that folder, not by its checkout; the review and the catalog read it as its checkout, where the folder's `core.worktree` leads, so its uncommitted changes read its files.

## A stale reference

A doc the change left alone is checked only where it names a file or a tree doc the change touched, a doc in any repo the review reads, and only for what held before the change: read from main's tip, it may name what main added since the branch left it, which the branch never had. A doc of a repo the review leaves out, as its working tree holds it, is checked the same way for its links (packages/core/src/review/flags.ts#strays). A doc the change leaves no tree doc, as words written before its tree do, is gone for the links to it, as a deleted one is (packages/core/src/review.ts#review).

A link that names no tree doc here, whose first folder is the name of a repo linked to the project (`treefy link`, kept in the store's `linked.json`, out of the repo), is checked in that repo: its tree docs as its working tree holds them, read once a link asks, the doc by its path from that repo's top or by the end of it, then its node. A name no repo is linked by, or a linked folder that is gone, holds no doc, so the link is stale. The CLI and the app's server read the links and hand them to the review; the core reads no file for them.

In a branch's review, and a worktree's whose branch is checked out there, a linked repo is read in its worktree that has that branch checked out, when one exists (`git worktree list`), so a change made across repos on one branch name is checked against the other repo's work, not its main checkout. Without such a worktree, for a branch that repo doesn't have, and for a commit or a worktree on no branch, it is read in its linked folder.

A link whose first folder is a name the repo itself goes by, its top folder's or, run in another worktree, its main worktree's, is a path from a workspace around it (`[[shop/docs/pay]]` in shop): it resolves in the repo, that folder dropped, as the review reads it, so a doc the change adds is found. It never goes to a repo linked by that name, and one that names no doc is stale like any other.

## A tree doc the root can't reach

Each repo has its own root: `index.md`, else `docs/index.md`, from the repo's top. A doc's root is its own repo's, else the nearest repo's around it that has one, so a workspace's submodules each hang under their own root tree, and a submodule with none hangs under its superproject's. A root reaches every doc its nodes attach, at any depth, across repos. Flagged: a doc the change touched that its root can't reach after it, and one its root reached before the change and can't after. A doc with no root in its repo or around it is never flagged: guessing a root from the links alone kept picking a stray doc. The catalog marks the same docs loose and lists every repo's root, so the app draws each repo under its own.
