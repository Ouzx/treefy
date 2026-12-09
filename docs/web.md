# The app

```tree
Legend: ① must read
The app: review a change by its flows, from the local server in a window of its own, or a snapshot page (apps/local/app/main.tsx, apps/local/app/index.html)
├── 1. treefy app [--port N] [--no-open] [--review] → the outermost repo around here, and the ones connected before, on 127.0.0.1:8733, shown in a window of its own → apps/cli/treefy.ts
│     a submodule's or a worktree's workspace, where the agents' notes and tours meet the app's (packages/core/src/git.ts#home)
│     one already serving that port takes this repo and shows it, and this one ends: one server however often it starts (apps/cli/treefy.ts#handOver)
│     one of another version steps aside, so a launch after an update shows the version installed: asked by POST /api/quit (apps/local/server.ts#serve)
│     one from before 0.7.0, which can't be asked, stopped on Linux: the process listening on the port, yours, a treefy app by its command line (apps/cli/aside.ts#stopApp, apps/cli/aside.ts#isTreefyApp)
│     never treefy mcp, another treefy command or another program; one it can't stop says so, and opens instead (apps/cli/aside.ts#listenerOf)
│     --review: shown at the change treefy review reads here, a branch's own commits, else the uncommitted changes (apps/cli/treefy.ts)
│     outside a repo, as from the menu entry the installers make: the running one's app shown, else the repos connected before, or none (apps/cli/treefy.ts#configOf)
│     with no repo the app asks for one: the switcher's connect form, open (apps/local/app/ui/Shell.tsx#Shell)
│     the window: a Chromium-family browser's app window, else the default browser's tab (apps/local/open.ts#showApp, apps/local/open.ts#chromium)
│     in a browser profile of treefy's own beside its keys, never your everyday one: none of its extensions, and either closes alone (apps/local/open.ts#windowArgs)
│     that profile's folder Default, so on Linux its Wayland app id is the one the menu entry names, and the taskbar shows treefy's icon ← see [[docs/release]]
│     in that window alone, told by ?app: no browser menu, nor its shortcuts but zoom, reload, find and editing (apps/local/app/lib/appwin.ts#appWindow, apps/local/app/lib/appwin.ts#browserKey)
│     bun apps/local/server.ts --repo <path> serves the one around <path>
│     in a compiled binary the build is carried inside it, and nothing is built or installed ← see [[docs/release]]
│   ├── No build made from the code as it is → the UI's packages installed by pnpm, then built by Vite into apps/local/dist → apps/local/server.ts#ensureBuild, apps/local/build.ts#build
│   │     none yet, or one from before a pull changed the app: each build stamped with a hash of what it's made from (apps/local/build.ts#source, apps/local/build.ts#fresh)
│   ├── ① The server → the build, and an API over git through the core; each repo its own store, reviews and PRs → apps/local/server.ts#serve
│   │     git run with core.fsmonitor off, so a repo's own config runs no program on git status (apps/local/io.ts#io)
│   │     each route but /api/projects names its repo, project=<name>; a name it doesn't serve → 400 or 404
│   │     every POST and PUT JSON only, one check, else 415: another site's page can't send that without asking first (apps/local/server.ts#serve)
│   │     a project, a review and the PRs answered at once from what it built last, a build behind it; after=<tag> waits for that build, 204 when the same (apps/local/server.ts#keep)
│   │     every answer's tag in x-treefy-tag; an ask after a tag builds anew when nothing is building, so a change since shows
│   │     an ask while one builds waits for the build after it, as that one read the repo before the change the page was told of
│   │     the copies kept on disk too, under the code's version, so a server started later answers at once ← see [[docs/notes]]
│   │     each repo's project, then each review it lists and its PRs, read ahead when it starts or is connected
│   │     a commit's subject and a PR's title as GitHub shows them, their :shortcodes: as emoji (apps/local/emoji.ts#emojify, apps/local/emojis.json, apps/local/lanes.ts, apps/local/code.ts)
│   │   ├── /api/projects ... the repos it serves, the one it started with first; two of one name told apart by a number → apps/local/server.ts#serve
│   │   │     POST connects the repo whose top folder holds a folder, a submodule as itself; a folder in no repo → 400
│   │   │     or a GitHub link: gh clones its repo once into $XDG_DATA_HOME/treefy/repos, else ~/.local/share/treefy/repos, then connects it
│   │   │     a second ask for that link while it clones waits for the clone, never connecting half of it nor removing it
│   │   │     /api/version names the version of treefy it is, @treefy/cli's, built into the binary as from source (apps/local/server.ts#serve)
│   │   │     POST /api/quit, JSON only, ends it, its key file gone: what a second treefy app of another version asks
│   │   │     its answer names the submodules checked out inside it and not served yet, by .gitmodules, to connect as repos of their own
│   │   │     /api/pick opens the OS's own folder dialog and gives the folder picked, null when closed, 501 with none
│   │   │     /api/open shows the app in its window at a project it serves and a route, else 404 or 400; JSON only (apps/local/server.ts#serve)
│   │   │     DELETE disconnects one, never the one it started with, and stops watching it
│   │   │     the list kept for you outside any repo, written whole: repos.json in $XDG_CONFIG_HOME/treefy, else ~/.config/treefy
│   │   ├── /api/draw ....... POST keeps a text that holds a tree for the run, the newest 50, by a hash of it; GET gives it back by id, else 404 → apps/local/server.ts#serve
│   │   │     JSON only, at most 1 MB; the Draw page reads it (apps/local/app/ui/Draw.tsx#Draw)
│   │   ├── /api/project .... where HEAD is, the catalog, and what there is to review → apps/local/data.ts#project
│   │   │     its folder, its GitHub page when origin is there (apps/local/data.ts#github), the worktree each branch is checked out in and the branch each worktree has out
│   │   │     each in the repo it's read in, a submodule's too; an absorbed submodule's own checkout by its folder, not its git folder (apps/local/prs.ts#worktrees)
│   │   │     a branch no longer anyone's turn says why: in the integration branch already, gone on origin, or idle (apps/local/data.ts#staleOf)
│   │   │     every branch's track and newest commit read in one pass a repo, the merges with main eight branches at a time (apps/local/data.ts#project)
│   │   │     idle: no commit in the two weeks before the repo's newest (apps/local/data.ts#IDLE, apps/local/data.ts#pulseOf)
│   │   │     a commit already in the integration branch, as the review finds it, names it (packages/core/src/review.ts#integration)
│   │   │     git status read without writing the index, so an agent's add or commit there never meets git's lock
│   │   ├── /api/review ..... each made again behind the one kept, a commit's too, as it reads the tree docs around it as their working trees hold them
│   │   │     the newest 100 asked for held, the one asked for longest ago dropped first; asked again, it starts from its copy on disk (apps/local/server.ts#serve)
│   │   │     a branch's from the base of its open PR in each repo, as GitHub compares it, gh read once a minute a repo; its copy kept by those bases too (apps/local/prs.ts#basesOf)
│   │   │     a gh slower than three seconds holds no review: none then, its answer kept for the next ask
│   │   │     a worktree of this repo or a submodule only, as any entry a route names: a link in a doc can't name another repo's folder (packages/core/src/review.ts#targetOf)
│   │   ├── /api/events ..... a stream naming each repo as git or a tracked file changes in it, watched while a page listens → apps/local/watch.ts
│   │   │     opened once its repos are watched, so a change from then on is told (apps/local/server.ts#serve)
│   │   │     each folder of git's, each holding tracked or new unignored files and the folders above them watched, not each file, as git replaces a ref's; found again once changes settle, the ones that stay kept, then the change told (apps/local/watch.ts#watchRepo)
│   │   │     in the repo, its submodules and the worktrees of each, an agent's among them; a submodule's git folder kept in its checkout too; a new folder still empty
│   │   │     its review file told apart, {"project", "marks": true}, whoever wrote it, so a page reads your review alone again (apps/local/watch.ts#watchReview)
│   │   │     a submodule served on its own told of its home's store too, outside its git folder: sessions, tours, pre-reviews, doubts (apps/local/server.ts#watchStore)
│   │   ├── /api/file ....... a file on one side of a review, or in the working tree → apps/local/data.ts#file
│   │   │     a working tree's file read only inside the repo's or the worktree's folder, both with links resolved: a link out of it, to a folder too, reads as no file (apps/local/io.ts#io)
│   │   │     a binary file's bytes never go out, only its size behind the binary mark, as a snapshot keeps it too (apps/local/app/types.ts#binaryMark, apps/local/app/types.ts#binaryOf, apps/local/data.ts)
│   │   │     an image's go out by /api/image alone; here an image is never read, its size taken by stat or git cat-file -s,
│   │   │     but an SVG under 10 MB, whose source is text (apps/local/data.ts#sizeAt)
│   │   ├── /api/image ...... an image's bytes, on one side of a review or in the working tree, for Files to draw → apps/local/data.ts#image, apps/local/server.ts#imageOf
│   │   │     only png, jpg, jpeg, gif, webp, avif, bmp, ico and svg, by the last extension, never an object's own key as constructor, else 415 (apps/local/app/types.ts#imageType)
│   │   │     found as /api/file finds a file: on disk a regular file inside the folder, links resolved, else none (apps/local/io.ts#inside)
│   │   │     its own type, nosniff, a policy that runs nothing, default-src 'none' and sandbox, so an SVG's script never runs; never cached
│   │   │     the run's key in its address, ?key=, as an <img> sends no header (apps/local/app/source.ts#api)
│   │   │     at most 10 MB, its size read first, by stat or git cat-file -s, and never read past it, else 413 (apps/local/app/types.ts#IMAGE_CAP, apps/local/io.ts#gitBytes)
│   │   ├── /api/launch ..... POST opens a document or media file of the repo, or of a worktree's review, in the OS's default app; never a program → apps/local/server.ts#serve, apps/local/open.ts#openFile, apps/local/app/lib/files.ts#opens
│   │   │     JSON only; a regular file whose real path, links resolved, is inside that folder, else 404: no .., no link out; xdg-open, open or Explorer, no shell
│   │   ├── /api/log ........ the commits that changed a path → apps/local/data.ts#log
│   │   ├── /api/files ...... every file the repo tracks, its submodules' too, at most 50,000, and whether there were more → apps/local/code.ts#files
│   │   ├── /api/grep ....... the lines that hold a pattern, by git grep: a string or a regular expression, words, case, some paths → apps/local/code.ts#grep
│   │   │     in the working tree, its submodules too, or each repo of a review at a side, a worktree's untracked files too
│   │   │     at most 50 hits a file and 1,000 in all, a long line cut around its match, and whether there were more; a bad pattern → 400
│   │   │     git's output read as it comes and git ended once past them, or once the page drops the ask for a newer one (apps/local/io.ts#gitLines, apps/local/app/ui/Search.tsx)
│   │   ├── /api/defs ....... where a name is defined: the lines git grep -w turns up that the core's finder reads as one → apps/local/code.ts#definitions
│   │   │     the file asked from first, then its neighbors; at most 10, read from 20 files, each its first 120 lines (packages/core/src/symbols.ts#symbolLines)
│   │   ├── /api/blame ...... who last changed each line, by git blame -w -M -C, the commits .git-blame-ignore-revs names skipped → apps/local/code.ts#blame
│   │   │     in the working tree, a submodule's file in its own repo, on a side of a review, or at a commit: the blame before a change (apps/local/code.ts#repoOf)
│   │   │     each commit with what it says, who and when, and the commit before it; at most 20,000 lines
│   │   ├── /api/history .... the commits that changed some lines, by git log -L, followed as they move; or a symbol's lines → apps/local/code.ts#history
│   │   │     a symbol's lines as the core finds them where the log starts: a side of a review, else HEAD; at most 50, newest first
│   │   │     each commit read as /api/log reads them (apps/local/data.ts#commits, apps/local/data.ts#FORMAT)
│   │   ├── /api/commits .... history search: the commits whose added or removed lines held some words, by git log -G → apps/local/code.ts#commitsWith
│   │   │     or whose message did, by --grep in any case; in some paths; the words as written, newest first, at most 50
│   │   │     a newer search in the repo ends the one running, as the page dropping its ask does: git ended, the old ask 400 (apps/local/io.ts#gitLines)
│   │   ├── /api/sessions ... every review session, and the one the agent reads; PUT points it at another → apps/local/notes.ts#activate
│   │   ├── /api/notes ...... a session's notes; POST saves one, checked whole; DELETE removes one → apps/local/server.ts#flaw ← see [[docs/notes]]
│   │   │     POST /api/notes/resolve resolves one, or opens it again, as its file holds it under its lock: a reply written since stays (apps/local/notes.ts#setResolved)
│   │   ├── /api/tour ....... the tour an agent wrote for an entry → apps/local/notes.ts#tour
│   │   │     its places from this repo's top: written from the home's, a submodule served on its own takes its path off them (apps/local/notes.ts#tourIn)
│   │   ├── /api/prereview  the pre-review a fresh agent wrote for an entry, its places as a tour's → apps/local/notes.ts#prereview
│   │   ├── /api/doubts ..... every doubt the agents recorded, which each review finds its own among → apps/local/notes.ts#doubts
│   │   ├── /api/marks ...... your review of each entry, the same in every app: GET reads it, POST changes an entry's → apps/local/notes.ts#reviewed, apps/local/notes.ts#saveReviewed
│   │   │     in the store's review.json, versioned, beside the notes; each repo of the home under its path from the home's root ← see [[docs/notes]]
│   │   │     read and written whole for each change, through a rename, so another app's server writing it too loses nothing
│   │   │     a change: marks made, each with what it remembers, or taken back; answers; the verdict, or none; when you looked (apps/local/app/types.ts#ReviewChange, apps/local/app/types.ts#applied)
│   │   │     checked whole, else 400 and nothing written; JSON only, else 415 (apps/local/server.ts#reviewFlaw); a file of another version, or not JSON → 500, never written over
│   │   ├── /api/marks/merge  POST merges a browser's review in: every mark of both, the newer of what each remembers, of the verdict and of the look; the file's answers kept → apps/local/app/types.ts#merged
│   │   ├── /api/prs ........ the PRs gh lists and the branches with none, read again behind the graph kept a minute on → apps/local/prs.ts#prGraph, apps/local/server.ts#serve
│   │   │     every open PR, and the hundred newest of any state, each once
│   │   │     a fork's PR is no branch here of its name, unless that branch is at its head, as gh pr checkout leaves it
│   │   │     a PR stacked on the one whose head is its base; never one into the base, one from a fork, nor round a loop of bases
│   │   ├── /api/lanes ...... where the work stands: the base's newest commits, and each branch against it, as git log --graph has them → apps/local/lanes.ts#lanes, apps/local/server.ts#serve
│   │   │     where it left the base, how far ahead and behind, the branch whose tip it was built on, its worktree; the thirty with the newest commits
│   │   │     the base as the PRs read it (apps/local/prs.ts#baseOf); kept as a project is, and read ahead with the PRs
│   │   ├── /api/picks ...... a branch's own commits since its base, oldest first, along its first parents, to pick from; none outside the repo's top → apps/local/data.ts#commitsOf, apps/local/server.ts#serve
│   │   ├── /api/interdiff .. what a branch's files changed between two of its heads, and the lines that came only with its base → apps/local/server.ts#serve
│   │   ├── /api/hunk ....... POST undoes a worktree's hunk, or applies it back, while its file reads as the review read it, else 409 → apps/local/server.ts#applyHunk
│   │   │     git apply on just that hunk; a modified text file of a worktree only, a CRLF one's \r kept (apps/local/server.ts#isHunk, apps/local/server.ts#sameHunk)
│   │   │     that file's diff alone, before and after, read as the review reads it, never a whole review (packages/core/src/review.ts#LIVE)
│   │   │     it and /api/suggestion write in this workspace alone, a worktree of another repo refused (apps/local/server.ts#inside)
│   │   ├── /api/suggestion . POST applies a note's suggested fix to its worktree's file, or undoes it, while those lines read as it expects ← see [[docs/notes]]
│   │   │     written in place, its mode and any link to it kept; a link out of its worktree, or a path in git's own folder, named straight or through a link, refused (apps/local/server.ts#serve)
│   │   │     a CRLF file's lines read without their \r and written with them, its last line's as the line it replaces, so its endings never mix
│   │   │     each with its checks rolled up, its reviews' decision and what GitHub says of merging it; a failing check's run linked when it's a web page (apps/local/prs.ts#checksOf)
│   │   │     each branch here with its tip and its newest commit's date; gh run with its arguments as a list, its refusal in its own words (apps/local/prs.ts#gh)
│   │   │     before any PR, each live branch here meets the base, and the ten newest each other, in git's merge-tree: what conflicts, and in which files (apps/local/prs.ts#clash)
│   │   │     the repo's merge method, as GitHub's own button picks it, and each PR's auto-merge once on (apps/local/prs.ts#methodOf)
│   │   │     a branch with no PR on the one whose tip, now or before it moved on, is the nearest under its own, as reflogs say; so a stack outlives its parent moving on
│   │   │     not the commit it was made from or reset to, nor one it left by a reset, on it or by git branch -f, switch -C or update-ref; reset below where it was made, it's the bottom of the one it was cut from (apps/local/prs.ts#held)
│   │   │     one stacked on a branch here that moved on since is marked for a restack; each names its worktree (apps/local/prs.ts#worktrees)
│   │   ├── /api/links ...... the links drawn between PRs; POST draws one, DELETE removes it → apps/local/notes.ts#saveLink
│   │   ├── /api/linked ..... the repos linked to the project, by the first folder of the links into them, the folders at its top, and the ones dismissed → apps/local/server.ts#serve
│   │   │     POST links one by its name and an absolute path in a git repo, its top kept; DELETE ?name= unlinks one, else 404; JSON only (apps/local/links.ts#linkRepo, apps/local/links.ts#nameFlaw)
│   │   │     kept in the store's linked.json, beside the review file, out of the repo, where treefy link writes too
│   │   │     /dismiss POSTs a name, dismissed or brought back: a repo the docs link into that you don't have asks no more (apps/local/links.ts#dismissRepo)
│   │   │     /near?name= where repos by those names likely are: a git repo's folder of that name beside the project or its main worktree, else one served here (apps/local/links.ts#nearRepos, apps/local/links.ts)
│   │   │     each review reads them; a change drops the reviews held, and their copies on disk are kept by them (apps/local/links.ts#linkedRepos)
│   │   ├── /api/prs/merge .. auto-merge on for an open PR, with the method you confirmed, for the head you saw: gh pr merge --auto → apps/local/prs.ts#merge
│   │   │     a draft, one merged or closed, or a head that moved since → 409; gh's own refusal → 502, in its words
│   │   │     an action is a POST of JSON only, so another site's page can't send one; each refusal says why (apps/local/prs.ts#Refusal)
│   │   │     one repo's actions run one at a time, so two at once can't undo each other's rebase (apps/local/prs.ts#act)
│   │   ├── /api/prs/restack  a stack whose parent here moved on, rebased with --update-refs at each of its worktrees, bottom up → apps/local/prs.ts#restackPlan, apps/local/prs.ts#restack
│   │   │     {"dry": true} says each rebase, where, and the branches that move with it, and gives a tag; only that tag runs it, else 409 (apps/local/prs.ts#actNow)
│   │   │     each replays every commit it holds past where it met the one below, the newest of them that one's tip held, so none of its own is dropped
│   │   │     a branch checked out nowhere rebases in a worktree made for it, removed after; a branch name as git takes one, never one it expands
│   │   │     a worktree with uncommitted changes → 409, nothing moved; a conflict stops it, the rebase aborted, the files named; nothing pushed
│   │   │     each worktree read without writing its index, for this and for clean up, so an agent's commit there never meets git's lock
│   │   ├── /api/prs/cleanup  the branches here whose PRs merged, and their worktrees, deleted, after a dry run the same way → apps/local/prs.ts#cleanupPlan, apps/local/prs.ts#cleanup
│   │   │     never a branch other PRs merge into: a release PR's dev, a back-merge's main; its rules above it (apps/local/prs.ts)
│   │   │     kept, with why: one an open PR still comes from, your own checkout's, one holding a commit the merged head didn't, or with uncommitted changes
│   │   └── /api/prs/checkout an open PR whose branch isn't here, checked out by gh pr checkout in worktrees/wt-<repo>-pr-<n>, after a dry run → apps/local/prs.ts#checkoutPlan, apps/local/prs.ts#checkout
│   │         that folder ignored there through the repo's own .git/info/exclude when git doesn't ignore it yet; then its branch is here, reviewed as any other
│   └── ① Another machine's, another site's or another user's request → refused: 127.0.0.1 only, its own Host, same-origin, the run's key; no path leaves the repo (apps/local/data.ts#safe)
│         the key: random each run, asked for on every /api/ route, else 401: as Authorization: Bearer, or ?key= (apps/local/server.ts#serve)
│         never a cookie: a browser sends one to every port of 127.0.0.1, where another account's server would catch it; the page and its files need none
│         a page gets it from its link; treefy app opens a page only you can read that sends the browser there
│         that page, a file, comes in as another site's: its top-level navigation to / with the key let through, nothing else (apps/local/server.ts#serve)
│         that page carries on the project and route it was opened with, ?project= and the hash: the app opens that project first (apps/local/app/main.tsx)
│         a snap browser can't read that page, in a hidden folder: it opens the bare address, whose API with no key says to open the printed link (apps/local/open.ts#showApp)
│         the app takes ?key= off the address, keeps it in its tab's session storage, this port's alone, for a reload, and sends it with each ask (apps/local/app/source.ts#runKey, apps/local/app/source.ts#api)
│         a second treefy app reads it in the file only you can read (apps/cli/treefy.ts#handOver)
│         its own Host: 127.0.0.1 or localhost by any port, as a forwarded port (VS Code Remote, ssh -L) reaches it on another
│         no page in a frame: each sends frame-ancestors 'none', and another site's frame is refused as its other requests are (apps/local/server.ts#serve)
├── 2. A snapshot page → the built app and a repo's data in one HTML file, with no server → apps/local/snapshot.ts
│     every review, the files they read, the tree docs' history and the PRs; home and temp paths written as ~
│     and the version of treefy that made it; the tour's sample, made from the data alone, none (apps/local/snapshot.ts#snapshotData)
│     this machine's home and temp folders, and any other as Linux and macOS name them: /home/<name>, /Users/<name>, /tmp, /var/folders/… (apps/local/snapshot.ts)
│     a committed link out of the repo, as to a key or to a folder (link -> ..), read as no file, so it never reaches the page (apps/local/io.ts#io)
│     the build's page that holds all in one script, its code colored on the page's own thread: no server to load a worker or a grammar from
├── 3. The app reads through one Source → the server's API, or the snapshot the page holds → apps/local/app/source.ts, apps/local/app/types.ts
│     a copy the server kept shows at once, and the one built behind it replaces it when it differs (apps/local/app/source.ts#api)
│     a change the server tells has the project, the review on screen and the notes asked for again (apps/local/app/store.ts#listen)
│     and, whatever the view, every other branch's and worktree's review read here, a pass at most every three seconds, so none stays as it was
│     a review whose read failed is asked for again the same way, as the change may have fixed it
│   ├── Where it stands → the view, the change, the selection, each move that goes somewhere a step back and forward retrace; settings and the project open last kept in this browser, your review in the repo; a project's reviews and tours never shown in another → apps/local/app/store.ts
│   │     going somewhere: another view, change, flow, doc, PR, tab or Wizard step, in Files another file or a definition; a pick, a line, a side, the commits shown or a search typed replaces the step (apps/local/app/lib/nav.ts#pushes)
│   │     each step keeps the scroll of the panes it shows, in the tab's session too so a reload keeps it, put back as you return to it while what it shows draws, until you scroll or press yourself (apps/local/app/lib/nav.ts#spotsOf, apps/local/app/lib/nav.ts#restore, apps/local/app/main.tsx)
│   │     back and forward: Alt and the arrows, the browser's own, and the mouse's side buttons, which Chromium takes as their mouseup's default (apps/local/app/lib/nav.ts#travel)
│   │     a snapshot page's steps in memory, its frame's history untouched: the keys and the side buttons walk them there, and past the first a preview opened on its own goes back to the page before; in a frame, never (apps/local/app/lib/nav.ts#Steps)
│   │     your review: each entry's marks, what each remembers, its answers, verdict and look, read through the Source as the project opens and as its file changes (apps/local/app/store.ts#reviewed, apps/local/app/store.ts#loadMarks)
│   │     a change shows at once, then goes to the Source, each in turn; a read that a change here overtook is dropped (apps/local/app/store.ts#changeReview)
│   │     the server's first read of a project sends what this browser kept of its review before, once, merged in, then gone from the browser; a snapshot keeps it there
│   │     (apps/local/app/source.ts#api, apps/local/app/source.ts#snapshot, apps/local/app/source.ts#keptReview)
│   ├── The shell → the project and change switchers, the tabs, the box, settings, the theme and the chime's buttons, and the keys → apps/local/app/ui/Shell.tsx
│   │     the project switcher connects a folder picked in the system's dialog (Browse…) or a GitHub link in a dialog of its own, the reason shown in place when refused, and disconnects one
│   │     a repo connected with submodules checked out asks, in a dialog, which of them to connect as repos of their own
│   │     the keys as a game's: the number row the views, W A S D move, the arrows scroll, Q and E the tabs, Space the main thing, Enter opens, Esc backs out; Shift a key's variant, Ctrl or ⌘ a step further
│   │     the arrows scroll the pane you read, a few lines, a page with Shift, the code picked sideways; a view that moves with them has them first (apps/local/app/ui/Shell.tsx#Shell, apps/local/app/ui/bits.tsx#scrollPane)
│   │     (apps/local/app/lib/keys.ts#KEYS, apps/local/app/lib/keys.ts#HELP); the rest around the left hand: T the session, F adds to it, R approves, P settings
│   │     every button with a key: Shift and a letter for a PR's actions, Shift+E every node in full, H the page's legend, Alt+T and Mod+Enter the session's
│   │     Space only marks, Ctrl and Space alone unmarks (⌘ and Space being a Mac's search), Shift and Space folds what's picked, its mark kept
│   │     with Double Space on in the settings, off at first, Space marks or unmarks only twice within 400 ms, once doing neither (apps/local/app/lib/keys.ts#twice, apps/local/app/lib/keys.ts#spaceDoes)
│   │     F1 or ? these keys, F2 or P settings, F3, / or Ctrl or ⌘+K the box, Ctrl or ⌘+F finds in the page on Review and the Wizard, else searches the code; Ctrl or ⌘+Shift+Z, or +Y, redoes what undo took back
│   │     F1, F2, F3 and Ctrl or ⌘+K pressed again close what they opened, its search field's focus no matter
│   │     a key whose button is elsewhere presses the first one shown that names it, as a click would (apps/local/app/ui/bits.tsx#pressKey)
│   │     a letter or digit by where it sits, the rest by what it types; none while typing in a field (apps/local/app/lib/keys.ts#matches, apps/local/app/lib/keys.ts#inField)
│   │     Space and Enter press a focused control only when the keys focused it; after a click they're the pick's (apps/local/app/lib/keys.ts#controlOf)
│   │     every key drawn one way, caps as the OS labels them, ⌘ ⌥ ⇧ on a Mac: the keys' dialog, the box, the tour, tooltips, toasts; a bracketed word that names no action stays words (apps/local/app/ui/bits.tsx#Keys, apps/local/app/lib/keys.ts#caps, apps/local/app/lib/keys.ts#keyed)
│   │     the keys' dialog searched by the start of a key's words or its caps, every word typed (apps/local/app/lib/keys.ts#findKeys)
│   │     ? on the top bar, or the key: Help, in tabs, Legend first, a tab per place as Tours has one per tour, at the page you're on; Shortcuts, the keys' dialog; and Tours, the tours; on Legend unless asked for Tours (apps/local/app/ui/Shell.tsx#Help, apps/local/app/ui/Legend.tsx#LegendTab, apps/local/app/ui/icons.tsx#Question)
│   │     every page has the legend in its header, its word beside its icon, H anywhere: the page's marks and colors beside everywhere's, the whole one in Help (apps/local/app/ui/Legend.tsx#LegendButton, apps/local/app/lib/legend.ts#placeOf)
│   │     a control with a key says it in its tooltip, on glass, as the pointer rests or the keyboard focuses it (apps/local/app/ui/bits.tsx#Tip, apps/local/app/ui/bits.tsx#tip)
│   │     Esc and a click outside close the top layer alone, whatever opened it: the tour, a dialog, settings, the box, a peek, a menu, the session
│   │     (apps/local/app/lib/layers.ts#layers, apps/local/app/ui/bits.tsx#useLayer, apps/local/app/ui/bits.tsx#pushLayer)
│   │     the chime muted beside the theme (apps/local/app/ui/Shell.tsx#flipMute); the files filtered from Files (apps/local/app/ui/Files.tsx#filterFiles)
│   │     toasts say what happened in passing: bottom left, small, on the app's glass, the newest three, the same words again starting the one showing over; they take no clicks, and ease out before they go (apps/local/app/store.ts#toast)
│   │     the change switcher: the pull requests first, each its number and title, its branch beneath; then the branches and worktrees with none, then the commits (apps/local/app/lib/prs.ts#pickerGroups)
│   │     a change picked there opens clean: nothing of the last one's (its commits picked, Wizard step, line, range, symbol, side) carries over (apps/local/app/ui/Shell.tsx#Shell)
│   │     the commits folded behind Recent commits, which C opens too; open when a commit is the change (apps/local/app/ui/Shell.tsx#Picks)
│   │     each group saying when it has none: "No pull request", "No other branch", "No commit"; a branch with a PR once, under its PR (apps/local/app/lib/prs.ts#prsByEntry)
│   │     a worktree whose branch has a PR under that PR too, right after its branch (apps/local/app/lib/prs.ts#withWorktrees)
│   │     a merged or closed PR a branch's only while the branch is where it was; moved on, the branch reads as one with no PR yet (apps/local/app/lib/inbox.ts#holds)
│   │     one ring, inside the edge and on its corners, for focus and for what the keys select: a card, a row, a tab (apps/local/app/styles.css)
│   │     shown only on what a key moved focus to, Tab or W and S down a list; never after a click, a shortcut, or a script's focus (apps/local/app/lib/ring.ts#watchRing)
│   │     and the layers and keys of the commits' picker, the rounds, the tour and its steps, their imports among them
│   │     (apps/local/app/ui/Commits.tsx, apps/local/app/ui/Rounds.tsx, apps/local/app/ui/Tour.tsx, apps/local/app/lib/tour.ts)
│   ├── The box → ⌘K: your recent places and commands first; any view, change, flow, node, file or command a few keys away → apps/local/app/ui/Palette.tsx#Palette
│   │     > commands, each with its key; @ the open file's symbols; # symbols anywhere; : a line; a number a PR; ? the prefixes; Tab cycles them (apps/local/app/lib/box.ts#read, apps/local/app/lib/box.ts#cycle)
│   │     the scopes in Tab's order, each with its prefix (apps/local/app/lib/box.ts#Scope, apps/local/app/lib/box.ts#SCOPES)
│   │     # matches the symbols tree docs name as you type, and asks the server where a whole name is defined
│   │     your recents kept in this browser, a project's own, the newest first, eight at most (apps/local/app/lib/box.ts#remember)
│   │     a menu, the change picker's too, stays a gutter inside the screen on a phone: its width capped, and slid back when its trigger sits far along the bar (apps/local/app/ui/bits.tsx#Menu, apps/local/app/lib/util.ts#inView)
│   │     the changes as the picker lists them, a PR by its number and title and found by its branch too (apps/local/app/lib/prs.ts#changesOf)
│   │     contents:, message: and path: search the history, as Sublime Merge does, each commit opening its review (apps/local/app/lib/box.ts#historyOf)
│   │     a file's outline: a Markdown file's headings, else its definitions as the core finds them (apps/local/app/lib/outline.ts#outlineOf, packages/core/src/symbols.ts#symbols, apps/local/app/lib/box.ts)
│   │     its commands reach into the views it opens, imports and all (apps/local/app/ui/Palette.tsx)
│   │     a bell: while the tab is open, the PRs and the notes read every 20 seconds; an agent's new commits, a check that starts failing or an answer to a note chime and say so in a toast (apps/local/app/ui/Prs.tsx#TurnBell)
│   │     what's news between two reads (apps/local/app/lib/prs.ts#turns, apps/local/app/lib/prs.ts#answered); its own two falling notes (apps/local/app/lib/sound.ts#SOUNDS); never the OS's notifications
│   ├── Draw → a text's trees on a page of their own: treefy's mark, then each tree in full, no header → apps/local/app/ui/Draw.tsx
│   │     a tree pasted anywhere outside a field opens it, as does the box's Draw a tree; each a step of history (apps/local/app/ui/Draw.tsx#pasted, apps/local/app/store.ts#draw)
│   │     treefy draw [<file>] [--port N] hands a tree, from a file in no repo or what comes in, to the app on the port, else serves one as treefy app does (apps/cli/treefy.ts#askApp, apps/cli/treefy.ts#appAt)
│   │     a file of a repo, or one a lone tree's fence names by its path → the app at that file instead: a tree doc in Docs, any other in Files (apps/cli/treefy.ts#fileOf)
│   │     a lone tree named review, or review and a word → that change's review, as treefy review reads it here (apps/cli/treefy.ts#changeOf)
│   │     kept by the server for its run, so a reload keeps it; a snapshot page keeps a paste in the page (apps/local/app/store.ts#drawing)
│   │     none, or one the server no longer keeps: a box to paste one in
│   │     its legend's markers as filters, as the plugin's: All, then each a line uses; one picked keeps its lines and the lines above them, opened (apps/local/app/lib/tree.ts#filtered, apps/local/app/ui/Draw.tsx#Drawn)
│   ├── Overview → what's next: every branch, worktree and PR in an inbox, by whose move it waits on; the repo's health, a small atlas → apps/local/app/ui/Overview.tsx
│   │     the tree docs in numbers, worked out from the catalog (apps/local/app/lib/derive.ts#factsOf)
│   │     loose: a doc its own repo's root can't reach, as the review flags it; with no root doc, none is loose, and Overview's health counts no reach (apps/local/app/lib/derive.ts#looseOf)
│   │     no root tree: Initialize treefy now leaves your agent a note to set treefy up as the skill says, or have you install it (apps/local/app/store.ts#initTreefy)
│   │     repos its docs link into that aren't linked: "N repos to link" under its name, which opens Settings at them, only while there are some (apps/local/app/ui/Linked.tsx#goLink)
│   │   ├── The inbox → your turn, the agent's, ready to merge, in progress and merged lately, each row saying why and offering what's next → apps/local/app/lib/inbox.ts#sortOf
│   │   │     a PR read first: its number and title, its branch after; a branch with none, its name and newest commit (apps/local/app/lib/prs.ts#titleOf)
│   │   │     in Overview's order: the sections waiting on someone, then where work stands, then merged lately (apps/local/app/lib/inbox.ts#OVERVIEW)
│   │   │     yours: ready, or new since you looked; the agent's: a must-fix open or changes requested, or what keeps an approved one from merging
│   │   │     ready to merge: approved here or on GitHub, or every change reviewed, its checks passing or running; merged lately: while its branch is here, else a week
│   │   │     Merge when ready only for the head GitHub would merge: the one the review here read, unless GitHub approved it (apps/local/app/lib/prs.ts#headOf)
│   │   │     in progress: with no verdict and nothing looked at as it is, a draft, uncommitted changes or a commit in the last five minutes (apps/local/app/lib/inbox.ts#WRITING)
│   │   │     none: a branch no longer anyone's turn, unless an open PR or its worktree's changes say it's live; it stays in the atlas and the picker
│   │   │     each branch and worktree here with its PR, then each PR with none (apps/local/app/lib/inbox.ts#rowsOf); the empty sections folded into a line (apps/local/app/lib/inbox.ts#groupOf)
│   │   │     a change the server tells reads its rows' reviews again, a pass at most every three seconds, so an agent writing fast isn't a rebuild a second (apps/local/app/store.ts#listen)
│   │   │     and the PRs, as often (apps/local/app/ui/Overview.tsx#Overview)
│   │   │     Merge when ready, Clean up and Review in a worktree go through the PR side's confirms (apps/local/app/ui/Prs.tsx#askMerge, apps/local/app/ui/Prs.tsx#askCleanup, apps/local/app/ui/Prs.tsx#askCheckout)
│   │   │     their keys the PR side's, Shift+M, Shift+X and Shift+D, on the row W and S focused, brought into view below the held top bar (apps/local/app/ui/Overview.tsx#Overview, apps/local/app/styles.css)
│   │   │     no Clean up offered for a branch other PRs merge into (apps/local/app/lib/inbox.ts#Change)
│   │   │     and the rest of its file, its imports among them (apps/local/app/lib/inbox.ts)
│   │   │     a change the server tells reads the rows' reviews and the PRs again (apps/local/app/store.ts#reread, apps/local/app/ui/Prs.tsx#readPrs)
│   │   ├── Where work stands → the base and a lane for each branch ahead of it, or with uncommitted changes, git log --graph on its side → apps/local/app/ui/Lanes.tsx#LaneGraph
│   │   │     each leaving the base where they part, or the tip of the branch it was built on; how far ahead and behind beside its name
│   │   │     its tip in its inbox section's color, the section beside it with why; a dashed ring that turns for its uncommitted changes
│   │   │     the lane under the pointer lit and the rest dimmed; pressed, it opens its review; read again as the server tells a change
│   │   │     a lane there for uncommitted changes alone stands for its worktree: its section, its review read ahead and opened (apps/local/app/lib/inbox.ts#laneEntry)
│   │   │     and the rest of its file, its imports among them (apps/local/app/ui/Lanes.tsx)
│   │   └── Read ahead on intent → a row the pointer rests on 65 ms has its review read, as instant.page waits, so pressing it opens at once; leaving first cancels it → apps/local/app/lib/intent.ts#intent
│   │         one pointer for the page: resting on another row waits its time again, for that one only (apps/local/app/lib/intent.ts#pointer, apps/local/app/lib/intent.ts#REST)
│   │         the inbox's rows, the lanes' and the recent commits', each through the one read a review has (apps/local/app/store.ts#loadReview)
│   ├── Review → the change, its progress, and three ways to read it → apps/local/app/ui/Review.tsx#ReviewView, apps/local/app/ui/Review.tsx#Workspace
│   │     its title its PR's, the number and title before the branch; opened on the first change with an open or draft PR, else the first branch the inbox doesn't leave out, else a commit (apps/local/app/lib/prs.ts#leadEntry)
│   │     a PR's GitHub button opens it there, Shift+G too
│   │     its progress in files, as its header counts them: a file reviewed once every change in it is marked, a tree doc's no code backs too; the changes pane's the same of what it lists (apps/local/app/lib/marks.ts#filesDone, apps/local/app/lib/marks.ts#filesOf)
│   │     and the rest of its file, its imports among them (apps/local/app/ui/Review.tsx)
│   │     a stacked branch's review opens under its stack, from the bottom up, each with its state; PgUp and PgDn open the one above or below (apps/local/app/ui/Prs.tsx#PrStack, apps/local/app/lib/prs.ts#stackOf)
│   │   ├── Read first → a row under its header: the pre-review's ✗ calls, its ?, then the agent's doubts and the must-read changes on changes not yet checked → apps/local/app/ui/Review.tsx#ReadFirst, apps/local/app/lib/first.ts#readFirst ← see [[docs/review]]
│   │   │     each opens what it points at, N the next, from the box too; none, no row; no pre-review, a button asks your agent for one (apps/local/app/ui/Review.tsx#openFirst, apps/local/app/ui/Review.tsx#askPrereview)
│   │   │     the pre-review and the doubts read as the tours are, again as the server tells a change (apps/local/app/store.ts#loadPrereview, apps/local/app/store.ts#loadDoubts)
│   │   ├── Flows → four panels, the flow driving the changes; the line between the flow and the changes drags → apps/local/app/ui/Review.tsx#Panels
│   │   │     the flow's tree as wide as its widest row's step, name and badges, at least 260px and never past a third of it and the code; dragged, a share kept in this browser
│   │   │     what a row says after its dot fills what's left and ellipsizes, its width not counted, as a root's words after its title's colon do (apps/local/app/lib/tree.ts#titled)
│   │   │     nor do the flags, sections and notes around the tree count: they wrap to it (apps/local/app/styles.css)
│   │   │     the root tree's panel on at first, as an agent's change often touches several trees, the files' off; each as you last left it, kept in this browser; their buttons edged, lit while on, Z and X too
│   │   │     a double click on the line between them puts the panes back as they first open, the tree's width auto again; every resize line drags so (apps/local/app/ui/bits.tsx#resizeDrag)
│   │   │     the flow's tree folds to a strip by Shift and Z or its edge dragged all the way narrow, the code taking its width; kept in this browser (apps/local/app/lib/util.ts#flowDrag)
│   │   │     the strip's centred double chevron opens it again, with its tip and key, by the keyboard too; no button of its own in the header
│   │   │     the snap shows as the edge is dragged, the button still held: the tree eases to its strip, the chevron sliding in; back out undoes it
│   │   │     the strip keeps its edge, to drag it back out to any width
│   │   │     a pick replaces the step on screen; back and forward go between flows, changes and files, each pane scrolled as you left it (apps/local/app/lib/nav.ts#pushes)
│   │   │     code no node explains: a button asks your agent, a must-fix note naming its files, to point a node at it or add one; asked once while open (apps/local/app/lib/prs.ts#explainAsk, apps/local/app/lib/prs.ts#asked)
│   │   │   ├── The root tree → every tree doc, the ones the change touches lit; a tree is reviewed once all under it is → apps/local/app/ui/Review.tsx#RootPane
│   │   │   │     in the root tree's order, each with what it attaches (apps/local/app/ui/Review.tsx#docRows, apps/local/app/ui/Review.tsx#subtree), then the code no node explains (apps/local/app/ui/Review.tsx#LOOSE)
│   │   │   ├── The flow → its tree, one line a node, picked or not; what a node says reads in its card beside it → apps/local/app/ui/Review.tsx#FlowPane
│   │   │   │     a tree's lone root stands for its whole flow: picked, its flow's changes; its check, the flow's (apps/local/app/lib/tree.ts#rootOf)
│   │   │   │     the node card: its line and notes, your agent's calls behind their mark and the node's own check at the right, always, the root's its flow's; its flags, its section (apps/local/app/ui/Review.tsx#NodeCard)
│   │   │   │     a section read as text, or as its diff (apps/local/app/ui/Review.tsx#Section)
│   │   │   │     its progress with a check for all of it (apps/local/app/ui/Review.tsx#DocState); the legend of its dots, checks and colors, the blue edge on code too, is the header's (apps/local/app/ui/Legend.tsx#LegendButton)
│   │   │   │     a must-read node says so, and the pre-review's calls on a node are your agent's mark beside your check, in the tree and the card, their words on hover; its flags one block over its section (apps/local/app/ui/Tree.tsx#Decor, apps/local/app/ui/Review.tsx#nodeNotes, apps/local/app/ui/AgentCall.tsx#CallPop)
│   │   │   ├── The changes → what the picked node's own line explains, the root's whole flow, else the flow's, a file's or all; the code it names when none changed → apps/local/app/ui/Review.tsx#ChangesPane
│   │   │   │     a node with no code of its own lists none, and says how many changes the nodes under it explain, and that its check marks its own lines when it has some (apps/local/app/lib/tree.ts#nodeLinks)
│   │   │   │     each change names the nodes that explain it once a name, the new line over the old, a long name cut (apps/local/app/ui/Review.tsx#ChangeCard, apps/local/app/ui/Review.tsx#short, apps/local/app/ui/Review.tsx#removedIn)
│   │   │   │     a must-read one says so; the agent's doubt on it, its lines edged as a call's; the pre-review's calls on its code (apps/local/app/ui/Review.tsx#doubtsOf, apps/local/app/lib/first.ts#codeCalls)
│   │   │   │     no block of calls or doubts: each is your agent's mark beside what it's about, once in a card and never one its node says (apps/local/app/lib/first.ts#placeCalls)
│   │   │   │     one on lines at the first of them; the file's on the header, with those on lines folded away or read since your review (apps/local/app/ui/Review.tsx#ChangeCard)
│   │   │   │     calls and doubts on lines pin to the first of them, one mark at the start of its numbers, the one that weighs most: ✗, ?, a doubt, ✓; the card's first numbers wider for it
│   │   │   │     the lines they are on carry your agent's dashed edge, hovered or not, old beside new on the new side; beside a node's blue edge, outside it (apps/local/app/lib/first.ts#pinnedRows)
│   │   │   │     it or its lines' numbers hovered, it shows them under the block's last line, the block lit: its numbers on your agent's ground, a hairline over and under it; pressed, they stay, on a plain surface (apps/local/app/ui/AgentCall.tsx#light)
│   │   │   │     each one's mark, whose it is in your agent's color, which edges it, where, its title and its words; Esc or a press outside closes it (apps/local/app/lib/first.ts#callPins, apps/local/app/ui/AgentCall.tsx#LineCall, apps/local/app/ui/AgentCall.tsx#CallPop)
│   │   │   │     your agent's marks never look like yours: a dashed square in its own color, orchid, which nothing else wears, its glyph (✓ ? ✗, ~ a doubt) in that color too, bold, a ✗ solid, and a spark on its corner, against your round check, solid once done (apps/local/app/ui/bits.tsx#CallMark, apps/local/app/ui/bits.tsx#CallGlyph)
│   │   │   │     every hover says whose, "Your agent's call: …" against "Your check: …"; the legend shows both side by side (apps/local/app/ui/Tree.tsx#CheckButton, apps/local/app/ui/Legend.tsx#LegendButton)
│   │   │   │     all of them, the must-read ones first; a file's changes in a row one card, checked as one, unless the settings split a file by its changes (apps/local/app/ui/Review.tsx#cardsOf, apps/local/app/ui/Review.tsx#oneCard)
│   │   │   │     its header held at the top as its lines scroll by, in two zones: its check's marks it or not, at the right end past its buttons, where GitHub puts Viewed,
│   │   │   │     or from the left edge to the file's icon, as the settings say; the rest folds or shows it where it is, a reviewed one folded shut too, its mark kept
│   │   │   │     its buttons their own, each zone its own hover; a reviewed one's header green, its code as clear as before
│   │   │   │     a press on its empty space picks it, lit, so Space marks it; what the keys pick comes to the pane's top (apps/local/app/ui/bits.tsx#reveal)
│   │   │   │     a short move eases, a far one jumps; measured again each frame until it holds, as cards out of sight are laid out at a guessed height until drawn (apps/local/app/lib/util.ts#aim)
│   │   │   │     checked once read past its top, it folds with the card below held where it stood; one of over 300 lines folds and opens at once, in a frame (apps/local/app/ui/bits.tsx#keepBelow, apps/local/app/ui/bits.tsx#useFold)
│   │   │   │     as wide as its pane, never its widest line: a pane widened and shrunk back, or scrolled through, leaves no card wider (apps/local/app/styles.test.ts)
│   │   │   │     each side of it highlighted whole, the words a changed line differs by marked; an added or deleted file's lines numbered once (apps/local/app/ui/Review.tsx#Lines, apps/local/app/lib/words.ts#wordMarks)
│   │   │   │     its lines drawn only near the view, on the scroll itself and past it either way by more than a fast frame scrolls, the rest empty room of their height
│   │   │   │     so a card of thousands of lines opens, folds and scrolls at once, never a blank row; a short block drawn whole once near (apps/local/app/ui/VList.tsx#VList, apps/local/app/lib/vlist.ts#stretchFor)
│   │   │   │     each list kept by its element, so the page's find brings a row into view as the list's owner would (apps/local/app/ui/VList.tsx#vlists)
│   │   │   │     the indentation every line it shows shares left out, its changes' and the lines opened around them, as the settings say; line numbers stay
│   │   │   │     (apps/local/app/ui/Review.tsx#ChangeCard, apps/local/app/lib/lines.ts#indentOf, apps/local/app/lib/lines.ts#columns, apps/local/app/store.ts#Settings)
│   │   │   │     line numbers pressed or dragged over put those lines in the review session, in Files too; shift stretches the last ones
│   │   │   │     (apps/local/app/ui/Hunk.tsx#dragLines, apps/local/app/lib/lines.ts#pin, apps/local/app/lib/lines.ts#positions)
│   │   │   │     ↑ and ↓ at its edges open twenty more lines at a time, read from its file after the change, as far as its start and end; its whole file opens in Files
│   │   │   │     the file read as they open, and again once its changes move (one undone here, the agent's edit), so the lines are the file's now; none in a file the change emptied
│   │   │   │     the lines between two changes of a card open from either end, the rest at once when twenty or fewer are left (apps/local/app/ui/Review.tsx#useGaps, apps/local/app/ui/Review.tsx#GapRows)
│   │   │   │     (apps/local/app/lib/lines.ts#gapsOf, apps/local/app/lib/lines.ts#opened, apps/local/app/ui/Hunk.tsx#MoreLines, apps/local/app/ui/Hunk.tsx#CtxRows)
│   │   │   │     a funnel hides the noise, here and in the files: reviewed, tests, generated (lockfiles, linguist-generated) and deleted, with a count
│   │   │   │     of what it hides; the change picked stays, and the choice is kept in this browser; Shift+F opens it (apps/local/app/ui/Noise.tsx#NoiseMenu, apps/local/app/ui/Noise.tsx#hides, apps/local/app/lib/noise.ts#NOISE)
│   │   │   │     generated as git reads .gitattributes at the review's head, at its top and each repo's (apps/local/app/ui/Noise.tsx#useGenerated, apps/local/app/lib/noise.ts#generated, apps/local/app/lib/noise.ts#tally)
│   │   │   │     a moved block reads as GitHub shows it, removed and added; each line numbered on its side (apps/local/app/lib/lines.ts#numbered)
│   │   │   │     a run of changed lines tinted, softer on dark, a hairline at its ends but on the block's own edge, old beside new too; its numbers and signs one clear gutter; rows meet with no seam, each whole device pixels high at the app's size and the screen's density (apps/local/app/styles.css, apps/local/app/store.ts#rowHeight, apps/local/app/lib/util.ts#rowOf)
│   │   │   │     ⇧V hides changes of whitespace alone, and a line only re-indented reads as unchanged, old beside new too (apps/local/app/lib/moves.ts#spaceOnly, apps/local/app/lib/moves.ts#respaced)
│   │   │   │     V turns the change picked old beside new, and back; a mostly rewritten one opens so where its pane is 900 pixels wide
│   │   │   │     only a card with lines before and after the change turns, by V as by its button, never an added or deleted file's (apps/local/app/ui/Hunk.tsx#twoSided)
│   │   │   │     old beside new lights the lines the node's link names, as one column does: a blue edge, its numbers' tip naming the node and what it names (apps/local/app/ui/Hunk.tsx#pickTip)
│   │   │   │     the line between old and new drags, kept in this browser; a double click puts it back; a side with no line a flat fill (apps/local/app/ui/Hunk.tsx#gripDrag)
│   │   │   │     (apps/local/app/ui/Hunk.tsx#Split, apps/local/app/ui/Hunk.tsx#sideOf, apps/local/app/ui/Hunk.tsx#useWidth, apps/local/app/lib/lines.ts#sideRows, apps/local/app/lib/lines.ts#rewritten)
│   │   │   │     on a worktree's review, an arrow beside a change's check undoes it there and tells the agent in the session; Ctrl or ⌘+Z puts it back
│   │   │   │     (apps/local/app/ui/Hunk.tsx#UndoHunk, apps/local/app/ui/Hunk.tsx#revertHunk, apps/local/app/store.ts#reread)
│   │   │   │     and the rest of their files, their imports among them (apps/local/app/lib/lines.ts, apps/local/app/lib/moves.ts, apps/local/app/lib/noise.ts, apps/local/app/ui/Hunk.tsx, apps/local/app/ui/Noise.tsx)
│   │   │   └── The files → off until asked for; folders that fold, as in the Files view; a file pressed lists its changes → apps/local/app/ui/Review.tsx#FilesPane
│   │   ├── Review marks → each code change, and each doc change no code backs; a check rings, glass for code and wood for a node or a flow → apps/local/app/lib/marks.ts#units, apps/local/app/ui/Review.tsx#check, apps/local/app/lib/sound.ts#chime
│   │   │     it rings on the click: a press wakes the sound's way out first, kept awake a minute after the last one (apps/local/app/lib/sound.ts#wake, apps/local/app/main.tsx)
│   │   │     each check a step that undoes instead of asking first: Ctrl or ⌘+Z takes it back, goes back where it was, says what came back and lights it (apps/local/app/store.ts#step, apps/local/app/store.ts#undo)
│   │   │     an unmark undone leaves each mark as it was, remembering when, at what revision and what lines it marked
│   │   │     and with Shift, or Ctrl or ⌘+Y, takes it again, there, lit; a new step ends what's left to redo (apps/local/app/store.ts#redo)
│   │   │     a check of many leaves the must-read changes out, each marked by its own, and says so; their node or flow stays part done (apps/local/app/lib/first.ts#bulk)
│   │   │     each mark remembers when, at what revision, and a code change's lines, the newest 400, in your review beside the marks
│   │   │     (apps/local/app/store.ts#mark, packages/core/src/marks.ts#Marked, apps/local/app/lib/marks.ts#units); the marks and the turn are the core's, shared by the server and the UI (packages/core/src/marks.ts, apps/local/app/lib/marks.ts)
│   │   │     a hunk that changed since you marked it shows what moved since, lines that came with the base gray, and Whole the rest
│   │   │     (apps/local/app/ui/Hunk.tsx#priorOf, apps/local/app/ui/Hunk.tsx#SinceLines, packages/core/src/marks.ts#since, packages/core/src/marks.ts#lastReviewed)
│   │   │     a branch's rounds: a chip for each revision you marked at, which diffs with now, or with another on shift; Shift+C the last, then the one before (apps/local/app/ui/Rounds.tsx#Rounds)
│   │   ├── Its verdict and turn → changes requested while a must-fix is open, approved when you say so; whose turn, and why → apps/local/app/ui/Verdict.tsx#VerdictBar, packages/core/src/marks.ts#turnOf
│   │   │     R approves it at its revision, ⇧R asks for changes and opens the session on a must-fix; each pressed again takes it back (apps/local/app/ui/Verdict.tsx#judge)
│   │   │     yours when it changed or the agent answered since you looked, the agent's while a must-fix is open; Overview shows each one's (apps/local/app/ui/Verdict.tsx#TurnPill)
│   │   │     a commit already in the integration branch no one's: done, already in it, unless changes were asked for or it was approved (apps/local/app/lib/inbox.ts#turnFor, apps/local/app/ui/Verdict.tsx#turnIn)
│   │   │     a revision is a branch's head commits, or a hash of what a worktree changed (packages/core/src/marks.ts#revOf); when you looked, kept as you leave, both in your review (apps/local/app/ui/Verdict.tsx#useLooked)
│   │   │     the verdict's and the look's types beside your review's, in the core, so the server needs none of the UI's code (packages/core/src/marks.ts, packages/core/src/marks.ts#Verdict, packages/core/src/marks.ts#Seen, packages/core/src/marks.ts#Reviewed)
│   │   │     G, anywhere, opens the next branch or worktree whose turn is yours, none the inbox leaves out as no longer anyone's (apps/local/app/ui/Verdict.tsx#nextYours)
│   │   │     and the rest of its file (apps/local/app/ui/Verdict.tsx)
│   │   ├── Its commits → a branch's, all, one, or a range with shift, picked by C; the flows and flags of those, the marks, verdict and turn the branch's → apps/local/app/ui/Commits.tsx#Commits
│   │   │     (apps/local/app/lib/commits.ts#picked, apps/local/app/lib/commits.ts#pickOf); the files read at the commits picked (apps/local/app/store.ts#shown)
│   │   │     shift stretches the range from the commit picked last in that branch, each branch its own
│   │   ├── Map → each flow as its tree against the changed files, a count of changes a cell, with how to read it → apps/local/app/ui/Review.tsx#MapView
│   │   └── Flags → an answer for each, and the PR body that carries them and passes treefy check → apps/local/app/ui/Review.tsx#FlagsView, apps/cli/body.ts#unanswered
│   │         each view opens with what it is and how to use it, folded away once read (apps/local/app/ui/Review.tsx#ViewHelp)
│   │         S goes to the next flag with no answer, its box focused, W to the one before, and Enter in one goes on to the next (apps/local/app/ui/Review.tsx#nextFlag)
│   │         the next is the first with no answer after the one at hand, in the order Flags lists them, around the end (apps/local/app/lib/derive.ts#flagAfter)
│   │         Shift+Enter shows where the flag at hand is, as its Show button does, in its box too (apps/local/app/ui/Review.tsx#FlagsView)
│   │         the PR body as GitHub shows it: each flow's tree as the app draws a diff, its changed sections, the flags answered (apps/local/app/ui/Review.tsx#PrBody)
│   │         Add to the review session: a note asks your agent to answer the open flags, keeping yours, and open or update the PR (apps/local/app/lib/prs.ts#prAsk)
│   ├── Wizard → the tour an agent wrote, a step at a time; with none, every node with something to review → apps/local/app/ui/Wizard.tsx
│   │     read again as the server tells a change, so a tour the agent writes once asked shows (apps/local/app/store.ts#loadTour)
│   │     back and next at a step's top, and its bar held at the bottom of the screen; a step picked shows at once (apps/local/app/styles.css)
│   │     A and D, or W and S, step back and on, the step in view in the list beside it; the arrows scroll the step; Space marks the step and goes on (with Double Space, twice, which unmarks a step reviewed); F adds it to the session
│   │     the pre-review's ✗, then its ?, then doubts and must-read changes, then by weight, its ✓ last (apps/local/app/lib/first.ts#byReading)
│   │     an agent's tour keeps its order, the calls on its steps shown; no pre-review, a button asks for one (apps/local/app/ui/Wizard.tsx#firstOf)
│   │     then what it left out, the walk's steps cut to what no step marks, so the Wizard done is the change reviewed (apps/local/app/lib/first.ts#leftOut)
│   │     a step's changes as the changes pane shows them, a file's in a row one card; the calls on its node behind your agent's mark by its title, not said again on its code
│   │     by weight: the core first, the node whose code changed most first, then docs alone, wiring and tests, each step saying why
│   │     (apps/local/app/ui/Wizard.tsx#autoTour, apps/local/app/lib/weigh.ts#weigh, apps/local/app/lib/weigh.ts#byWeight)
│   ├── Find in the page → Ctrl or ⌘ and F on Review and the Wizard: the words in what the page holds, its code drawn only near the view, from the data read already → apps/local/app/ui/Find.tsx#FindBar, apps/local/app/lib/find.ts#find
│   │     a bar on glass at the top right, its field picked as it draws; pressed in it, or Esc, it closes; pressed elsewhere while open, its field again (apps/local/app/ui/Find.tsx#findKey)
│   │     elsewhere, Files, Docs, Overview and the PRs, the key searches the code in Files, as before (apps/local/app/ui/Search.tsx#searchCode)
│   │     Review's: every flow's nodes, each its line, notes and section, then every change's lines, added, removed and left alone (apps/local/app/lib/find.ts#reviewLines)
│   │     the Wizard's: each step's words, its node's lines and its changes' lines, as the Wizard walks them (apps/local/app/lib/find.ts#stepLines, apps/local/app/ui/Find.tsx#walked)
│   │     in any case unless a capital, as Files' search; a moment after the typing stops, 500 lines at most, "500+" past them (apps/local/app/lib/find.ts#pattern)
│   │     n of N, Enter and Shift and Enter or the bar's arrows walking them; listed under it by flow and file, or by step, a row picking its match; the list folds
│   │     ↓ and ↑ in the field move a cursor through the rows listed, a folded group's left out, going nowhere; Enter goes to its row (apps/local/app/lib/find.ts#cursorTo)
│   │     a match goes where the app goes: a node picked in its flow, a change under the node picked when it explains it, else its first, a Wizard step
│   │     its line brought to the middle by the list that draws it, a reviewed card unfolded; the row lit amber, the words marked as text, never a row redrawn
│   │     (apps/local/app/lib/find.ts#rowOf, apps/local/app/ui/VList.tsx#vlists, apps/local/app/ui/Find.tsx#goTo, apps/local/app/ui/Find.tsx#linesIn)
│   ├── The review session → a window floating on every page: notes, questions and references for your agent in order, its answers beside them → apps/local/app/ui/Session.tsx ← see [[docs/notes]]
│   │     how you talk to your agent from treefy: its button in the app's blue, T opens it, F adds what you picked (apps/local/app/ui/Session.tsx#SessionDock)
│   │     Alt+T starts a new session, Mod+Enter copies its open notes, in its field too, where Enter alone adds a note
│   │     what a note asks on one row; Suggest a fix on the field's foot, one whole with it, while its first place is lines (apps/local/app/ui/Session.tsx#Dock)
│   │     each note, and each place in it, keeps where in the app it was written, and goes back there (apps/local/app/ui/Session.tsx#goBack)
│   │     then to the place itself: its lines a third down the pane and lit, its change or node opened when that view doesn't list it (apps/local/app/ui/Find.tsx#showPlace, apps/local/app/lib/find.ts#placeIn)
│   │     before it's sent, the composer shows those places as the note will: where each chip was added, else where it's written, following you as you move
│   │   └── Mentions → words picked in code, a tree, a doc or a PR offer to go in, quoted from where they are, the app's own words not; a right-click on any of those adds it as a chip, opens its file at the line, or copies it → apps/local/app/ui/Mention.tsx
│   │         a pre-review's call, an agent's doubt or a node's flag as itself: its place, its words quoted, which the chip and the menu show; a call's or a doubt's from its mark's popover (apps/local/app/lib/first.ts#callPlace, apps/local/app/ui/AgentCall.tsx#CallPop)
│   ├── Settings → in tabs, each a group of what it holds: System, the app as this browser keeps it, and Project, the project open's → apps/local/app/ui/Settings.tsx#SettingsDialog, apps/local/app/ui/bits.tsx#Tabs
│   │     System: the look, reading code, the review, the sound, and a reset (apps/local/app/ui/Settings.tsx#SystemTab)
│   │     the look: the theme, the app's size, the content centered (⇧L) or filling its pane, the space between lines, the trees' style and detail, how far a tree's level steps in
│   │     reading code: its size, a tab's width, long lines wrapped, the indentation every shown line shares left out
│   │     the review: going on after a check, Double Space, reviewed changes folded, a file split by its changes, where a change's check sits; the sound: the chime
│   │     Project: the repos linked to it, and its review marks cleared; opened from a link, a badge or the Overview's notice, Settings opens there (apps/local/app/ui/Settings.tsx#ProjectTab)
│   │     Linked repos, for the project open: each by its name and folder, to remove, and a name and a path to link one; a refusal said in place (apps/local/app/ui/Settings.tsx#LinkedRepos, apps/local/app/ui/Linked.tsx#loadLinked)
│   │     Needs linking first: each repo the docs link into that isn't linked, its links and the docs they're in; one press links the folder found, else Browse… picks it and links it; or "Not a repo I have" dismisses it (apps/local/app/ui/Settings.tsx)
│   │     their number a badge on the top bar's Settings and on its Project tab (apps/local/app/ui/Settings.tsx#SettingsButton, apps/local/app/ui/Linked.tsx#needLink)
│   │     Browse… fills the path from the system's folder dialog, as the project switcher's does (POST /api/pick), and the name from the folder's when none is written
│   │     the version of treefy in its header, the server's or the snapshot's, read as the page starts (apps/local/app/store.ts#version, apps/local/app/source.ts#api)
│   │     the size is CSS zoom: a place taken from the pointer is divided by it (apps/local/app/lib/util.ts#zoomOf), and the viewport's units too, as --vh and --vw
│   │     auto by default, by the screen's width: 100% on a laptop's, 120% on a 2560-wide one (apps/local/app/lib/util.ts#autoSize, apps/local/app/lib/util.ts#sizeOf)
│   │     the code's size in whole pixels, 12 to 15; one kept from before on a half pixel reads as the one above it (apps/local/app/lib/util.ts#codeSize)
│   ├── Links into other repos → a wikilink whose first folder names a repo linked to the project opens that repo's doc, the repo connected first when it isn't yet → apps/local/app/ui/Linked.tsx#openLinked, apps/local/app/lib/linked.ts#whereTo
│   │     caught on a press wherever the link is drawn, a tree or a doc's prose, by its data-doc (apps/local/app/ui/Linked.tsx); a snapshot reads no links, so its links stay as they were
│   │     from a branch's review, it opens that repo's review of the branch, or of its worktree on it, when it has one (apps/local/app/lib/linked.ts#entryFor)
│   │     one whose first folder is the project's own name or its top folder's opens the doc here, that folder dropped, with no note (apps/local/app/lib/linked.ts)
│   │     a repo neither linked nor a folder here: pressed, it says it isn't linked, and Settings opens at it (apps/local/app/ui/Linked.tsx#goLink)
│   │     those repos counted once for the project, across its flows: their links and the docs they're in (apps/local/app/lib/linked.ts#toLink, apps/local/app/ui/Linked.tsx#unlinked)
│   ├── The tours → a few steps over the app's main parts, and over its keys, each pointing at its part, on tea-timer, a made-up repo bundled with the app → apps/local/app/ui/Tour.tsx#startTour, apps/local/app/lib/tour.ts#TOURS
│   │     the app's: its views, your agent's calls beside your checks, the review session (apps/local/app/lib/tour.ts#STEPS); the keys': move, scroll, act, a key's variant, a step further (apps/local/app/lib/tour.ts#KEY_STEPS)
│   │     offered once beside the review session's button; turned down, it says where to find it, and the settings keep that it was offered (apps/local/app/ui/Tour.tsx#TourOffer)
│   │     its card held bottom left, its ring gliding to each part; A and D step, Esc ends it when it's the top layer (apps/local/app/ui/Tour.tsx#Tour)
│   │     done to its last step, Help opens on Tours at that tour, checked Done, kept in this browser; ended early, none (apps/local/app/ui/Tour.tsx#toursDone, apps/local/app/ui/Tour.tsx#endTour)
│   │     a tiny "Don't press me" at the Tours tab's foot, a plain link to a video in a new tab (apps/local/app/ui/Tour.tsx#ToursTab)
│   │     a key a step shows works there as in the app, and the card notices it quietly (apps/local/app/lib/tour.ts#keysOf)
│   │     the review session walked open, part by part: a session, its notes, a note's kinds, the field, the copy; folded again after, as it was (apps/local/app/lib/tour.ts#TourStop)
│   │     its field not focused while the tour walks it, so the tour's keys stay the tour's (apps/local/app/ui/Session.tsx#Dock)
│   │     Help's Tours tab: a tab per tour, each listing its steps by title, each starting it there; the box, a tour's end and its card's All steps open it at a tour (apps/local/app/ui/Tour.tsx#ToursTab, apps/local/app/ui/Tour.tsx#openTours)
│   │     the sample a snapshot's data, read as a snapshot page reads it, in a chunk of its own; never in a snapshot page (apps/local/app/sample.json, apps/local/app/lib/tour.ts#SAMPLE)
│   │     written by a script from a repo it makes with fixed dates and author (apps/local/sample.ts#sample, apps/local/snapshot.ts#snapshotData)
│   ├── ?perf → each move's time against 100 ms, in a corner: a route change, opening a review, a file → apps/local/app/ui/Perf.tsx#start
│   │     from its input to the paint once the page settled: no read still out, nothing drawn still changing but code coloring in (apps/local/app/lib/perf.ts#moves)
│   ├── Docs and PRs → two atlases, the tree docs' lit along the paths to a change, and the PRs'; each in one of five shapes picked beside its legend → apps/local/app/ui/Atlas.tsx, apps/local/app/lib/graph.ts#plan
│   │     both drawn as one graph, docs as stars in radial and force (apps/local/app/ui/Graph.tsx#GraphDraw, apps/local/app/ui/Graph.tsx#docsGraph, apps/local/app/ui/Graph.tsx#prsGraph)
│   │     and the rest of their files, the graph's types, its markers and its lines among them (apps/local/app/lib/graph.ts, apps/local/app/ui/Graph.tsx)
│   │     in radial, force and islands each branch the PRs merge into is a hub they gather around, spokes to it (apps/local/app/lib/graph.ts#hubbed)
│   │     each line its own color, a branch's whatever else shows: its PRs' rings, its lines, its cards' edges (apps/local/app/lib/graph.ts#hues, apps/local/app/lib/graph.ts#slot)
│   │     a PR's marker: its state as the shape and fill in its ring; its checks, a conflict, a restack; bold when it's news (apps/local/app/ui/Graph.tsx#Marker)
│   │     a branch with no PR yet beside the PRs, on its base: by its name, "no PR yet" beneath, dimmer beside a PR, its line too; a worktree as its branch (apps/local/app/ui/Graph.tsx#prsGraph)
│   │     each name measured and cut to fit, none over another, the core or a line it can keep off (apps/local/app/lib/graph.ts#fit, apps/local/app/ui/Graph.tsx#measure)
│   │     force: a simulation that settles, then stops; a crowd still tangled pushed apart (apps/local/app/lib/graph.ts#step, apps/local/app/lib/graph.ts#simulate)
│   │     metro: columns in time, each line on the free row nearest its trunk, below or above it, a row taken again once its line ends (apps/local/app/lib/graph.ts#metro)
│   │     nodes glide between shapes and follow the pointer; one dropped stays, in every shape; in metro, what meets it follows it (apps/local/app/lib/graph.ts#track)
│   │     a drag pans or moves a node, and never picks the names it passes as text (apps/local/app/styles.css)
│   │     the view fits the whole graph as it opens and as the data changes; it glides to a pick only as you make one, and to the wheel
│   │     a press on the background, esc or the picked card's close lets the pick go; its controls stay in the window at any size
│   │     W and S walk the list beside it, the map gliding to each, A and D out and in; the arrows move around, as a camera pans, Q and E change the shape, = and - zoom, Space fits it all
│   │     with nothing to draw, it says what's missing and how to get some (apps/local/app/ui/Atlas.tsx#AtlasEmpty)
│   │     a PR picked: its stack, what it names, your links, its flows, and to review it, note it or link it (apps/local/app/ui/Prs.tsx#PrSide)
│   │     the tab, its key and the box open on the PR of the change open, a worktree's its branch's (apps/local/app/lib/prs.ts#viewOn, apps/local/app/ui/Shell.tsx#goView)
│   │     each PR's checks as one glyph, "conflicts" or "behind", and bold when it changed since you looked, which this browser keeps (apps/local/app/ui/Prs.tsx#CheckDot, apps/local/app/ui/Prs.tsx#isNews)
│   │     a branch here that conflicts with the base or another branch says which, and its card lists the files
│   │     Merge when ready on one approved on GitHub, or whose every change is marked reviewed here at GitHub's head, with the repo's method (apps/local/app/ui/Prs.tsx#askMerge)
│   │     each action asks first in one confirm: exactly what will change, a spinner, then a tick or the refusal in place (apps/local/app/ui/Prs.tsx#Confirm)
│   │     each with a key: Enter reviews it, Shift+M merges when ready, Shift+X cleans up, Shift+D a worktree, Shift+B restacks, Shift+G GitHub, Shift+A a link, F a note, R reads again
│   │     Restack on a branch whose parent moved on; Clean up for the merged branches still here, or one merged PR's branch and worktree (apps/local/app/ui/Prs.tsx#askRestack, apps/local/app/ui/Prs.tsx#askCleanup)
│   │     Review in a worktree on an open PR whose branch isn't here, which opens its review; once it merges, its card offers to remove it (apps/local/app/ui/Prs.tsx#askCheckout)
│   │     and the rest of the PR side's file, its imports among them (apps/local/app/ui/Prs.tsx)
│   │     a doc picked is read in the docs atlas's side: its tree, sections, links in, code and history (apps/local/app/ui/Docs.tsx)
│   │     a node asked for, in the doc open too, is picked and scrolled to; the docs atlas and the PRs' each keep their own pointer and picks
│   │     docs listed as the root tree draws them, then each other repo's root tree, which the review's root tree shares (apps/local/app/ui/outline.tsx#Outline)
│   │     a doc two of them attach under the first reached, beside the docs its parent attaches, so the last one drawn ends its rails (apps/local/app/ui/outline.tsx#outline)
│   ├── Files → every file in the repo as VS Code's explorer lists them, and a file, each line under the nodes whose symbol holds it → apps/local/app/ui/Files.tsx, apps/local/app/lib/files.ts
│   │     the files no node names shaded; a snapshot, which holds no list, shows the files named and changed (apps/local/app/ui/Files.tsx#useRepoFiles)
│   │     folders first, a chain of lone folders as one, each folding, a whole repo's closed but around what's named, changed or open; W A S D walk them (apps/local/app/ui/FileTree.tsx, apps/local/app/lib/files.ts#fileTree, apps/local/app/lib/keys.ts#KEYS)
│   │     a file read once draws at once, and one is read as the pointer rests on it; its lines drawn only near the view, as a change's are (apps/local/app/store.ts#readFile, apps/local/app/ui/VList.tsx#VList)
│   │     each file and folder with its icon from Charmed Icons, picked as VS Code picks it: by name, else by the longest extension, each under its folder first (apps/local/app/lib/files.ts#iconFor, apps/local/app/ui/icons.tsx#PathIcon)
│   │     above it, its folders, its name and the symbols around the line in view, each crumb a menu of what's beside it (apps/local/app/ui/Crumbs.tsx#Crumbs)
│   │     the first lines of the scopes the view is inside stick at its top, each a way back up to its scope
│   │     beside it, its outline, as the box's @ lists it: each symbol with the nodes that name it, a dot where the change touches it, the one in view lit (apps/local/app/ui/FileSide.tsx#Outline)
│   │     B: who last changed each line, a run of one commit's lines under its subject, warmer the newer (apps/local/app/ui/Files.tsx#blameOn)
│   │     a Markdown file reads as it renders, its trees drawn as trees; Source, a line aimed at or the blame shows its lines (apps/local/app/lib/md.ts#parts)
│   │     a commit opens its review, with its flows; a step goes to the blame before it, the file as the commit before left it
│   │     its history beside it: the commits of the lines picked, else of the symbol aimed at, else of the file (apps/local/app/ui/FileSide.tsx#CodeHistory)
│   │     a node in Docs shows the commits that changed the symbols and lines it names, each opening its review
│   │     its sidebar searches the code instead, as VS Code's search view: Ctrl or Cmd+Shift+F, or Q and E, the query kept in the page's address (apps/local/app/ui/Search.tsx#SearchPane)
│   │     words as written, /regex/, path: and symbol:, a capital telling case apart (apps/local/app/lib/box.ts#search, apps/local/app/lib/box.ts#finder)
│   │     in the working tree or either side of the review, its hits by file or by the nodes that name them, each opening at its line
│   │     a hit opens on the side searched when the review changed its file, else as the working tree holds it; no side or range from before carries over
│   │     a binary file shows what it is, its kind and size, never its bytes; from the server, Open on your computer opens the copy on disk
│   │     (apps/local/app/ui/Files.tsx#BinaryFile, apps/local/app/lib/files.ts#kindOf, apps/local/app/lib/files.ts#bytes, apps/local/app/source.ts#api)
│   │     an image drawn instead, from the server: before and after side by side for a modified one, its one side when added or deleted (apps/local/app/ui/Files.tsx#ImageFile, apps/local/app/lib/files.ts#imageSides)
│   │     each an <img> of /api/image's bytes, never inlined, with its kind, size and pixels; an SVG's source a press away; over 10 MB its size alone
│   ├── A peek → Ctrl or Cmd and a click, or F12, on a name in Files or a change's lines: its definition under the line → apps/local/app/ui/Peek.tsx#PeekKeys, apps/local/app/ui/Peek.tsx
│   │     or See references and uses, in our right-click menu on a name there (apps/local/app/ui/Peek.tsx#peekableAt, apps/local/app/ui/Peek.tsx#peekWord, apps/local/app/ui/Mention.tsx)
│   │     Shift+F12, or Shift with the click, shows its uses as VS Code's references do: the files on the right, each ruled off, each line picking, a double click opening it there; the picked file on the left (apps/local/app/ui/Peek.tsx#Places)
│   │     that file whole, however long, drawn near the view only, in a scroll of its own as thin as the app's; the uses lit, the name in them, the picked one a third down (apps/local/app/ui/Peek.tsx#FilePane)
│   │     each use marked on its scrollbar, as VS Code and Chrome mark matches; a press on a mark scrolls there and picks it (apps/local/app/ui/ScrollMarks.tsx#ScrollMarks)
│   │     a definition the same: its file whole, its lines lit and scrolled to; several listed beside it as the uses are; a double click on any line opens it in Files; one pane over the other when narrow
│   │     Esc closes it, and the view keeps its place
│   │     matched by name, and says so; asked from its own definition, it lists the uses (apps/local/app/ui/Peek.tsx#Peek, apps/local/app/ui/Peek.tsx#Places)
│   ├── Open where you'd edit → . opens VS Code at the line you're on, the change or the node picked; the box opens it on GitHub too → apps/local/app/ui/where.ts#openInEditor
│   │     the line the pointer was on in Files, a change's first changed line, a node's first code place (apps/local/app/ui/where.ts#placeHere)
│   │     in the worktree it's in, a branch's own when it's checked out in one, a submodule's at the file's path in it; GitHub at the branch or commit, a worktree's at its branch (apps/local/app/ui/where.ts#openOnGitHub)
│   │     the links: vscode://file/<path>:<line> and GitHub's blob/<rev>/<path>#L<line> (apps/local/app/lib/editor.ts#vscodeUrl, apps/local/app/lib/editor.ts#githubUrl)
│   └── The look → Geist, black and white with one blue, light and a soft dark, all from the tokens on :root → apps/local/app/styles.css, apps/local/app/ui/icons.tsx, apps/local/app/ui/bits.tsx
│         Geist and Geist Mono served with the app, the geist package's variable fonts, so it needs no internet for its type; a snapshot's page holds them as data (apps/local/app/fonts/Geist-Variable.woff2, apps/local/app/fonts/GeistMono-Variable.woff2, apps/local/app/fonts/OFL.txt, apps/local/vite.config.ts)
│         one type scale, 11px to 34px, body text at 14px; space on a 4px grid; the colors measured in both themes
│         text at 4.5:1 and icons at 3:1 or more on every surface, the diff's rows too; a fill that carries white in its own darker color
│         a changed row tinted quietly, a tree's and the code's alike, the sign and the edge carrying its color, so a file or a flow added whole isn't a wall of green
│         an avatar's color one lightness for every hue, so its initial reads (apps/local/app/lib/util.ts#hue)
│         the review session in the app's own blue, a quiet emphasis: its header, no glow; in its composer, a note's kind in its color: must-fix red, question blue, FYI teal
│         one set of motion: controls ease and press, pills slide, checks draw in, folds ease, overlays open from their anchors; still with less motion
│         (apps/local/app/ui/bits.tsx#useSlide, apps/local/app/ui/bits.tsx#useFold)
│         the files' and folders' icons: Charmed Icons under its license, a set common repos meet, in Charmed Light's colors in the light theme and Charmed's in the dark; written by a script from a copy of the pack (apps/local/app/lib/charmed.ts, apps/local/icons.ts)
│         glass: the bars, dialogs, menus, popovers and the review session let the page show through, blurred, a menu inside a bar too; solid with less transparency asked for
│         the Wizard's bar clear of the session's button; a dialog fits the window, its list scrolling inside, the box's chips wrapping
│         a phone, 375 px up, and a small window: no page scrolls sideways and no control is cut (apps/local/app/styles.css)
│         at 560 px and less the top bar keeps the switchers and the box, the tabs their icons with the open one named; heads, bars and settings wrap
│         there too the Legend button is its icon alone, Help's rows one under another, its sub-tabs scrolled sideways, and the PRs' map drops its own legend
│         a pane's head too narrow for its title and its controls puts the controls under the title, never squeezing it to a letter, as the flow's at 1280 px
│         Files switches between the files and the file (apps/local/app/ui/Files.tsx#Files); a doc read or a PR picked opens over the map below 1180 px (apps/local/app/ui/Atlas.tsx)
│         code scrolls inside its own view to a line's end; the tour's card moves up while the part it points at is low (apps/local/app/ui/Tour.tsx#Tour)
└── 4. Trees as blocks, a node with its notes: lines and dots, each dot saying what it is, or the text rails → apps/local/app/lib/tree.ts#groups, apps/local/app/lib/tree.ts#Group, apps/local/app/ui/Tree.tsx
      a node on one line, its name first and what it says quieter, picked too; all with Details in full, its code as chips (apps/local/app/lib/tree.ts#parts)
      its markers as the Claude plugin draws them: pills in their hue before its words, a note's before the note's; the legend's name their tooltip (apps/local/app/ui/bits.tsx#Pill, apps/local/app/lib/tree.ts#unmarked)
      its check empty, a pie filled as far as its changes are reviewed, or done (apps/local/app/ui/Tree.tsx#CheckButton, apps/local/app/lib/marks.ts#shareOf)
      hover and the pick tint its rows under the words, a bar at its left on top; on a diff's green, the words in the text's own color
      a parent's line one weight all the way down: a middle branch leaves it at the turn, and only the branch takes a change's color (apps/local/app/ui/Tree.tsx#Guides)
      laid out as Tidy draws them (apps/local/app/lib/tree.ts#layout); sections as safe Markdown, code colored by Shiki off the page's thread, and the rest of the app's helpers
      (apps/local/app/lib/derive.ts, apps/local/app/lib/highlight.ts, apps/local/app/lib/md.ts, apps/local/app/lib/util.ts, apps/local/app/env.d.ts)
      a section's HTML shown as text, in a code span or after a tag too, its links only to the web, mail or the page (apps/local/app/lib/md.ts#render)
      code plain at once, then colored in a worker a chunk of lines at a time, the first a screen past where the view opens (apps/local/app/lib/highlight.ts#useTokens, apps/local/app/worker.ts)
      a long block colored a chunk at a time as any other, as its views draw only the lines near their view; words in the theme's own color carry no style
      so a row holds few elements; a tab as wide as the settings say (apps/local/app/lib/shiki.ts#highlight, apps/local/app/styles.css)
      once the page is idle, the review's changed files and the first tree docs colored ahead, readying each grammar's rules with real code (apps/local/app/main.tsx)
      each chunk going on from the grammar's state where the last ended; each grammar read the first time a file needs it (apps/local/app/lib/shiki.ts#highlight)
      and its package: the app built by Vite, Preact through Oxc's JSX, its tests on Node (apps/local/package.json, apps/local/vite.config.ts, apps/local/vitest.config.ts, apps/local/tsconfig.json, apps/local/.gitignore)
```

