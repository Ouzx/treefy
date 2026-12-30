# Agents' tools

```tree
Legend: ① must read
Agents' tools: all there is to do with a change or a tree but read and judge it, from one command
├── 1. The skill ...... what to run, and when
│   ├── Setting treefy up in a repo
│   ├── What is read when its work comes ... tree docs and setting a repo up, pull requests, the full trees: a file each beside it
│   └── A calm page ........................ what an agent writes, the person reads
├── 2. The commands ... one way to call them all, so one's output feeds the next
│   ├── Tree docs, their nodes and sections
│   │   ├── A node's name
│   │   ├── A change to one node or doc → its section and the links to it follow
│   │   └── A write is checked → a problem writes nothing, a flag comes with its fix
│   ├── The docs' health ............... whatever changed
│   ├── Flags and their answers
│   ├── What is said to the reviewer ... notes, doubts, a tour, a pre-review
│   ├── What the reviewer said → read alone: their verdict and checks, and how long they read each change → apps/cli/verbs/verdict.ts#verdict, apps/cli/verbs/time.ts#time
│   ├── Pull requests and the merge order
│   ├── What to do now ................. next, and ready
│   ├── Names of code
│   └── The rest ....................... the app, trees drawn, linked repos, the store kept
├── 3. A shell
├── 4. An MCP client → the same commands, in two tools
│   ├── A call that changes something → by the write tool alone, but for what a read leaves behind: treefy notes marks the session read, treefy order gives a PR that is the only one its place #`if (name === "read"`
│   └── A command that fails → its error is the answer, for the model to read #`(e: unknown) => ({`
└── 5. Claude's apps → the plugin: the skill, each tree in a reply drawn as a view on the desktop and the phone, and the guard → mod/register.tsx#register ← see [[docs/reply]]
    └── ① The guard, on every surface: the installed treefy asked for a file's flow and a stop's flags, nothing said without it → mod/guard.ts#TREEFY
          on Windows by itself, as there may be no sh: its installer's treefy.exe, else the PATH's (mod/guard.ts#windowsTreefy)
        ├── An edit of a tree doc or the store → refused before it runs, naming the command that writes it
        ├── An edit's file → the nodes that name it, once a file; must-read ones ask for doubts; none → a nudge to name it, or in a repo reviewed with treefy whose branch has no tree doc, to draw the flow → mod/guard.ts#handOver, mod/guard.ts#reviewed
        │     a repo treefy isn't used in asked once, and again after ten minutes, a Markdown file edited there or a command of git's or treefy's (mod/guard.ts#forget)
        │     a repo with no tree docs that no agent used treefy in, or Markdown, or a test: nothing; whether a repo has tree docs, asked once a session
        ├── A commit or a PR through the shell → the repo whose HEAD it moved, or that the PR is of, checked at the stop too, as no edit was seen → mod/guard.ts#ending
        ├── A stop after a change → held once with what's left of it, once for a branch whatever repos of the workspace changed, never twice with the same words; not while it waits for agents it started → mod/guard.ts#leftAsks
        │     the stop after a hold goes through (ADR-052); a repo whose folder is gone by then, as a worktree removed once merged, is left out
        │   ├── The change is a branch's own commits → all treefy ready lists ← see [[docs/pr]]
        │   └── Not committed yet → its open flags alone → mod/guard.ts#flagsOf
        └── A session's start → in a repo with treefy's store, the open notes the person left in the app handed to the agent once, as treefy notes prints them (ADR-115) → mod/guard.ts#notesAtStart
              started, resumed or cleared; a compaction says nothing again; none open, no store or no treefy, nothing (mod/register.tsx#register)
```

The person reads and judges in the app; what is left, the links, the counts, the warnings, the writing, is their agent's, and has no page: a page makes an agent slower (ADR-155). Whatever the app knows, a command reads; whatever an agent keeps, it reads, adds, changes and deletes one piece at a time.

## The skill

The plugin carries it (skills/treefy/SKILL.md), and Claude reads it whenever it draws a tree, changes code or opens a pull request. Every step is a command of the `treefy` the person installed, never a copy inside the plugin, so the skill, the shell and the app agree on one version; not installed, it gives the one-line install.

It says when to run what, and what a command can't check: how to draw a tree in a reply, with one example, the session story, and the steps of a change to its last, `treefy ready` ([[docs/change]]). A new version of it is tried by a fresh agent on a made-up repo before it goes in, as only that shows which words are missing. How to call a command is that command's `--help`, so it's written once.

## Setting treefy up in a repo

The skill (skills/treefy/tree-docs.md) walks an agent through it:

1. `treefy init`: the root tree, a first flow and the store (apps/cli/verbs/init.ts#initOf).
2. The processes a person would name, found from the code's ways in: routes, commands, jobs, screens, queues, scheduled work.
3. A tree doc under docs/ for each of the three to seven that change most, drafted from the code, each node's section pointing at its code by file and symbol. A doc the repo already has for a process becomes its tree doc.
4. Each attached under the root tree, written through the verbs.
5. `treefy docs` and `treefy review` until only flags to answer are left; the docs committed on their own.
6. A line in the repo's agent instructions (CLAUDE.md, AGENTS.md), so every agent keeps them true.
7. `treefy app`, for the person to open it.

## What is read when its work comes

The skill is read whole for as little as one tree in a reply, so it holds what every such session needs, and names the files beside it (ADR-167):

- skills/treefy/tree-docs.md, before a tree doc is written or a repo set up.
- skills/treefy/pull-requests.md, before a pull request is opened or updated: its body, the tour, the pre-review, the merge order.
- skills/treefy/full-trees.md, when the person asks for them: the merge order, the merged PRs by how far each is proven in production, a change log for each repo, the session story. Read from git and GitHub as they stand, never from memory, and nothing in production is changed for it.

## A calm page

The person's page is made of what agents write, so the skill holds its writing to a few rules, which FORMAT.md has too: a node's title short and in plain words, its code and doc references in its section, a section that says what the title doesn't, must-read on the highest node alone, a tour's step in a sentence or two. The review finds a reference on a line as well as in a section, so older docs stay as they are until an agent changes a node anyway. The one link that stays on a line is a `[[doc]]` that attaches a tree under its node.

## The commands

apps/cli/commands.ts lists them, runs them and writes their help; each is a `Command` (apps/cli/shared/command.ts) in apps/cli/verbs/: its line in `treefy --help`, the ways to call it, whether a call changes something, and what it does. One gives back what it says and never prints, so a shell and an MCP client run the same code.

- **A plural lists, its singular reads or changes one**: `get`, `add`, `set`, `move`, `delete`. What `get` prints, `set` takes back.
- **Reads take `--json`**, and so do the writes, for what they wrote. Words to write come last, or on stdin for a `-` or none.
- **A reader that has enough ends one quietly**, as `head` does, its exit code its own; a slow one gets all of it (apps/cli/treefy.ts).
- **Exit 0** is done, 1 refused or something left, 2 no way of calling it, with its help for an answer.
- **None needs the app running**: they read git, gh and the store, each write of it under its lock (apps/local/shared/notes.ts).

The ways to call one from before (`doc edit`, `tour --write`, `notes --resolve`, `doubt --drop`, `link --remove`, `task --says`, `order <branch>…`) work as they did.

## Tree docs, their nodes and sections

apps/cli/verbs/doc.ts: `doc`, `nodes`, `node` and `section`; apps/cli/verbs/docs.ts: `docs`. A tree comes fenced or plain and is written as Tidy draws it, the rest of the doc byte for byte (packages/core/src/edit.ts). A doc's path is from the folder it's typed in, else the repo's top, else the workspace's, as a flag or a tour names it (apps/cli/shared/repo.ts#pathAt); a new one's from the first of those, or, moved, from the one its old path was read from (apps/cli/shared/repo.ts#newAt).

A line set with no number keeps the number the node had, which is its place among the others. What a write leaves out without being asked to is said, as a lost must-read mark would be found by nobody: a marker or notes a new line lacks, the legend a new tree does, a node moved from under a must-read one. A node that goes to another doc takes what its markers mean there along, into that one's legend (packages/core/src/nodes.ts#moveNode). The names of the nodes written come last, a line each, for the next command to take.

## A node's name

`<doc>#<label>`, as a section is headed and a link names it, since a node's id is its place and moves with every other's (packages/core/src/nodes.ts#nodeIn, packages/core/src/nodes.ts#namesOf). `<doc> › <label>`, as flags and tours print it, reads the same. Where two nodes share a label, the ones above tell them apart, `<doc>#Retry › Send it`; a name that fits several is refused with each one's own.

What finds a node by its label alone, a section's heading, a tour's step or a note's place, takes the whole name too and keeps the label. Where another node has that label first it's refused, as the place would be read as that one's (packages/core/src/nodes.ts#labelNamed).

## A change to one node or doc

packages/core/src/follow.ts gives every file the change writes, and the command writes them. A label that changes takes its section's heading and the links by it along, in every doc of the repo, in trees and in words, never in code. A node moved, to another doc too, takes all under it and their sections. A doc that moves is named by its new path; one deleted leaves no arrow to it, and a link among other words stays, flagged, for its writer to reword. The docs of a submodule are that repo's to change.

Two nodes may have one name, and a link finds the first of them. So a node added, moved or renamed that would come before the one a link names, or go by a name that is another's first, is refused with the doc that links to it (packages/core/src/follow.ts#apart).

## A write is checked

`docOf` (apps/cli/verbs/doc.ts#docOf) and the others refuse these, nothing written: no tree or two, a diff tree, words for a label no node has, a name that would take another node's section, a path outside the repo by its real path (apps/cli/shared/repo.ts#inRepo). Then the review's stale, orphan and unreachable flags on the docs it wrote and on the links into them, each with its fix, read in the uncommitted change of the repo or worktree that holds them; a link from another repo of the workspace is said with the folder to run in. None of those refuses: a flow can come before its code (ADR-106).

- **All of it or none** (apps/cli/verbs/doc.ts#save): the files are written beside their places, put there together, and what goes is deleted last. So a doc that can't be written where it moves is still where it was. A doc that isn't UTF-8 is refused, itself or for a link in it: its other words would be lost.
- **One at a time in a folder** (apps/local/shared/notes.ts#hold): agents working in one checkout take turns, from the read to the write, by a lock in its git folder. Before it, half of a dozen nodes added at once were lost. One whose lock was taken over, as it stood still for over five seconds, writes nothing and says so (apps/local/shared/notes.ts#inTurn).

## The docs' health

`treefy health` (apps/cli/verbs/health.ts): the docs the root can't reach, the ones two changes write, and every reference and section that names nothing, in any doc. A review says that last only of what its change touched, so what broke before stays unseen there. It reads the docs in the folders here, committed or not, and counts a reference in a section as it does one on a line (packages/core/src/review/health.ts#standing, packages/core/src/review/repo.ts#EMPTY). The numbers of a catalog alone, as the app holds one, are packages/core/src/review/health.ts#factsOf.

## Flags and their answers

A flag's id is a hash of its kind and its place, so it stays while a count or a reason changes, and is the same from the workspace's top and in its own repo (packages/core/src/answers.ts): the repo's path comes off where a path of the review stands, never off a folder in it of the same name, whose flags are their own. `treefy flag set` keeps an answer in the store's answers.json by that id and the piece of work, a branch from its first uncommitted line to its PR, a lone commit by its hash; it holds while the flag says the same (apps/cli/verbs/flag.ts).

`treefy review --body` writes the answers in, the ones the open PR's body gives already too, so a body built again loses none; `treefy check` reads the body it's given (apps/cli/verbs/check.ts), and one still empty as the one those answers will be in. On the integration branch an answer holds for what's on top of its commit alone: the next change there is another.

## What is said to the reviewer

The store's own words are in [[docs/notes]]. One note by its id, a reply that leaves it open, a note added for the person or another agent (apps/cli/verbs/notes.ts). One step of a tour or a pre-review by its title: only the step given is checked against the change, so an old one whose place is gone never stops it, and those are said (apps/cli/verbs/tour.ts). A doubt's words or place changed (apps/cli/verbs/doubt.ts).

## What the reviewer said

`treefy verdict` (apps/cli/verbs/verdict.ts): their verdict and whether it holds, when they looked, each thing to check with whether they did, their own answers, and whose move it is. It counts files as the app does, one reviewed once each change in it is checked (packages/core/src/marks.ts#filesChecked), so an agent that quotes it says the number the reviewer sees; the changes left are listed under it, the nodes whose chips alone changed as one (packages/core/src/marks.ts#chipsIn). All of it is by the core's rules the app draws them with (packages/core/src/marks.ts#checksOf, packages/core/src/marks.ts#wordMarks, packages/core/src/marks.ts#turnOf). A stacked branch is read from its PR's base, as the app reads it, so the marks are of the same changes.

No command sets any of it, on purpose: a check, a verdict and what they have seen are their signature, and an agent that could write one would make the review worth nothing.

How long they read each change is `treefy time` (apps/cli/verbs/time.ts), day by day over every project, the app's own timesheet in words or as JSON (ADR-162). None but the app adds to it.

## Pull requests and the merge order

`treefy prs` and `treefy pr` (apps/cli/verbs/pr.ts): state, checks, stack, conflicts and the links drawn between PRs, read through gh as the app reads them (apps/cli/shared/prs.ts). The order they merge in is in [[docs/tasks]] (apps/cli/verbs/task.ts, apps/cli/verbs/order.ts), a body's parts in [[docs/pr]] (apps/cli/verbs/review.ts, apps/cli/verbs/files.ts).

## What to do now

`treefy next` (apps/cli/verbs/next.ts, apps/cli/verbs/next.ts#nextOf): the open notes of the session the app shows, the change's doubts, then what `treefy ready` lists (apps/cli/verbs/ready.ts), its notes on the change said once, each with the command that settles it (ADR-115). A doubt its agent settles it deletes; what only the person can settle stays for them, and holds nothing back. A note its agent replied to and left open waits on the person, and says so.

Last, what would make the change easier to read and holds nothing back: the cases it writes under a function that name no part of it, a line a function (packages/core/src/review/parts.ts#unplaced, ADR-163). `treefy ready` ends as it would without them, and the guard leaves them out of a stop.

Both say when files here aren't committed yet, as a branch is read by its commits and the reviewer sees none of those (apps/cli/shared/repo.ts#notYet). The guard tells it with what's left (mod/guard.ts#leftAsks), and holds no stop again for it.

## Names of code

`treefy symbol` (apps/cli/verbs/symbol.ts): the definitions the app's peek shows, and every line that uses the name, in the working tree or as a change leaves it.

## The rest

- `treefy link` (apps/cli/verbs/link.ts#linkOf): the repos linked to the project, by the first folder of the links into them, in the store's linked.json. `treefy review` names each repo a change's links lead into that isn't linked, and the command; one dismissed in the app, not (apps/cli/verbs/review.ts#reviewText).
- `treefy init` (apps/cli/verbs/init.ts#initOf): a repo with no tree doc gets its root tree and a first flow; one with tree docs is left alone, said with how many. Either way, whether the plugin is on.
- `treefy app` and `treefy draw` (apps/cli/verbs/app.ts, apps/cli/verbs/draw.ts), a shell's alone; `treefy diff` (apps/cli/verbs/diff.ts).
- `treefy clean` and `treefy remove` (apps/cli/verbs/clean.ts): what's stale in the store, deleted only with `--yes`; the store whole, after a y/N on a terminal or `--yes`.

## A shell

apps/cli/treefy.ts: runs the command in the folder it's in, prints what it says, and exits as it says. Run by git, a hook, an alias or rebase --exec, it reads the repo of that folder, not the one git names (apps/cli/shared/repo.ts#leaveHook).

Words on stdin are waited for, however long. The open stdin Claude Code gives its shell in a call with a heredoc, silent five seconds, is refused with nothing written, saying `</dev/null` (apps/cli/shared/stdin.ts#stdin).

## An MCP client

`treefy mcp` (apps/cli/verbs/mcp.ts#mcp): a server over stdio, one JSON-RPC message a line, answered in order. A client pays for each tool's words on every turn, so there are two (apps/cli/verbs/mcp.tools.ts): `read` and `write`, each the repo, a command's words as a shell takes them, and for `write` the text that would come on stdin. `["help"]` lists the commands, `["help", "node"]` says how to call one, and a call that fits none of a command's ways is answered with its help. Paths are from the repo's top; a submodule or a worktree shares its workspace's store. The commands that show a window or delete the store are a shell's alone.

For VS Code's agents, name it in `mcp.json` in the repo's `.vscode` folder, or the user's own MCP settings:

```json
{
  "servers": {
    "treefy": { "type": "stdio", "command": "treefy", "args": ["mcp"] }
  }
}
```

## A call that changes something

Refused by the read tool, which says so (apps/cli/verbs/mcp.ts#tool): a client can let that one run without asking.

## An edit of a tree doc or the store

mod/guard.ts#refusal and mod/guard.ts#refused, by the core that is in the mod itself (ADR-107). An Edit, MultiEdit, Write or NotebookEdit; any other file passes, and the person's own edits never reach the hook.

- **A tree doc:** a Markdown file that reads as one, or a Write whose new text does, in a repo that uses treefy, one with a store or a root doc. The refusal names `treefy doc edit`, `section set` and `doc add`, which every treefy from 0.25.0 has, and `treefy node` for one node alone.
- **The store:** `.git/treefy/` of the outermost repo (packages/core/src/git.ts#home), by where the path lands, its links followed and its `..` folded. The refusal names `treefy notes`, `tour`, `prereview` and `doubt`.

It refuses only where the installed treefy has those, 0.25.0 or newer, a pre-release by its first three numbers: with none, or an older one, the edit passes as before.
