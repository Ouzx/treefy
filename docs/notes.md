# Notes and tours

```tree
Legend: ① must read
Notes and tours: the person's review sessions for their agent, and the agents' walk through a change, pre-review and doubts for them, kept where the server and the CLI meet (apps/local/shared/notes.ts)
│     what every part reads of them, the MCP tools too, in the core (packages/core/src/notes.ts)
├── 1. ① The store → the outermost repo around a folder, a folder in its git folder → packages/core/src/git.ts#home
│   ├── sessions/<id>.json ... a review session: its notes, oldest first, its name, and when treefy notes last read it → apps/local/shared/notes.ts#notes, apps/local/shared/notes.ts#sessionFile
│   │     { name?, read?, notes } since version 2; version 1's, its notes alone, read as before, and as a session with none when it's emptied (apps/local/shared/clean.ts)
│   ├── sessions/active ...... the session the app shows, which treefy notes reads → apps/local/shared/notes.ts#active
│   ├── tours/<entry> ........ one tour each, the entry's id encoded as the file's name → apps/local/shared/notes.ts#tour
│   ├── prereviews/<entry> ... one pre-review each, kept as a tour is → apps/local/shared/notes.ts#prereview
│   ├── images/<name> ........ an image pasted into a note, under a random name, its type by its bytes → apps/local/shared/notes.ts#saveImage, apps/local/shared/notes.ts#imageAt
│   ├── lines/<entry> ........ what a branch's agent says of it for the merge order, one each ← see [[docs/tasks]] → apps/local/shared/notes.ts#changeTaskLine
│   ├── tasks.json ........... the branches linked by hand into one task: each, and the task's name → apps/local/shared/tasks.ts#joined ← see [[docs/tasks]]
│   ├── doubts.json .......... every doubt, the newest 500 → apps/local/shared/notes.ts#doubts
│   ├── answers.json ......... the answers agents keep to their flags, the newest 5,000
│   ├── linked.json .......... the repos linked to the project, by the first folder of the links into them (treefy link), and the ones dismissed in the app → apps/local/shared/links.ts#linkedRepos, apps/local/shared/links.ts#dismissedRepos
│   ├── notes.json ........... notes from before sessions, moved into the session "earlier" as a version 0 store opens → apps/local/shared/notes.ts#migrate
│   ├── cache/<version>/ ..... the server's copies of projects, reviews and PRs, by the version of its code; other versions' removed → apps/local/modules/repos/keep.ts#keep
│   ├── version .............. the store's format, 2: an older store migrated as treefy opens it, then stamped; a newer one read, never written → apps/local/shared/notes.ts#STORE, apps/local/shared/notes.ts#opened, apps/local/shared/notes.ts#writable
│   │     opened wherever treefy finds the store: every verb, the MCP server and the app's server (apps/local/shared/notes.ts#home)
│   │     opened again by a write once its file changed, so an app still running never writes a store a newer treefy stamped since
│   ├── Kept by treefy → what no change here uses any more: tours, pre-reviews, review messages from before (ADR-166), lines of the merge order and review copies of changes gone, doubts no change holds, sessions emptied, images no note holds, temp files a killed writer left → apps/local/shared/clean.ts#stale, apps/local/shared/clean.ts#prune
│   │     the link of a branch that's gone, so one made of that name again is its own task ← see [[docs/tasks]]
│   │     a change gone, as git tells it: a branch, worktree or commit no repo here has; a doubt, no branch or worktree adding its lines (packages/core/src/review/gone.ts#gone, packages/core/src/review/gone.ts#unheld)
│   │     a branch only origin's copy holds is not gone, nor a doubt on what it adds, as its review reads that copy (ADR-121)
│   │     nor is what a submodule not checked out just now holds, as on a commit from before it was added: its git folder is asked (packages/core/src/review/gone.ts#dirsOf)
│   │     git failing in one of the repos stops it, nothing deleted: what it couldn't read isn't gone
│   │     an image once no note holds it, open or resolved, and a day after it was pasted: a draft may hold it, or undo bring its note back (apps/local/shared/notes.ts#imagesHeld)
│   │     never marks, notes, the active session, linked repos, linked tasks or PR links ← see [[design/v3-managed]]
│   │   ├── treefy clean → a line each with why; --yes deletes them → apps/cli/verbs/clean.ts#cleanOf, apps/local/shared/clean.ts#prune
│   │   ├── The app's prune → once a run for each store, after a project in it answers: only what was last written over 30 days ago → apps/local/server.ts#serve, apps/local/shared/clean.ts#pruneOld
│   │   └── treefy remove → the store folder whole, the cache in it, after a y/N on a terminal or --yes; never a tree doc → apps/cli/verbs/clean.ts#removeOf
│   └── A write → whole or not at all: a temp file, renamed over the old one → apps/local/shared/notes.ts#putText
│         a change, read, made and written under the file's lock, so writers in other processes lose nothing → apps/local/shared/notes.ts#locked
│         a lock a dead writer left is taken over by one waiter at a time, under a second lock, so two never both get in
├── 2. Review sessions: the person to their agent
│   ├── 1. Written where you read, in a small box, or in the window that lists them → POST /api/notes → apps/local/modules/notes/notes.routes.ts#notesRoutes, apps/local/app/modules/session/NoteBox.tsx#NoteBox, apps/local/app/modules/session/Session.tsx#Dock
│   │     on one place or several (a node, a change, lines of a file, a doc, a PR, what a PR says, the words picked there), or on nothing: a question written straight in; several places in the window alone
│   │     each says what it asks: a must-fix, which keeps its change from approval while open, whichever session it's in, a question, an FYI, or a BTW, a side question the agent answers in passing without changing anything (apps/local/app/store.ts#nextKind, apps/local/app/types.ts#NoteKind)
│   │     on lines, Suggest a fix, on the window's field, edits them as they should read, and the note carries the fix: the lines as they read, and as edited (apps/local/app/modules/session/Session.tsx#Dock)
│   │     a note on lines the change took out has what they said, as the number there is the next line's, and offers no fix (apps/local/app/shared/Hunk.tsx#dragLines, apps/local/app/shared/lines.ts#pin, packages/core/src/notes.ts#codeAt)
│   │   ├── Its images → pasted, or dropped anywhere, into the note being written or a new one there, each kept by the server as it comes, small under the words with a way out → POST /api/notes/image → apps/local/shared/notes.ts#saveImage, apps/local/app/modules/session/Images.tsx#Images, apps/local/app/modules/session/Session.tsx#SessionDock
│   │   │     several, or one alone with no words; PNG, JPEG, GIF or WebP by its bytes, 10 MB at most, anything else refused in words; a spreadsheet's cells paste as words
│   │   │     large in a dialog at a press, Esc back; edited with its note, and there again when its delete is undone
│   │   │     what's unsent in the window is one record, its words, images, suggested fix, places, what it asks and the change it's for, there after a fold or a reload, apart for each project; in a box, by its place; a sent note's edit too, for as long as the note is open (apps/local/app/modules/session/draft.ts#composer, apps/local/app/modules/session/draft.ts#editNote)
│   │   │     what you write while a note is saved stays in the field, the next note's (apps/local/app/modules/session/Session.tsx#Dock)
│   │   │     the change it's for is its last place's, else the one its words began on; written on while another is on screen, the window says which (apps/local/app/modules/session/draft.ts#placed)
│   │   │     a snapshot page has no server to keep one, and says so
│   │   ├── On what a PR says → its description, in the corner of Review, the Wizard and Diff: words picked there, a node of a tree in it, or by F with none picked and the corner open the whole, but in Review, where F is the node's → packages/core/src/notes.ts#Anchor, apps/local/app/modules/review/PrText.tsx#textInView
│   │   │     which PR, and its repo in a workspace
│   │   │     in the note's words "Diff › #7 description" (apps/local/app/shared/from.ts#placeWords)
│   │   │     the way back opens the corner and lights the words; a note left on a review message, which a change had before, opens the PR's own (ADR-166) (apps/local/app/modules/find/FindBar.tsx#showText)
│   │   ├── A BTW note → a side question → packages/core/src/notes.ts#NoteKind, apps/local/app/store.ts#nextKind
│   │   ├── Where it was written → the note, and each place as it's added, keep where in the app it was: the view and what it showed, or a tour's step, and the part in words → packages/core/src/notes.ts#NoteFrom, apps/local/app/store.ts#fromHere, apps/local/app/shared/from.ts#fromRoute
│   │   │     the view, the change and its mode, the doc and node, the file and hunk, the side and lines, the Wizard's step, the PR; never Files' search
│   │   │     the view each of the app's tabs, Diff's too, or a tour (apps/local/app/shared/from.ts#VIEWS)
│   │   │     in words, as the note shows it: "Review › Hold › hold.ts 37–48", "Wizard › step 3", "Diff › pour.ts", "Tour › The app › step 4"
│   │   │     the app's to go back to, then to the place itself there, its lines lit (apps/local/app/modules/find/FindBar.tsx#showPlace); the agent reads where the note points, as before (packages/core/src/notes.ts#noteText)
│   │   └── Not a note → 400, nothing saved → apps/local/modules/notes/notes.routes.ts#flaw
│   │         a key it doesn't know, a session or path out of bounds, no date, a text or a quote too long, over twenty places, a kind it doesn't know,
│   │         an image by anything but a name the server gave, a suggestion not on lines of a file, a place in the app with a view, a pick or words it doesn't know or out of bounds, an ask that is anything but true (the app's own words, packages/core/src/notes.ts#ReviewNote); not sent as JSON → 415
│   │         the views it knows the app's, Diff's too, and the tours (apps/local/modules/notes/notes.routes.ts#WRITTEN_IN)
│   ├── 2. Saved by id in its session: a new one added, a known one replaced whole → apps/local/shared/notes.ts#saveNote
│   │     a reply its agent left on it stays, which the page doesn't send, and the note is marked edited: the person's answer, for the agent to act on (apps/cli/verbs/ready.ts#waits)
│   │     resolved in the app, or opened again, only that changes, as the file holds the note under its lock: an agent's reply written since stays → POST /api/notes/resolve (apps/local/shared/notes.ts#setResolved, apps/local/app/types.ts#resolvedAs)
│   ├── 3. The session shown is the agent's → a new one, or one resumed, moves the pointer: PUT /api/sessions/active → apps/local/shared/notes.ts#activate
│   │     named by a double-click on its name in the window, Enter keeping it, Esc leaving it; never F2, the settings': PUT /api/sessions/name (apps/local/shared/notes.ts#renameSession, apps/local/modules/notes/notes.routes.ts)
│   │     the name in the window, its list and treefy notes --sessions; at most 80 characters, none taking it away
│   ├── 4. treefy notes → the open notes of the session the app shows, as Markdown, each with what it asks, its places, the words quoted, its images' paths to open and a suggestion as a diff, and the session's file → apps/local/shared/notes.ts#listing, packages/core/src/notes.ts#noteText
│   │     on the description of PR app #7, so the agent knows which text to change (packages/core/src/notes.ts#placeText)
│   │     an image as "Image to open: <its whole path>", in --mine, --json, treefy next, treefy mcp's notes and the copied prompt too (apps/local/shared/notes.ts#forAgent)
│   │     --session names another, one that isn't there refused; --all every one, --json as JSON, --sessions lists them (apps/cli/verbs/notes.ts#sessionsFor, apps/local/shared/notes.ts#sessionList)
│   │     each session it lists marked read, where the store can be written, so a note edited after says so: (edited since you read it) (apps/local/shared/notes.ts#markRead, apps/cli/verbs/notes.ts#notesText)
│   │     --mine: the open notes on every change whose line in the merge order this Claude session wrote, or a branch of its task with none of its own, whichever review session they're in (apps/cli/verbs/notes.ts#mineText)
│   ├── 5. ① Acted on → treefy notes --resolve <id> --reply <what was done> → apps/local/shared/notes.ts#resolveNote
│   │     one an agent resolved with its reply already → refused, saying that reply, so a second agent handed the same note doesn't write over it
│   │     or a suggestion applied from the app: written into the worktree's file while those lines read as it expects, else 409,
│   │     the note resolved, the app's words its reply where it has none; Ctrl or ⌘+Z takes both back, the agent's reply kept → POST /api/suggestion (apps/local/modules/files/worktree.ts#worktreeFile, apps/local/shared/notes.ts#noteById, apps/local/app/modules/session/Session.tsx#Suggested)
│   │     a CRLF file's lines read without their \r, and written back with the file's own line end (apps/local/modules/files/files.routes.ts#filesRoutes)
│   │     a file that isn't UTF-8 refused, to apply by hand; one already applied, 409, so a second press never adds its lines again
│   │     written whole or not at all, its mode kept; through a link, into the file it names in its worktree, the link kept; never in git's own folder, a worktree's .git file included, named straight or through a link; else 400 (apps/local/modules/files/files.routes.ts#filesRoutes)
│   ├── One note by itself → read, answered and left open, changed, deleted, or left for another agent
│   ├── 6. The app shows each note with its reply, read again while the window is open → GET /api/sessions, GET /api/notes; DELETE removes one
│   │     with the sessions, what each one's notes ask of each change, their words left out, for whose turn it is (apps/local/shared/notes.ts#asked, apps/local/app/types.ts#askedIn)
│   │     of two reads the newer stands, and one asked for before you wrote a note or turned to another session changes nothing (apps/local/app/store.ts#loadNotes); not read, the window says so, with a way to try again
│   │     a snapshot page keeps its sessions in the browser, in memory where it has no storage (apps/local/app/source.ts#snapshot)
│   │     ⇧T goes back where the next open note was written, in the order written, and says what it asks (apps/local/app/modules/session/Session.tsx#nextNote)
│   │     its places under its header, each by where it was added, a press going back there: the same view, change and pick, or the tour's step;
│   │     a note on none by where it was written (apps/local/app/modules/session/Session.tsx#goBack, apps/local/app/shared/from.ts#routeOf)
│   │     one from before that goes where it points, on its own change: lines in Files on that change's head side, never a working tree
│   │     that may not have them; a node to its review (apps/local/app/shared/from.ts#placeRoute, apps/local/app/modules/files/Viewer.tsx#Viewer)
│   │     resolved or deleted in the app, Ctrl or ⌘+Z brings it back: open again, or as the store held it when deleted, a reply written since in it (apps/local/app/modules/session/Session.tsx#Item, apps/local/app/store.ts#step, apps/local/app/store.ts#dropNote)
│   │     a sent note edited back: to the composer as a draft, its words, places, kind and fix as they were, sent again in its place (apps/local/app/store.ts#editing)
│   │     marked edited when the agent read the session since, so treefy notes hands it over again; one the agent resolved stays, 409, a new note going instead (apps/local/shared/notes.ts#saveNote)
│   │     the window resized from its right and bottom edges and their corner, its size kept in this browser, within the window (apps/local/app/modules/session/size.ts#fitSize)
│   └── 7. Copied as one prompt, for an agent that can't run treefy notes → apps/local/app/modules/session/Session.tsx#asPrompt, apps/local/app/modules/session/Session.tsx#Dock
├── 3. Tours: the agent to its reviewer
│   ├── 1. Written as Markdown → treefy tour --write <tour.md>, or --write - on stdin, no file first → packages/core/src/notes.ts#tourFor, apps/cli/treefy.ts
│   │   ├── Each anchor checked against the entry's review and the catalog → a tree doc, a node by its label, a file
│   │   └── Any problem → every one listed, nothing saved
│   ├── 2. Saved under its entry → apps/local/shared/notes.ts#saveTour
│   ├── 3. One step, or the whole → read, and written again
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
└── 5. Doubts: where the agent was unsure as it worked, for the reviewer → treefy doubt <file>:<first>[-<last>] <why> → apps/cli/verbs/doubt.ts#doubtOf
    ├── The lines kept as they read, so it follows them from the uncommitted changes to the branch and its PR → apps/local/shared/notes.ts#saveDoubt
    ├── In a change: on the lines that read as its own, one of them added, and of several the one it was said on → packages/core/src/notes.ts#doubtsIn, packages/core/src/notes.ts#amongIts
    │     told by what stood around it, wherever it moves; where that doesn't tell, nowhere, never a guess (ADR-168)
    ├── Its lines edited → named once by treefy next and treefy ready, till it's said again or dropped → apps/cli/verbs/ready.ts#lostIn
    ├── One doubt → its words or its place changed, or taken away once it's settled
    ├── The PR body → the doubts it holds, after its flags → packages/core/src/body.ts#parts
    └── The app reads them → GET /api/doubts, or the ones a snapshot page holds: only those its reviews hold → apps/local/snapshot.ts
          each your agent's mark, ~, at the first of its lines, its dashed edge in your agent's color down them, its why on hover (apps/local/app/shared/AgentCall.tsx#LineCall)
```