## treefy app [--port N] [--no-open] [--review]

The app opens in a window of its own: a Chromium-family browser's app window (`--app`), with no tabs or address bar, in a browser profile of treefy's own (`<config>/treefy/chrome`, beside its keys), so the window is never your everyday browser: none of your extensions read the review, quitting either leaves the other open, and it asks nothing on its first start (ADR-076); from the first of Chrome, Chromium, Brave, Edge and Vivaldi on the PATH (a snap's is left out, as it can't read the page below), or `$TREEFY_BROWSER`, which set empty means the default browser. With none, the default browser opens it in a tab. Windows always has Edge; a Mac uses the first of those apps it has, else its default browser. Only an app window is told it is one, by `?app=1` on the opener page's address, which the app keeps on its own so a reload keeps it (ADR-045): there the browser's context menu stays shut outside text fields, the app's own menus open as before, and the shortcuts a page can catch that make it read as a web page (print, save, view source, open a file, history, downloads, bookmarks, caret browsing, the menu bar, help, the developer tools) do nothing; zoom, reload, find and text editing stay. A tab, a link opened by hand and the snapshot pages keep the browser's own. The dev server keeps the developer tools and the menu. A second `treefy app` on a port one already serves doesn't fail on it: it reads that run's key from the file only you can read, connects its repo there as Connect a folder… does, asks it to show that repo (`POST /api/open`), prints that run's address and ends, so there is one server however often it starts. With `--review` it opens at the change `treefy review` reads here, by its id in the hash (`#review?entry=branch:<name>`, else the worktree's uncommitted changes), started or handed over alike.

