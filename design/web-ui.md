# treefy web UI

```tree
treefy web UI: the app's rounds of your feedback, each point and what it became (apps/local/app/main.tsx)
├── Status → where the rounds stand
├── Your feedback of 2026-11-28, round eight → each point, and what it became in the app
│   ├── A file dialog to add folders; a GitHub link should connect too.
│   ├── Folding a file from its header scrolls the view; nothing should move my scroll.
│   ├── What's this "moved to" thing?
│   ├── Indent the tree a bit more, and make it a setting.
│   ├── A moved PR's connections don't follow it in the atlas; fit many PRs in less space.
│   ├── Render Markdown files in the Files view?
│   ├── Add Bun's repo to see the app under load, and its Zig-to-Rust port PR.
│   ├── The decisions, and what I'm still unsure of.
│   └── A prompt for the landing page's designer, after ouzx.me's last design prompt, before any agent starts.
├── Your feedback of 2026-11-28, round seven → each point, and what it became in the app
│   ├── Fix all of the review's findings.
│   ├── Merge the design branch.
│   ├── Let the side sessions carry on.
│   ├── Another full review of the repo, in a new session; fix all seven.
│   ├── Archive the sessions, update the docs and the hand-off, move treefy into orkide solutions without changing the code, and write the plan as I see it.
│   ├── The session's round button covers the Wizard's bar; blur the bar's background.
│   ├── A file's header should stay on top while I scroll it, and a press should fold it to the header.
│   ├── The shortcuts overflow and don't scroll.
│   ├── The half check doesn't fill enough; a hovered or picked node loses contrast.
│   ├── The toast's shortcut looks bad.
│   ├── Render emoji like GitHub.
│   └── A hand-off doc, and the docs updated.
├── Your feedback of 2026-11-28, rounds five and six → each point, and what it became in the app
│   ├── Labels overlap in the radial and metro shapes; let me move the atlas like Obsidian's graph.
│   ├── Overview to Review lags; the PR atlas crashed on a repo.
│   ├── 1.30 line height, the tabs in the order Overview, Review, Wizard, PRs, Files, Docs, clearer checks and icons.
│   ├── Motion everywhere, from checkboxes up.
│   ├── Build all of borrow.
│   ├── A big file isn't highlighted, and coloring takes a second.
│   ├── 120% zoom feels better on my screen.
│   ├── Show something when there are no PRs or docs.
│   ├── Color the branches; connect each PR to the branch it targets.
│   ├── More lines around a use in the peek; a right-click to open it, in the review's diff too.
│   ├── The atlas's controls disappear, and a focused node can't be let go.
│   ├── A setting and a key to center the content.
│   ├── The composer looks slate; dense and low contrast overall.
│   ├── A full review of the code, in a session.
│   ├── Diff colors cut off when I scroll sideways, in the Wizard and the review.
│   ├── Research Zed; plan treefy under Orkide, with a landing page, the mod and extension, and a Rust desktop app as the main one.
│   └── No mention popover on the app's own words.
├── Your feedback of 2026-11-28, round four → each point, and what it became in the app
│   ├── The chimes are OK.
│   ├── Add my work workspace, or the repo whose PR already follows treefy; or a tool to connect a folder?
│   ├── Replace the Docs and Atlas tabs with their own atlases, and drop the Docs page.
│   ├── I can't switch between the shapes; put them beside the legend, as floating icons.
│   ├── The file tree shows a loading indicator: a blazing fast UI, real optimizations; the app must be almost instant.
│   ├── File and folder icons from an icon theme, all over the app; check my VS Code; an open-source pack.
│   ├── Make the review session more vibrant, with an icon on its button; connect every AI button to it, such as Ask for a tour.
│   ├── Link or mention anything: a context menu and a popover on a selection that add chips to the session, as Claude's and ChatGPT's apps do; even a few lines in Files.
│   ├── How hard is Ctrl+click to a definition or the references, as in VS Code? Just asking.
│   ├── A line height setting, to tweak the spacing.
│   └── A side session that borrows from VS Code, GitHub Desktop and web, GitKraken and others; the first aim is effortless PR and codebase management.
├── Your feedback of 2026-11-28, round three → each point, and what it became in the app
│   ├── Build the guardrail hooks.
│   ├── Code shows unhighlighted at first.
│   ├── PRs in the atlas: stacks, mentions, links, states. Two atlases, other shapes, other objects; make all three shapes, or more and pickable for both.
│   ├── The Docs left panel is still the old style; shared components?
│   ├── What do Flags and Map do, and how do I use them?
│   └── Ask Claude should be a floating review session: comment on or refer to anything, write into it, a timeline, copy then clear or keep going, kept locally, read by the agent through a pointer to the session on your screen.
├── Your feedback of 2026-11-27 → each point, and what it became in the app
│   ├── When I check the file, fold it.
│   ├── The dark theme's contrast is hard to read.
│   ├── The tree is super dense.
│   ├── Resizing the panels lags, and selects text.
│   ├── A package for the diff and its highlighting?
│   ├── A file tree like VS Code's, with folding.
│   ├── Back and forth with the mouse and the keyboard.
│   ├── What do empty and filled dots, and red, green, blue and gray, mean? A tooltip?
│   ├── A different chime per kind of check.
│   └── A side session to brainstorm, creative mode on.
├── Your feedback of 2026-11-25 → each point, and what it became in the app
│   ├── Remove the scroll sync; clicking a node brings its changes into the right panel. Let me drive with the flow.
│   ├── The map makes sense, but something doesn't click.
│   ├── A Wizard: agents write a tour to review things in order, with comments, on its own page.
│   ├── You don't need the old tree symbols; make better ones for the new theme.
│   ├── Play a chime when I check.
│   ├── Unchecked and checked changes should look different in the diff list.
│   ├── A settings dialog.
│   ├── The files list goes to the right, off by default: four panels.
│   ├── The left panel always shows the whole tree, with changed subtrees lit; drop "In this change"; a tree whose changes are all checked shows as reviewed.
│   ├── Leave notes and comments to my agent, outside of the mode too.
│   ├── What does "hunk" mean?
│   ├── Node attachments closed by default, but easy to open.
│   └── Highlighting a node lights only its first line, not the + line under it.
├── Decided while building the first round → choices to review, none from you
└── Open → what waits on you, what is parked, stale, unchecked or limited, and what was proposed
```

