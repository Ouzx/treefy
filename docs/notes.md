# Notes and tours

```tree
Legend: ① must read
Notes and tours: the person's review sessions for their agent, and the agents' walk through a change, pre-review, review message, task card and doubts for them, kept where the server and the CLI meet (apps/local/shared/notes.ts)
│     what every part reads of them, the MCP tools too, in the core (packages/core/src/notes.ts)
├── 1. ① The store → the outermost repo around a folder, a folder in its git folder → packages/core/src/git.ts#home
│   ├── sessions/<id>.json ... a review session: its notes, oldest first, its name, and when treefy notes last read it → apps/local/shared/notes.ts#notes, apps/local/shared/notes.ts#sessionFile
│   │     { name?, read?, notes } since version 2; version 1's, its notes alone, read as before, and as a session with none when it's emptied (apps/local/shared/clean.ts)
│   ├── sessions/active ...... the session the app shows, which treefy notes reads → apps/local/shared/notes.ts#active
│   ├── tours/<entry> ........ one tour each, the entry's id encoded as the file's name → apps/local/shared/notes.ts#tour
│   ├── prereviews/<entry> ... one pre-review each, kept as a tour is → apps/local/shared/notes.ts#prereview
│   ├── messages/<entry> ..... one review message each, kept as a tour is → apps/local/shared/notes.ts#message
│   ├── cards/<entry> ........ one task card each, kept as a tour is → apps/local/shared/notes.ts#card
│   ├── proofs/<entry> ....... the commands treefy ran for a change, the last run of each in each folder it ran in, fifty at most → apps/local/shared/notes.ts#saveProof
│   ├── tasks.json ........... the branches linked by hand into one task: each, and the task's name → apps/local/shared/tasks.ts#joined ← see [[docs/tasks]]
│   ├── doubts.json .......... every doubt, the newest 500 → apps/local/shared/notes.ts#doubts
│   ├── linked.json .......... the repos linked to the project, by the first folder of the links into them (treefy link), and the ones dismissed in the app → apps/local/shared/links.ts#linkedRepos, apps/local/shared/links.ts#dismissedRepos
│   ├── notes.json ........... notes from before sessions, moved into the session "earlier" as a version 0 store opens → apps/local/shared/notes.ts#migrate
│   ├── cache/<version>/ ..... the server's copies of projects, reviews and PRs, by the version of its code; other versions' removed → apps/local/modules/repos/keep.ts#keep
│   ├── version .............. the store's format, 2: an older store migrated as treefy opens it, then stamped; a newer one read, never written → apps/local/shared/notes.ts#STORE, apps/local/shared/notes.ts#opened, apps/local/shared/notes.ts#writable
│   │     opened wherever treefy finds the store: every verb, the MCP server and the app's server (apps/local/shared/notes.ts#home)
│   │     opened again by a write once its file changed, so an app still running never writes a store a newer treefy stamped since
│   ├── Kept by treefy → what no change here uses any more: tours, pre-reviews, review messages, task cards, runs and review copies of changes gone, doubts no change holds, sessions emptied → apps/local/shared/clean.ts#stale, apps/local/shared/clean.ts#prune
│   │     a card or runs only once every branch of their task is gone; the link of a branch that's gone, so one made of that name again is its own task ← see [[docs/tasks]]
│   │     a change gone, as git tells it: a branch, worktree or commit no repo here has; a doubt, no branch or worktree adding its lines (packages/core/src/review/gone.ts#gone, packages/core/src/review/gone.ts#unheld)
│   │     a branch only origin's copy holds is not gone, as its review reads that copy (ADR-121)
│   │     never marks, notes, the active session, linked repos, linked tasks or PR links ← see [[design/v3-managed]]
│   │   ├── treefy clean → a line each with why; --yes deletes them → apps/cli/verbs/clean.ts#cleanOf, apps/local/shared/clean.ts#prune
│   │   ├── The app's prune → once a run for each store, after a project in it answers: only what was last written over 30 days ago → apps/local/server.ts#serve, apps/local/shared/clean.ts#pruneOld
│   │   └── treefy remove → the store folder whole, the cache in it, after a y/N on a terminal or --yes; never a tree doc → apps/cli/verbs/clean.ts#removeOf
│   └── A write → whole or not at all: a temp file, renamed over the old one → apps/local/shared/notes.ts#putText
│         a change, read, made and written under the file's lock, so writers in other processes lose nothing → apps/local/shared/notes.ts#locked
│         a lock a dead writer left is taken over by one waiter at a time, under a second lock, so two never both get in
├── 2. Review sessions: the person to their agent
│   ├── 1. Written in order in a window floating on every page → POST /api/notes → apps/local/modules/notes/notes.routes.ts#notesRoutes, apps/local/app/modules/session/Session.tsx#SessionDock
│   │     on one place or several (a node, a change, lines of a file, a doc, a PR, the words picked there), or on nothing: a question written straight in
│   │     each says what it asks: a must-fix, which keeps its change from approval while open, a question, an FYI, or a BTW, a side question the agent answers in passing without changing anything (apps/local/app/modules/session/Session.tsx#nextKind, apps/local/app/types.ts#NoteKind)
│   │     on lines, Suggest a fix, on the field's foot, edits them as they should read, and the note carries the fix: the lines as they read, and as edited (apps/local/app/modules/session/Session.tsx#Dock)
│   │   ├── A BTW note → a side question → packages/core/src/notes.ts#NoteKind, apps/local/app/modules/session/Session.tsx#nextKind
│   │   ├── Where it was written → the note, and each place as it's added, keep where in the app it was: the view and what it showed, or a tour's step, and the part in words → packages/core/src/notes.ts#NoteFrom, apps/local/app/store.ts#fromHere, apps/local/app/shared/from.ts#fromRoute
│   │   │     the view, the change and its mode, the doc and node, the file and hunk, the side and lines, the Wizard's step, the PR; never Files' search
│   │   │     the view each of the app's tabs, Diff's too, or a tour (apps/local/app/shared/from.ts#VIEWS)
│   │   │     in words, as the note shows it: "Review › Hold › hold.ts 37–48", "Wizard › step 3", "Diff › pour.ts", "Tour › The app › step 4"
│   │   │     the app's to go back to, then to the place itself there, its lines lit (apps/local/app/modules/find/FindBar.tsx#showPlace); the agent reads where the note points, as before (packages/core/src/notes.ts#noteText)
│   │   └── Not a note → 400, nothing saved → apps/local/modules/notes/notes.routes.ts#flaw
│   │         a key it doesn't know, a session or path out of bounds, no date, a text or a quote too long, over twenty places, a kind it doesn't know,
│   │         a suggestion not on lines of a file, a place in the app with a view, a pick or words it doesn't know or out of bounds; not sent as JSON → 415
│   │         the views it knows the app's, Diff's too, and the tours (apps/local/modules/notes/notes.routes.ts#WRITTEN_IN)
│   ├── 2. Saved by id in its session: a new one added, a known one replaced whole → apps/local/shared/notes.ts#saveNote
│   │     resolved in the app, or opened again, only that changes, as the file holds the note under its lock: an agent's reply written since stays → POST /api/notes/resolve (apps/local/shared/notes.ts#setResolved, apps/local/app/types.ts#resolvedAs)
│   ├── 3. The session shown is the agent's → a new one, or one resumed, moves the pointer: PUT /api/sessions/active → apps/local/shared/notes.ts#activate
│   │     named by a double-click on its name in the window, Enter keeping it, Esc leaving it; never F2, the settings': PUT /api/sessions/name (apps/local/shared/notes.ts#renameSession, apps/local/modules/notes/notes.routes.ts)
│   │     the name in the window, its list and treefy notes --sessions; at most 80 characters, none taking it away
│   ├── 4. treefy notes → the open notes of the session the app shows, as Markdown, each with what it asks, its places, the words quoted and a suggestion as a diff, and the session's file → apps/local/shared/notes.ts#listing, packages/core/src/notes.ts#noteText
│   │     --session names another, --all every one, --json as JSON, --sessions lists them (apps/local/shared/notes.ts#sessionList)
│   │     each session it lists marked read, so a note edited after says so: (edited since you read it) (apps/local/shared/notes.ts#markRead, apps/cli/verbs/notes.ts#notesText)
│   │     --mine: the open notes on every change whose task card this Claude session wrote, or a branch of its task with no card of its own, whichever review session they're in (apps/cli/verbs/notes.ts#mineText)
│   ├── 5. ① Acted on → treefy notes --resolve <id> --reply <what was done> → apps/local/shared/notes.ts#resolveNote
│   │     or a suggestion applied from the app: written into the worktree's file while those lines read as it expects, else 409,
│   │     the note resolved, the app's words its reply where it has none; Ctrl or ⌘+Z takes both back, the agent's reply kept → POST /api/suggestion (apps/local/modules/files/worktree.ts#worktreeFile, apps/local/shared/notes.ts#noteById, apps/local/app/modules/session/Session.tsx#Suggested)
│   │     a CRLF file's lines read without their \r, and written back with the file's own line end (apps/local/modules/files/files.routes.ts#filesRoutes)
│   │     a file that isn't UTF-8 refused, to apply by hand; one already applied, 409, so a second press never adds its lines again
│   │     written in place, its mode kept; through a link, into the file it names in its worktree, the link kept; never in git's own folder, a worktree's .git file included, named straight or through a link; else 400 (apps/local/modules/files/files.routes.ts#filesRoutes)
│   ├── 6. The app shows each note with its reply, read again while the window is open → GET /api/sessions, GET /api/notes; DELETE removes one
│   │     a snapshot page keeps its sessions in the browser, in memory where it has no storage (apps/local/app/source.ts#snapshot)
│   │     ⇧T goes back where the next open note was written, in the order written, and says what it asks (apps/local/app/modules/session/Session.tsx#nextNote)
│   │     its places under its header, each by where it was added, a press going back there: the same view, change and pick, or the tour's step;
│   │     a note on none by where it was written (apps/local/app/modules/session/Session.tsx#goBack, apps/local/app/shared/from.ts#routeOf)
│   │     one from before that goes where it points, on its own change: lines in Files on that change's head side, never a working tree
│   │     that may not have them; a node to its review (apps/local/app/shared/from.ts#placeRoute, apps/local/app/modules/files/Viewer.tsx#Viewer)
│   │     resolved or deleted in the app, Ctrl or ⌘+Z brings it back: open again, or as the store held it when deleted, a reply written since in it (apps/local/app/modules/session/Session.tsx#Item, apps/local/app/store.ts#step, apps/local/app/store.ts#dropNote)
│   │     a sent note edited back: to the composer as a draft, its words, places, kind and fix as they were, sent again in its place (apps/local/app/store.ts#editing)
│   │     marked edited when the agent read the session since, so treefy notes hands it over again; one the agent resolved stays, 409, a new note going instead (apps/local/shared/notes.ts#saveNote)
│   │     the window resized from its top-left corner and its left and top edges, its size kept in this browser, within the window (apps/local/app/modules/session/size.ts#fitSize)
│   └── 7. Copied as one prompt → then a new session, or the same one kept going → apps/local/app/modules/session/Session.tsx#asPrompt
├── 3. Tours: the agent to its reviewer
│   ├── 1. Written as Markdown → treefy tour --write <tour.md>, or --write - on stdin, no file first → packages/core/src/notes.ts#tourFor, apps/cli/treefy.ts
│   │   ├── Each anchor checked against the entry's review and the catalog → a tree doc, a node by its label, a file
│   │   └── Any problem → every one listed, nothing saved
│   ├── 2. Saved under its entry → apps/local/shared/notes.ts#saveTour
│   ├── 3. treefy tour → printed back, each path from the root, to edit and write again → packages/core/src/notes.ts#tourText
│   └── 4. The Wizard plays it → GET /api/tour, or the tours a snapshot page holds → apps/local/snapshot.ts
│         read again as the server tells a change: one written while the Wizard is open shows in it (apps/local/app/store.ts#listen)
│         a submodule served on its own told too, as the store sits outside its git folder (apps/local/modules/live/watch.ts#watchStore)
│         each place from the home's top, read in a submodule served on its own, or its snapshot, from that submodule's top (apps/local/shared/notes.ts#tourIn)
├── 4. Pre-reviews: a fresh agent's call on each place, for the reviewer → treefy prereview --write <prereview.md>, or - on stdin → apps/cli/verbs/tour.ts#tourOf
│   ├── A tour whose every step heads its title with ✓ (skim it), ? (look at it) or ✗ (wrong), at: or code: naming its place → packages/core/src/notes.ts#tourFor
│   ├── Saved under its entry, beside the tours → apps/local/shared/notes.ts#savePrereview
│   └── The app reads it → GET /api/prereview, or the ones a snapshot page holds → apps/local/snapshot.ts
│         its places from the repo's top, as a tour's (apps/local/shared/notes.ts#tourIn) ← see [[docs/review]]
│         each call your agent's mark beside what it's about, its words on hover, never a block in the page (apps/local/app/shared/AgentCall.tsx#CallPop)
├── 5. Review messages: what the agent tells its reviewer of the whole change → treefy message --write <message.md>, or - on stdin → apps/cli/verbs/message.ts#messageOf
│   ├── Markdown, its words kept as written, an empty one refused; never sent to GitHub → apps/local/shared/notes.ts#saveMessage
│   ├── treefy message → printed back, to edit and write again; treefy mcp's message tool the same → apps/cli/verbs/mcp.ts
│   └── The app reads it → GET /api/message, or the ones a snapshot page holds → apps/local/snapshot.ts
│         Review's PR view shows it in place of the PR's description, said so; Diff shows the PR's (ADR-130) ← see [[docs/web]]
├── 6. Task cards: the first thing the reviewer reads, the same questions in the same places → treefy card --write <card.md>, or - on stdin → apps/cli/verbs/card.ts#cardOf
│   ├── What it does, Does it work, Needs you, Merge order, and Reviews on a deep change → packages/core/src/card.ts#cardFor
│   ├── One left out or empty → every problem listed with the format, nothing saved
│   ├── Saved under its entry, with the Claude session that wrote it → apps/local/shared/notes.ts#saveCard
│   ├── treefy card → printed back, to edit and write again; none, the format; treefy mcp's card tool the same → packages/core/src/card.ts#cardText
│   └── A proven line → the command it ends with, in backticks, and the last run behind it in each folder it ran in, the worst of them → packages/core/src/card.ts#provenBy, packages/core/src/card.ts#placeOfRun
│       ├── treefy proof -- <command> → run here, its output and exit code passed through, then kept with the tree of the files it ran on → apps/cli/verbs/proof.ts#proofOf
│       │     the files as they are, uncommitted ones too, so a run before the commit is still of the commit's code (apps/local/shared/ready.ts#treeHere)
│       │     where a repo inside has code its commit here doesn't hold, no tree does: kept as of no code, and it says to run it there (apps/cli/verbs/proof.ts#proofOf)
│       │     kept with its repo's name and its folder there, which treefy proof lists (packages/core/src/card.ts#Proof, apps/local/shared/ready.ts#repoName, apps/cli/verbs/proof.ts#proofsText)
│       ├── On this code → the tree of one of the change's repos at its head, or one that differs in Markdown alone; for a worktree, its files as they are → apps/local/shared/ready.ts#runsOf, apps/local/shared/ready.ts#currentRuns
│       │     a repo that holds another of the change's at an older commit: its runs are of older code
│       │     git asked once of the same trees, and only for the runs the card names (apps/local/shared/known.ts#known, apps/local/shared/ready.ts#docsAlone)
│       └── Ran, ran on older code, failed, only said by the agent, or openly not proven → packages/core/src/card.ts#ProofState
└── 7. Doubts: where the agent was unsure as it worked, for the reviewer → treefy doubt <file>:<first>[-<last>] <why> → apps/cli/verbs/doubt.ts#doubtOf
    ├── The lines kept as they read, so it follows them from the uncommitted changes to the branch and its PR → apps/local/shared/notes.ts#saveDoubt
    ├── In a change: on the first hunk whose new side holds its lines, one of them added → packages/core/src/notes.ts#doubtsIn
    ├── treefy doubt → the change's doubts, each with its id; --drop <id> removes one settled since → apps/cli/verbs/doubt.ts#dropOf
    ├── The PR body → the doubts it holds, after its flags → packages/core/src/body.ts#parts
    └── The app reads them → GET /api/doubts, or the ones a snapshot page holds: only those its reviews hold → apps/local/snapshot.ts
          each your agent's mark, ~, at the first of its lines, its dashed edge in your agent's color down them, its why on hover (apps/local/app/shared/AgentCall.tsx#LineCall)
```