## The store

The home is the outermost repo around a folder, from `git rev-parse --git-common-dir`. A submodule's git folder under `<x>/.git/modules/` makes `<x>` the home, the first one being the outermost, and so does one under `<x>/.git/worktrees/<name>/modules/`, where a submodule checked out in a worktree of `<x>` has its own, which goes with that worktree. Otherwise the common dir's folder is the repo, which for a linked worktree is its main checkout; where that dir isn't a `.git`, as a bare clone's worktree or `--separate-git-dir` has it, the repo is the folder checked out, its store still in the common dir. A submodule that keeps its git folder in its checkout, as adding an existing clone leaves it, is found by `--show-superproject-working-tree`, and its superproject's home is its home. So `treefy app` at a workspace's top and an agent in a submodule, or in a worktree of one under `worktrees/`, use the same store: `.git/treefy` in the home's git folder, which no commit or status shows.

Anchors' paths start at the home's root, which `treefy app` serves.

## answers.json

Each by its flag's id and the piece of work it's said in, till the PR's body gives it (apps/local/shared/notes.ts#answers, apps/local/shared/notes.ts#changeAnswers); what an answer holds for is in [[docs/agents#Flags and their answers]]. It goes with that work: a branch that's gone, or, on the integration branch, a commit no checkout is at any more (packages/core/src/review/gone.ts#gone, apps/local/shared/clean.ts#stale).

## A write

Several processes write the store, the app's server, `treefy mcp` and each command that writes, each reading a file whole, changing it and writing it whole. Each change of a session's file, the review file, the PR links, the doubts, the answers and one step of a tour or a pre-review (apps/local/shared/notes.ts#changeTour) runs under the file's lock, `<file>.lock`, made only where none is (`wx`, apps/local/shared/notes.ts#hold): a writer that finds one waits in steps of a few milliseconds, takes over a lock older than five seconds, whose writer died, and gives up after ten. Waiters take a dead writer's lock over one at a time: each holds `<file>.stale.lock` while it looks at the lock's age again and removes it, so a second waiter that found it old too never removes the lock the first then made. A lock's age is its own, never what it links to: a link to nothing left there is taken over too, never waited on forever. A writer that lives but stood still that long, as while the computer slept, finds its lock taken over as it comes to write: it writes nothing and says so (apps/local/shared/notes.ts#inTurn), since what it read is old. In one process the calls are synchronous, so two of its own never meet. A whole-file write with nothing read first (a whole tour or pre-review, the active session) needs no lock: the last one wins, whole. A file that isn't JSON any more, as a disk that failed leaves one, is named by its path in the error and never written over (apps/local/shared/notes.ts#got). The files keep their format, and the watcher passes over the locks.

## treefy notes

The session the app shows is the one `treefy notes` reads, so the person never passes an id: opening another session in the app, or a new one, points the agent there. A session is one JSON file in the store's sessions folder, named by its id, which an agent may be given whole; `--session <id>` reads another. A note says where it points, if anywhere, and the change it was written on, if any.

## One note by itself

`treefy note` (apps/cli/verbs/notes.ts#note), a note by its id. `note set <id> --resolve --reply` is what `notes --resolve` does. `--reply` alone leaves the note open, for an answer that asks back, and marks nothing as edited; on one resolved with a reply it's refused, as a second `--resolve` is, that reply kept (apps/local/shared/notes.ts#replyNote); `treefy notes` then prints the reply under it. Its text and its kind change as an edit in the app does, while it's open.

`note add` writes one in the session the app shows, on the change here, its places checked as a tour's are (apps/cli/verbs/tour.ts#placesOf). `treefy notes --resolved` lists the resolved ones, with their replies.

## Written as Markdown

````markdown
# <title>

<intro: optional Markdown>

## <step title>
at: <doc path>#<node label>
code: <path>[:<a>[-<b>] | #<symbol>]

<the step's words: Markdown>
````

The `at:` and `code:` lines are optional, each once, right under the step's heading; `at:` may name a doc alone, and `<doc path> › <node label>`, as flags print it, reads the same. A fenced block is words, whatever its lines say, so a `##` in a code sample starts no step.

## Each anchor checked against the entry's review and the catalog

A doc is a tree doc of the review or of the catalog's flows, and a node label is one of its nodes' (the review's diff tree holds the removed nodes too). A file is one the review changed or one its head holds. An agent writes paths from its own repo's top: a path is the one that is it, else the one that ends with `/<path>`. Several that end with it are listed, to write one of them from the root; an exact path wins, so a path the top repo has is always the top repo's.

## A BTW note

Meant like Claude Code's `/btw`: a question on the side. The agent answers it briefly in the note's reply, changes nothing for it, touches no code, and carries on with the work it was doing. It keeps no change from approval, as a must-fix does, and `treefy notes` prints it as `(BTW)`.

## Where it was written

A note's places say what it is about, for the agent; where it was written says where you were, for you. Each place keeps it as it is added to the composer (a key, a menu, words picked), and the note as it is saved: the view, the change open and its mode, the doc and node picked, the file and hunk, the side and lines in Files, the Wizard's step, the PR, or, during one of the app's tours, the tour and its step; and the part in a few words, which the note shows. Pressing a place goes back there: the same route, kept as it was, never worked out again from what the place points at, so a note written in the middle of a review takes you back into that review, not to a file in Files you weren't reading. There, on Review's flows or in the Wizard, it goes on to the place itself: its lines brought a third down the pane by the list that draws them, however far off, and lit a moment; with no lines, the words it quotes, else its card; its change picked under its node first when that view doesn't list it, and a node picked and lit. A note from before kept none: it goes where it points, on its own change, so its lines open on that change's head side, where the file is, never on the working tree, which may not have it.

## One step, or the whole

`treefy tour` prints the whole, each path from the root, and `treefy tour set` takes it back (packages/core/src/notes.ts#tourText). A step goes by its title, or its number: `get`, `add`, `set`, `move` and `delete` take one alone (apps/cli/verbs/tour.ts#stepsOf, packages/core/src/notes.ts#stepIn). Only the step given is checked, so an old one whose place is gone stops nothing: it's said. A pre-review's steps the same, by `treefy prereview`. Deleted whole, its file goes (apps/local/shared/notes.ts#dropFile).

## Doubts: where the agent was unsure as it worked, for the reviewer

`treefy doubt <file>:12-14 "I guessed five is the batch's size"` keeps the lines as the file reads them now, from the repo's top, and why. A doubt is matched by its words, not its line numbers: indents and blank lines don't count, so a later edit above it, a commit, or a worktree that becomes a branch keeps it in place. Of several places that read the same, it keeps to its own: with it are kept the three lines on each side, how many of those its nearest twin had too, and, where a twin had them all, which of them it was. It is where most of them still are, half at least and more than any twin had (packages/core/src/notes.ts#amongIts). One said before that has its line alone, and goes to the nearest. Its lines must be added by the change for the review to show it; on lines the change doesn't add, it is kept and shows once they are. The app shows it as your agent's mark, a dashed square with ~ and the agent's spark, at the first of its lines, which it tints; hovered, the mark says whose it is and why, as a call's does.

## One doubt

`treefy doubts` lists the change's, each with its id (apps/cli/verbs/doubt.ts#doubtOf); `treefy doubt set <id>` changes its words, or with `--at` its place, read again as the file is now (apps/local/shared/notes.ts#changeDoubt); `treefy doubt delete <id>` removes it (apps/cli/verbs/doubt.ts#dropOf).