It listens on 127.0.0.1 alone, answers only its own Host (DNS rebinding) and refuses what a browser says another site sent (`Sec-Fetch-Site`), which keeps out other machines and other sites. Another user of the same machine can reach 127.0.0.1 too, with a request that says nothing of where it comes from, so every `/api/` route also asks for a key made at random each run: without it, 401, and nothing is read or done. It prints its address with the key, `http://127.0.0.1:8733/?key=<key>`, and writes the key to `keys/<port>` in `$XDG_CONFIG_HOME/treefy`, else `~/.config/treefy`, a file only you can read (0600, in a folder only you can open; on Windows, your profile's), gone when it stops; a second `treefy app` reads it there. A program's command line is there for others on the machine to read (`/proc/<pid>/cmdline`, `ps`), so the browser is opened on a page beside the key, named as its file with `.html` added, that only you can read too: only its path is on any command line, and it sends the browser on to the address with the key. The app takes the key off its address and keeps it in its tab's session storage, which is the origin's own, so this port's alone, for a reload, back and forward. It is never a cookie: cookies ignore ports, so a browser would send one for 127.0.0.1 to every port there, a server another account on the machine runs too, which could then use the API. The page and its files hold nothing of yours, so they need no key; only the API does. The page carries on the project and the route it was opened with, `?project=` and the hash, by a script; a refresh beside it sends a browser that runs no script to the app alone. A browser calls that navigation, from a file, another site's (`Sec-Fetch-Site: cross-site`), so the server lets through exactly that: a top-level `GET /` (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`) carrying the key; any other request another site sends is refused as before. The app then takes the key off its address, as above. A snap browser (Ubuntu's Firefox and Chromium) can't read that page: snap's `home` interface covers only the files in your home that aren't hidden, and the page is under `.config`. So when the desktop file `xdg-mime` names for HTML runs its browser from `/snap/bin`, treefy app opens the bare address, `http://127.0.0.1:<port>/`, still with no key on any command line: the app loads, and its API, with no key, answers 401 and says to open the link treefy app printed in the terminal, which the app shows. No page loads in a frame: every page sends `content-security-policy: frame-ancestors 'none'`, and a frame's request from another site is refused as any other request of its. The app sends the key with each ask, as `Authorization: Bearer`, and as `?key=` on its event stream and its images' addresses.

The first run builds the UI into `apps/local/dist`, which git ignores, so a rebuild never shows up as a change to review: the page, the worker that colors its code with a file for each grammar, and in `page/` the page a snapshot inlines, in one script. Each build is stamped with a hash of what it's made from: the app, the core's code it bundles, the build and its Vite config, and the workspace's lockfile. So a `treefy app` started after a pull that changed any of it builds again, rather than serve the app as it was; a server already running serves what is built, so a change made while it runs needs `pnpm build` in `apps/local/`. A plain clone has no packages: the first run installs this app's and the core's with pnpm. In `apps/local/`, `pnpm dev` serves the app's source through Vite with hot reload instead, the worker's too, from its source.

More repos join from the project switcher: Browse… picks a folder in the system's folder dialog, which the local server opens (zenity or kdialog on Linux, the Finder's on macOS, Windows Forms' on Windows), and serves the git repo whose top folder holds it, a submodule as a repo of its own, with its own branches and PRs. With no folder dialog, `treefy app` started in the repo's folder connects it. GitHub link… opens a dialog that takes a link: `gh` clones that repo once into `$XDG_DATA_HOME/treefy/repos/<owner>/<name>`, else `~/.local/share/treefy/repos/…`, and it is connected as any folder; the request waits for the clone, which a big repo takes minutes for. A path typed by hand is no longer taken. When the repo connected has submodules checked out that the server doesn't serve yet (`.gitmodules`' paths, inside the repo, each with its `.git`), a dialog lists them, each ticked, and connects the ones still ticked as repos of their own; their files stay in the repo around them too. The repos you connect are kept for you in `repos.json`, in `$XDG_CONFIG_HOME/treefy`, else `~/.config/treefy`, so the next `treefy app` serves them too, wherever it starts; a folder gone since is skipped. Disconnecting one takes it off the list; the repo `treefy app` started in stays.

## /api/marks

Your review of each entry lives beside the notes, as review.json in the store, the folder .git/treefy of the repo's home: the outermost repo around the folder, as [[docs/notes]] finds it. Only what you did reviewing goes there; the app's settings, the noise filter, the atlases' shapes, the panels and your recent places stay in the browser. One file holds every repo of the home: the home's own under `""`, and a submodule, or a worktree, served as a repo of its own under its path from the home's root (`lib`, `worktrees/wt-lib-x`). Then each entry by its id, as the core's `idOf` writes it: `branch:<name>`, `worktree:<path>`, `commit:<rev>`, `commit:<from>..<rev>`.

```json
{
  "version": 1,
  "projects": {
    "": {
      "entries": {
        "branch:wt/send": {
          "marks": ["c:packages/core/src/review.ts:1x3k9qa", "n:docs/review.md#a change:0p2v7c"],
          "marked": {
            "c:packages/core/src/review.ts:1x3k9qa": {
              "rev": "6b1f0c2e9d4a7b3c5e8f1a2d4c6b8e0f2a4c6e8b",
              "at": "2026-11-25T10:00:00.000Z",
              "file": "packages/core/src/review.ts",
              "lines": [" export function send(batch: string[]) {", "-  return batch.length", "+  return batch.length > 0", " }"]
            },
            "n:docs/review.md#a change:0p2v7c": { "rev": "6b1f0c2e9d4a7b3c5e8f1a2d4c6b8e0f2a4c6e8b", "at": "2026-11-25T10:01:00.000Z" }
          },
          "answers": { "packages/core/src/review.ts changes code no node explains": "a helper; its node comes with the next change" },
          "verdict": { "kind": "approved", "rev": "6b1f0c2e9d4a7b3c5e8f1a2d4c6b8e0f2a4c6e8b", "at": "2026-11-25T10:05:00.000Z" },
          "seen": { "rev": "6b1f0c2e9d4a7b3c5e8f1a2d4c6b8e0f2a4c6e8b", "at": "2026-11-25T10:06:00.000Z" }
        }
      }
    }
  }
}
```

| Field | What it holds |
| --- | --- |
| `version` | `1`. A file of another version, or one that isn't JSON, is neither read nor written over: the server answers 500. |
| `marks` | What is marked reviewed, each once. A code change's mark is `c:<path>:<hash>`: its file's path from the repo's top, and the FNV-1a hash, in base 36, of its hunk's lines joined by `\n`, each led by ` `, `+`, `-` or `\` as git writes them; a hunk its file holds again, line for line, is numbered from its second time, `c:<path>:<hash>:2`, so each is its own. A file with no hunks is `c:<path>:<hash>`, the hash of its new blob id, when it has one (a binary, or an untracked file too big to read), so a replaced image is new again; else (renamed alone, deleted) `c:<path>:<status>`. A node whose change is in its doc alone is `n:<doc>#<node>:<hash>`, the hash of its line, notes and section (`packages/core/src/marks.ts#changeMark`, `apps/local/app/lib/marks.ts#nodeMark`, `packages/core/src/marks.ts#hash`). So a mark stays while its hunk reads the same, whatever commit brings it. |
| `marked` | What the newest 400 marks remember, by mark: `rev`, the change's revision when it was marked (a branch's or a commit's head commits, each repo's joined by commas, or `w:<hash>` of what a worktree changed; `""` when the app didn't know it yet), `at`, ISO 8601, and for a code change its `file` and `lines`, the hunk as it read then: what a hunk that changed since is compared with. A mark taken back forgets. |
| `answers` | The answer to each flag, by the flag's text as the review writes it; none empty. |
| `verdict` | What you said of it, `approved` or `changes` (requested), at a revision, and when; none once taken back. |
| `seen` | When you last looked at it, at what revision: what changed after it is new to you. |

The core holds what each part shares of it (`packages/core/src/marks.ts`). A writer reads the file, changes it and writes it whole, in one go for each change, through a temp file in the same folder renamed over it; one that held a copy and wrote it later would undo another app's changes. The routes, each with `project=<name>` as the others:

| Route | Asks | Answers |
| --- | --- | --- |
| `GET /api/marks` | `&entry=<id>` for one entry, else all | `{"<entry>": <its review>}`, `{}` when there is none |
| `POST /api/marks` | a change, as JSON: `{"entry", "mark"?: {"<mark>": {"rev", "at", "file"?, "lines"?}}, "unmark"?: ["<mark>"], "answers"?: {"<flag>": "<answer>"}, "verdict"?: {"kind", "rev", "at"} or null, "seen"?: {"rev", "at"}}`; an empty answer removes it, null clears the verdict | `{"<entry>": <its review after>}` |
| `POST /api/marks/merge` | entries' reviews to merge in, as JSON: `{"<entry>": {"marks", "marked", "answers", "verdict"?, "seen"?}}` | every entry's review after |

A body checked and found wanting is refused with why, 400, and nothing is written: a key it doesn't know, an entry not 1 to 512 characters, a change that names nothing to change (an empty `mark` or `unmark` beside it is taken and changes nothing, as the app's undo of a check sends one), more than 20,000 marks, entries or answers, a mark over 5,000 characters, a date not ISO 8601, a file that isn't a path in the repo, an answer over 20,000 characters. One not sent as JSON is 415; another site's, or one to another Host, 403; a project it doesn't serve, 404.