## The store

The home is the outermost repo around a folder, from `git rev-parse --git-common-dir`. A submodule's git folder under `<x>/.git/modules/` makes `<x>` the home, the first one being the outermost; otherwise the common dir's folder is the repo, which for a linked worktree is its main checkout. A submodule that keeps its git folder in its checkout, as adding an existing clone leaves it, is found by `--show-superproject-working-tree`, and its superproject's home is its home. So `treefy app` at a workspace's top and an agent in a submodule, or in a worktree of one under `worktrees/`, use the same store: `.git/treefy` in the home's git folder, which no commit or status shows.

Anchors' paths start at the home's root, which `treefy app` serves.

## A write

Four kinds of process write the store: the app's server, `treefy notes --resolve`, `treefy mcp` and `treefy doubt`, each reading a file whole, changing it and writing it whole. Each change of a session's file, the review file, the PR links and the doubts runs under the file's lock, `<file>.lock`, made only where none is (`wx`): a writer that finds one waits in steps of a few milliseconds, takes over a lock older than five seconds, whose writer died, and gives up after ten. Waiters take a dead writer's lock over one at a time: each holds `<file>.stale.lock` while it looks at the lock's age again and removes it, so a second waiter that found it old too never removes the lock the first then made. A lock's age is its own, never what it links to: a link to nothing left there is taken over too, never waited on forever. In one process the calls are synchronous, so two of its own never meet. A whole-file write with nothing read first (a tour, a pre-review, the active session) needs no lock: the last one wins, whole. The files keep their format, and the watcher passes over the locks.