## Status

Your eighth round is built and pushed on 2026-11-28, each commit with `treefy review` showing no flags but worktree overlaps: 156 core and 274 web tests pass. The extension and the mod are untouched since round four, but for the stop hook's fix, as you asked. [The plan](plan.md) holds your decisions of this round; only starting agents from treefy is still open.

## Your feedback of 2026-11-28, round eight

| You said | What it became |
| --- | --- |
| A file dialog to add folders; a GitHub link should connect too. | **Browse…** opens your system's own folder dialog, which the local server runs (zenity or kdialog on Linux, the chooser on macOS). A GitHub link is cloned once by `gh` into `~/.local/share/treefy/repos/<owner>/<name>`, then connected as any folder. |
| Folding a file from its header scrolls the view; nothing should move my scroll. | A press on the header folds the change where it is, as a check does. Checked on a 900 px change folded from its held header: the scroll didn't move. |
| What's this "moved to" thing? | Answered: moved code, paired as git's `--color-moved` pairs it. Those removed lines were added again at the file and lines named, and a press goes there. A block splits when its parts landed in two places. |
| Indent the tree a bit more, and make it a setting. | Each level steps in 1.25× as far by default. **Settings › Tree indent** goes from 1× to 2×, for flows, the root tree and the file trees. |
| A moved PR's connections don't follow it in the atlas; fit many PRs in less space. | Both, by a side agent in its own worktree, test first, taken onto main. Dragging a parent tore its joins off its line: each kept its start from the parent's station, though it left the line further on. Now where a line leaves another or lands on it keeps across from its own station and level with the other line there, so a dragged PR takes its line, its joins, its line's end and its edges along, and nothing else moves. Metro lays the PRs in columns in time, each on the free row nearest its trunk, a row taken again once its line ends; lines change rows only in the gutters, where no name is, and only an open line runs on to now. A repo of 100 PRs went from 13,579 × 5,497 px to 2,993 × 1,207: it fits at 29% at 1200×750, against 8%. Then, as you asked, a trunk's PRs sit on both sides of it, the row below first, then the one above, so its longest join halves. |
| Render Markdown files in the Files view? | They open rendered, as GitHub shows them, their trees drawn as trees. **Source** shows the lines, and a line aimed at, the blame or a search opens on them. |
| Add Bun's repo to see the app under load, and its Zig-to-Rust port PR. | Cloned to `~/Projects/bun` and connected. The port is PR #30412, fetched as `pr/30412`: 2,188 files and about a million lines over 5,512 commits. The server reads it ahead, so its 45 MB review answers at once; the page draws it in 1.7 s, with 114 MB of heap. Removed after, on your word: it has no tree docs, so hyper-sync and ouzx-me will be the samples. |
| The decisions, and what I'm still unsure of. | In [the plan](plan.md): plain GPUI (GPUI Kit is Longbridge's), the preview ported into an Orkide project, GitHub releases only, free for good, telemetry later, and the Orkide project first, once you say. Still open: the license, the new project's shape, the domain, the site's languages, the preview's budget and starting agents. |
| A prompt for the landing page's designer, after ouzx.me's last design prompt, before any agent starts. | Drafted beside the workspace's other briefs, in `prompt.md` in `worktrees/.prototypes/treefy-landing`; no agent started. |