Each time the file changes, whoever wrote it, a page listening on `/api/events` is told `{"project": "<name>", "marks": true}` for each repo of that home the server serves, and reads `GET /api/marks` again, and nothing else: the file is no change of git's or the tracked files', so writing it never builds a review again.

`/api/marks/merge` takes a browser's review, as the app kept it before the server did: every mark of both, the newer of what a mark remembers, of the verdict and of the look, the file's answers kept and the browser's added.

## /api/image

Files draws an image of a change, or of the working tree, from its bytes: a PNG, JPEG, GIF, WebP, AVIF, BMP, icon or SVG, by its last extension (ADR-054). /api/image finds the file as /api/file does (a side of a review in its repo's commit, a worktree's head in its folder, the working tree inside the repo, links resolved and kept inside), and sends it behind the run's key like every `/api` route: `?key=` in its address, as an `<img>` sends no header. It goes out under its own type with `X-Content-Type-Options: nosniff`, so a file named `.png` that holds a page is never read as one, and with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, so an SVG's script never runs, not even opened on its own in a tab; the app shows an SVG only as an `<img>`, which runs none either, never inlined in the page. Its size is read first, by `stat` on disk or `git cat-file -s` in git, and one over 10 MB is never read: 413, and Files says it is too large to draw, with its size. /api/file, which gives Files each side's size, reads an image's size the same way and never its bytes, but for an SVG under the cap, which it sends as its source. A snapshot page has no server, so an image there reads as a binary file, as before.

