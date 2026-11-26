# treefy web UI

## Status

Your feedback round is built and pushed: main `e1ddf0a` (notes and tours) and `3fb05f8` (the UI), on 2026-11-25. `bun cli/treefy.ts web` opens the outermost repo around the current folder at 127.0.0.1:8733. Its flow is `docs/web.md`; notes and tours have their own, `docs/notes.md`. 147 root tests and 39 web tests pass. Next: your design review.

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

## Decided while building

These are choices to review; none came from you.

- **A review mark is per change.** It holds the change's file and a hash of its lines, so a new commit keeps the marks on changes it leaves alone and drops them on changes it alters. A node changed only in its doc gets its own mark, from its doc, its name and a hash of its text.
- **Checking a node marks its changes.** A node, a flow and a tree in the root tree show as reviewed once every mark under them is set.
- **`treefy web` serves the outermost repo.** Run inside a submodule, or a worktree of one, it opens the whole workspace. That way your notes and an agent working in the submodule share one store, `.git/treefy` in the workspace.
- **Tours are Markdown.** A `# title`, an optional intro, then `## step` headings, each with optional `at: <doc> › <node>` and `code: <path>[:a-b | #symbol]` lines and the agent's words. `treefy tour --write` checks every anchor and saves nothing when one is wrong.
- **The PR body still says "hunk".** `treefy check` matches answers by each flag's text, so only the app's wording changed.

## Open

- **Waiting on you:** whether to update your installed plugin. It is still v2 (`8e5c9f5`, version 0.1.0), so agents can't read your notes or write tours until it is updated.
- **Waiting on you:** your design review of v1, v2 and this web UI.
- **Stale:** the demo page [treefy Web](demos/web.html) shows the old UI.
- **Known limits:** two note saves within a few milliseconds can lose one; a snapshot of a submodule alone holds tours with workspace paths; nobody has heard the chime yet.
- **Proposed, not started:** a tree doc's `Up:` line links prose docs, which treefy flags as stale; a change that only edits imports is flagged as unexplained; a review compares against origin's default branch, though some repos open PRs into another one.

The [hand-off](handoff.md) carries the steps, commands and gotchas for the next session.