## Your feedback of 2026-11-28, round seven

| You said | What it became |
| --- | --- |
| Fix all of the review's findings. | All seven, by the review session that found them, test first, a commit each: Markdown that could run HTML, restack dropping commits, merge when ready for a head nobody reviewed, stale reviews, a change missed during a build, tours not read again, and suggestions losing a file's mode or links. |
| Merge the design branch. | Merged, its nine style conflicts resolved as main's behavior in its tokens; then the inbox, lanes and atlas moved onto them too. A fold now eases shut, and a change folded from its sticky header brings its top into view first. |
| Let the side sessions carry on. | Both finished their work after a usage limit stopped them once. |
| Another full review of the repo, in a new session; fix all seven. | It found 7 to fix and 16 notes. All seven are in: a `worktree:` link can't make git run another repo's config, restack keeps a commit left by `git branch -f`, `git status` no longer takes the index lock from an agent, the stop hook asks no tour of an empty change, a lane for uncommitted changes opens its worktree, a suggestion is never written into `.git`, and the UI is built again when its code changed. |
| Archive the sessions, update the docs and the hand-off, move treefy into orkide solutions without changing the code, and write the plan as I see it. | All sessions archived. treefy is the workspace's submodule `treefy` at `~/Projects/orkide-solutions/treefy`, its code untouched, every test passing there; the sloth link follows it. [The plan](plan.md) puts your words first: a Rust desktop app as the main one, the web view as a preview, a landing page with stats at most, the mod and the extension raised later, binaries for each OS. |
| The session's round button covers the Wizard's bar; blur the bar's background. | The bar ends clear of the button and is see-through with a 16 px blur. |
| A file's header should stay on top while I scroll it, and a press should fold it to the header. | Every change's header is held under the pane's header while its lines scroll. A press folds any change to that line, and the card comes back into view. |
| The shortcuts overflow and don't scroll. | Dialogs fit the window and their list scrolls inside. |
| The half check doesn't fill enough; a hovered or picked node loses contrast. | A partly reviewed check is a pie, filled as far as it is reviewed, growing as marks land. Hover and the pick tint a node's rows under its words, not over them. On a diff's green, a node's outcome and notes take the text's own color. |
| The toast's shortcut looks bad. | Undo is an outlined button in the toast's own ink, and its key a chip of the same. |
| Render emoji like GitHub. | `:lipstick:` and the rest of GitHub's names show as emoji in every subject and PR title, read where the server reads them. |
| A hand-off doc, and the docs updated. | [The hand-off](handoff.md) is rewritten for rounds five to seven, and this page has them. |

