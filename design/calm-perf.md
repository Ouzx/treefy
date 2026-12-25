# The overhaul reviewed, and made faster

```tree
The overhaul reviewed, and made faster: the branch wt/calm over v0.44.1, on 2026-12-25
├── 1. What it costs → v0.44.1 and the branch side by side, on a made-up workspace and on a change of a size nobody reads at once → apps/local/bench/run.ts, apps/local/bench/large.ts
├── 2. What made the difference → each change a commit that can be read or dropped alone
├── 3. What the two reviews found → 83 bugs, the worst first; and four small things after them
├── 4. What is still slower, and why
├── 5. What keeps it fast → what the next change to Review or Diff must not undo → apps/local/app/modules/review/one.ts#stretches, apps/local/app/shared/VList.tsx#VList, apps/local/app/modules/review/Page.tsx#Page, apps/local/app/modules/review/cards.ts#changesAt
├── 6. Tried and dropped
├── 7. Not checked
└── 8. Yours to decide → each with what I'd do
```

Review was rebuilt around one tree, and the app cut to what a reviewer needs (ADR-153 to ADR-157). This is what two reviews of that found, and what each part costs before and after the speed-up that followed. The speed-up on v0.40.0 before it is in [[design/review-perf]].

## What it costs

One laptop of 24 cores with an idle desktop, nothing else of treefy running: v0.44.1 and this branch, the same bench on the same made-up workspace, the median of five runs. The middle number is the overhaul before its speed-up, from an earlier run. To measure again, on any checkout:

```sh
cd apps/local && pnpm build
pnpm bench <a folder for the workspace> --runs 5 --out after.json
pnpm bench <the same folder> --app <another checkout> --runs 5 --out before.json
pnpm bench --compare before.json after.json
```

`large` at the end of the second line measures the last table alone.

| The page | v0.44.1 | the overhaul as it was | now | |
| --- | ---: | ---: | ---: | ---: |
| Address opened to Overview's rows | 241 ms | 162 ms | 153 ms | −37 % |
| Main thread used by the start | 356 ms | 156 ms | 135 ms | −62 % |
| Review opened | 46 ms | 59 ms | 57 ms | +25 % |
| Review opened again | 40 ms | 30 ms | 31 ms | −21 % |
| Review of 150 files opened | 73 ms | 117 ms | 76 ms | +4 % |
| Review of 150 files opened again | 62 ms | 84 ms | 39 ms | −37 % |
| Diff opened | 38 ms | 36 ms | 25 ms | −33 % |
| Diff opened again | 48 ms | 35 ms | 32 ms | −34 % |
| Diff of 150 files opened | 596 ms | 455 ms | 368 ms | −38 % |
| Diff of 150 files opened again | 588 ms | 448 ms | 334 ms | −43 % |
| Wizard opened | 56 ms | 52 ms | 53 ms | −5 % |
| Wizard opened again | 28 ms | 23 ms | 32 ms | +14 % |
| Files opened | 179 ms | 55 ms | 53 ms | −70 % |
| Files opened again | 150 ms | 31 ms | 31 ms | −79 % |
| Files, 20,000 lines opened | 63 ms | 44 ms | 44 ms | −30 % |
| Docs opened | 61 ms | 44 ms | 39 ms | −36 % |
| PRs opened | 60 ms | 24 ms | 28 ms | −53 % |
| 150 files' cards scrolled, a slow frame (95th percentile) | 17 ms | 17 ms | 17 ms | = |
| A card folded | 11 ms | 11 ms | 11 ms | = |
| A card unfolded | 13 ms | 14 ms | 12 ms | = |
| Nine letters in the box, listed | 73 ms | 72 ms | 79 ms | +8 % |
| Heap after twelve rounds of the views | 40 MB | 38 MB | 38 MB | −3 % |
| Nodes after twelve rounds | 4,076 | 2,545 | 2,548 | −37 % |

A view "opened again" was open before in the same window. Times come in steps of a frame, 17 ms, and those under 60 ms move by one from run to run.