## A snapshot page

Build the UI (`pnpm build` in `apps/local/`), then `bun apps/local/snapshot.ts --out page.html <repo>...`. The page holds each repo's reviews (its branches and worktrees, and twelve commits by default: `--commits N`), the files they read, and the tree docs' history. It runs wherever a browser does, a claude.ai artifact included, and reads nothing more. So it colors code on the page's own thread, a chunk of lines a task: with no server, it has no worker or grammar file to load.

## The app reads through one Source

A Source has five reads (the projects, a project, a review, a file and a log), and an entry's notes and tour: its notes read, saved and deleted, its tour read; and your review of each entry, read and changed. The server answers them over HTTP, each naming its repo, and connects a folder's repo or disconnects one; a snapshot answers from what it holds, its notes and your review kept in the browser. The server alone also reads the code through git: every file the repo tracks, the lines that hold a pattern, and where a name is defined. A snapshot can't, so its Files lists the files named and changed, as before, and a peek says it needs the server. The tree layout, the PR body and its flag rules are the core's and the CLI's own code, bundled, so the app never disagrees with `treefy review` or `treefy check`.

## Where it stands

Your review of each entry is read through the Source as a project opens, and again each time the server says its file changed. A check, an answer, a verdict or a look shows at once, and goes to the Source behind it, one change after another in the order made; so a check and its undo land as made, and nothing waits on the server. A read answered after a change it didn't see yet is dropped, as that change's own news brings the next read. A change the server refuses says so, and the review is read again.