## Your feedback of 2026-11-28, rounds five and six

| You said | What it became |
| --- | --- |
| Labels overlap in the radial and metro shapes; let me move the atlas like Obsidian's graph. | A force shape, nodes dragged and pinned in every shape, hover and glides, and no name over another. Metro lines bend with a dropped node. |
| Overview to Review lags; the PR atlas crashed on a repo. | A change's lines are built as they near the view. A base that goes round no longer recurses. |
| 1.30 line height, the tabs in the order Overview, Review, Wizard, PRs, Files, Docs, clearer checks and icons. | All three, and the icons are Charmed Icons, Charmed Light in the light theme. |
| Motion everywhere, from checkboxes up. | Controls press, checks draw in, pills slide, folds ease, and overlays open from their anchors. Reduced motion is respected. |
| Build all of borrow. | All 40 features, each in its own commit, from live updates to restacking (`705926e` to `d5367a1`). Definitions and uses are matched by name; a language server is parked. |
| A big file isn't highlighted, and coloring takes a second. | Code is colored in a worker, a chunk at a time. Once the page is idle, the worker is warmed with the review's own files, so a file opens colored. |
| 120% zoom feels better on my screen. | A size setting, 90% to 140%, as CSS zoom, with viewport units that follow it. |
| Show something when there are no PRs or docs. | Empty states say so, and say when the filters hide everything. |
| Color the branches; connect each PR to the branch it targets. | Each line has its color, and a PR hangs from its base branch as a hub. |
| More lines around a use in the peek; a right-click to open it, in the review's diff too. | Two lines of context around each use. A right-click on any code line opens its file at that line. |
| The atlas's controls disappear, and a focused node can't be let go. | It fits the whole graph and keeps its controls in the window. The background, Esc or a close button lets the node go. |
| A setting and a key to center the content. | Settings › Center the content, ⇧L, off by default, shared by the file and tree views. |
| The composer looks slate; dense and low contrast overall. | The design system: one type scale, a 4px grid, every text at 4.5:1 and icon at 3:1 in both themes, the composer in each note's color, one set of motion. Merged in round seven. |
| A full review of the code, in a session. | 7 findings to fix and 11 notes. The seven are fixed in round seven. |
| Diff colors cut off when I scroll sideways, in the Wizard and the review. | The rows stretch to the longest line. |
| Research Zed; plan treefy under Orkide, with a landing page, the mod and extension, and a Rust desktop app as the main one. | [future.md](future.md): a desktop app built as Zed is, one core, a page to try it, and how it ships. Nine decisions are yours. |
| No mention popover on the app's own words. | Only on content: code, trees, docs and PRs. |

## Your feedback of 2026-11-28, round four

All ten points are done, one of them as an answer. Your words are shortened; the second column is what each became.