| A change of a size nobody reads at once | v0.44.1 | the overhaul as it was | now | |
| --- | ---: | ---: | ---: | ---: |
| 1,500 files: Review opened | 1,458 ms | 666 ms | 138 ms | −91 % |
| 1,500 files: Review opened, the page's work | 1,918 ms | 936 ms | 206 ms | −89 % |
| 1,500 files: S to the next node | 71 ms | 18 ms | 14 ms | −80 % |
| 1,500 files: Space, marked and on to the next | 81 ms | 23 ms | 20 ms | −75 % |
| 1,500 files: Space, the page's work | 265 ms | 100 ms | 39 ms | −85 % |
| 1,500 files: the whole tree unfolded, the page's work | – | 24 ms | 4.6 ms | new |
| 1,500 files: the whole tree folded, the page's work | – | 54 ms | 4.4 ms | new |
| 1,500 files: a letter of a note | 17 ms | 4.6 ms | 1.8 ms | −89 % |
| 1,500 files: the Wizard opened | 1,039 ms | 841 ms | 762 ms | −27 % |
| 1,500 files: a step of the Wizard marked | 332 ms | 350 ms | 311 ms | −6 % |
| 1,500 files: Diff opened | 1,413 ms | 900 ms | 697 ms | −51 % |
| 1,500 files: Diff scrolled, a slow frame (95th percentile) | 50 ms | 50 ms | 33 ms | −33 % |
| 2,000 nodes: Review opened | 1,387 ms | 556 ms | 152 ms | −89 % |
| 2,000 nodes: Review opened, the page's work | 1,616 ms | 619 ms | 216 ms | −87 % |
| 2,000 nodes: S to the next node | 127 ms | 17 ms | 15 ms | −88 % |
| 2,000 nodes: Space, marked and on to the next | 138 ms | 23 ms | 19 ms | −87 % |
| 2,000 nodes: Space, the page's work | 448 ms | 78 ms | 27 ms | −94 % |
| 2,000 nodes: the whole tree unfolded, the page's work | – | 25 ms | 4.7 ms | new |
| 2,000 nodes: the whole tree folded, the page's work | – | 28 ms | 4.0 ms | new |
| 2,000 nodes: a letter of a note | 32 ms | 4.1 ms | 1.7 ms | −95 % |
| 2,000 nodes: the Wizard opened | 2,048 ms | 653 ms | 516 ms | −75 % |
| 2,000 nodes: a step of the Wizard marked | 1,468 ms | 426 ms | 451 ms | −69 % |
| 20,000 lines: Review opened | 69 ms | 82 ms | 79 ms | +14 % |
| 20,000 lines: Review opened, the page's work | 284 ms | 305 ms | 285 ms | = |
| 20,000 lines: scrolled, a slow frame (95th percentile) | 17 ms | 17 ms | 17 ms | = |
| 20,000 lines: a letter of a note | 2.2 ms | 2.0 ms | 2.3 ms | = |
| 20,000 lines: the Wizard opened | 73 ms | 64 ms | 72 ms | −1 % |

"The page's work" is what the page's own thread did for it, to the end; the time beside it is up to the first frame that shows it.

| At rest, and beside an agent that saves a file | v0.44.1 | now | |
| --- | ---: | ---: | ---: |
| A page open for a minute: its own work | 2,638 ms | 54 ms | −98 % |
| A page open for a minute: the server's work | 75 ms | 75 ms | = |
| A page open for a minute: processes | 0 | 0 | = |
| The server's memory | 77 MB | 78 MB | = |
| A file saved, Overview open: the page's work | 265 ms | 21 ms | −92 % |
| A file saved, Overview open: processes | 206 | 182 | −12 % |
| A file saved, Review open: the page's work | 14 ms | 16 ms | +15 % |
| A file saved, Review open: the server and its git | 350 ms | 350 ms | = |
| A file saved, Review open: processes | 54 | 54 | = |
| A file saved, the tab in the background: processes | 2 | 2 | = |

| The command as installed, in a worktree of a submodule | v0.44.1 | the overhaul as it was | now |
| --- | ---: | ---: | ---: |
| `treefy --version` | 10 ms | 10 ms | 10 ms |
| `treefy docs <file>` | 19 ms | 21 ms | 21 ms |
| `treefy review` | 151 ms | 172 ms | 156 ms |
| `treefy check /dev/null` | 150 ms | 160 ms | 154 ms |
| `treefy ready` | 564 ms | 580 ms | 560 ms |
| `treefy next` | 575 ms | 585 ms | 560 ms |
| `treefy task` | 35 ms | 34 ms | 35 ms |
| `treefy notes --json` | 16 ms | 16 ms | 17 ms |

| The page's own files | v0.44.1 | now | |
| --- | ---: | ---: | ---: |
| JS at the start | 791 KB | 707 KB | −11 % |
| JS at the start, gzipped | 260 KB | 235 KB | −10 % |
| CSS at the start | 218 KB | 179 KB | −18 % |
| CSS at the start, gzipped | 42 KB | 36 KB | −15 % |
| JS in all | 2,025 KB | 1,941 KB | −4 % |

