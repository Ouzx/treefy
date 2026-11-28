# treefy web UI

## Status

Your fourth round is built and pushed on 2026-11-28: main `d8fd6e1` to `c6fc55d`, a commit per piece, each with `treefy review` showing no flags. 148 core tests and 89 web tests pass; the mod, untouched this round, last passed its 53. `bun cli/treefy.ts web` opens the outermost repo around the current folder at 127.0.0.1:8733, with the repos you connected. The flows are `docs/web.md`, `docs/notes.md` and, for the hooks, `docs/change.md`. Next: whether to update your installed plugin, which the hooks and sessions need; then your pick from [the ideas](ideas.md) or [the ten to borrow first](borrow.md).

## Your feedback of 2026-11-28, round four

All ten points are done, one of them as an answer. Your words are shortened; the second column is what each became.

| You said | What it became |
| --- | --- |
| The chimes are OK. | Kept as they are. |
| Add my work workspace, or the repo whose PR already follows treefy; or a tool to connect a folder? | A tool. The project switcher's **Connect a folder…** takes a folder's absolute path and serves the git repo that holds it, a submodule as a repo of its own. The list is kept for you in `~/.config/treefy/repos.json`, outside any repo, so work repos never enter treefy. Your workspace and that repo are connected on this machine. Built by a side agent in its own worktree, checked and taken onto main. |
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
- **The icons are a generated file.** `web/icons.ts` writes `web/app/lib/material.ts` from the pack, its license at the head; the pack is a dev dependency only.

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

- **Waiting on you:** whether to update your installed plugin. It is still v2 (`8e5c9f5`, version 0.1.0), so agents have neither the hooks nor `treefy notes` for sessions until it is updated.
- **Waiting on you:** what to build next, from [the ideas](ideas.md) or [the ten to borrow first](borrow.md).
- **Stale:** the demo page [treefy Web](demos/web.html) shows the UI from before these rounds.
- **Not checked live:** the hooks in a real Claude Code session; the PR atlas's drawing of real GitHub PRs (the connected work repo's PRs were read, not looked at); the chimes, by ear.
- **Known limits:** two note saves within a few milliseconds can lose one; a snapshot of a submodule alone holds tours with workspace paths, and so does a connected submodule's review; the stop hook flags untracked local files, such as an editor's config, like any change; a hand-broken `repos.json` stops `treefy web` with a JSON error that doesn't name the file; review marks are kept by project name, and a second repo of one name is numbered in the order connected.
- **Proposed, not started:** a tree doc's `Up:` line links prose docs, which treefy flags as stale; a change that only edits imports is flagged as unexplained; a review compares against origin's default branch, though some repos open PRs into another one.

The [hand-off](handoff.md) carries the steps, commands and gotchas for the next session.