The app's first read of a project's review from the server sends what this browser kept of it before, under `treefy:marks:<project>:<entry>`, `treefy:marked:<project>:<entry>`, `treefy:answers:<project>:<entry>`, `treefy:verdicts:<project>` and `treefy:seen-at:<project>`, to `/api/marks/merge`, once: every mark of both, the newer of what a mark remembers, of the verdict and of the look, the file's answers kept and the browser's added. Once merged, those keys are removed; refused, they stay, for the next load to send. A snapshot page has no server, so it keeps your review under those keys still, each change writing only the keys it touched.

## The shell

The keys are laid out as a game's (ADR-046): the number row picks the view, in the order the tabs show them (1 Overview, 2 Review, 3 Wizard, 4 PRs, 5 Files, 6 Docs); W and S move through the list at hand; A and D go out and in, back and on; the arrows scroll the pane you read, a few lines at a time, a page with Shift, the code picked sideways (ADR-058); Q and E switch the tabs or panes within a view; Space does the main thing where you are; Enter opens; Esc backs out. Shift with a key is its variant, Ctrl or ⌘ with it a step further. The keys' dialog has a search: each word typed matches the start of a row's words or one of its keys, so `shift v` finds Shift+V. The rest sit around the left hand where a game puts them: T talks to your agent (the review session) and F adds what you picked to it, R approves and Shift+R requests changes, P or F2 opens the settings, G goes to the next change whose turn is yours, L turns the theme and M mutes the chime; ⌘K, / or F3 opens the box, ? or F1 the keys, Ctrl or ⌘+F finds in the page on Review and the Wizard and searches the code elsewhere, and Alt+← and Alt+→ go back and forward. F1, F2, F3 and ⌘K pressed again close what they opened, though its search field has the keys. Space only ever marks: Ctrl and Space alone unmarks, a chord no slip makes (Ctrl, not ⌘, as ⌘ and Space is a Mac's search), and Shift and Space folds what's picked or opens it, its mark kept (ADR-061). For those who'd rather, Double Space in the settings (off at first) makes Space take two presses within 400 ms either way: twice marks what's picked, or unmarks it if reviewed, and once does neither, only bringing it into view and, a moment later, saying Double Space is on (ADR-077); a held Space never counts. In Review and the Wizard, Enter pressed twice within 400 ms marks the whole node or step reviewed, from the tree or among its changes, and Backspace twice marks it not reviewed; once, each only says so a moment later. Shift and Enter goes on to the next node or step, Shift and Backspace back to the one before, neither marking nor unmarking anything (ADR-081). None of the four fires while a field is open: the review session's, the find's. Ctrl or ⌘+Z undoes, and Ctrl or ⌘+Shift+Z, or +Y, redoes, each going back where the step was taken and lighting what changed. A letter or digit matches where it sits (`KeyboardEvent.code`), so W A S D stay together on any layout; a mark matches what it types. No key fires while you type in a field. Every key is drawn by one component, as caps, ⌘ ⌥ ⇧ on a Mac and Ctrl Alt Shift elsewhere, in the keys' dialog, the box, the tour, tooltips and help text; a button with a key shows it in its tooltip.