The commands were timed in turns, the three versions one after another, fifteen times each, with another program's browser beside them. The server's start and its requests are as they were. What it holds once every change was read twice is one reading a run, and went from 175 to 326 MB on v0.44.1 and from 200 to 344 here, so it can't be told whether that grew.

**Glass and neon at 2560 by 1440**, scrolled for three seconds on the integrated graphics: 180 frames of 180, with them and without. The glass takes some 0.5 ms of the processor a frame and nothing measurable of the graphics card; the neon 0.6 to 2.5 ms of the graphics card's 9 to 12. Drawn by the processor alone, as where a browser has no graphics card, the two take 5 ms a frame of 22 and still lose none. So neither was touched.

**At rest** no page runs a timer, a frame or a git process of its own, but one check in half a minute of whether a sync is due. Overview's two beating dots are drawn while its window is the one in front, a tenth of a core; v0.44.1 spent nearly twice that, and as much on the maps. Since ADR-160 they beat a few times as something new comes, then rest: Overview at rest does some 30 ms of work a minute, with the picture of ADR-161 behind it or not.

## What made the difference

| What changed | What it does |
| --- | --- |
| A node's code changes are found by its name | Review and the Wizard ask for each node's, and each answer went over every file and link of the change |
| The header's height is said to the page only while it lies over the code | Said on an open page, it had every row and line styled a second time, in Review and in Diff |
| Review's tree lays out only the rows near its view, in stretches of a screen or more | It draws every flow the change touches, where v0.44.1 drew one, so it had more to lay out at each opening: the one place the overhaul was slower for everyone |
| A node with nothing under it is no longer "open" | Unfold all drew every row of the tree again |
| A doc the change leaves alone is read once | Review drew the tree from the text of each doc under the root, each time it opened |
| A change's marks are worked out once, from docs already read | Each doc was parsed twice at an opening, each hunk's mark made three times |
| Cards are blocks, not rows of a grid; a pane is asked once where it is, not once a list of lines | Each line drawn in one of 1,500 cards had all of them measured again |
| Overview's line on the docs comes from the catalog alone | It went over every node of every doc for counts it no longer shows |
| The commands ask git side by side for what doesn't wait on another answer | What `review`, `ready` and `next` say since the overhaul had each waited its turn |

No look, key, word or default changed for it, and no package was added.

## What the two reviews found

The overhaul was read twice before this, each time by two readers who had built none of it: one for the app, one for the core, the server and the commands. The first reading went by the diff and the owner's list, the second by risk: random keys, 15,000 random changes of a tree doc, writers killed half way, a slow and a failing `gh`. 83 bugs, 46 and then 37, 42 of them in the app, each made to happen first; all fixed, nearly all with a test that failed before. Some were there in v0.44.1 already. The worst:

| What was wrong | Now |
| --- | --- |
| Space held down for a second marked a whole change reviewed, its must-read parts too, and its files Viewed on GitHub | A held key counts once |
| Your agent committed while you read, and the page turned to another node | It stays on the one you read |
| A commit that landed as you pressed was marked read unseen, and R approved it | For 0.6 s after something comes, a press on it marks nothing, and says why |
| What an agent's tour left out could be marked read without a sight of it, must-read words among it | It keeps a step of its own |
| Always, and R pressed three times: two approvals on the PR; one taken back in time was posted all the same | Each goes once, and none that was taken back. It names the commit you reviewed |
| With the server gone, checks stayed on the page as if they were kept | They go back to what is kept, and the page says so |
| `treefy doc move` deleted the doc before it could write it in its new place | Written first |
| Two agents writing docs, or one tour, in one checkout wrote over each other: of 12 nodes added together, 4 were left | They take turns |
| With GitHub away, `treefy ready` said nothing was left | It says what it couldn't read |
| A sign that turns the order of letters made code that runs look like a comment | Each such sign is shown where it stands |
| A file made executable was said nowhere | On its card, and a check of its own |

Four small things were seen after them, and are fixed: the offer of a tour lay over the Wizard's button; a space stood before the comma where a reference was taken out of a node's words; Overview called the docs in order where 48 references name nothing; and `treefy verdict` counted changes where the page counts files.

## What is still slower, and why

