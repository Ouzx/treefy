# Agents' tools

```tree
Legend: ① must read
Agents' tools: the skill that tells an agent what to run, and the verbs it runs on the repo it names, from a shell or an MCP client (skills/treefy/SKILL.md, apps/cli/verbs/mcp.tools.ts)
├── 1. The skill → how to draw a tree, keep tree docs, open a pull request and answer a review, its steps run as treefy commands → skills/treefy/SKILL.md
│     the installed treefy command; not installed → the one-line install, the app beside it
│     a tree fenced as `tree`; older docs' `text` fences still read ← see [[docs/tree]]
│   ├── Setting treefy up in a repo → when the person asks: treefy init, then a tree doc for each of the few flows that change most, under the root tree
│   ├── Changing code → treefy docs before, the docs changed with the code, treefy review after ← see [[docs/change]]
│   ├── A pull request → its body from treefy review --body, every flag answered, checked, then its files linked; its work done → the docs updated, treefy ready until nothing is left ← see [[docs/pr]]
│   ├── A session story → after any task beyond a quick answer, unasked: one tree of the work since it was asked, as long as the work; after long work alone, the whole session
│   ├── The full trees → when the person asks for them: the merge order when a pull request is open, the merged PRs and how far each is proven in production, a change log for each repo it changed, the session story
│   │     read from git and GitHub as they stand, not from memory; no pull request open, or nothing merged → one line says so
│   │     the merged PRs grouped by proof: a real case seen, no trouble yet, never tried, waiting for something; the agent settles what reading alone can, changes nothing in production, and gives the steps for the rest
│   ├── Notes and tours → treefy next as work starts, treefy notes and notes --resolve as the person reviews, treefy tour --write, treefy message --write and treefy task --says once the PR is open ← see [[docs/notes]]
│   ├── Doubts and a pre-review → treefy doubt where it guessed, as it works; a fresh agent's treefy prereview --write before the review ← see [[docs/notes]]
│   └── Linked repos → a doc that points into another repo: treefy link <name> <path>, so the link opens and the review checks it there
│         one treefy review names as not linked: the agent finds that repo's folder on this machine and links it, never a guessed path
├── 2. The verbs → notes, resolve, tour, review, docs, doubt, prereview, message, task, order, link, doc, section and next, each described once for every surface → apps/cli/verbs/mcp.tools.ts
│     the notes and tours they read and write ← see [[docs/notes]]; the review they print ← see [[docs/review]]
│   ├── doc and section → a tree doc written through treefy, checked: a format error writes nothing, a flag is listed with its fix (ADR-106) → apps/cli/verbs/doc.ts#docOf
│   │     a doc's whole tree, fenced or plain, drawn as Tidy draws it: a new doc, or the tree block of one, its title, words and sections byte for byte (packages/core/src/edit.ts#newDoc, packages/core/src/edit.ts#setTree)
│   │     a doc's title, with its tree or alone: its title line, the rest byte for byte; over MCP, a title makes a new doc where there's none (packages/core/src/edit.ts#setTitle, apps/cli/verbs/mcp.ts#tool)
│   │     a node's section by its label, a new one where the tree's order puts it; no label, the root's words between the tree and the first section; no words remove them (apps/cli/verbs/doc.ts#sectionOf, packages/core/src/edit.ts#setSection)
│   │     refused, nothing written: no tree, more than one, a diff tree given or one in the doc, a doc already there to add or one whose file doesn't end in .md, a file that isn't a tree doc, words for a label no node has, a title that isn't one line
│   │     and a path outside the repo by its real path, so a link the repo commits can't lead a write out of it; treefy init's too (apps/cli/shared/repo.ts#inRepo)
│   │     then the review's stale, orphan and unreachable flags on that doc, each with its fix, read in the uncommitted change of the repo or worktree that holds it; none refuses: a flow can come before its code
│   ├── task → a branch's line in the merge order: what it does, what merges before it (ADR-139); two names made one task or apart again, a shell's alone (ADR-133) → apps/cli/verbs/task.ts#taskText ← see [[docs/tasks]]
│   ├── next → what to do now in the change where it runs, one call, a line each with the command that settles it (ADR-115) → apps/cli/verbs/next.ts#nextOf
│   │     the open notes of the session the app shows, the change's doubts, then what treefy ready lists, its notes on the change said once (apps/cli/verbs/next.ts#nextText)
│   │     --json the same as data: the entry, and each step's kind, words, command and items (apps/cli/verbs/next.ts#Step, apps/cli/verbs/next.ts)
│   └── link → the repos linked to the project, by the first folder of the links into them; one linked, moved or unlinked → apps/cli/verbs/link.ts#linkOf
│         kept in the store's linked.json, out of the repo: a name one folder's, a path a folder in a git repo, its top kept (apps/local/shared/links.ts#linkRepo, apps/local/shared/links.ts#unlinkRepo, apps/local/shared/links.ts#nameFlaw)
│         treefy review names each repo the change's links lead into that isn't linked, the docs they're in and the command; one dismissed in the app not (apps/cli/verbs/review.ts#reviewText, apps/local/shared/links.ts#dismissedRepos)
│         every review the CLI makes reads them (apps/cli/shared/repo.ts#linkedAt, apps/local/shared/links.ts#linkedRepos) ← see [[docs/review]]
├── 3. A shell → treefy init, notes, notes --resolve, tour, review, docs, doubt, prereview, message, task, order, link, ready, next, doc add, doc edit, section set, clean and remove, in the folder it runs in → apps/cli/treefy.ts
│     run by git, a hook, an alias or rebase --exec, on the repo of the folder it runs in, not the one git names (apps/cli/shared/repo.ts#leaveHook)
│     the commands the skill runs (skills/treefy/SKILL.md); a stacked PR's body is written and its files listed against the PR's base, as ready reads it
│     a doubt's file is read from the repo's top, an option-like word in its reason or a reply starting with a dash stays text, a --port that isn't a number is refused
│     a path to a file, over MCP too, typed through a link to the repo is that file in it, as git names it (apps/cli/shared/repo.ts#fromTop)
│     a doc's tree or a section's words on stdin, doc edit's --title with them or alone; a doc's path from the folder it runs in, a label after the path's first #, none the root's words (apps/cli/verbs/doc.ts#docOf, apps/cli/verbs/doc.ts#sectionOf)
│     words on stdin are waited for, however long; the open stdin Claude Code gives its shell in a call with a heredoc, silent five seconds → refused, nothing written, saying </dev/null (apps/cli/shared/stdin.ts#stdin)
│     treefy init: a repo with no tree doc gets its root tree under docs/, named after the repo from any of its worktrees, linking a first flow, Overview, whose node names the README; the store's folder, stamped with its format's version; what to do next (apps/cli/verbs/init.ts#initOf)
│     a repo with tree docs is left alone, said with how many and the root; either way, whether the treefy plugin is on, as claude plugin list says, or that there's no claude
│     treefy clean: what's stale in the store, a line each with why, deleted only with --yes; treefy remove: the store whole, after a y/N on a terminal or --yes, refused with neither (apps/cli/verbs/clean.ts#cleanOf, apps/cli/verbs/clean.ts#removeOf) ← see [[docs/notes]]
│     the same functions as the tools, each on a folder, for every surface on Node (apps/cli/verbs/notes.ts#notesText, apps/cli/verbs/tour.ts#tourOf, apps/cli/verbs/review.ts#reviewText, apps/cli/verbs/docs.ts#docs)
│     what the review and the docs print, to a shell and an MCP client alike (apps/cli/shared/body.ts#reviewMarkdown, apps/cli/shared/body.ts#docsMarkdown)
├── 4. An MCP client → treefy mcp: a server over stdio, one JSON-RPC message a line, answered in order → apps/cli/verbs/mcp.ts#mcp
│     VS Code's agents, Claude's and any other, each verb a tool as apps/cli/verbs/mcp.tools.ts describes it
│   ├── Initialize, ping, tools/list and tools/call; a notification → no answer; any other method → -32601
│   │     a line that holds no JSON object, a batch too → -32600, and the server goes on; a version it doesn't speak → its own
│   ├── A call → its verb on its repo, an absolute path of any folder in it → apps/cli/verbs/mcp.ts#tool
│   └── A verb that fails → its error is the answer, marked isError, for the model to read
└── 5. Claude's apps → the plugin: the skill, each tree in a reply drawn as a view on the desktop and the phone, and the guard → mod/register.tsx#register ← see [[docs/reply]]
    └── ① The guard, on every surface: the installed treefy asked for a file's flow and a stop's flags, nothing said without it → mod/guard.ts#TREEFY
        ├── An edit of a tree doc or the store → refused before it runs, naming the verbs that write it; the core in the mod reads it (ADR-107) → mod/guard.ts#refusal
        │     only where the installed treefy has those verbs, 0.25.0 or newer, a pre-release by its first three numbers: with none, or an older one, the edit passes as before
        │     a tree doc: a Markdown file that reads as one, or a Write whose new text does, in a repo that uses treefy, one with a store or a root doc; outside a repo, or in one that doesn't, it passes
        │     the store: .git/treefy/ of the outermost repo (packages/core/src/git.ts#home), by where the path lands, its links followed and its .. folded
        │     a doc's verbs: treefy doc edit, section set and doc add, or MCP's doc and section; the store's: treefy notes, tour, prereview and doubt
        │     an Edit, MultiEdit, Write or NotebookEdit; any other file passes, and the person's own edits never reach the hook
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

Whole files, for a change outside the symbols the nodes name:

- `apps/cli/shared/repo.ts`
- `apps/cli/verbs/clean.ts`
- `apps/cli/verbs/doc.ts`
- `apps/cli/verbs/docs.ts`
- `apps/cli/verbs/doubt.ts`
- `apps/cli/verbs/init.ts`
- `apps/cli/verbs/link.ts`
- `apps/cli/verbs/mcp.ts`
- `apps/cli/verbs/notes.ts`
- `apps/cli/verbs/ready.ts`
- `apps/cli/verbs/review.ts`
- `apps/cli/verbs/tour.ts`

Any agent gets the verbs from `treefy mcp`, named as a server in its MCP settings: for VS Code's agents, `mcp.json` in the repo's `.vscode` folder, or the user's own MCP settings. Each call names its repo, so one server serves every folder. Claude runs the commands, as the skill says, or calls the same server.

```json
{
  "servers": {
    "treefy": { "type": "stdio", "command": "treefy", "args": ["mcp"] }
  }
}
```

## The skill

The plugin carries it, and Claude reads it whenever it draws a tree, changes code or opens a pull request. Every step is a command of the `treefy` the person installed, never a copy inside the plugin, so the skill, the shell and the app agree on one version. It names the verbs, not the format's rules: the verbs check a doc and draw it as Tidy does, so the skill keeps only what they can't, how to draw a tree in a reply, what a node is, and the steps of a change and its PR (ADR-109). The review itself lives in the app: the plugin draws the trees in Claude's replies and gives an agent no tools of its own; its guard hands an agent a file's flow and holds a stop on open flags, through the same installed treefy (ADR-052), and refuses an agent's edit of a tree doc or the store, naming the verb that writes it (ADR-107).

## Setting treefy up in a repo

The skill (skills/treefy/SKILL.md) walks an agent through it:

1. `treefy init`: the root tree, a first flow and the store (apps/cli/verbs/init.ts#initOf).
2. The processes a person would name, found from the code's ways in: routes, commands, jobs, screens, queues, scheduled work.
3. A tree doc under docs/ for each of the three to seven that change most, drafted from the code, each node pointing at its code by file and symbol. A doc the repo already has for a process becomes its tree doc.
4. Each attached under the root tree, written through the verbs.
5. `treefy docs` and `treefy review` until only flags to answer are left; the docs committed on their own.
6. A line in the repo's agent instructions (CLAUDE.md, AGENTS.md), so every agent keeps them true.
7. `treefy app`, for the person to open it.

## The verbs

Each verb takes `repo`, the absolute path of a folder in the repo the agent works in: a submodule or a worktree of one shares the workspace's store, so a note left at the workspace's top reaches an agent in a worktree under `worktrees/`. The descriptions are what each model reads, so one file holds them for every surface.