Every button has a key now (ADR-054). A PR's actions take Shift and a letter, the same on the PR side and on Overview's rows: Shift+M merge when ready, Shift+X clean up, Shift+D review in a worktree, Shift+B restack, Shift+G open on GitHub, Shift+A link to another PR; on the PR side Enter reviews the PR picked, F notes it and R reads the PRs again, and on Overview each acts on the row W and S focused. In Review, Shift+F opens the noise filter (as it filters the files in Files), Shift+C diffs your last round with now and each press the one before, and in Flags Shift+Enter shows where the flag at hand is, from its answer's box too. Anywhere, H opens the page's legend (ADR-079) and Shift+E draws every node in full or each on one line; in the review session Alt+T starts a new one and Mod+Enter copies its open notes, both in its field too. A key whose button sits in the page presses the first one shown that names it in its tip, as a click would, so the key and the button never part.

The change switcher leads with the pull requests (ADR-051): each PR once, its branch beneath, and a worktree whose branch has that PR listed right after it rather than on its own; then the branches and worktrees with no PR. The recent commits fold behind a Recent commits link (ADR-054), which C opens and closes while the picker is open; it opens by itself when the change on screen is a commit, so the one picked shows.

What floats over the page is a layer, in the order it opened: the tour, a dialog, the settings, the box, a peek, a menu, a popover, the review session. Esc closes the top one alone, and so does a click outside it where it closes so; with none open, Esc is the page's, and backs out of what's picked.

The keys move the same way on every page and in every dialog. The dialog on top has them before the page under it, which never moves, scrolls or opens a row while it's up: Q and E switch its tabs, Settings' and Help's; W and S walk its controls, a row of options once, at the one picked, never a field you'd type in (`apps/local/app/ui/bits.tsx#stopsOf`, `apps/local/app/ui/bits.tsx#walk`); A and D move along the row picked, as a game's options do: its options one along, a switch off or on, a slider a step, and with nothing picked there Help's sub-tabs, the legend's pages and the tours (`apps/local/app/ui/bits.tsx#nudge`); Space and Enter press what's focused in it, and the arrows scroll it. A menu, the project switcher, the change picker, a crumb's or the noise filter's, takes W and S for its items before the page, the arrows scrolling it. A field that takes text keeps every key; a slider, a check or a radio takes only its own, so the keys go on past it (`apps/local/app/lib/keys.ts#takesText`). So Help's Shortcuts doesn't put you in its search as it opens: the box's key, `/`, ⌘K or F3, goes into it, its cap drawn at the field's end, and till then Q and E still switch Help's tabs. On a page, Esc leaves the field you type in, so its keys are the page's again: type in Files' search, Esc, and W and S walk its hits.

## The box

⌘K, or `/`, opens one box for everything, on the places and commands you opened from it last. A prefix narrows it, as VS Code's Quick Open does: `>` lists the commands, each with its key, so the box teaches the keys; `@` the symbols of the file open in Files or of the change picked, and `:` a line of it; `#` symbols anywhere: the ones tree docs name match as you type, and a whole name is looked up where the code defines it; a number opens that PR in the PRs atlas; `?` lists the prefixes. `contents:retryOnce path:packages/core/src/` searches the history, as Sublime Merge does: the commits whose added or removed lines held the words, `message:` for the ones whose message did, each opening its review. Tab moves to the next prefix and Shift+Tab back, keeping what you typed. The changes are listed as the picker lists them (ADR-054): the PRs first, each by its number and title with its branch beside it, and found by its branch's name as well as its title; then the branches and worktrees with none; then the commits.

## Draw

A tree read in Claude is often cut short, or drawn where it can't be folded. Pasted anywhere in the app outside a field, or into the paste box that **Draw a tree** in the command box opens, or handed over by `treefy draw` (what comes in, so `pbpaste | treefy draw` works too, or a file in no repo; to the app on the port, else one it starts), its text goes to a page of its own: treefy's mark at the top, which goes back to the app, then each tree in the text, fenced or bare, every node in full, its name from its fence line as its title. A badge or a dot folds a node, a press highlights it; Shift+E and the other keys still work. A tree with a `Legend:` line gets its markers as filters above it, as the Claude plugin draws them: **All**, then each marker some line carries, its pill and its legend name; one picked keeps only its lines and the lines above them, opening those, and picked again, or All, shows the whole tree. Markers draw as the plugin's pills everywhere in the app, before a line's words (in the classic style, where they were written). The server keeps the text for its run, the newest 50 by a hash of each, so the page reloads and back and forward retrace the trees drawn; a snapshot page has no server and keeps a paste for as long as it is open. Code references draw as chips and open nothing, as the text may come from any repo.


A path opens the file instead: `treefy draw <file>` with a file of a repo, or a lone tree whose fence names one by its path (```` ```tree docs/upload.md ````), as Open in treefy hands over a tree doc's tree an agent copied. The path is read from where it runs, from its repo's top or from the outermost repo's, and the app opens at that file in the outermost repo, as `treefy app` does: a tree doc on its page in Docs, any other file in Files. A lone tree named `review` (a diff tree too, its name after `diff`: ```` ```diff review wt/upload ````) opens the review of the change `treefy review` reads where it runs, and `review <word>` the branch, worktree or commit the word names, as `treefy review <word>` takes it; only `review` in lower case, so a title such as "Review notes" stays a title. A name that is no file there and no change is a title, and the tree draws on a page of its own.
## The inbox

Each change sits in one section, the first rule that fits deciding. Merged lately: a merged PR whose branch is still here, and hasn't moved past what merged, offers Clean up; one whose branch is gone stays a week. No commit already in the integration branch is anyone's turn: Overview's recent commits on main read as done, and none is ever what's next. No section: a branch that is no longer anyone's turn, with no open PR and no uncommitted changes in its worktree: merging it into the integration branch would change nothing (merged, squashed or rebased in), the origin branch it tracked is gone, or its newest commit is more than two weeks older than the repo's newest, on any branch here or origin's (another remote, as the upstream a product derives from, never counts). Two weeks before the repo's newest, not before today, so a repo no one touched while you were away still waits on you, and a snapshot reads the same whenever it opens. It still shows in the atlas, the picker and where work stands. The agent's turn: a must-fix open or changes requested, as the review's turn says, or GitHub's changes requested for a PR not reviewed here. In progress: a draft not looked at as it is. Ready to merge: approved here or on GitHub, or every change marked reviewed, with no must-fix open; failing checks, or a conflict with its base, send it back to the agent. It offers Merge when ready only when the head reviewed here is the one GitHub would merge, or GitHub approved it: a push from elsewhere not fetched yet, or a review not read again, is never merged on marks made before it. In progress again: no verdict, nothing looked at as it is, and uncommitted changes or a commit in the last five minutes. Your turn: the rest, ready or new since you looked. A PR whose branch isn't here goes by what GitHub says of it, and Review in a worktree checks it out. W and S walk the rows, then the recent commits under them, and D or Enter opens the one picked, as a press does (`apps/local/app/ui/Overview.tsx#Overview`).

## Where work stands

Each lane is a branch here, from `/api/lanes`: git's merge-base with the base is where it left it, `rev-list --left-right --count` how far ahead and behind it is, and its first parents back to the base say what it was built on, the nearest of them that is another branch's tip. A branch whose parent moved on since no longer holds that tip, so it leaves the base itself, as a restack would set right. Only the base's newest commits along its first parents are drawn, and a lane that left it further back starts at a break on the left. The thirty branches with the newest commits are read, each in three git calls, and the copy kept answers at once.

## Flows