| What | How much | Why |
| --- | --- | --- |
| Review opened for the first time on a small change | 57 ms, from 46 | Less than a frame, and v0.44.1's own ran from 46 to 54 from one run to the next. Opened again it takes 31, from 40 |
| A 20,000-line file opened first in Review | 79 ms, from 69 | The page does the same work, 285 ms in all; v0.44.1 drew the card in two goes and showed it after the first |
| `treefy review`, `check` and `docs` | 2 to 5 ms | They ask git for two things v0.44.1 never said: the files not committed yet, and the answers an agent keeps |
| Diff of 1,500 files, scrolled | 33 ms a slow frame, from 50: not 60 a second | Every card is on the page, and each scroll goes over all of them. At 150 files it holds 60 |

## What keeps it fast

For whoever changes Review or Diff next; each of these is one line to undo without noticing.

- **The tree's rows are in stretches** (apps/local/app/modules/review/one.ts#stretches, `.onerows` in apps/local/app/modules/review/one.css): out of sight a stretch is neither styled nor laid out. Asking a row there where it is (`getBoundingClientRect`, `offsetTop`) lays its whole stretch out, and asking all of them undoes it: ask the rows in view (apps/local/app/modules/review/Panes.tsx). A row's place is from its stretch's top, not the tree's.
- **A row that says the same keeps its node** (apps/local/app/modules/review/Tree.tsx#Tree): what a row shows goes into its signature there, and nothing that changes at each scroll or press goes on a row that doesn't show it.
- **Nothing that changes is set as a variable on the page's outer boxes** as you scroll: every row and line under it is styled again. Set a class or a variable on the one row, or on the tree's or the pane's own box when it does change.
- **Cards are blocks with a margin**, not a grid (`.chglist`, apps/local/app/modules/review/cards.css).
- **A pane's view is read once a scroll**, for all its lists (apps/local/app/shared/VList.tsx#VList). What follows the scroll reads there first and writes after, never by turns.
- **A node's changes come by its name** (apps/local/app/modules/review/cards.ts#changesAt), and a doc the change leaves alone is read once (apps/local/app/modules/review/one.ts#oneTree).
- **Cards aren't hidden from layout** as the rows are: it was tried, and a long step opened six times slower.
- **Review's page draws a block as it comes near** (apps/local/app/modules/review/Page.tsx#Page), and what it asks where it is is what's in view, a dozen by halves (`apps/local/app/modules/review/eye.ts#lastAt`). What a block shows goes into its signature there, as a row's does.
- **A card on a page of hundreds is drawn again for its own marks alone** (apps/local/app/modules/review/ChangeCard.tsx): read all the marks in it, and each check draws them all.
- **No rule of the stylesheet names any sibling after any** (`* + *`): `.chglist > * + *` had every card styled again at each one drawn, 28 ms a frame.
- **A long list comes from what's in view outward** (apps/local/app/shared/grow.tsx#Grow): Review's tree as it opens, and Diff's cards and a Wizard's long step as Since your last check turns, a few a frame, each by itself, so what's around isn't drawn again with them.
- **An algorithm is one block of the page**, so it's capped at 60 cases (apps/local/app/modules/review/algorithms.ts#algosOf): past that each is a node by itself, drawn as it comes near.

## Tried and dropped

| Tried | What came of it |
| --- | --- |
| Hiding a flow's far nodes from layout in the Wizard, as the tree's rows are | A step of 1,000 cards opened in 4.9 s, from 0.8: each card asks where it is, which lays out what was hidden |
| Drawing a card's minimap only once it comes near | Diff of 150 files 4 % faster to open; a long file's card drawn twice, a fifth more work |
| Taking the colors that came since the last frame in one go | 5 % less work a frame over 1,500 cards, no frame faster |
| Reading all of a sliding pill's place before setting any of it | Nothing |
| Leaving the repo's list of files unread till it's asked for | Files opened first in 110 ms, from 55; it's read ahead again |

## Not checked

- The window you use: every number is from a headless Chromium, on the integrated graphics or none. A graphics card of its own, a screen over 60 Hz, Firefox and Safari weren't measured.
- Windows and macOS, a phone in the hand, a snapshot page, dragging the maps.
- A real GitHub: `gh` was a stand-in in every measure, and in both reviews. The verdict goes to it in a new way, so approve one throwaway PR before a release.
- Your own repos: the numbers are of made-up ones, and of this one.

## Yours to decide

| # | The question | What I'd do |
| --- | --- | --- |
| 1 | Overview's dots beat for as long as its window is in front, a tenth of a core | Done in ADR-160: a few beats as something new comes, then still |
| 2 | R approves with nothing read, and with Always it is on GitHub a second later | Say "3 of 8 files not read", and take a second press |
| 3 | With one commit of a branch read, Approve beside it approves the whole branch | Name the branch on the button there |