| You said | What it became |
| --- | --- |
| The chimes are OK. | Kept as they are. |
| Add my work workspace, or the repo whose PR already follows treefy; or a tool to connect a folder? | A tool. The project switcher's **Connect a folder…** takes a folder's absolute path and serves the git repo that holds it, a submodule as a repo of its own. The list is kept for you in `repos.json` in `~/.config/treefy`, outside any repo, so work repos never enter treefy. Your workspace and that repo are connected on this machine. Built by a side agent in its own worktree, checked and taken onto main. |
| Replace the Docs and Atlas tabs with their own atlases, and drop the Docs page. | Docs and PRs are tabs of their own, each its own atlas; a doc opens in the docs atlas's side. |
| I can't switch between the shapes; put them beside the legend, as floating icons. | The stage took the pointer, so the buttons never got the press; fixed. The four shapes are icon buttons floating beside the legend. |
| The file tree shows a loading indicator: a blazing fast UI, real optimizations; the app must be almost instant. | Both ends. The app keeps each file it read and draws it at once, reads one as the pointer rests on it, reads the review ahead, draws long files in blocks the browser skips off screen, and shows a spinner only after 250 ms. The server answers a project, a review and the PRs from what it built last and builds again behind it; the app swaps in the new copy when it differs. Every repo is read ahead when the server starts. On the work workspace: the project 260 ms → 2 ms, a branch's review 250 ms → 3 ms, the PRs 7 s → at once. |
| File and folder icons from an icon theme, all over the app; check my VS Code; an open-source pack. | Your VS Code uses Flow Icons, which isn't open source, so the app uses Material Icon Theme (MIT): the 113 icons common repos meet, picked as VS Code picks them (by name, then the longest extension), with twins for light themes. In both file trees, a file's header and each change. Built by a side agent, taken onto main. |
| Make the review session more vibrant, with an icon on its button; connect every AI button to it, such as Ask for a tour. | Its own violet-to-blue colors in both themes, and a round button with a sparkle and the count of open notes. Ask for a tour writes a note in the session; every note button already did. |
| Link or mention anything: a context menu and a popover on a selection that add chips to the session, as Claude's and ChatGPT's apps do; even a few lines in Files. | Words picked anywhere offer **Add to session**, quoted from where they are: lines in code, a node in a tree. A right-click on a node, a change, a line, a file, a doc or a PR adds it as a chip or copies where it is; with Shift, the browser's menu. A note can point at several places, and `treefy notes` lists each with its quote. |
| How hard is Ctrl+click to a definition or the references, as in VS Code? Just asking. | Answered, not built. A first version is cheap: the core's symbol finder gives a definition and `git grep -w` the uses, shown in a peek under the line. Matching by name can be wrong where two things share one; exact answers need a language server behind the local server. It is N3 in [borrow](borrow.md). |
| A line height setting, to tweak the spacing. | Settings › Line height, from 0.8× to 1.5×, live: trees, code, the files' rows and text. |
| A side session that borrows from VS Code, GitHub Desktop and web, GitKraken and others; the first aim is effortless PR and codebase management. | [Borrow](borrow.md): 40 features in six themes, each with its source, how it would look in treefy and its size, then the ten to take first. |

These are choices of this round to review; none came from you.

- **A copy at once, the truth a moment later.** The server answers from its last build and builds again behind it; the app shows that copy, then the new one if it differs, about a tenth of a second later. A commit's review is built once and kept.
- **Mentions use one attribute.** Anything with a place carries `data-at`; a selection's lines come from the code rows it covers.
- **Connected repos live outside every repo.** The repo `treefy web` started in can't be disconnected, and a reload opens the project you were on.
- **The icons are a generated file.** `icons.ts` in `web/` writes `material.ts` in `web/app/lib` from the pack, its license at the head; the pack is a dev dependency only.

## Your feedback of 2026-11-28, round three

All six points are done.

| You said | What it became |
| --- | --- |
| Build the guardrail hooks. | Before an agent's first edit of a file, the mod hands it the tree-doc nodes that name the file, else a nudge to name it in its flow. When it stops after changing files, it reviews them and holds the stop once while flags are open, or, on a branch other than the default, while no tour is saved. Built by a side agent in its own worktree, checked and taken onto main. |
| Code shows unhighlighted at first. | A block is highlighted as it paints while the task can afford it; a long file a screen past where it opens, the rest after. The grammars start while the page is idle. |
| PRs in the atlas: stacks, mentions, links, states. Two atlases, other shapes, other objects; make all three shapes, or more and pickable for both. | The Atlas has Docs and PRs. PRs come from `gh`, each with its state, the PR it's stacked on and the PRs it names, plus the branches here with no PR; you draw your own links, kept in `.git/treefy`. Either atlas draws in a shape you pick: radial, metro, lanes of cards or islands by flow. PRs are stations, cards or state-colored dots; lines are stacks, mentions and your links. |
| The Docs left panel is still the old style; shared components? | It is now the root tree's own component, so the Docs list and the review's root tree draw the same way. |
| What do Flags and Map do, and how do I use them? | Each view opens with what it is and the steps to use it, folded away once read. |
| Ask Claude should be a floating review session: comment on or refer to anything, write into it, a timeline, copy then clear or keep going, kept locally, read by the agent through a pointer to the session on your screen. | Notes became review sessions, as you chose. A window floats at the bottom right of every page; c, any note button, a line number in Files, a flag or a PR adds to it, or you write straight in. Each session is a file in `.git/treefy/sessions`; `active` points at the one on screen, which `treefy notes` reads. Copy the open notes as one prompt, then start a new session or keep going; resume any from its menu. Ask Claude is gone. |

