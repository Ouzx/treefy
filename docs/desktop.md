# The desktop app

```text
The desktop app: the web app's views drawn natively on GPUI, over the local server run as a sidecar (apps/desktop/src/main.rs#main)
├── 1. a launch → one app however often it's launched: a later launch hands its request to the running one and ends → apps/desktop/src/instance.rs
│     treefy-desktop review --repo <folder> --entry <id>, or the link treefy://review?repo=<abs path>&entry=<id> (apps/desktop/src/instance.rs#parse, apps/desktop/src/instance.rs#parse_url)
│     no repo named: the one around here, else the one opened last (apps/desktop/src/settings.rs#Settings)
│     on macOS a link comes as an Apple Event, at launch and while it runs, never in argv: it goes where a later launch's request does (apps/desktop/src/instance.rs#links, apps/desktop/src/main.rs#main)
│     a link to a folder of no repo known is asked about first, in a window of its own, and never started in unasked: any page can open a link, and git reads that repo's own config (apps/desktop/src/instance.rs#unknown, apps/desktop/src/views/trust.rs#ask, apps/desktop/src/main.rs#trust)
│     known by the git folder its repo shares and its own, both in a known repo's: a submodule's or a worktree's; a repo nested in a known one's folder, or a planted worktree naming a known one's, is another (apps/desktop/src/instance.rs#git_dirs)
│     the ones connected (apps/desktop/src/instance.rs#connected), the one opened last and the sidecar's open at once (apps/desktop/src/main.rs#known)
│   ├── the running app → a socket in the runtime folder, a loopback port on Windows: it focuses the window on that repo, else opens one → apps/desktop/src/instance.rs#forward, apps/desktop/src/instance.rs#listen
│   │     found in a folder only you can open, with the token it made this run, which each request carries, else ignored (apps/desktop/src/instance.rs#place, apps/desktop/src/instance.rs#take)
│   │     the scheme registered by the packages, never by a run: Linux's install.sh, macOS's Info.plist, Windows' register.cmd (apps/desktop/packaging/linux/install.sh, apps/desktop/packaging/linux/treefy.desktop, apps/desktop/packaging/macos/Info.plist, apps/desktop/packaging/windows/register.cmd)
│   │     its icon, treefy's mark on an app icon's square, drawn from its source (apps/desktop/packaging/icon.svg, apps/desktop/packaging/icon.png)
│   └── the first → the GPU, the window and the sidecar start at once → apps/desktop/src/main.rs#open
│         a timing run's TREEFY_T0 and TREEFY_EXIT: when the project first shows painted (apps/desktop/src/main.rs#timing)
├── 2. the GPU → the integrated, low-power one unless the settings or TREEFY_GPU say otherwise; its drivers alone loaded → apps/desktop/src/gpu.rs#prefer
│     each GPU from /sys/class/drm, the one picked by integrated, discrete or vendor:device (apps/desktop/src/gpu.rs#pick)
│     remembered once a window drew on it: the next launch skips GL's fallback (apps/desktop/src/main.rs#Picked)
├── 3. the sidecar → treefy web --no-open --no-ui on a free port, in the repo; the same API the web app reads → apps/desktop/src/api.rs#Server
│     the CLI: TREEFY_CLI, else treefy-cli beside the app's executable, else Bun and this repo's apps/cli/treefy.ts (apps/desktop/src/api.rs#cli)
│     ready once it prints its address, with the run's key, which goes with every ask (apps/desktop/src/api.rs#ready, apps/desktop/src/api.rs#address, apps/desktop/src/api.rs#ask, apps/desktop/src/api.rs#send, apps/desktop/src/api.rs#events, apps/desktop/src/api.rs#reads_the_servers_address_and_its_key_from_the_line_it_prints)
│     gone with the app on every OS, a crash too: it ends when its stdin closes, which the app holds; a quit stops it, as Linux's death signal does (apps/desktop/src/api.rs#spawn, apps/desktop/src/api.rs#stop, apps/desktop/src/api.rs, apps/desktop/src/main.rs#main, apps/desktop/src/e2e.rs#the_sidecar_ends_once_the_apps_end_of_its_stdin_closes_as_it_does_however_the_app_ends)
│     a panic on the main thread ends the app where it happened, before GPUI unwinds: unwound, GPUI drops its Wayland connection before the windows, whose swapchains then segfault in libwayland and hide the panic (apps/desktop/src/main.rs#main)
│     what it keeps answered at once, the build behind it asked for with after=<tag> (apps/desktop/src/api.rs#kept, apps/desktop/src/api.rs#after)
│     its events, a stream read on a thread of its own, to each window on that repo (apps/desktop/src/store.rs#listen)
│     the JSON as the web app reads it (apps/desktop/src/types.rs)
├── 4. a window → where it stands, as the web app's store: the project, the route, back and forward, the reviews, your review → apps/desktop/src/store.rs#Workspace
│     your review through review.json in .git/treefy: here at once, then to the server, in order (apps/desktop/src/store.rs#applied)
│     a step Ctrl or ⌘+Z takes back, quietly; toasts (apps/desktop/src/store.rs#Step)
│     a place picked for the review session's next note (apps/desktop/src/store.rs#pin)
│   ├── the shell → treefy's mark, the project and change switchers, the box's field, theme, settings, keys; the tabs, a pill under the open one → apps/desktop/src/shell.rs#Root
│   │     the change switcher where a view shows a change (Review, Wizard, Docs, Files at a change's side), naming the one picked, else asking; the Review's count its branches and worktrees (apps/desktop/src/shell.rs#top, apps/desktop/src/shell.rs#tabs)
│   │     the keys the web app has: the box, back and forward, undo, g and a view, y, N, ⇧L, ⇧O, ?, Esc, t, ., ⇧⌘F (apps/desktop/src/shell.rs#bind_keys)
│   │     the keys' help: every one the web app lists, in its groups and two columns, the main modifier as the OS names it (apps/desktop/src/shell.rs#Root)
│   │     each move's time in a corner against 100 ms, as the web's ?perf: on with its setting or TREEFY_PERF=1, a move from the route's change to the paint once no read is out and the store is still (apps/desktop/src/perf.rs, apps/desktop/src/perf.rs#Moves, apps/desktop/src/perf.rs#Hud, apps/desktop/src/shell.rs#perf_on, apps/desktop/src/shell.rs#new, apps/desktop/src/shell.rs#render, apps/desktop/src/store.rs#on_route, apps/desktop/src/store.rs#new)
│   │     every read but the events' stream and a kept copy's poll counted while out (apps/desktop/src/api.rs#reads, apps/desktop/src/api.rs#Reading, apps/desktop/src/api.rs#get, apps/desktop/src/api.rs#get_opt, apps/desktop/src/api.rs#text, apps/desktop/src/api.rs#kept, apps/desktop/src/api.rs#post, apps/desktop/src/api.rs#send)
│   │     a timing run's TREEFY_DRIVE: steps a press or a key takes, each one waited on timed to the frame that drew it (apps/desktop/src/drive.rs#start)
│   │     y opens the next branch or worktree whose turn is yours, each review read first (apps/desktop/src/views/review.rs#next_yours)
│   │     the bell: while on, the PRs and the notes read every 20 seconds; an agent's new commits, a failing check or an answer chime and tell
│   │     (apps/desktop/src/views/bell.rs#TurnBell, apps/desktop/src/views/bell.rs#Bell, apps/desktop/src/views/bell.rs#turns, apps/desktop/src/views/bell.rs#answered)
│   │     a toast in front, else the system's notification, pressed to open what it's about; on or off kept (apps/desktop/src/views/inbox.rs#Kept)
│   │     the turn chime, two falling notes; its inline glyphs drawn (apps/desktop/src/sound.rs#chime, apps/desktop/src/views/bell.rs#glyph)
│   ├── the box → ⌘/Ctrl+K or /: your recent places and commands first; any view, change, flow, node, file or command a few keys away → apps/desktop/src/views/palette.rs#Palette
│   │     > commands with their keys, @ the open file's symbols, # symbols anywhere, : a line, a number a PR, ? the prefixes; Tab and Shift+Tab (apps/desktop/src/views/palette.rs#read, apps/desktop/src/views/palette.rs#cycle)
│   │     the box's rules and their tests ported from the web app's (apps/desktop/src/views/palette.rs#SCOPES, apps/desktop/src/views/palette.rs#history_of, apps/desktop/src/views/palette.rs#fuzzy)
│   │     your recents in box.json beside the settings, a project's own, the newest first, eight at most (apps/desktop/src/views/palette.rs#remember, apps/desktop/src/views/palette.rs#Place)
│   │     the trees' nodes and places read ahead from the server, as is a file's outline when @ asks (apps/desktop/src/types.rs#FlowNodes, apps/desktop/src/types.rs#OutlineSymbol)
│   │     contents:, message: and path: the history's commits, a name's definitions, each asked a moment after the typing stops
│   │     each command runs as its key does; . and the box open VS Code or GitHub where you are (apps/desktop/src/views/palette.rs#run, apps/desktop/src/views/palette.rs#open_in_editor)
│   ├── the review session → a window floating on every view, out of its button's corner: notes for your agent in order, its answers beside them → apps/desktop/src/views/session.rs#SessionView
│   │     the composer: the places picked as chips, a note's kind, a suggested fix, the field's gradient edge; Enter sends (apps/desktop/src/views/session.rs#put_note)
│   │     resolve or delete as a step Ctrl or ⌘+Z takes back; a suggested fix applied to its worktree, and back (apps/desktop/src/views/session.rs#SessionView)
│   │     its words, ported with their tests: where a note points, the prompt Copy makes, what ⇧O says (apps/desktop/src/views/session.rs#anchor_words, apps/desktop/src/views/session.rs#as_prompt)
│   │     a note's place opens its node, change or lines (apps/desktop/src/views/session.rs#go_to); a multi-line field (apps/desktop/src/textarea.rs#TextArea)
│   │     a note and its answer in the review's Markdown, links opening what they name (apps/desktop/src/views/session.rs#note_md)
│   │   └── mentions → a right-click on a place, from any view: add it as a chip, add the words picked there, open its file at the line, copy it → apps/desktop/src/views/session.rs#mention
│   ├── settings → every setting the web app has, and the GPU from the next launch, each applied at once → apps/desktop/src/views/settings.rs#SettingsView
│   │     each with the web's words for it (apps/desktop/src/views/settings.rs#render)
│   │     switches and sliders on springs, the app's modal (apps/desktop/src/views/settings.rs#toggle, apps/desktop/src/views/settings.rs#slider, apps/desktop/src/views/settings.rs#modal)
│   │     the chimes played to try them, the review's own (apps/desktop/src/sound.rs#chime)
│   ├── Connect → the project switcher's list: a folder's path, Browse… in the OS's dialog, or a GitHub link; the reason in place → apps/desktop/src/views/connect.rs#ConnectView
│   │     the repo connected opens once the store's update that brought the server's answer ends (apps/desktop/src/views/connect.rs#attach, apps/desktop/src/e2e.rs#a_folder_connected_from_the_overview_opens_its_repo)
│   ├── Overview → what's next, as the web app's: the inbox, where work stands, the recent commits, the health and the atlas's place → apps/desktop/src/views/overview.rs#OverviewView
│   │     one list for the page, the right column beside it, so hundreds of branches scroll as five do; a thin scrollbar (apps/desktop/src/views/overview.rs#Page)
│   │     made again only when the store, a fold, the theme or the width changes, never for a frame of motion (apps/desktop/src/views/overview.rs#Item)
│   │     a section folded or opened, its rows easing shut or open over 350 ms from their heights as drawn (apps/desktop/src/views/overview.rs#toggle)
│   │     the numbers that need trees parsed from the server, /api/facts and /api/units (apps/desktop/src/views/overview.rs#Facts)
│   │     the small atlas: the docs atlas still, lit by the change the page leads with (apps/desktop/src/views/overview.rs#want_mini, apps/desktop/src/views/docs.rs#mini)
│   │     a timing or screenshot run's steps, TREEFY_BENCH_OVERVIEW (apps/desktop/src/views/overview.rs#OverviewView)
│   │   ├── the inbox → by whose move each change waits on, why, and what's next, the web app's own rules with its tests → apps/desktop/src/views/inbox.rs#sort_of
│   │   │     each branch and worktree with its PR, then each PR with none (apps/desktop/src/views/inbox.rs#rows_of); the empty sections in a line (apps/desktop/src/views/inbox.rs#group_of)
│   │   │     whose turn and why (apps/desktop/src/views/inbox.rs#turn_of); the revision a change is at, the review's (apps/desktop/src/views/review/verdict.rs#rev_of)
│   │   │     Merge when ready, Clean up and Review in a worktree through the PR side's confirms (apps/desktop/src/views/actions.rs#ask)
│   │   │     a PR changed since you looked, kept in kept.json beside the settings (apps/desktop/src/views/inbox.rs#is_news, apps/desktop/src/views/inbox.rs#look)
│   │   │     a review's numbers, the times rows say, the words (apps/desktop/src/views/inbox.rs#stats, apps/desktop/src/views/inbox.rs#ago, apps/desktop/src/views/inbox.rs#plural)
│   │   │     read again as the server tells a change, a pass at most every three seconds, as the store reads them (apps/desktop/src/store.rs#on_event)
│   │   ├── where work stands → git log --graph on its side, a lane each, lit under the pointer, opened pressed → apps/desktop/src/views/lanes.rs#LaneGraph
│   │   │     laid out as the web app lays it out (apps/desktop/src/views/lanes.rs#layout); drawn on a canvas, still with less motion
│   │   │     lanes wider than the card scroll sideways, a thumb under them showing where and dragging them (apps/desktop/src/views/lanes.rs#LaneGraph)
│   │   │     a lane for uncommitted changes alone stands for its worktree (apps/desktop/src/views/inbox.rs#lane_entry)
│   │   └── read ahead on intent → a row the pointer rests on 65 ms has its review read; leaving first cancels it → apps/desktop/src/views/inbox.rs#rest
│   │         one pointer for the app (apps/desktop/src/views/inbox.rs#Intent, apps/desktop/src/views/inbox.rs#leave)
│   ├── Review → the change, its progress, and three ways to read it, as the web app's → apps/desktop/src/views/review.rs#ReviewView
│   │     its trees parsed by the server, so read as the core reads them; the rest derived as the web app derives it (apps/desktop/src/views/review.rs#Derived)
│   │     the web's lib ported, each rule tested against what the web's own code makes of the same review (apps/desktop/src/views/review/derive.rs, apps/desktop/fixtures.ts, apps/desktop/src/views/fixtures.json)
│   │     its changes, a pane the Wizard holds too (apps/desktop/src/views/changes.rs#ChangesPane)
│   │     its keys, the web's, while no field has them: s m f, u, ⇧C, r a, r n, j k, n p, x, o, c, v, w, [ ], Esc, ⇧J ⇧K (apps/desktop/src/views/review.rs#bind_keys)
│   │     a timing run's moves from TREEFY_REVIEW_DRIVE, each printed with its time to the frame after the one that shows it (apps/desktop/src/views/review.rs#drive_steps)
│   │   ├── its head → the entry, base → head, the counts; the turn, Approve and Request changes, the progress, Flows / Map / Flags → apps/desktop/src/views/review.rs#ReviewView
│   │   │     the turn and the verdict at the branch's revision, a worktree's a hash of its files as the server wrote them (apps/desktop/src/views/review/verdict.rs#turn_of, apps/desktop/src/types.rs#fnv)
│   │   │     y opens the next change whose turn is yours, from any view (apps/desktop/src/views/review.rs#next_yours)
│   │   │     a branch's commits picked by ⇧C, one or a range with shift; its rounds, each diffed with now or another in a sheet (apps/desktop/src/views/review/commits.rs, apps/desktop/src/views/review/rounds.rs)
│   │   │     a stacked branch's stack over it, Shift+J and Shift+K the one above or below (apps/desktop/src/views/review/stack.rs#stack_of)
│   │   ├── flows → the root tree, the flow, the changes it picks, the files; the line between the flow and the changes drags → apps/desktop/src/views/review.rs#Ctx
│   │   │     the root tree lit along the paths to the change, each doc's progress and check (apps/desktop/src/views/review/rootpane.rs)
│   │   │     the flow's tree, a node's section and flags under it, the node picked's card, the code it names (apps/desktop/src/views/review/flowpane.rs#section)
│   │   │     a section's Markdown as the web's prose, a wide table wrapping in the pane; a link opens the web, a wikilink its doc, a code reference its file (apps/desktop/src/views/review/md.rs#prose, apps/desktop/src/views/review/md.rs)
│   │   │     the files as Files lists them, folders folding (apps/desktop/src/views/review/filespane.rs#file_tree)
│   │   │     a check marks, a step Ctrl or ⌘+Z takes back, and goes on to what is left (apps/desktop/src/views/review.rs#check)
│   │   ├── map → each flow's tree against the changed files, its head, first column and foot held in view → apps/desktop/src/views/review/map.rs
│   │   ├── flags → an answer for each, kept in your review; the PR body that passes treefy check, copied → apps/desktop/src/views/review/flags.rs
│   │   │     the body written word for word as the CLI writes it (apps/desktop/src/views/review/body.rs#body)
│   │   └── the changes → each change a card naming the nodes that explain it, its lines coloured, as the web app's changes pane → apps/desktop/src/views/changes.rs#ChangesPane
│   │         the Review and the Wizard each hold one: set what it lists, the Wizard's bare, its keys methods they bind (apps/desktop/src/views/changes.rs#Change, apps/desktop/src/views/changes.rs#Names)
│   │         the Review gives it the flows' names and marks, draws its one header with the pane's funnel, and follows its events: a chip opens its node, nothing left goes on (apps/desktop/src/views/review.rs#ReviewView)
│   │         every card rows of one virtual list, built only near the view, so thousands open at once (apps/desktop/src/views/changes.rs#Row, apps/desktop/src/views/changes.rs#Part)
│   │         a card's header held at the top while its lines scroll, drawn again over the list; a press folds it there, easing shut (apps/desktop/src/views/changes.rs#Fold)
│   │         each side of a hunk coloured whole off the main thread, the words a changed line differs by marked (apps/desktop/src/views/words.rs#word_marks)
│   │         lines wider than the card scroll sideways, by the wheel or a thumb under them (apps/desktop/src/views/changes.rs#hbar)
│   │         line numbers pressed or dragged over put those lines in the review session; shift stretches the last (apps/desktop/src/views/lines.rs#pin)
│   │         ↑ and ↓ show twenty more lines of its file; old beside new on v, a rewritten one so at 900 pixels (apps/desktop/src/views/lines.rs#around, apps/desktop/src/views/lines.rs#side_rows)
│   │         a funnel hides reviewed, tests, generated and deleted, kept as a setting (apps/desktop/src/views/noise.rs#Generated, apps/desktop/src/views/noise.rs#tally)
│   │         a moved block in violet saying from where; w hides whitespace alone (apps/desktop/src/views/moves.rs#moves, apps/desktop/src/views/moves.rs#respaced)
│   │         a worktree's change undone there and the agent told, Ctrl or ⌘+Z putting it back (apps/desktop/src/views/changes.rs#ChangesPane)
│   │         each check a step remembering the change's lines; one changed since shows what moved (apps/desktop/src/views/changes.rs#check, apps/desktop/src/views/review/derive.rs#units, apps/desktop/src/views/since.rs#since)
│   │         a check rings: glass for code, wood for a node, a chord for a flow or the whole change (apps/desktop/src/sound.rs#chime)
│   │         its module among the app's (apps/desktop/src/main.rs)
│   │         alone in the Review tab for its own checks, and its scroll bench (apps/desktop/src/views/changes.rs#Harness, apps/desktop/src/shell.rs#Views, apps/desktop/src/shell.rs#view)
│   │         and the rest of its file, its imports among them (apps/desktop/src/views/changes.rs)
│   ├── Wizard → a change walked a step at a time: the tour its agent wrote, else every node with something to review by weight → apps/desktop/src/views/wizard.rs#WizardView
│   │     a tour's steps found in the review by a node's name or a file's lines (apps/desktop/src/views/wizard.rs#from_tour)
│   │     with none, the core first and the most changed first, then docs alone, wiring and tests, as the web's weigh.ts with its tests (apps/desktop/src/views/wizard.rs#auto_tour, apps/desktop/src/views/wizard.rs#weigh)
│   │     the steps down the side by chapter, a pill gliding behind the open one; Ask for a tour writes the ask in the session (apps/desktop/src/views/wizard.rs#ask)
│   │     the step leads a bare changes pane: its words, its node in its flow, the node's card as the Review draws it, read by a Review of its own (apps/desktop/src/views/review.rs#derived)
│   │     → or l, ← or h, x marks it reviewed and goes on, c adds it to the session; a step with nothing to mark kept as read (apps/desktop/src/views/wizard.rs#bind_keys)
│   ├── PRs → every PR and every branch with work of its own on the stage; beside it the states kept, Find, the PR picked → apps/desktop/src/views/prs.rs#PrsView
│   │     its card: checks, conflicts, stack, names, your links drawn and removed, flows, Review it, Note it, Link it (apps/desktop/src/views/prs.rs#PrsView)
│   │     with no PRs, why, gh's command in code (apps/desktop/src/views/prs.rs#render)
│   │     a PR news until you pick it, kept as the inbox keeps it, in kept.json beside the settings (apps/desktop/src/views/inbox.rs#look)
│   │     its actions, each asked first in one confirm that says what will change, the inbox's too (apps/desktop/src/views/actions.rs#ask)
│   │     a dry run first and its tag after; a spinner, then a tick or the refusal in place (apps/desktop/src/views/actions.rs#Confirm)
│   │   ├── the stage → one canvas both atlases draw on: panned, zoomed, fitted; nodes glide on springs, and once still nothing draws → apps/desktop/src/views/atlas.rs#Stage
│   │   │     its backdrop the accent's soft glow as opaque rings, the colour the gradient has there (apps/desktop/src/views/atlas.rs#Backdrop)
│   │   │     and the rest of its file, its tests among them (apps/desktop/src/views/atlas.rs)
│   │   │     a press picks, two open, a drop pins in that shape until Unpin; hover lights a node, its neighbours, their lines
│   │   │     the shape picker beside the legend, kept per atlas; the zoom, Fit and Unpin (apps/desktop/src/views/atlas.rs#Stage)
│   │   │     markers, stars, cards and hubs; names on a halo, shaped once and drawn at any zoom, fading out far away (apps/desktop/src/views/atlas.rs#marker)
│   │   │     names measured in the atlas's fonts off the main thread, kerned as the font shapes each pair (apps/desktop/src/views/atlas.rs#Measurer, apps/desktop/src/views/atlas.rs#measure, apps/desktop/src/views/atlas.rs#kern_of)
│   │   │     a timing run, TREEFY_BENCH, through the handlers the pointer runs (apps/desktop/src/views/atlas.rs#bench)
│   │   └── the shapes → radial, metro, lanes, islands and force, as the web app's graph.ts, its tests ported → apps/desktop/src/views/graph.rs#plan
│   │         hubs, each line's colour, labels cut to fit, the force shape a tick at a time, metro's lines from where their stations are
│   │         (apps/desktop/src/views/graph.rs#hubbed, apps/desktop/src/views/graph.rs#hues, apps/desktop/src/views/graph.rs#step, apps/desktop/src/views/graph.rs#track)
│   │         the two graphs, the docs' and the PRs' (apps/desktop/src/views/graph.rs#docs_graph, apps/desktop/src/views/graph.rs#prs_graph)
│   ├── Files → every file as VS Code's explorer lists them, a file under the nodes naming its lines, its blame, outline and history → apps/desktop/src/views/files.rs#FilesView
│   │     the tree from /api/files, the files no node names shaded, the changed ones dotted, folded but around what's open or changed (apps/desktop/src/views/review/filespane.rs#file_tree)
│   │     what the list is in words, a Filter, each file's count of the places naming it, the file open lit and scrolled to (apps/desktop/src/views/files.rs#tree_pane, apps/desktop/src/views/files.rs#load_lists)
│   │     a file opens in the working tree, or on the change's side when the change touched it, read again when that changes (apps/desktop/src/views/files.rs#at, apps/desktop/src/views/files.rs#open_file, apps/desktop/src/views/files.rs#follow, apps/desktop/src/views/files.rs#new)
│   │     a file coloured off the main thread, each node's lines a bar in its colour, its scopes held at the top (apps/desktop/src/views/files.rs#covers, apps/desktop/src/views/files.rs#scopes)
│   │     its head as the web's: the path and the symbols around the line in view, its side, the nodes naming it, Show in the review, VS Code, GitHub, Preview | Source, Blame (apps/desktop/src/views/files.rs#header, apps/desktop/src/views/files.rs#top_line, apps/desktop/src/views/files.rs#names)
│   │     under it, the nodes covering the line under the pointer, else the ones naming the file whole, else how to see them (apps/desktop/src/views/files.rs#code)
│   │     b the blame, warmer the newer, a commit opening its review; beside it the outline or the history (apps/desktop/src/views/files.rs#toggle_blame, apps/desktop/src/views/files.rs#load_history)
│   │     the outline: each symbol's kind in a coloured tile, its line, the nodes naming it, the one in view lit and kept in sight (apps/desktop/src/views/files.rs#side, apps/desktop/src/views/files.rs#kind_tile)
│   │     laid out beside the sidebar, and the rest of its file, its imports among them (apps/desktop/src/views/files.rs#render, apps/desktop/src/views/files.rs)
│   │     a Markdown file as it renders, its trees drawn by the server's reading; or its source (apps/desktop/src/views/files.rs#markdown)
│   │     the sidebar searching the code a moment after the typing stops, as the box reads a query, symbol: by the definitions; a peek on ⌘/Ctrl+click or F12, its uses with ⇧ (apps/desktop/src/views/files.rs#query_of, apps/desktop/src/views/files.rs#run_search, apps/desktop/src/views/files.rs#peek)
│   │     its keys while nothing below the window's focus holds them; line numbers pressed, shift-pressed or dragged over into the session (apps/desktop/src/views/files.rs#press_line, apps/desktop/src/views/files.rs#drag_line, apps/desktop/src/views/files.rs#drop_lines, apps/desktop/src/views/files.rs#probe)
│   └── Docs → the tree docs on the stage, stars in radial and force, lit along the paths to a change; Light up a change, Find a flow → apps/desktop/src/views/docs.rs#DocsView
│         every doc as the root tree draws them, each a star as big as its tree (apps/desktop/src/views/docs.rs#outline, apps/desktop/src/views/docs.rs#layout)
│         a doc picked read whole in the side, widened for it: where it hangs, its tree with folds, its sections lit as they're read (apps/desktop/src/views/docpanel.rs#DocPanel)
│         on this page, the docs that link here, the code it names, the node in view in the code, its history (apps/desktop/src/views/docpanel.rs#backlinks)
│         read by the server as the core reads it, so its tree and sections are the web app's (apps/desktop/src/views/docpanel.rs#crumbs)
│         what takes the core's parser from the server (apps/local/atlas.ts#atlasFacts)
│         the views, one module each (apps/desktop/src/views/mod.rs)
└── 5. the look → the web app's tokens in both themes, Geist, one set of motion, the app's size through every length → apps/desktop/src/theme.rs
      the settings, kept in desktop.json beside repos.json (apps/desktop/src/settings.rs)
      controls that ease on hover and give under a press, still with less motion; badges, keys, checks, menus, dialogs (apps/desktop/src/ui.rs)
      emoji in colour as pictures, as GPUI's text leaves a COLRv1 emoji font blank: titles and subjects (apps/desktop/src/ui.rs#emoji_text, apps/desktop/src/ui.rs#is_emoji)
      a one-line field, GPUI's own example made the app's (apps/desktop/src/input.rs)
      text picked and copied as a browser's: a drag or shift, a double press a word, a triple a line, Ctrl or ⌘+C and +A, in the selection's colour (apps/desktop/src/select.rs#Selectable, apps/desktop/src/select.rs#Selection)
      code, change lines, prose, trees and notes all pickable, rows of one block; words picked with a place offer to go into the session (apps/desktop/src/select.rs#pop, apps/desktop/src/shell.rs#bind_keys)
      each block's rows and place: a file's lines, a card's, a section's paragraphs, a node's words (apps/desktop/src/views/files.rs#code, apps/desktop/src/views/changes.rs#src, apps/desktop/src/views/review/md.rs#prose_at, apps/desktop/src/views/tree.rs#element_at, apps/desktop/src/views/review/flowpane.rs#section)
      the places passed down: a flow's tree and its sections, a node's card, a doc read whole, the Wizard's node (apps/desktop/src/views/review/flowpane.rs#flow_body, apps/desktop/src/views/review/flowpane.rs#node_card, apps/desktop/src/views/review/flowpane.rs#attachments, apps/desktop/src/views/docpanel.rs#article, apps/desktop/src/views/wizard.rs#context, apps/desktop/src/views/tree.rs)
      the keys' actions, among the shell's (apps/desktop/src/shell.rs)
      tested in GPUI's own harness, a window with no screen and simulated input (apps/desktop/src/harness.rs#app)
      and the app as a person uses it there, on a made-up repo the real sidecar serves: Files' blame, peek, uses, search and lines dragged into the session; a card folded, the funnel, a check and its undo, y; a file written reaching its review; every PR shape and a node dragged and pinned (apps/desktop/src/e2e.rs)
      elements named for those tests by where they draw, nothing in the app (apps/desktop/src/views/files.rs#test_selector)
      trees as the web app draws them, every view's: lines and dots or the text rails, checks, folds, the legend (apps/desktop/src/views/tree.rs#FlowTree)
      the web app's icons and Charmed Icons in each theme's palette, embedded (apps/desktop/src/assets.rs, apps/desktop/assets/icons.json, apps/desktop/assets/charmed.json)
      code coloured as the web app colours it: its languages, Shiki's GitHub themes (apps/desktop/src/highlight.rs, apps/desktop/assets/themes/github-light-default.json, apps/desktop/assets/themes/github-dark-default.json)
      the assets written from the web app's sources (apps/desktop/assets.ts)
      Geist and Geist Mono, under the OFL (apps/desktop/assets/fonts/Geist-Regular.ttf, apps/desktop/assets/fonts/Geist-Medium.ttf, apps/desktop/assets/fonts/Geist-SemiBold.ttf, apps/desktop/assets/fonts/Geist-Bold.ttf, apps/desktop/assets/fonts/GeistMono-Regular.ttf, apps/desktop/assets/fonts/GeistMono-Medium.ttf, apps/desktop/assets/fonts/GeistMono-SemiBold.ttf, apps/desktop/assets/fonts/OFL.txt)
```