Pressing a node picks it, and it stays one line in the tree: what it says, its code, its notes, your agent's calls behind their mark, its flags and its section read in the node card beside the tree, one card ruled into parts, with the node's own check always there, its first block's: its code's changes, else its own lines, and the root's the flow's (ADR-059 had it only when no change of its own was listed). The changes panel lists the code changes its own line explains, and when none changed, the code it names; a node with none of its own lists nothing and says how many the nodes under it explain. A tree's lone root stands for its whole flow: picked, it lists every change of the flow in its nodes' order, and its check is the flow's. A node's block holds its notes, so whatever marks it covers them too. Pressing a change lights the nodes that explain it. W and S walk the nodes with something to review, each coming into view under the pane's header; D goes into the picked node's changes, where you left them, else at the first not yet reviewed, and W and S walk them a card at a time, a folded one a single stop, stopping at the first and the last, where the card picked blinks and a line says where to go from there, so the keys never lead out of the node (ADR-077, ADR-081); a press or a scroll in the changes' pane puts you among them, so W and S walk them from the card heading the pane, never the tree's nodes. Each is brought to the top, so you see it before you press Space: a short move eases, a far one jumps, and each is measured again as it settles, as the cards between are laid out at a guessed height until drawn; A goes back to the tree, on the node you were at, and Esc out of the changes to the node, then to the whole flow (ADR-061). The arrows scroll the changes you read, a page with Shift (ADR-058). Space marks what was picked last, never unmarks it, and brings it into view first, lit when it was out of sight; after a check goes on, the card it marked heads the pane, shut, the next one under it. Space marks what was picked last even when a click left another node's check focused (Space and Enter press a control only when the keys moved focus to it); a press on a card's or the node card's empty space picks it, lit. Checking a node's changes one by one, the review goes on to the node's next change left and stays in the node once they're all reviewed, saying so; you go on yourself (ADR-077). The node's check on its card, among its changes, stays too; checked in the tree, a node goes on to the next. Shift and Space folds the card picked, and one folded from below its top comes back into view as a checked one does. F adds what's picked to the review session, and Shift with W or S changes flows. Shift and Enter goes to the next node W and S walk, Shift and Backspace to the one before, past a flow's end into the next flow, which it names; pressed among the changes, it lands among the next node's, at its first change left, and at the change's last node what's picked blinks (ADR-081). A pick replaces the step on screen rather than making one: back and forward (Alt+← and Alt+→, or the mouse's side buttons) go between the places you went, a flow, a change, a file, each with its panes scrolled as you left them.

## Review marks

A code change's mark is its file and a hash of its lines; a node's own mark, for a change in its doc that no code backs, is its doc, its name and a hash of its line, notes and section. So a new commit that leaves a change alone keeps it reviewed, and one that changes it doesn't. Checking a node marks its changes; a flow is reviewed once all its marks are, and a tree in the root tree once everything under it is. A check rings: a glass bell for a code change, a wooden knock for a node or a flow, and a chord once a flow or the whole change is done. After a check the app goes on to the next change, then the next node and flow with something left, unless the settings say not to.

## Map

Each flow is drawn as its tree, with only the nodes the change touches and the ones above them, against the changed files. A number is how many changes that node explains in that file: filled when one links by symbol, outlined when only by path, green once reviewed. The code no node explains has its own row.

## Wizard

An agent writes a tour with `treefy tour --write`: steps in the order to read, each at a node or some lines, with what to check. The Wizard plays it a step at a time: the agent's words, the node in its flow, its section, and its changes, each step done once its marks are. Without a tour it walks every node with something to review, and the code no node explains, by weight: the core first, the node whose code changed most first among it, counting no imports, blank lines or lines only re-indented; then nodes changed in their docs alone, then wiring (imports, exports, config, whitespace), then tests. Each step says in a line why it sits where it does, and ties keep the flows' order. Before the weights come what the person should read first: the pre-review's ✗ steps, then its ?, then the steps holding a doubt or a must-read change; its ✓ steps come last. An agent's own tour keeps its order, the reading order it chose, and only shows the calls on its steps. A step's changes read as the changes panel shows them: a file's changes in a row are one card, checked as one, unless the settings split a file by its changes. The keys walk a tour as Review walks a flow (ADR-081): W and S the steps, stopping at the first and the last, which blink; D goes into the step's changes where you left them, else at the first not yet reviewed, W and S walk them a card at a time, never past the step's ends, and A goes back to the steps. Space marks what's picked: a step, then on to the next; a card, then on to the step's next card left, saying so after its last; Ctrl and Space unmarks it and Shift and Space folds a card. A press on a card picks it. Enter twice marks the whole step, Backspace twice unmarks it, and Shift and Enter or Backspace go to the next step or the one before, among its changes when you were among them.

## Find in the page

The browser's own find reaches only what is drawn, and a change's code is drawn only near the view (ADR-071), so on Review and in the Wizard, Ctrl or ⌘ and F opens a find of the app's own (ADR-078). It reads what the page already holds, no server asked: on Review, each flow of the review, every node's line, its notes and its section, then every changed file's lines on both sides; in the Wizard, each step's own words, its node and its changes. It matches the characters typed, in any case unless one is a capital, as Files' search does, a moment after the typing stops, and stops at 500 lines. The bar says "n of N"; Enter, Shift and Enter and its arrows walk the matches, and the list under it groups them by flow and file, or by step, each row a press away. In the field, ↓ and ↑ move a cursor through the rows listed instead, around the ends and past a folded group, keeping it in sight in the list without going anywhere; Enter then goes to its row, and with no cursor moved, Enter and Shift and Enter walk as before. A match goes where the app would go: a node is picked in its flow, a line's change is picked under the node the route already has when it explains that change, else under the first that does, and a Wizard match opens its step. A line is then brought to the middle of the pane by the list that draws its card (its card unfolded when reviewed), its row lit amber and the words marked with the CSS Highlight API, so no row draws again for it. Elsewhere the key still opens Files' code search, which reaches the whole repo.

## Docs and PRs

Each atlas has five shapes. Radial rings what hangs from what around its root, or around the bases, named in the middle; islands gather a flow's PRs or an area's docs. In both, a name points away from the middle, left of it ending at its node, right of it starting there, centered near the top and bottom, and each ring sits as close in as its names allow. Metro lays the PRs in columns in time, a year apart as close as a day: a column takes them one after another, each on the free row nearest its trunk, the one below it before the one above, until it holds about as many as keep the whole a screen's shape, and each column is as wide as its widest name. So each trunk runs through the middle of its PRs, its name at its left end, and each trunk's PRs keep to a band of their own, a row clear of the next. Each PR into a base starts a line; the first PR stacked on it goes on along it, and the rest leave it on lines of their own. A line keeps its row while anything is still to come on it, then ends just past it: a merged line goes back into its trunk, from above or below, a merged stacked one onto its parent's line, a closed one stops, and only an open one runs on to now. A row a line has left goes to the next line that needs one. Lines move from row to row only in the gutters between columns, where no name is, so none runs through a name. Names draw on a halo of the page's color, so a line under them doesn't cross their letters. Lanes cut a card's name and second line to the card. Every name is measured in the atlas's own fonts and cut with an ellipsis; the whole stays in its tip.

In radial, force and islands, each branch the PRs merge into (`dev`, `main`) is a node of its own, a hub: its name in a pill of ink, apart from the PRs' rings, and a spoke to it from each PR not stacked on another, so PRs gather around the branch they merge into. Radial puts a lone hub in the middle and several on its first ring; islands give each island its own hubs, side by side in its middle. Metro's trunks are those branches already, and lanes have none.

Each line has a color of its own, as on a subway map: a PR starts a line, and the first PR stacked on it goes on along it in the same color. A PR's color comes from its number, so PRs opened one after another differ, and a branch's from its name; nothing else shown or hidden repaints it. Seven hues, stepped for the light theme and the dark, in an order whose neighbors stay apart for every eye, and none of them red, which says a conflict. The color rings the PR's marker, draws its stack and its spoke, and edges its card in lanes; a merged or closed line recedes. Its state still reads from the marker's middle, its shape and fill: open filled, draft dashed, a branch with no PR hollow, merged with a tick, closed a cross. Around it, its checks' glyph, a red ring when it conflicts with its base or another branch, an amber mark when its parent moved on and it needs a restack, and its name bold when it changed since you looked, measured bold so it fits either way. The legend says all of it.

Force is a live simulation: each link pulls toward its length, every pair of nodes pushes apart and out of each other's labels, a hub harder, so hubs part, and the middle pulls the rest together. It runs from where the nodes stand, cools, and stops, so a still atlas costs nothing; as it's planned, a crowd round a busy hub that cooled tangled is pushed apart, the pulls off, until no name lies over another. A dragged node stays where it's dropped, pinned, in every shape, and the next plan keeps it there, until Unpin lets every node of that shape go back. In force, its neighbors follow through their links while it's held; in metro, its line runs through it, and its joins, its line's end and the edges to it follow it. Where a line leaves another or lands on it keeps across from its own station and level with the other line's station there, whose stretch reaches out to it, so nothing comes loose and nothing else moves. A press that doesn't move picks the node, two open it, and a press on the background pans.

The PRs tab opens on the PR of the change open (ADR-054): a branch's, a worktree's its branch's, from the tab, its key or the box; with no change open, or one with no PR, the atlas opens with nothing picked.

The view fits the whole graph as the atlas opens and as new data changes it; it glides to a node only as you pick one, in the atlas as it is, from the side closer, never for a pick that comes with the address, back and forward, or another page. A press on the background, esc, or the close on the picked card lets the pick go, a step back and forward retrace. The shape picker, the zoom and the legend float over the stage, which is as tall as the window whatever the app's size. With no tree docs, or no PRs and no branches with commits of their own, the stage says what's missing and how to get some; with every PR in a state the side hides, it offers to show them all.

Hovering a node lights it, its neighbors and the lines between them, and dims the rest; a picked node keeps its ring, and the rest stay in sight, only quieter. Switching shapes moves each node from where it was to its new place, a new node pops in, and a mark on a PR pops in as it comes. Zoomed far out, second lines fade, then names. With less motion asked for, every move is instant.

The keys walk an atlas as its side lists it: W and S go down the docs or the PRs beside the map, the map gliding to each, a PR picked as you pass it, in place rather than a step of history each; D or Enter goes in, the doc read in the side or the PR's review, and A comes out, the doc closed or the PR let go, as Esc does. The arrows move the camera, as they scroll elsewhere. With a doc open, the arrows scroll the doc instead, and W and S walk its tree's nodes, each lit with its history in the code beside it, its section brought to the top, else its line to the middle (`apps/local/app/ui/Atlas.tsx#Atlas`, `apps/local/app/ui/Docs.tsx#DocPanel`).

## Settings

Settings are in tabs, each a group of what it holds, not a place they're kept, as VS Code's User and Workspace are: System holds the app as this browser keeps it, in groups (the look, reading code, the review, the sound), and Project the open project's own, its linked repos and its review marks. What waits on you there shows outside it: the number of repos to link is a badge on the top bar's Settings button and on the Project tab. One more tab, for the agent and the treefy skill's parameters, has room beside them. A tab is the dialog's own strip of tabs, underlined as the top bar's views are (`Tabs` in `apps/local/app/ui/bits.tsx`); Help, behind `?`, has three: Legend, Shortcuts and Tours. The keys go through Settings as a game's options menu: Q and E its tabs, W and S its rows, A and D the row's value, a theme or a size one along, a switch off or on, a slider a step.

## Links into other repos

Settings › Project › Linked repos lists the repos the open project's tree docs link into, each by the name a link's path starts with (`[[billing/docs/pay]]` opens the pay doc of the repo linked as `billing`). They are kept in the project's store, out of its repo, where `treefy link` and an agent's `link` tool write too; the app reads them again whenever the server reports a change. A link resolves in the repo first, and only one that names no doc here goes by its first folder to a linked repo. A link whose first folder is the project's own name, or its top folder's, is the repo's own path from a workspace around it (`[[shop/docs/pay]]` in shop): it opens the doc here, that folder dropped, in the review's flow when pressed in the review, and never shows a note. A link opened from a branch's review opens the linked repo at its review of that branch, or of its worktree with that branch checked out, so the doc shown is the branch's; without one, the docs page as before. The repos the project's docs link into that are neither linked nor a folder here are counted once for the project, across its flows, never under each tree (ADR-080): their number is a badge on Settings and its Project tab, and a notice on the Overview, "N repos to link", that opens Settings at them. There, under Needs linking, each says how many links lead into it and from which docs, and one press links it: the folder found for it (a git repo of that name beside the project or its main worktree, or one treefy serves), else the system's folder dialog, the folder picked linked under the name. "Not a repo I have" dismisses one, kept beside the links, out of the repo, and a press on it among the dismissed brings it back. A link into such a repo, pressed, says it isn't linked and opens Settings at it (ADR-064). A tour's step that names a doc or a file in such a repo says so where it says the change doesn't have it, with a press that opens Settings at it, its name filled in (apps/local/app/ui/Linked.tsx#LinkAsk).

## The tours

The app offers a short tour once, in a small popover beside the review session's button: Yes starts it; No says for three seconds where to find it later (the box, and Help's Tours tab), and the settings this browser keeps remember it was offered (`toured`), so it never shows again, a reset of the settings included. The tour runs on tea-timer, a small made-up repo bundled with the app as a snapshot's data (`apps/local/app/sample.json`, about 19 KB, in a chunk the app loads only when a tour starts): while it runs, the app reads the sample as a snapshot page does, with no server, and when it ends the app goes back to your repo and the place you left. Each step goes to a view of the sample, and a ring glides to the part it speaks of; the card stays in one place, bottom left, so you never follow it: back, next and close, A and D, and Esc, each key drawn on its button or in its tooltip. When a step shows a key, the key works right there, as it does in the app, and the card notices with a quiet line. Esc ends the tour only when it is the top layer: Settings opened during it closes first. The steps carry the idea treefy is built on: Review groups a change by the flows it touches, with the agent's idea behind it, rather than listing files A to Z, and in the Wizard the agent sets up the order to read it in; a step on the review session says it is how you talk to your agent, and one shows your agent's calls beside your checks, from the pre-review the sample carries. A second tour, The keys, walks the keys' model on the same sample (ADR-058): W A S D move, the arrows scroll, Space acts, a key's capital is its variant and Ctrl or ⌘ a step further; the box starts either. Help's Tours tab has a tab of its own for each tour, listing its steps by their titles and words, as a docs section, each starting the tour there; everything that offers the tours opens Help on it: the box, the tour card's All steps, a tour's end. The tour runs in the app `treefy app` serves, never in a snapshot page, whose build leaves the sample out. When a tour's last step is done (Next or Done on it, or the key past it), Help opens on Tours at the finished tour, checked Done, the others a tab away; which were finished is kept in this browser (`treefy:tours-done`), and a tour ended early (Esc or close) doesn't count. A tiny last row, "Don't press me", is a plain link that opens a video in a new tab, as a PR's link does, with no server endpoint.

`bun apps/local/sample.ts` writes the sample: it makes the repo in a temporary folder, its config, author and dates fixed, with a branch and the tour its agent wrote, snapshots it as `snapshot.ts` does, and removes it; a test checks the file is what it writes.

## ?perf

With `?perf` in the address, before the `#`, a corner shows the last eight moves, each against 100 ms: a route change, opening a review, opening a file. A move is timed from its input to the paint once the page settled on it: two frames in a row with no read still out and nothing drawn changing. Code coloring in follows a move rather than being part of it, and so does the newer copy the server builds behind one shown. A move cut short by the next shows as at least its time so far.

The server keeps a budget too: `apps/local/budget.test.ts` serves a made-up huge repo (`packages/core/test/huge.ts`: 400 modules, a 2,000-line file, and a branch that changes 3,300 lines in 301 files), and each warm read the app makes as you move, the project, the branch's review and a file, answers within 50 ms.

## A peek

The cheap way to definitions and uses, until a language server: the server runs `git grep -w` for the name, keeps the files where a matching line reads as a definition to the core's symbol finder, and reads each whole for the definition's lines. So it matches by name, and says so: a name defined in two places shows both, one after another in one scroll, each file's header held at its top, and one made at run time or in a package shows none. Each definition and each use starts three lines above its line, once its file is read, so you see where it stands, and both are colored as the code is. The uses are laid out as VS Code's references peek lays them out: the files that use the name on the right, each with its count and its lines, and on the left the picked file's uses in their lines around, the picked one lit; a row on the right picks it and a double click opens it there, W and S walk those rows before the page under the peek, a line on the left opens there, and a double click on a line of a definition opens its file at that line. Our right-click menu on a name in Files or a change's lines offers See references and uses, which opens what a Ctrl+click there opens. The file it was asked from comes first, then the files that share the most folders with it. A Ctrl or Cmd+click inside a peek reads the name there in the same peek; anything that moves the view closes it.

## The look

The tokens on `:root` in `apps/local/app/styles.css` are the whole system: a rule, or a style set inline, takes a token rather than a number of its own. Type has eight steps in whole pixels: 11px for keys, counts and tags, 12px for meta, 13px for secondary text, 14px for body text, rows, menus and trees, then 16, 20, 26 and 34px for titles; code keeps its own size, a setting in whole pixels too, 13px unless you pick another. Space is a multiple of 4px, with 2px only for a hairline. The colors are measured, light and dark: each text color reads at 4.5:1 or more, and so each icon at more than 3:1, on every surface it sits on, from the page, panes and cards to rows hovered or picked and the diff's red and green rows, where a chip also wears a hairline of its own color. A fill that carries white, a done check or a danger button, takes its `-fill` token, which the dark theme keeps darker than the text color of the same name. Borders separate without shouting: a divider at about 1.4:1 to the page, a control's edge and a tree's guides at 2:1.

A surface has one frame. Inside a card, a dialog, a menu or a box, its parts are told apart by a hairline rule or a step of background, never by a frame of their own, and no rule repeats an edge beside it: a run of changed lines draws its hairlines only against the lines around it, not at the top or foot of its block, where the card's edge, its header's rule or a bar's already is; a card's header draws its rule as a shadow, so stuck at the card's foot as the card scrolls away it falls on the card's edge; the code a node names is a part of its card, ruled off, and the Wizard's tree runs to its card's edges; the map's columns share one line, and a flow's band ends at the table's edge; the suggested fix's field is its box; a dialog's last row has no rule under it; what floats keeps its own edge alone, with no ring of light around it in the dark theme (`--shadow-3`). Where a part is meant to sit in another, a pill in a bar or a key in a pill, its corners are concentric, the outer radius less the room between them, and the room even around it: a segmented control's pill is a lifted step of background with no ring of its own, on whichever row its option wrapped to; a menu's rows round as the menu does; a key in a round scope is round; a tooltip rounds around the key it ends in. A stripe that marks lines (lit, picked) sits at the edge it marks, and on the new side of old beside new it takes the divider's place. Nothing framed runs past its container's edge: a pill stays on one line, a long name ends in an ellipsis inside its chip, the help's keys go under their words on a phone, the review session's composer keeps to the dock, and the atlas's legend keeps 16px from either side. The keyboard's ring follows its element's own corners, and a field that is focused turns its own edge blue rather than gaining a second ring.

What floats over the page is glass (`--glass`, `--glass-bg` and `--blur`): the top bar, the Wizard's bar, the box and the dialogs, the menus, the popovers and the review session let the page show through a little, their surface at 85% (the bars' at 78%), blurred 20px and saturated, so their own text keeps its contrast; behind a dialog, the scrim blurs the page 10px. A bar's glass is drawn behind it, not on it, as an element with a backdrop filter holds its children's blur to what's inside it. Where the system asks for less transparency (`prefers-reduced-transparency`), each is solid and nothing is blurred.

The review session wears the app's own blue, deepening across it, in either theme, dark enough that white reads on it at 5:1 or more: it is how you talk to your agent, part of the app, not an add-on. Its composer wears them: a tinted band, and a field whose edge is the gradient, brighter as the pointer nears and whole while you write. A note's kind is a chip in its color, must-fix red, question blue and FYI teal: a dot at rest, filled with a check once picked; on a written note, a quiet tag of the same color.

Motion has one set of tokens too, transitions.dev's: 150ms for a hover or a press, 250ms for a state that changes, 350ms for a surface that opens, an ease-out curve, and a spring sampled from a damped one, its one overshoot 8%. Every control eases its color, edge and shadow, gives a little under a press and springs back; a row darkens instead. A pill slides to the option picked in a segmented control, to the view open under the tabs and to the step open in the Wizard (`useSlide` in `apps/local/app/ui/bits.tsx`). A check draws its mark in, and ripples once when made; a reviewed change's body eases shut, and open again (`useFold`); the nodes or files an unfold shows grow in, a beat apart. A menu opens from its trigger, the box from the top, a dialog where it stands, the review session out of its button's corner and a toast from the left, at the bottom left; a view fades up as it mounts; a Wizard step shows at once. `--pr-ease` and `--pr-pop`, the names the PR rules first gave two of these, stay as theirs for the rules written with them. Only transform and opacity move, but for a fold's height; the code's rows only change color, and the atlases keep their own motion. With less motion asked for, every duration and delay is nothing.

The file and folder icons are Charmed Icons', under its MIT license, whose notice heads `apps/local/app/lib/charmed.ts` and stays in the build. The script keeps the pack's tables for a set of icons common repos meet, and their SVGs once each, a path's numbers to hundredths: each color of the pack's palette is a CSS variable, which `apps/local/app/styles.css` sets to Charmed Light's colors in the light theme and to Charmed's in the dark, by the rules the app's own colors follow. A path whose icon is outside the set gets the next rule's, then the generic one; VS Code's last rule, the language it makes of a file, has no part here. The pack isn't on npm: to change the set or the pack's version, fetch its tag into a folder of its own, edit the lists in `apps/local/icons.ts`, run it on that folder as its head says, and commit what it writes, the module and the stylesheet's colors. It reads the pack's files as text and runs none of them.