These are choices of this round to review; none came from you.

- **The web UI is a local showcase.** You plan more capable apps later, so this round keeps to the browser and `.git/treefy`; nothing leaves your machine except what `gh` asks GitHub.
- **A session has no entry of its own.** Each note keeps the change it was written on, so one session can span a stack of PRs; the old per-change notes moved into a session named `earlier`.
- **Links you draw go both ways in the panel**, but each is stored once, from the PR you started it on.
- **The docs keep their detailed radial drawing**; the other shapes draw docs as plain markers.

## Your feedback of 2026-11-27

All ten points are done. Your words are shortened; the second column is what each became.

| You said | What it became |
| --- | --- |
| When I check the file, fold it. | Your slip, you said: a checked change already folds. Nothing changed. |
| The dark theme's contrast is hard to read. | It moved off pure black to a soft dark gray, with brighter borders, tree guides and faint text, and calmer diff gutters. |
| The tree is super dense. | Names first and more air, as you picked both: a node on one line, its name, then what it says, quieter. The node you pick opens in full, what it says on a line of its own and its code as chips; Details, in the flow's header, the Docs tree and the settings, opens them all. |
| Resizing the panels lags, and selects text. | A drag moves a CSS width alone, so nothing renders until it ends, and no text is selected. |
| A package for the diff and its highlighting? | Shiki, as you picked: VS Code's grammars in GitHub's colors, each side of a change read as one block, and the words a changed line differs by marked, as on GitHub. |
| A file tree like VS Code's, with folding. | The Files view and the review's files panel share one: folders first, a chain of lone folders as one, folding, guides, a file's type in its icon's color, fold or unfold all, and VS Code's arrow keys. |
| Back and forth with the mouse and the keyboard. | Each move is a step of the browser's history: the mouse's side buttons, and Alt+← and Alt+→, retrace them. |
| What do empty and filled dots, and red, green, blue and gray, mean? A tooltip? | Each dot says what it is on hover, and a legend, the ⓘ in the flow's header, lists the dots, checks, line colors and chips. |
| A different chime per kind of check. | A glass bell for a code change, a wooden knock for a node or a flow; a finished flow and a finished change keep their chords. |
| A side session to brainstorm, creative mode on. | [Ideas](ideas.md): 92 ideas in ten themes, and the seven to build first. |

These are choices of this round to review; none came from you.

- **A page filling in its defaults adds no step.** Opening the review fills in the change and the flow in place, so back never lands on a page that fills itself in again.
- **The one-line tree is the modern style's.** The text rails still show every line. The node you pick is always in full; Details is kept in this browser.
- **Code colors in a moment after it shows.** Shiki reads a block in about 10 ms and a long file in a few hundred, so blocks wait their turn in the background and a page of changes paints at once. The app's script grew to 1.46 MB, most of it grammars; a snapshot page grows the same.
- **Word marks pair lines in order.** A run of removed lines pairs with the run of added lines right after it, line by line; a pair sharing under 40% of its text gets no marks.
- **Three files are named whole in `docs/web.md`.** Review.tsx, Tree.tsx and Wizard.tsx, besides their symbols, so a change to their imports has a node; the core still flags import-only changes.

## Your feedback of 2026-11-25

All thirteen points are done. Your words are shortened; the second column is what each became.