## a launch

A launch first tries the running app's socket: if one answers, it takes the request, opens or focuses a window for it, and the new process ends before it ever starts a GPU, which is what makes a second launch open in well under 100 ms. Only you can hand it one: the socket is in a folder of its own in the runtime folder (else the temp one), used only once it's checked to be yours alone (a folder, no link, `0700`), and on Windows, where it is a loopback port any user of the machine can reach, the port is named in your local app data (`%LOCALAPPDATA%\treefy`). Beside either, the app writes a token made at random each run, in a file only you can read; each request carries it, and one without it is dropped, so another user can't make the app open a repo of theirs. On macOS a link is no argument: the OS hands it to the app as an Apple Event, to the one running, else to the one it starts, which then opens the link's review first.

Any web page can open a `treefy://` link, so a link may open at once only a repo connected before (in `repos.json`), the one opened last, or the sidecar's. A folder whose repo is none of these, nor a submodule or a worktree of one, is asked about in a window of its own: git reads that repo's own config, which can name programs it runs, as `core.fsmonitor` on `git status`, or a `filter.<name>.clean` its `.gitattributes` names. A repo is told by the git folder it shares and its own (`git rev-parse --git-common-dir --git-dir`, the only git run there before you answer, which runs no such program), both of which must lie in a known repo's: a submodule's sits in its superproject's (`.git/modules/<name>`), a worktree's own in its repo's (`.git/worktrees/<name>`), while a repo merely nested in a known one's folder has its own, so `~/Downloads/evil` is asked about even when `~` is a known repo (a dotfiles setup). A folder can name any repo's git folder as the one it shares, from a git folder of its own it planted beside it (its `.git` file saying `gitdir: wt`, and the `commondir` in `wt` naming the known one's by a relative path), and git reads that planted folder's `config.worktree` once the known repo turns on `extensions.worktreeConfig` (as `git sparse-checkout` does): its own git folder lies outside the known one, so it is asked about. A submodule that keeps its git folder in its checkout has its own, and is asked about unless its repo is known. Cancel, or closing the window, opens nothing; Open connects it, and its links open at once from then on. A folder named in a shell (`--repo`, or as an argument) is yours, and never asked about. Registering `treefy://` with the OS belongs to packaging (`apps/desktop/packaging`), never to a run on a developer's machine.

