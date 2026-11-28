# The web UI

```text
The web UI: review a change by its flows in a browser, from a local server or a snapshot page (web/app/main.tsx, web/app/index.html)
├── 1. treefy web [--port N] [--no-open] → the outermost repo around here, and the ones connected before, on 127.0.0.1:8733, opened in the browser → cli/treefy.ts
│     a submodule's or a worktree's workspace, where the agents' notes and tours meet the app's (src/git.ts#home)
│     bun web/server.ts --repo <path> serves the one around <path>
│   ├── no build made from the code as it is → the UI's packages installed and built into web/dist → web/server.ts#ensureBuild, web/build.ts#build
│   │     none yet, or one from before a pull changed the app: each build stamped with a hash of what it's made from (web/build.ts#source, web/build.ts#fresh)
│   ├── the server → the build, and an API over git through the core; each repo its own store, reviews and PRs → web/server.ts#serve
│   │     each route but /api/projects names its repo, project=<name>; a name it doesn't serve → 400 or 404
│   │     a project, a review and the PRs answered at once from what it built last, a build behind it; after=<tag> waits for that build, 204 when the same (web/server.ts#keep)
│   │     every answer's tag in x-treefy-tag; an ask after a tag builds anew when nothing is building, so a change since shows
│   │     an ask while one builds waits for the build after it, as that one read the repo before the change the page was told of
│   │     the copies kept on disk too, under the code's version, so a server started later answers at once ← see [[docs/notes]]
│   │     each repo's project, then each review it lists and its PRs, read ahead when it starts or is connected
│   │     a commit's subject and a PR's title as GitHub shows them, their :shortcodes: as emoji (web/emoji.ts#emojify, web/emojis.json, web/lanes.ts, web/code.ts)
│   │   ├── /api/projects ... the repos it serves, the one it started with first; two of one name told apart by a number → web/server.ts#serve
│   │   │     POST connects the repo whose top folder holds a folder, a submodule as itself; a folder in no repo → 400
│   │   │     or a GitHub link: gh clones its repo once into $XDG_DATA_HOME/treefy/repos, else ~/.local/share/treefy/repos, then connects it
│   │   │     /api/pick opens the OS's own folder dialog and gives the folder picked, null when closed, 501 with none
│   │   │     DELETE disconnects one, never the one it started with
│   │   │     the list kept for you outside any repo, written whole: repos.json in $XDG_CONFIG_HOME/treefy, else ~/.config/treefy
│   │   ├── /api/project .... where HEAD is, the catalog, and what there is to review → web/data.ts#project
│   │   │     its folder, its GitHub page when origin is there (web/data.ts#github), and the worktree each branch is checked out in
│   │   │     git status read without writing the index, so an agent's add or commit there never meets git's lock
│   │   ├── /api/review ..... a commit's made once and kept for good, a branch's or a worktree's made again behind the one kept
│   │   │     a worktree of this repo or a submodule only, as any entry a route names: a link in a doc can't name another repo's folder (src/review.ts#targetOf)
│   │   ├── /api/events ..... a stream naming each repo as git or a tracked file changes in it, watched while a page listens → web/watch.ts
│   │   ├── /api/file ....... a file on one side of a review, or in the working tree → web/data.ts#file
│   │   ├── /api/log ........ the commits that changed a path → web/data.ts#log
│   │   ├── /api/files ...... every file the repo tracks, its submodules' too, at most 50,000, and whether there were more → web/code.ts#files
│   │   ├── /api/grep ....... the lines that hold a pattern, by git grep: a string or a regular expression, words, case, some paths → web/code.ts#grep
│   │   │     in the working tree, its submodules too, or each repo of a review at a side, a worktree's untracked files too
│   │   │     at most 50 hits a file and 1,000 in all, a long line cut around its match, and whether there were more; a bad pattern → 400
│   │   ├── /api/defs ....... where a name is defined: the lines git grep -w turns up that the core's finder reads as one → web/code.ts#definitions
│   │   │     the file asked from first, then its neighbors; at most 10, read from 20 files, each its first 120 lines (src/symbols.ts#symbolLines)
│   │   ├── /api/blame ...... who last changed each line, by git blame -w -M -C, the commits .git-blame-ignore-revs names skipped → web/code.ts#blame
│   │   │     in the working tree, a submodule's file in its own repo, on a side of a review, or at a commit: the blame before a change (web/code.ts#repoOf)
│   │   │     each commit with what it says, who and when, and the commit before it; at most 20,000 lines
│   │   ├── /api/history .... the commits that changed some lines, by git log -L, followed as they move; or a symbol's lines → web/code.ts#history
│   │   │     a symbol's lines as the core finds them where the log starts: a side of a review, else HEAD; at most 50, newest first
│   │   │     each commit read as /api/log reads them (web/data.ts#commits, web/data.ts#FORMAT)
│   │   ├── /api/commits .... history search: the commits whose added or removed lines held some words, by git log -G → web/code.ts#commitsWith
│   │   │     or whose message did, by --grep in any case; in some paths; the words as written, newest first, at most 50
│   │   ├── /api/sessions ... every review session, and the one the agent reads; PUT points it at another → web/notes.ts#activate
│   │   ├── /api/notes ...... a session's notes; POST saves one, checked whole; DELETE removes one → web/server.ts#flaw ← see [[docs/notes]]
│   │   ├── /api/tour ....... the tour an agent wrote for an entry → web/notes.ts#tour
│   │   ├── /api/prs ........ the PRs gh lists and the branches with none, read again behind the graph kept a minute on → web/prs.ts#prGraph, web/server.ts#serve
│   │   │     a PR stacked on the one whose head is its base; never one into the base, nor round a loop of bases
│   │   ├── /api/lanes ...... where the work stands: the base's newest commits, and each branch against it, as git log --graph has them → web/lanes.ts#lanes, web/server.ts#serve
│   │   │     where it left the base, how far ahead and behind, the branch whose tip it was built on, its worktree; the thirty with the newest commits
│   │   │     the base as the PRs read it (web/prs.ts#baseOf); kept as a project is, and read ahead with the PRs
│   │   ├── /api/picks ...... a branch's own commits since its base, oldest first, along its first parents, to pick from; none outside the repo's top → web/data.ts#commitsOf, web/server.ts#serve
│   │   ├── /api/interdiff .. what a branch's files changed between two of its heads, and the lines that came only with its base → web/server.ts#serve
│   │   ├── /api/hunk ....... POST undoes a worktree's hunk, or applies it back, while its file reads as the review read it, else 409 → web/server.ts#applyHunk
│   │   │     git apply on just that hunk; a modified text file of a worktree only (web/server.ts#isHunk, web/server.ts#sameHunk)
│   │   │     it and /api/suggestion write in this workspace alone, a worktree of another repo refused (web/server.ts#inside)
│   │   ├── /api/suggestion . POST applies a note's suggested fix to its worktree's file, or undoes it, while those lines read as it expects ← see [[docs/notes]]
│   │   │     written in place, its mode and any link to it kept; a link out of its worktree, or a path in git's own folder, named straight or through a link, refused (web/server.ts#serve)
│   │   │     each with its checks rolled up, its reviews' decision and what GitHub says of merging it; a failing check's run linked when it's a web page (web/prs.ts#checksOf)
│   │   │     each branch here with its tip and its newest commit's date; gh run with its arguments as a list, its refusal in its own words (web/prs.ts#gh)
│   │   │     before any PR, each live branch here meets the base, and the ten newest each other, in git's merge-tree: what conflicts, and in which files (web/prs.ts#clash)
│   │   │     the repo's merge method, as GitHub's own button picks it, and each PR's auto-merge once on (web/prs.ts#methodOf)
│   │   │     a branch with no PR on the one whose tip, now or before it moved on, is the nearest under its own, as reflogs say; so a stack outlives its parent moving on
│   │   │     not the commit it was made from or reset to, nor one it left by a reset, on it or by git branch -f, switch -C or update-ref; reset below where it was made, it's the bottom of the one it was cut from (web/prs.ts#held)
│   │   │     one stacked on a branch here that moved on since is marked for a restack; each names its worktree (web/prs.ts#worktrees)
│   │   ├── /api/links ...... the links drawn between PRs; POST draws one, DELETE removes it → web/notes.ts#saveLink
│   │   ├── /api/prs/merge .. auto-merge on for an open PR, with the method you confirmed, for the head you saw: gh pr merge --auto → web/prs.ts#merge
│   │   │     a draft, one merged or closed, or a head that moved since → 409; gh's own refusal → 502, in its words
│   │   │     an action is a POST of JSON only, so another site's page can't send one; each refusal says why (web/prs.ts#Refusal)
│   │   │     one repo's actions run one at a time, so two at once can't undo each other's rebase (web/prs.ts#act)
│   │   ├── /api/prs/restack  a stack whose parent here moved on, rebased with --update-refs at each of its worktrees, bottom up → web/prs.ts#restackPlan, web/prs.ts#restack
│   │   │     {"dry": true} says each rebase, where, and the branches that move with it, and gives a tag; only that tag runs it, else 409 (web/prs.ts#actNow)
│   │   │     each replays every commit it holds past where it met the one below, the newest of them that one's tip held, so none of its own is dropped
│   │   │     a branch checked out nowhere rebases in a worktree made for it, removed after; a branch name as git takes one, never one it expands
│   │   │     a worktree with uncommitted changes → 409, nothing moved; a conflict stops it, the rebase aborted, the files named; nothing pushed
│   │   │     each worktree read without writing its index, for this and for clean up, so an agent's commit there never meets git's lock
│   │   ├── /api/prs/cleanup  the branches here whose PRs merged, and their worktrees, deleted, after a dry run the same way → web/prs.ts#cleanupPlan, web/prs.ts#cleanup
│   │   │     never a branch other PRs merge into: a release PR's dev, a back-merge's main; its rules above it (web/prs.ts)
│   │   │     kept, with why: one an open PR still comes from, your own checkout's, one holding a commit the merged head didn't, or with uncommitted changes
│   │   └── /api/prs/checkout an open PR whose branch isn't here, checked out by gh pr checkout in worktrees/wt-<repo>-pr-<n>, after a dry run → web/prs.ts#checkoutPlan, web/prs.ts#checkout
│   │         that folder ignored there through the repo's own .git/info/exclude when git doesn't ignore it yet; then its branch is here, reviewed as any other
│   └── another machine's or another site's request → refused: 127.0.0.1 only, its own Host, same-origin; no path leaves the repo (web/data.ts#safe)
├── 2. a snapshot page → the built app and a repo's data in one HTML file, with no server → web/snapshot.ts
│     every review, the files they read, the tree docs' history and the PRs; home and temp paths written as ~
│     the build's page that holds all in one script, its code colored on the page's own thread: no server to load a worker or a grammar from
├── 3. the app reads through one Source → the server's API, or the snapshot the page holds → web/app/source.ts, web/app/types.ts
│     a copy the server kept shows at once, and the one built behind it replaces it when it differs (web/app/source.ts#api)
│     a change the server tells has the project, the review on screen and the notes asked for again (web/app/store.ts#listen)
│     and, whatever the view, every other branch's and worktree's review read here, a pass at most every three seconds, so none stays as it was
│   ├── where it stands → the view, the change, the selection, each move a step back and forward retrace; settings, review marks, flag answers and the project open last kept in this browser; a project's reviews and tours never shown in another → web/app/store.ts
│   ├── the shell → the project and change switchers, the tabs, ⌘K, settings and the shortcuts, Alt+← and Alt+→ among them → web/app/ui/Shell.tsx
│   │     the project switcher connects a folder's repo by its absolute path, a folder picked in the system's dialog or a GitHub link, the reason shown in place when refused, and disconnects one
│   │     GitHub's letters: t filters the files, . opens VS Code, b blames in Files; the theme turns from its button or the box (web/app/ui/Files.tsx#filterFiles)
│   ├── the box → ⌘K: your recent places and commands first; any view, change, flow, node, file or command a few keys away → web/app/ui/Palette.tsx#Palette
│   │     > commands, each with its key; @ the open file's symbols; # symbols anywhere; : a line; a number a PR; ? the prefixes; Tab cycles them (web/app/lib/box.ts#read, web/app/lib/box.ts#cycle)
│   │     the scopes in Tab's order, each with its prefix (web/app/lib/box.ts#Scope, web/app/lib/box.ts#SCOPES)
│   │     # matches the symbols tree docs name as you type, and asks the server where a whole name is defined
│   │     your recents kept in this browser, a project's own, the newest first, eight at most (web/app/lib/box.ts#remember)
│   │     contents:, message: and path: search the history, as Sublime Merge does, each commit opening its review (web/app/lib/box.ts#historyOf)
│   │     a file's outline: a Markdown file's headings, else its definitions as the core finds them (web/app/lib/box.ts#outlineOf, src/symbols.ts#symbols)
│   │     its commands reach into the views it opens, imports and all (web/app/ui/Palette.tsx)
│   │     a bell: while the tab is open, the PRs and the notes read every 20 seconds; an agent's new commits, a check that starts failing or an answer to a note chime and notify (web/app/ui/Prs.tsx#TurnBell)
│   │     what's news between two reads (web/app/lib/prs.ts#turns, web/app/lib/prs.ts#answered); its own two falling notes (web/app/lib/sound.ts#SOUNDS); the browser asked to notify only on a press of the bell
│   ├── Overview → what's next: every branch, worktree and PR in an inbox, by whose move it waits on; the repo's health, a small atlas → web/app/ui/Overview.tsx
│   │   ├── the inbox → your turn, the agent's, ready to merge, in progress and merged lately, each row saying why and offering what's next → web/app/lib/inbox.ts#sortOf
│   │   │     yours: ready, or new since you looked; the agent's: a must-fix open or changes requested, or what keeps an approved one from merging
│   │   │     ready to merge: approved here or on GitHub, or every change reviewed, its checks passing or running; merged lately: while its branch is here, else a week
│   │   │     Merge when ready only for the head GitHub would merge: the one the review here read, unless GitHub approved it (web/app/lib/prs.ts#headOf)
│   │   │     in progress: with no verdict and nothing looked at as it is, a draft, uncommitted changes or a commit in the last five minutes (web/app/lib/inbox.ts#WRITING)
│   │   │     each branch and worktree here with its PR, then each PR with none (web/app/lib/inbox.ts#rowsOf); the empty sections folded into a line (web/app/lib/inbox.ts#groupOf)
│   │   │     a change the server tells reads its rows' reviews again, a pass at most every three seconds, so an agent writing fast isn't a rebuild a second (web/app/store.ts#listen)
│   │   │     and the PRs, as often (web/app/ui/Overview.tsx#Overview)
│   │   │     Merge when ready, Clean up and Review in a worktree go through the PR side's confirms (web/app/ui/Prs.tsx#askMerge, web/app/ui/Prs.tsx#askCleanup, web/app/ui/Prs.tsx#askCheckout)
│   │   │     no Clean up offered for a branch other PRs merge into (web/app/lib/inbox.ts#Change)
│   │   │     and the rest of its file, its imports among them (web/app/lib/inbox.ts)
│   │   │     a change the server tells reads the rows' reviews and the PRs again (web/app/store.ts#reread, web/app/ui/Prs.tsx#readPrs)
│   │   ├── where work stands → the base and a lane for each branch ahead of it, or with uncommitted changes, git log --graph on its side → web/app/ui/Lanes.tsx#LaneGraph
│   │   │     each leaving the base where they part, or the tip of the branch it was built on; how far ahead and behind beside its name
│   │   │     its tip in its inbox section's color, the section beside it with why; a dashed ring that turns for its uncommitted changes
│   │   │     the lane under the pointer lit and the rest dimmed; pressed, it opens its review; read again as the server tells a change
│   │   │     a lane there for uncommitted changes alone stands for its worktree: its section, its review read ahead and opened (web/app/lib/inbox.ts#laneEntry)
│   │   │     and the rest of its file, its imports among them (web/app/ui/Lanes.tsx)
│   │   └── read ahead on intent → a row the pointer rests on 65 ms has its review read, as instant.page waits, so pressing it opens at once; leaving first cancels it → web/app/lib/intent.ts#intent
│   │         one pointer for the page: resting on another row waits its time again, for that one only (web/app/lib/intent.ts#pointer, web/app/lib/intent.ts#REST)
│   │         the inbox's rows, the lanes' and the recent commits', each through the one read a review has (web/app/store.ts#loadReview)
│   ├── Review → the change, its progress, and three ways to read it → web/app/ui/Review.tsx#ReviewView, web/app/ui/Review.tsx#Workspace
│   │     and the rest of its file, its imports among them (web/app/ui/Review.tsx)
│   │     a stacked branch's review opens under its stack, from the bottom up, each with its state; Shift+J and Shift+K open the one above or below (web/app/ui/Prs.tsx#PrStack, web/app/lib/prs.ts#stackOf)
│   │   ├── flows → four panels, the flow driving the changes; the line between the flow and the changes drags → web/app/ui/Review.tsx#Panels
│   │   │   ├── the root tree → every tree doc, the ones the change touches lit; a tree is reviewed once all under it is → web/app/ui/Review.tsx#RootPane
│   │   │   │     in the root tree's order, each with what it attaches (web/app/ui/Review.tsx#docRows, web/app/ui/Review.tsx#subtree), then the code no node explains (web/app/ui/Review.tsx#LOOSE)
│   │   │   ├── the flow → its tree; a node pressed is picked, its section and flags open under it on § → web/app/ui/Review.tsx#FlowPane
│   │   │   │     a section read as text, or as its diff (web/app/ui/Review.tsx#Section)
│   │   │   │     its progress with a check for all of it (web/app/ui/Review.tsx#DocState), and a legend of the dots, checks and colors (web/app/ui/Tree.tsx#Legend)
│   │   │   ├── the changes → what the picked node explains, else the flow's, a file's or all; the code it names when none changed → web/app/ui/Review.tsx#ChangesPane
│   │   │   │     each change names the nodes that explain it once a name, the new line over the old, a long name cut (web/app/ui/Review.tsx#ChangeCard, web/app/ui/Review.tsx#short, web/app/ui/Review.tsx#removedIn)
│   │   │   │     its header held at the top as its lines scroll by; a press on it folds it to that line, or back, where it is, as a check does
│   │   │   │     each side of it highlighted whole, the words a changed line differs by marked (web/app/ui/Review.tsx#Lines, web/app/lib/words.ts#wordMarks)
│   │   │   │     its lines built only as it nears the view, a box of their height till then, so a list of thousands opens at once (web/app/ui/bits.tsx#Near)
│   │   │   │     line numbers pressed or dragged over put those lines in the review session, in Files too; shift stretches the last ones
│   │   │   │     (web/app/ui/Hunk.tsx#dragLines, web/app/lib/lines.ts#pin, web/app/lib/lines.ts#positions)
│   │   │   │     ↑ and ↓ at its edges show twenty more of the lines around it, read from its file after the change; its whole file opens in Files
│   │   │   │     (web/app/ui/Review.tsx#useMore, web/app/lib/lines.ts#around, web/app/ui/Hunk.tsx#MoreLines, web/app/ui/Hunk.tsx#CtxRows)
│   │   │   │     a funnel hides the noise, here and in the files: reviewed, tests, generated (lockfiles, linguist-generated) and deleted, with a count
│   │   │   │     of what it hides; the change picked stays, and the choice is kept in this browser (web/app/ui/Noise.tsx#NoiseMenu, web/app/ui/Noise.tsx#hides, web/app/lib/noise.ts#NOISE)
│   │   │   │     generated as git reads .gitattributes at the review's head, at its top and each repo's (web/app/ui/Noise.tsx#useGenerated, web/app/lib/noise.ts#generated, web/app/lib/noise.ts#tally)
│   │   │   │     a block lines another hunk lost reads as moved, in violet, saying from where, only its edits marked, as git's --color-moved pairs them
│   │   │   │     (web/app/lib/moves.ts#moves, web/app/ui/Hunk.tsx#movesIn, web/app/ui/Hunk.tsx#MovedFrom, web/app/lib/lines.ts#numbered)
│   │   │   │     w hides changes of whitespace alone, and a line only re-indented reads as unchanged (web/app/lib/moves.ts#spaceOnly, web/app/lib/moves.ts#respaced)
│   │   │   │     v turns the change picked old beside new, and back; a mostly rewritten one opens so where its pane is 900 pixels wide
│   │   │   │     (web/app/ui/Hunk.tsx#Split, web/app/ui/Hunk.tsx#sideOf, web/app/ui/Hunk.tsx#useWidth, web/app/lib/lines.ts#sideRows, web/app/lib/lines.ts#rewritten)
│   │   │   │     on a worktree's review, an arrow beside a change's check undoes it there and tells the agent in the session; z puts it back
│   │   │   │     (web/app/ui/Hunk.tsx#UndoHunk, web/app/ui/Hunk.tsx#revertHunk, web/app/store.ts#reread)
│   │   │   │     and the rest of their files, their imports among them (web/app/lib/lines.ts, web/app/lib/moves.ts, web/app/lib/noise.ts, web/app/ui/Hunk.tsx, web/app/ui/Noise.tsx)
│   │   │   └── the files → off until asked for; folders that fold, as in the Files view; a file pressed lists its changes → web/app/ui/Review.tsx#FilesPane
│   │   ├── review marks → each code change, and each doc change no code backs; a check rings, glass for code and wood for a node or a flow → web/app/lib/marks.ts#units, web/app/ui/Review.tsx#check, web/app/lib/sound.ts#chime
│   │   │     each check a step that undoes instead of asking first: a toast with Undo, and z any time after (web/app/store.ts#step, web/app/store.ts#undo)
│   │   │     each mark remembers when, at what revision, and a code change's lines, kept in this browser beside the marks
│   │   │     (web/app/store.ts#mark, web/app/store.ts#Marked, web/app/lib/marks.ts#units)
│   │   │     a hunk that changed since you marked it shows what moved since, lines that came with the base gray, and Whole the rest
│   │   │     (web/app/ui/Hunk.tsx#priorOf, web/app/ui/Hunk.tsx#SinceLines, web/app/lib/since.ts#since, web/app/lib/since.ts#lastReviewed)
│   │   │     a branch's rounds: a chip for each revision you marked at, which diffs with now, or with another on shift (web/app/ui/Rounds.tsx#Rounds)
│   │   ├── its verdict and turn → changes requested while a must-fix is open, approved when you say so; whose turn, and why → web/app/ui/Verdict.tsx#VerdictBar, web/app/lib/turns.ts#turnOf
│   │   │     r a approves it at its revision, r n asks for changes and opens the session on a must-fix; each pressed again takes it back (web/app/ui/Verdict.tsx#judge)
│   │   │     yours when it changed or the agent answered since you looked, the agent's while a must-fix is open; Overview shows each one's (web/app/ui/Verdict.tsx#TurnPill)
│   │   │     a revision is a branch's head commits, or a hash of what a worktree changed (web/app/lib/turns.ts#revOf); when you looked, kept as you leave (web/app/ui/Verdict.tsx#useLooked)
│   │   │     y, anywhere, opens the next branch or worktree whose turn is yours (web/app/ui/Verdict.tsx#nextYours); and the rest of its file (web/app/ui/Verdict.tsx)
│   │   ├── its commits → a branch's, all, one, or a range with shift, picked by ⇧C; the flows and flags of those, the marks, verdict and turn the branch's → web/app/ui/Commits.tsx#Commits
│   │   │     (web/app/lib/commits.ts#picked, web/app/lib/commits.ts#pickOf); the files read at the commits picked (web/app/store.ts#shown)
│   │   ├── map → each flow as its tree against the changed files, a count of changes a cell, with how to read it → web/app/ui/Review.tsx#MapView
│   │   └── flags → an answer for each, and the PR body that carries them and passes treefy check → web/app/ui/Review.tsx#FlagsView, cli/body.ts#unanswered
│   │         each view opens with what it is and how to use it, folded away once read (web/app/ui/Review.tsx#ViewHelp)
│   │         u goes to the next flag with no answer, its box focused, and Enter in one goes on to the next (web/app/ui/Review.tsx#nextFlag)
│   ├── Wizard → the tour an agent wrote, a step at a time; with none, every node with something to review → web/app/ui/Wizard.tsx
│   │     read again as the server tells a change, so a tour the agent writes once asked shows (web/app/store.ts#loadTour)
│   │     back and next at a step's top, and its bar held at the bottom of the screen
│   │     by weight: the core first, the node whose code changed most first, then docs alone, wiring and tests, each step saying why
│   │     (web/app/ui/Wizard.tsx#autoTour, web/app/lib/weigh.ts#weigh, web/app/lib/weigh.ts#byWeight)
│   ├── the review session → a window floating on every page: notes, questions and references for your agent in order, its answers beside them → web/app/ui/Session.tsx ← see [[docs/notes]]
│   │   └── mentions → words picked in code, a tree, a doc or a PR offer to go in, quoted from where they are, the app's own words not; a right-click on any of those adds it as a chip, opens its file at the line, or copies it → web/app/ui/Mention.tsx
│   ├── settings → the theme, the app's size, the content centered (⇧L) or filling its pane, the trees' style and detail, the code's size and wrap, the space between lines, how far a tree's level steps in, the chime, going on after a check → web/app/ui/Settings.tsx
│   │     the size is CSS zoom: a place taken from the pointer is divided by it (web/app/lib/util.ts#zoomOf), and the viewport's units too, as --vh and --vw
│   │     the code's size in whole pixels, 12 to 15; one kept from before on a half pixel reads as the one above it (web/app/lib/util.ts#codeSize)
│   ├── ?perf → each move's time against 100 ms, in a corner: a route change, opening a review, a file → web/app/ui/Perf.tsx#start
│   │     from its input to the paint once the page settled: no read still out, nothing drawn still changing but code coloring in (web/app/lib/perf.ts#moves)
│   ├── Docs and PRs → two atlases, the tree docs' lit along the paths to a change, and the PRs'; each in one of five shapes picked beside its legend → web/app/ui/Atlas.tsx, web/app/lib/graph.ts#plan
│   │     both drawn as one graph, docs as stars in radial and force (web/app/ui/Graph.tsx#GraphDraw, web/app/ui/Graph.tsx#docsGraph, web/app/ui/Graph.tsx#prsGraph)
│   │     and the rest of their files, the graph's types, its markers and its lines among them (web/app/lib/graph.ts, web/app/ui/Graph.tsx)
│   │     in radial, force and islands each branch the PRs merge into is a hub they gather around, spokes to it (web/app/lib/graph.ts#hubbed)
│   │     each line its own color, a branch's whatever else shows: its PRs' rings, its lines, its cards' edges (web/app/lib/graph.ts#hues, web/app/lib/graph.ts#slot)
│   │     a PR's marker: its state as the shape and fill in its ring; its checks, a conflict, a restack; bold when it's news (web/app/ui/Graph.tsx#Marker)
│   │     each name measured and cut to fit, none over another, the core or a line it can keep off (web/app/lib/graph.ts#fit, web/app/ui/Graph.tsx#measure)
│   │     force: a simulation that settles, then stops; a crowd still tangled pushed apart (web/app/lib/graph.ts#step, web/app/lib/graph.ts#simulate)
│   │     metro: columns in time, each line on the free row nearest its trunk, below or above it, a row taken again once its line ends (web/app/lib/graph.ts#metro)
│   │     nodes glide between shapes and follow the pointer; one dropped stays, in every shape; in metro, what meets it follows it (web/app/lib/graph.ts#track)
│   │     the view fits the whole graph as it opens and as the data changes; it glides to a pick only as you make one, and to the wheel
│   │     a press on the background, esc or the picked card's close lets the pick go; its controls stay in the window at any size
│   │     with nothing to draw, it says what's missing and how to get some (web/app/ui/Atlas.tsx#AtlasEmpty)
│   │     a PR picked: its stack, what it names, your links, its flows, and to review it, note it or link it (web/app/ui/Prs.tsx#PrSide)
│   │     each PR's checks as one glyph, "conflicts" or "behind", and bold when it changed since you looked, which this browser keeps (web/app/ui/Prs.tsx#CheckDot, web/app/ui/Prs.tsx#isNews)
│   │     a branch here that conflicts with the base or another branch says which, and its card lists the files
│   │     Merge when ready on one approved on GitHub, or whose every change is marked reviewed here at GitHub's head, with the repo's method (web/app/ui/Prs.tsx#askMerge)
│   │     each action asks first in one confirm: exactly what will change, a spinner, then a tick or the refusal in place (web/app/ui/Prs.tsx#Confirm)
│   │     Restack on a branch whose parent moved on; Clean up for the merged branches still here, or one merged PR's branch and worktree (web/app/ui/Prs.tsx#askRestack, web/app/ui/Prs.tsx#askCleanup)
│   │     Review in a worktree on an open PR whose branch isn't here, which opens its review; once it merges, its card offers to remove it (web/app/ui/Prs.tsx#askCheckout)
│   │     and the rest of the PR side's file, its imports among them (web/app/ui/Prs.tsx)
│   │     a doc picked is read in the docs atlas's side: its tree, sections, links in, code and history (web/app/ui/Docs.tsx)
│   │     docs listed as the root tree draws them, which the review's root tree shares (web/app/ui/outline.tsx#Outline)
│   ├── Files → every file in the repo as VS Code's explorer lists them, and a file, each line under the nodes whose symbol holds it → web/app/ui/Files.tsx, web/app/lib/files.ts
│   │     the files no node names shaded; a snapshot, which holds no list, shows the files named and changed (web/app/ui/Files.tsx#useRepoFiles)
│   │     folders first, a chain of lone folders as one, each folding, a whole repo's closed but around what's named, changed or open; the arrow keys walk them (web/app/ui/FileTree.tsx, web/app/lib/files.ts#fileTree)
│   │     a file read once draws at once, and one is read as the pointer rests on it; its lines drawn in blocks skipped out of sight (web/app/store.ts#readFile)
│   │     each file and folder with its icon from Charmed Icons, picked as VS Code picks it: by name, else by the longest extension, each under its folder first (web/app/lib/files.ts#iconFor, web/app/ui/icons.tsx#PathIcon)
│   │     above it, its folders, its name and the symbols around the line in view, each crumb a menu of what's beside it (web/app/ui/Crumbs.tsx#Crumbs)
│   │     the first lines of the scopes the view is inside stick at its top, each a way back up to its scope
│   │     beside it, its outline, as the box's @ lists it: each symbol with the nodes that name it, a dot where the change touches it, the one in view lit (web/app/ui/FileSide.tsx#Outline)
│   │     b: who last changed each line, a run of one commit's lines under its subject, warmer the newer (web/app/ui/Files.tsx#blameOn)
│   │     a Markdown file reads as it renders, its trees drawn as trees; Source, a line aimed at or the blame shows its lines (web/app/lib/md.ts#parts)
│   │     a commit opens its review, with its flows; a step goes to the blame before it, the file as the commit before left it
│   │     its history beside it: the commits of the lines picked, else of the symbol aimed at, else of the file (web/app/ui/FileSide.tsx#CodeHistory)
│   │     a node in Docs shows the commits that changed the symbols and lines it names, each opening its review
│   │     its sidebar searches the code instead, as VS Code's search view: Ctrl or Cmd+Shift+F, the query kept in the page's address (web/app/ui/Search.tsx#SearchPane)
│   │     words as written, /regex/, path: and symbol:, a capital telling case apart (web/app/lib/box.ts#search, web/app/lib/box.ts#finder)
│   │     in the working tree or either side of the review, its hits by file or by the nodes that name them, each opening at its line
│   ├── a peek → Ctrl or Cmd and a click, or F12, on a name in Files or a change's lines: its definition under the line → web/app/ui/Peek.tsx#PeekKeys, web/app/ui/Peek.tsx
│   │     Shift+F12, or Shift with the click, lists its uses by file, each with two lines above and below, each line opening in Files (web/app/ui/Peek.tsx#Uses)
│   │     Esc closes it, and the view keeps its place
│   │     matched by name, and says so; asked from its own definition, it lists the uses (web/app/ui/Peek.tsx#Peek, web/app/ui/Peek.tsx#DefCode)
│   ├── open where you'd edit → . opens VS Code at the line you're on, the change or the node picked; the box opens it on GitHub too → web/app/ui/where.ts#openInEditor
│   │     the line the pointer was on in Files, a change's first changed line, a node's first code place (web/app/ui/where.ts#placeHere)
│   │     in the worktree it's in, a branch's own when it's checked out in one; GitHub at the branch or commit (web/app/ui/where.ts#openOnGitHub)
│   │     the links: vscode://file/<path>:<line> and GitHub's blob/<rev>/<path>#L<line> (web/app/lib/editor.ts#vscodeUrl, web/app/lib/editor.ts#githubUrl)
│   └── the look → Geist, black and white with one blue, light and a soft dark, all from the tokens on :root → web/app/styles.css, web/app/ui/icons.tsx, web/app/ui/bits.tsx
│         one type scale, 11px to 34px, body text at 14px; space on a 4px grid; the colors measured in both themes
│         text at 4.5:1 and icons at 3:1 or more on every surface, the diff's rows too; a fill that carries white in its own darker color
│         an avatar's color one lightness for every hue, so its initial reads (web/app/lib/util.ts#hue)
│         the review session in its own violet and blue; in its composer, a note's kind in its color: must-fix red, question blue, FYI teal
│         one set of motion: controls ease and press, pills slide, checks draw in, folds ease, overlays open from their anchors; still with less motion
│         (web/app/ui/bits.tsx#useSlide, web/app/ui/bits.tsx#useFold)
│         the files' and folders' icons: Charmed Icons under its license, a set common repos meet, in Charmed Light's colors in the light theme and Charmed's in the dark; written by a script from a copy of the pack (web/app/lib/charmed.ts, web/icons.ts)
│         the Wizard's bar see-through and blurred, clear of the session's button; a dialog fits the window, its list scrolling inside
│         a step's toast with Undo as an outlined button in the toast's own ink, its key a chip of the same
└── 4. trees as blocks, a node with its notes: lines and dots, each dot saying what it is, or the text rails → web/app/lib/tree.ts#groups, web/app/lib/tree.ts#Group, web/app/ui/Tree.tsx
      a node on one line, its name first and what it says quieter; the picked one, or all with Details, in full, its code as chips (web/app/lib/tree.ts#parts)
      its check empty, a pie filled as far as its changes are reviewed, or done (web/app/ui/Tree.tsx#CheckButton, web/app/lib/marks.ts#shareOf)
      hover and the pick tint its rows under the words, a bar at its left on top; on a diff's green, the words in the text's own color
      laid out as Tidy draws them (web/app/lib/tree.ts#layout); sections as safe Markdown, code colored by Shiki off the page's thread, and the rest of the app's helpers
      (web/app/lib/derive.ts, web/app/lib/highlight.ts, web/app/lib/md.ts, web/app/lib/util.ts, web/app/env.d.ts)
      a section's HTML shown as text, in a code span or after a tag too, its links only to the web, mail or the page (web/app/lib/md.ts#render)
      code plain at once, then colored in a worker a chunk of lines at a time, the first a screen past where the view opens (web/app/lib/highlight.ts#useTokens, web/app/worker.ts)
      once the page is idle, the review's changed files and the first tree docs colored ahead, readying each grammar's rules with real code (web/app/main.tsx)
      each chunk going on from the grammar's state where the last ended; each grammar read the first time a file needs it (web/app/lib/shiki.ts#highlight)
      and its package (web/package.json, web/bun.lock, web/tsconfig.json, web/bunfig.toml, web/.gitignore)
```