| You said | What it became |
| --- | --- |
| Remove the scroll sync; clicking a node brings its changes into the right panel. Let me drive with the flow. | Scroll sync is gone. Clicking a node lists the code changes it explains, else the ones under it; when none changed, the code it names. |
| The map makes sense, but something doesn't click. | Each flow is drawn as its tree against the changed files, with a count of changes in each cell, green once reviewed. The code no node explains has its own row. |
| A Wizard: agents write a tour to review things in order, with comments, on its own page. | A Wizard tab plays the tour an agent saves with `treefy tour --write`. With no tour, it walks the changed nodes in flow order. |
| You don't need the old tree symbols; make better ones for the new theme. | Trees are drawn with lines, dots and step badges. The text rails stay as a setting. |
| Play a chime when I check. | A soft bell on each check, and a brighter chord when a flow or the whole change is done. It can be turned off, and has a volume. |
| Unchecked and checked changes should look different in the diff list. | An unreviewed change has a blue edge; a reviewed one turns green and folds to one line. |
| A settings dialog. | Settings (`,`): theme, tree style, code size and wrap, the chime, going on after a check, folding, open sections, the files panel; marks cleared per change. |
| The files list goes to the right, off by default: four panels. | Done: root tree, flow, changes, files. |
| The left panel always shows the whole tree, with changed subtrees lit; drop "In this change"; a tree whose changes are all checked shows as reviewed. | Done. Each tree in the root tree has a check that marks everything under it. |
| Leave notes and comments to my agent, outside of the mode too. | Notes from any page: the Notes button, `N`, or `c` on a node or a change. The agent reads them with `treefy notes` and answers with `--resolve --reply`; the answer shows beside your note. |
| What does "hunk" mean? | Git's word for one block of changed lines, with a few unchanged lines around it. The app now says "change" and shows "Lines 12–20". |
| Node attachments closed by default, but easy to open. | A node's section and flags start closed. § or `o` opens them, and the changes panel shows them for the node you pick. |
| Highlighting a node lights only its first line, not the + line under it. | A node and its note lines are one block now, so a highlight covers both. |

## Decided while building the first round

These are choices to review; none came from you.

- **A review mark is per change.** It holds the change's file and a hash of its lines, so a new commit keeps the marks on changes it leaves alone and drops them on changes it alters. A node changed only in its doc gets its own mark, from its doc, its name and a hash of its text.
- **Checking a node marks its changes.** A node, a flow and a tree in the root tree show as reviewed once every mark under them is set.
- **`treefy web` serves the outermost repo.** Run inside a submodule, or a worktree of one, it opens the whole workspace. That way your notes and an agent working in the submodule share one store, `.git/treefy` in the workspace.
- **Tours are Markdown.** A `# title`, an optional intro, then `## step` headings, each with optional `at: <doc> › <node>` and `code: <path>[:a-b | #symbol]` lines and the agent's words. `treefy tour --write` checks every anchor and saves nothing when one is wrong.
- **The PR body still says "hunk".** `treefy check` matches answers by each flag's text, so only the app's wording changed.

## Open

- **Waiting on you:** the nine decisions in [the future plan](future.md), and whether to fix the reviews' notes (eleven from the first, sixteen from the second).
- **Parked until you say:** the installed plugin, still v2 (`8e5c9f5`), so agents lack the hooks and `treefy notes` for sessions; the VS Code extension; a language server.
- **Stale:** the demo page [treefy Web](demos/web.html) shows the UI from before these rounds.
- **Not checked live:** the hooks in a real Claude Code session; the PR atlas's drawing of real GitHub PRs (the connected work repo's PRs were read, not looked at); the chimes, by ear.
- **Known limits:** two note saves within a few milliseconds can lose one; a snapshot of a submodule alone holds tours with workspace paths, and so does a connected submodule's review; the stop hook flags untracked local files, such as an editor's config, like any change; a hand-broken `repos.json` stops `treefy web` with a JSON error that doesn't name the file; review marks are kept by project name, and a second repo of one name is numbered in the order connected.
- **Proposed, not started:** a tree doc's `Up:` line links prose docs, which treefy flags as stale; a change that only edits imports is flagged as unexplained; a review compares against origin's default branch, though some repos open PRs into another one.

The [hand-off](handoff.md) carries the steps, commands and gotchas for the next session.