## the GPU

GPUI tries every GPU it finds on Linux, each Vulkan driver and GL, and on a laptop with two that alone costs a launch about 300 ms. So before GPUI starts, the app picks one and sets ZED_DEVICE_ID (GPUI's own), VK_LOADER_DRIVERS_SELECT (the Vulkan loader's) and __EGL_VENDOR_LIBRARY_FILENAMES (GLVND's), unless they are set already. Elsewhere the OS picks.

## the sidecar

The app draws its own UI and asks the local server for everything else, as the web app does: one server for the app, serving every repo its windows show, a later window's repo joining it as Connect a folder… does. Nothing about the data is ported: the review, the PRs, the lanes, notes and tours are the server's, so the desktop app and the web app never disagree.

A panic ends the app where it happens, as Zed's panic hook does, so GPUI never unwinds: unwound, its app drops the platform, and with it the Wayland connection, before the windows, and each window's swapchain is then destroyed on a closed display. Zed never unwinds, so upstream GPUI may never order that teardown; on a GPUI upgrade the hook stays. Nothing waits to be written when it ends: the settings and your review are written as they change, and the sidecar ends with its stdin.

## the stage

The PRs and the Docs views each hold a stage, one canvas that draws the graph in the shape picked for it, as the web app's atlas does: the plan comes off the main thread, from `views/graph.rs`, the web app's `lib/graph.ts` ported with its tests, which agrees with it to the pixel. Each node glides to its new place on a spring, the force shape steps a frame at a time while it's warm, and the view glides toward where it's aimed; once nothing moves, no frame is drawn. The canvas paints in three layers, the ground, the lines and the nodes, so GPUI orders each layer once rather than every primitive, and a name is shaped once at its own size and its glyphs drawn at the view's, a twentieth of an octave apart, so a zoom reuses their rasters. What the web app reads off the tree docs with the core's parser in the page, the server answers at /api/atlas.

## a window

Each window keeps its own place, as a browser tab does: its project, its route and its history. Your review of each change lives in review.json in .git/treefy, so a mark made here shows in the web app at once, and the other way round.

## Overview

The page is one list of items: the hero, the numbers, each section's header and each of its rows, the lanes, the recent commits. Only what's on screen is drawn, so a repo with five hundred branches opens and scrolls as one with five; beside the inbox, the health and the atlas's place follow the list as it scrolls. What the web app works out from parsed trees, the server answers: `/api/facts` for the numbers and the health, `/api/units` for whether every change of a review is marked. The rules that sort the inbox, whose turn it is and what a lane opens are the web app's, ported with its tests (`apps/desktop/src/views/inbox.rs`).

## the inbox

Each change sits in the first section whose rule fits, as the web app's inbox says: merged lately, the agent's turn, in progress as a draft, ready to merge, in progress again, else your turn. Its row says why, and offers its next step; Merge when ready, Clean up and Review in a worktree go through the PR side's confirms. A worktree's revision is the web app's hash of its files as the browser writes them, so a look or a verdict given in either app holds in the other.

## where work stands

Each lane is laid out as the web app lays it out, from `/api/lanes`, and drawn by hand: its line draws in, its commits pop on after it, a dashed ring turns for uncommitted changes, a few times a second, as what moves on its own on the page does.

## the changes

The pane is one GPUI `list` whose rows are cards' parts: a header, the line of nodes that explain the change, its lines, the rows that show more of its file. Only rows near the view are built and measured, so the made-up huge repo's 1,700 changes (26,601 rows) open at once; rows not measured yet count as a code line tall. When a card's rows change (folded, opened, old beside new, more lines), only those rows are spliced, so the view stays where it is. A header held at the top is the same header drawn again over the list, pushed up by its card's end as CSS sticky pushes it. Colours come from the background executor, a hunk's two sides each coloured as one block with the words its changed lines differ by, asked for as its rows are drawn.

What the web app works out in the browser is ported with its tests: the words a line differs by, moved blocks and whitespace, the lines around a hunk and old beside new, the noise and `.gitattributes`, what changed since your review, the marks and their hashes. A worktree's revision hashes its files as `JSON.stringify` writes them, so a mark made here remembers the revision the web app would. The chimes are synthesized as the web app's WebAudio makes them and played through the system's default output; the settings' sound and volume rule them.

`TREEFY_CHANGES=1` shows the pane alone in the Review tab, every change of the entry, with `n`, `p`, `x`, `v` and `w`; `TREEFY_CHANGES_DO` plays steps (`at:<px>`, `next`, `check`, `side`, `space`, `more`, `fold:<card>`, `drag:<card>:<line>:<line>`, `menu`, `hide:<kind>`, `undo:<card>`). With `TREEFY_BENCH=scroll` it scrolls 200 pixels a frame to the end and prints the gaps between frames and the main thread's own time a frame.

## the look

Every length goes through `theme::u`, so the app's size setting (90 to 140%) scales all of it, as the web app's CSS zoom does. The fonts are Geist and Geist Mono from the `geist` package, under the SIL Open Font License (`apps/desktop/assets/fonts/OFL.txt`).

Emoji in commit subjects, PR titles and toasts draw as pictures: GPUI's text rasterizer draws only bitmap and COLRv0 colour fonts, and Fedora's Noto Color Emoji is COLRv1, so text would leave them blank; GPUI's SVG renderer finds the system's emoji font and draws it, so each emoji is an SVG of its one character, made once.

## the box

The box reads a query by its prefix with the web app's own rules, ported with their tests, so the two agree on what each query means; its list is virtualized, and what it needs from the core, the trees' nodes and places and a file's outline, comes from the server, which runs the core as the web app runs it in the page. The trees' nodes are read ahead once a project and catalog, so the box opens on them at once. A command runs as its key does: the box closes, focus goes back where it was, and the command's action or keystroke goes there, so a view's own key (Files' `b`) answers the box too.

## the review session

The session the window shows is the one `treefy notes` reads. A note shows at once and goes to the server behind it; a note written before any session starts one and points the agent at it. Resolving or deleting a note is a step Ctrl or ⌘+Z takes back, quietly; so is applying a note's suggested fix to its worktree. While it's open, it reads the session again every 15 seconds, as an agent answers.

Mentions are the web app's right-click menu: a view that knows the place under the pointer (a node, a change, lines, a file, a doc, a PR) and the words picked there calls `session::mention`, and the session draws the menu at the pointer.

## settings

Every setting takes effect at once through `theme::set`, which keeps them in desktop.json; the GPU is the one exception, picked before GPUI starts, so a new choice applies at the next launch. The chimes are the web app's: each note struck on its partials, a sine each, played in the app on the default output (cpal: PipeWire's or ALSA's, CoreAudio, WASAPI), on a thread of their own, quiet when there's none.

## Review

The Review reads a change as the web app does, and from the same data: the review and your review of it from the server, and each tree doc's tree as the core parses it, which the server answers on `POST /api/parse`, so no tree is ever read here otherwise than the core reads it. What the web app derives from those in the browser (each doc's view, the marks, the root tree's outline, whose turn it is, the PR body, the picked commits) is ported, and each port's tests compare it with what the web's own code makes of one made-up review (`apps/desktop/fixtures.ts` writes `src/views/fixtures.json`; run it again after the web's lib changes). A worktree's revision is a hash of its files as JSON.stringify wrote them: the server's text of them, hashed as it is read, so an approval or a look made here holds in the web app too.

Where the web app keeps something in the browser (the root tree shown, the flow's width, a help folded), the app keeps it in its settings, under the same key.