## treefy web [--port N] [--no-open]

The first run builds the UI into `web/dist`, which git ignores, so a rebuild never shows up as a change to review: the page, the worker that colors its code with a file for each grammar, and in `page/` the page a snapshot inlines, in one script. Each build is stamped with a hash of what it's made from: the app, the core's and the CLI's code it bundles, the build itself and its lockfile. So a `treefy web` started after a pull that changed any of it builds again, rather than serve the app as it was; a server already running serves what is built, so a change made while it runs needs `bun run build`. In `web/`, `bun run dev` serves the app's source with hot reload instead, and builds the worker each time a page starts it, as Bun's HTML import leaves it out.

More repos join from the project switcher: Connect a folder… takes a folder's absolute path, or one picked in the system's folder dialog (Browse…, which the local server opens: zenity or kdialog on Linux, the Finder's on macOS), and serves the git repo whose top folder holds it, a submodule as a repo of its own, with its own branches and PRs. It takes a GitHub link too: `gh` clones that repo once into `$XDG_DATA_HOME/treefy/repos/<owner>/<name>`, else `~/.local/share/treefy/repos/…`, and it is connected as any folder; the request waits for the clone, which a big repo takes minutes for. The repos you connect are kept for you in `repos.json`, in `$XDG_CONFIG_HOME/treefy`, else `~/.config/treefy`, so the next `treefy web` serves them too, wherever it starts; a folder gone since is skipped. Disconnecting one takes it off the list; the repo `treefy web` started in stays.

## a snapshot page

Build the UI (`cd web && bun run build`), then `bun web/snapshot.ts --out page.html <repo>...`. The page holds each repo's reviews (its branches and worktrees, and twelve commits by default: `--commits N`), the files they read, and the tree docs' history. It runs wherever a browser does, a claude.ai artifact included, and reads nothing more. So it colors code on the page's own thread, a chunk of lines a task: with no server, it has no worker or grammar file to load.

## the app reads through one Source

A Source has five reads (the projects, a project, a review, a file and a log), and an entry's notes and tour: its notes read, saved and deleted, its tour read. The server answers them over HTTP, each naming its repo, and connects a folder's repo or disconnects one; a snapshot answers from what it holds, its notes kept in the browser. The server alone also reads the code through git: every file the repo tracks, the lines that hold a pattern, and where a name is defined. A snapshot can't, so its Files lists the files named and changed, as before, and a peek says it needs the server. The tree layout, the PR body and its flag rules are the core's and the CLI's own code, bundled, so the app never disagrees with `treefy review` or `treefy check`.

## the box

⌘K, or `/`, opens one box for everything, on the places and commands you opened from it last. A prefix narrows it, as VS Code's Quick Open does: `>` lists the commands, each with its key, so the box teaches the keys; `@` the symbols of the file open in Files or of the change picked, and `:` a line of it; `#` symbols anywhere: the ones tree docs name match as you type, and a whole name is looked up where the code defines it; a number opens that PR in the PRs atlas; `?` lists the prefixes. `contents:retryOnce path:src/` searches the history, as Sublime Merge does: the commits whose added or removed lines held the words, `message:` for the ones whose message did, each opening its review. Tab moves to the next prefix and Shift+Tab back, keeping what you typed.

## the inbox

Each change sits in one section, the first rule that fits deciding. Merged lately: a merged PR whose branch is still here, and hasn't moved past what merged, offers Clean up; one whose branch is gone stays a week. The agent's turn: a must-fix open or changes requested, as the review's turn says, or GitHub's changes requested for a PR not reviewed here. In progress: a draft not looked at as it is. Ready to merge: approved here or on GitHub, or every change marked reviewed, with no must-fix open; failing checks, or a conflict with its base, send it back to the agent. It offers Merge when ready only when the head reviewed here is the one GitHub would merge, or GitHub approved it: a push from elsewhere not fetched yet, or a review not read again, is never merged on marks made before it. In progress again: no verdict, nothing looked at as it is, and uncommitted changes or a commit in the last five minutes. Your turn: the rest, ready or new since you looked. A PR whose branch isn't here goes by what GitHub says of it, and Review in a worktree checks it out.

## where work stands

Each lane is a branch here, from `/api/lanes`: git's merge-base with the base is where it left it, `rev-list --left-right --count` how far ahead and behind it is, and its first parents back to the base say what it was built on, the nearest of them that is another branch's tip. A branch whose parent moved on since no longer holds that tip, so it leaves the base itself, as a restack would set right. Only the base's newest commits along its first parents are drawn, and a lane that left it further back starts at a break on the left. The thirty branches with the newest commits are read, each in three git calls, and the copy kept answers at once.

## flows

Pressing a node picks it and opens it in full, its code as chips: the changes panel lists the code changes it explains, else the ones the nodes under it explain, and when none changed, the code it names. A node's block holds its notes, so whatever marks it covers them too. § opens its section and flags under it; they start closed. Pressing a change lights the nodes that explain it. `j` and `k` walk the nodes with something to review, `n` and `p` the changes, `x` marks what was picked last, `o` opens the section, `c` adds what was picked to the review session, `[` and `]` change flows, and `esc` goes back to the whole flow. Each pick is a step in the browser's history, so back and forward (Alt+← and Alt+→, or the mouse's side buttons) retrace them.

## review marks

A code change's mark is its file and a hash of its lines; a node's own mark, for a change in its doc that no code backs, is its doc, its name and a hash of its line, notes and section. So a new commit that leaves a change alone keeps it reviewed, and one that changes it doesn't. Checking a node marks its changes; a flow is reviewed once all its marks are, and a tree in the root tree once everything under it is. A check rings: a glass bell for a code change, a wooden knock for a node or a flow, and a chord once a flow or the whole change is done. After a check the app goes on to the next change, then the next node and flow with something left, unless the settings say not to.

## map

Each flow is drawn as its tree, with only the nodes the change touches and the ones above them, against the changed files. A number is how many changes that node explains in that file: filled when one links by symbol, outlined when only by path, green once reviewed. The code no node explains has its own row.

## Wizard

An agent writes a tour with `treefy tour --write`: steps in the order to read, each at a node or some lines, with what to check. The Wizard plays it a step at a time: the agent's words, the node in its flow, its section, and its changes, each step done once its marks are. Without a tour it walks every node with something to review, and the code no node explains, by weight: the core first, the node whose code changed most first among it, counting no imports, blank lines or lines only re-indented; then nodes changed in their docs alone, then wiring (imports, exports, config, whitespace), then tests. Each step says in a line why it sits where it does, and ties keep the flows' order.

## Docs and PRs

Each atlas has five shapes. Radial rings what hangs from what around its root, or around the bases, named in the middle; islands gather a flow's PRs or an area's docs. In both, a name points away from the middle, left of it ending at its node, right of it starting there, centered near the top and bottom, and each ring sits as close in as its names allow. Metro lays the PRs in columns in time, a year apart as close as a day: a column takes them one after another, each on the free row nearest its trunk, the one below it before the one above, until it holds about as many as keep the whole a screen's shape, and each column is as wide as its widest name. So each trunk runs through the middle of its PRs, its name at its left end, and each trunk's PRs keep to a band of their own, a row clear of the next. Each PR into a base starts a line; the first PR stacked on it goes on along it, and the rest leave it on lines of their own. A line keeps its row while anything is still to come on it, then ends just past it: a merged line goes back into its trunk, from above or below, a merged stacked one onto its parent's line, a closed one stops, and only an open one runs on to now. A row a line has left goes to the next line that needs one. Lines move from row to row only in the gutters between columns, where no name is, so none runs through a name. Names draw on a halo of the page's color, so a line under them doesn't cross their letters. Lanes cut a card's name and second line to the card. Every name is measured in the atlas's own fonts and cut with an ellipsis; the whole stays in its tip.

In radial, force and islands, each branch the PRs merge into (`dev`, `main`) is a node of its own, a hub: its name in a pill of ink, apart from the PRs' rings, and a spoke to it from each PR not stacked on another, so PRs gather around the branch they merge into. Radial puts a lone hub in the middle and several on its first ring; islands give each island its own hubs, side by side in its middle. Metro's trunks are those branches already, and lanes have none.

Each line has a color of its own, as on a subway map: a PR starts a line, and the first PR stacked on it goes on along it in the same color. A PR's color comes from its number, so PRs opened one after another differ, and a branch's from its name; nothing else shown or hidden repaints it. Seven hues, stepped for the light theme and the dark, in an order whose neighbors stay apart for every eye, and none of them red, which says a conflict. The color rings the PR's marker, draws its stack and its spoke, and edges its card in lanes; a merged or closed line recedes. Its state still reads from the marker's middle, its shape and fill: open filled, draft dashed, a branch with no PR hollow, merged with a tick, closed a cross. Around it, its checks' glyph, a red ring when it conflicts with its base or another branch, an amber mark when its parent moved on and it needs a restack, and its name bold when it changed since you looked, measured bold so it fits either way. The legend says all of it.

Force is a live simulation: each link pulls toward its length, every pair of nodes pushes apart and out of each other's labels, a hub harder, so hubs part, and the middle pulls the rest together. It runs from where the nodes stand, cools, and stops, so a still atlas costs nothing; as it's planned, a crowd round a busy hub that cooled tangled is pushed apart, the pulls off, until no name lies over another. A dragged node stays where it's dropped, pinned, in every shape, and the next plan keeps it there, until Unpin lets every node of that shape go back. In force, its neighbors follow through their links while it's held; in metro, its line runs through it, and its joins, its line's end and the edges to it follow it. Where a line leaves another or lands on it keeps across from its own station and level with the other line's station there, whose stretch reaches out to it, so nothing comes loose and nothing else moves. A press that doesn't move picks the node, two open it, and a press on the background pans.

The view fits the whole graph as the atlas opens and as new data changes it; it glides to a node only as you pick one, in the atlas as it is, from the side closer, never for a pick that comes with the address, back and forward, or another page. A press on the background, esc, or the close on the picked card lets the pick go, a step back and forward retrace. The shape picker, the zoom and the legend float over the stage, which is as tall as the window whatever the app's size. With no tree docs, or no PRs and no branches with commits of their own, the stage says what's missing and how to get some; with every PR in a state the side hides, it offers to show them all.

Hovering a node lights it, its neighbors and the lines between them, and dims the rest; a picked node keeps its ring, and the rest stay in sight, only quieter. Switching shapes moves each node from where it was to its new place, a new node pops in, and a mark on a PR pops in as it comes. Zoomed far out, second lines fade, then names. With less motion asked for, every move is instant.

## ?perf

With `?perf` in the address, before the `#`, a corner shows the last eight moves, each against 100 ms: a route change, opening a review, opening a file. A move is timed from its input to the paint once the page settled on it: two frames in a row with no read still out and nothing drawn changing. Code coloring in follows a move rather than being part of it, and so does the newer copy the server builds behind one shown. A move cut short by the next shows as at least its time so far.

The server keeps a budget too: `web/budget.test.ts` serves a made-up huge repo (`test/huge.ts`: 400 modules, a 2,000-line file, and a branch that changes 3,300 lines in 301 files), and each warm read the app makes as you move, the project, the branch's review and a file, answers within 50 ms.

## a peek

The cheap way to definitions and uses, until a language server: the server runs `git grep -w` for the name, keeps the files where a matching line reads as a definition to the core's symbol finder, and reads each whole for the definition's lines. So it matches by name, and says so: a name defined in two places shows both, as tabs, and one made at run time or in a package shows none. The file it was asked from comes first, then the files that share the most folders with it. A Ctrl or Cmd+click inside a peek reads the name there in the same peek; anything that moves the view closes it.

## the look

The tokens on `:root` in `web/app/styles.css` are the whole system: a rule, or a style set inline, takes a token rather than a number of its own. Type has eight steps in whole pixels: 11px for keys, counts and tags, 12px for meta, 13px for secondary text, 14px for body text, rows, menus and trees, then 16, 20, 26 and 34px for titles; code keeps its own size, a setting in whole pixels too, 13px unless you pick another. Space is a multiple of 4px, with 2px only for a hairline. The colors are measured, light and dark: each text color reads at 4.5:1 or more, and so each icon at more than 3:1, on every surface it sits on, from the page, panes and cards to rows hovered or picked and the diff's red and green rows, where a chip also wears a hairline of its own color. A fill that carries white, a done check or a danger button, takes its `-fill` token, which the dark theme keeps darker than the text color of the same name. Borders separate without shouting: a divider at about 1.4:1 to the page, a control's edge and a tree's guides at 2:1.

The review session keeps its own violet-to-blue colors in either theme, dark enough that white reads on them at 5:1 or more. Its composer wears them: a tinted band, and a field whose edge is the gradient, brighter as the pointer nears and whole while you write. A note's kind is a chip in its color, must-fix red, question blue and FYI teal: a dot at rest, filled with a check once picked; on a written note, a quiet tag of the same color.

Motion has one set of tokens too, transitions.dev's: 150ms for a hover or a press, 250ms for a state that changes, 350ms for a surface that opens, an ease-out curve, and a spring sampled from a damped one, its one overshoot 8%. Every control eases its color, edge and shadow, gives a little under a press and springs back; a row darkens instead. A pill slides to the option picked in a segmented control, to the view open under the tabs and to the step open in the Wizard (`useSlide` in `web/app/ui/bits.tsx`). A check draws its mark in, and ripples once when made; a reviewed change's body eases shut, and open again (`useFold`); the nodes or files an unfold shows grow in, a beat apart. A menu opens from its trigger, the box from the top, a dialog where it stands, the review session out of its button's corner and a toast from below; a view fades up as it mounts, and a Wizard step's parts rise in turn. `--pr-ease` and `--pr-pop`, the names the PR rules first gave two of these, stay as theirs for the rules written with them. Only transform and opacity move, but for a fold's height; the code's rows only change color, and the atlases keep their own motion. With less motion asked for, every duration and delay is nothing.

The file and folder icons are Charmed Icons', under its MIT license, whose notice heads `web/app/lib/charmed.ts` and stays in the build. The script keeps the pack's tables for a set of icons common repos meet, and their SVGs once each, a path's numbers to hundredths: each color of the pack's palette is a CSS variable, which `web/app/styles.css` sets to Charmed Light's colors in the light theme and to Charmed's in the dark, by the rules the app's own colors follow. A path whose icon is outside the set gets the next rule's, then the generic one; VS Code's last rule, the language it makes of a file, has no part here. The pack isn't on npm: to change the set or the pack's version, fetch its tag into a folder of its own, edit the lists in `web/icons.ts`, run it on that folder as its head says, and commit what it writes, the module and the stylesheet's colors. It reads the pack's files as text and runs none of them.