## treefy notes

The session the app shows is the one `treefy notes` reads, so the person never passes an id: opening another session in the app, or a new one, points the agent there. A session is one JSON file in the store's sessions folder, named by its id, which an agent may be given whole; `--session <id>` reads another. A note says where it points, if anywhere, and the change it was written on, if any.

## Written as Markdown

````markdown
# <title>

<intro: optional Markdown>

## <step title>
at: <doc path> › <node label>
code: <path>[:<a>[-<b>] | #<symbol>]

<the step's words: Markdown>
````

The `at:` and `code:` lines are optional, each once, right under the step's heading; `at:` may name a doc alone. A fenced block is words, whatever its lines say, so a `##` in a code sample starts no step.

## Each anchor checked against the entry's review and the catalog

A doc is a tree doc of the review or of the catalog's flows, and a node label is one of its nodes' (the review's diff tree holds the removed nodes too). A file is one the review changed or one its head holds. An agent writes paths from its own repo's top: a path is the one that is it, else the one that ends with `/<path>`. Several that end with it are listed, to write one of them from the root; an exact path wins, so a path the top repo has is always the top repo's.

## A BTW note

Meant like Claude Code's `/btw`: a question on the side. The agent answers it briefly in the note's reply, changes nothing for it, touches no code, and carries on with the work it was doing. It keeps no change from approval, as a must-fix does, and `treefy notes` prints it as `(BTW)`.

## Where it was written

A note's places say what it is about, for the agent; where it was written says where you were, for you. Each place keeps it as it is added to the composer (a key, a menu, words picked), and the note as it is saved: the view, the change open and its mode, the doc and node picked, the file and hunk, the side and lines in Files, the Wizard's step, the PR, or, during one of the app's tours, the tour and its step; and the part in a few words, which the note shows. Pressing a place goes back there: the same route, kept as it was, never worked out again from what the place points at, so a note written in the middle of a review takes you back into that review, not to a file in Files you weren't reading. There, on Review's flows or in the Wizard, it goes on to the place itself: its lines brought a third down the pane by the list that draws them, however far off, and lit a moment; with no lines, the words it quotes, else its card; its change picked under its node first when that view doesn't list it, and a node picked and lit. A note from before kept none: it goes where it points, on its own change, so its lines open on that change's head side, where the file is, never on the working tree, which may not have it.

## Task cards: the first thing the reviewer reads, the same questions in the same places

````markdown
# <the task in a few words>

## What it does

<a line or two, 300 characters at most>

## Does it work

- proven: <what you saw work>: `<the command treefy proof ran, last on the line>`
- not proven: <what you could not try, and why>

## Needs you

- <a real question> → <what you do if they say nothing>

## Merge order

- after <branch>: <why>

## Reviews

- <which review>: <n> found, <n> fixed
````

With nothing to ask, Needs you says "Nothing."; with nothing to wait for, Merge order says "Any order.". Neither may be left out, so silence is never read as an answer. Reviews is asked of a deep change alone: must-read code in it, or over 400 lines of code to read that aren't one rule over many files (packages/core/src/card.ts#deep). A review that found more than was fixed says why after a second colon.

The Claude session is the one Claude Code names in its shell (`CLAUDE_CODE_SESSION_ID`), so a note can be brought back to the agent that wrote the change: `claude --resume <id>`, or `treefy notes --mine` in it.

## A proven line

A line is as good as the run behind it, and a run is of the code it ran on, not of a moment. treefy keeps the tree of the repo's files as they were, written through a copy of git's index so the index itself stays as it was. The run holds while a repo of the change has that same tree at its head, or one that differs from it only in `.md` files: writing the docs after the tests doesn't ask for the tests again. Any other commit makes it old. A workspace's tree holds its repos by their commits alone. So a run at its top is of no code treefy can name while one of them has changes, or commits, the workspace doesn't point at, and is old once one goes on; run each command in the repo it tests.

The commands of a line are the backticks it ends with, and any treefy ran: "`send` skips an empty batch: `pnpm test send`" names one command. With several, the line is as good as the worst of them. The same command in two repos, or in two folders of one, is two runs: it failed in `api` though it passed in `web` later. One word with spaces is run as a shell's line; several are a program and its arguments, as `treefy proof -- pnpm test` gives them.

## Doubts: where the agent was unsure as it worked, for the reviewer

`treefy doubt <file>:12-14 "I guessed five is the batch's size"` keeps the lines as the file reads them now, from the repo's top, and why. A doubt is matched by its words, not its line numbers: indents and blank lines don't count, so a later edit above it, a commit, or a worktree that becomes a branch keeps it in place. Its lines must be added by the change for the review to show it; on lines the change doesn't add, it is kept and shows once they are. The app shows it as your agent's mark, a dashed square with ~ and the agent's spark, at the first of its lines, which it tints; hovered, the mark says whose it is and why, as a call's does.
