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
├── 8. Yours to decide → each with what I'd do
├── 9. What the third round costs → measured on 2026-12-27, once a rename was one node (ADR-169) and the pictures could move (ADR-170) → packages/core/src/same.ts#onlyChips, apps/local/app/modules/review/prose.ts#nameOf
└── 10. What the fourth round costs → against v0.45.0, on 2026-12-30: a rule that slowed Review's scroll, and why a small change opens later than in v0.44.1 → apps/local/app/modules/review/Page.tsx#Page, apps/local/app/styles.test.ts
```

Review was rebuilt around one tree, and the app cut to what a reviewer needs (ADR-153 to ADR-157). This is what two reviews of that found, and what each part costs before and after the speed-up that followed. The speed-up on v0.40.0 before it is in [[design/review-perf]].

## What it costs

One laptop of 24 cores with its desktop in light use, nothing else of treefy running: v0.44.1 and this branch, the same bench on the same made-up workspace, the median of five runs, all of one afternoon. The middle number is the branch before its second round (719bf425), with Review a node at a time, Overview cut short, and no picture, no timer and no list of files in Diff. To measure again, on any checkout:

```sh
cd apps/local && pnpm build
pnpm bench <a folder for the workspace> --runs 5 --out after.json
pnpm bench <the same folder> --app <another checkout> --runs 5 --out before.json
pnpm bench --compare before.json after.json
```

`large` at the end of the second line measures the last table alone.

| The page | v0.44.1 | before round two | now | |
| --- | ---: | ---: | ---: | ---: |
| Address opened to Overview's rows | 251 ms | 146 ms | 209 ms | −17 % |
| Main thread used by the start | 363 ms | 137 ms | 380 ms | +5 % |
| Review opened | 48 ms | 47 ms | 66 ms | +39 % |
| Review opened again | 39 ms | 32 ms | 41 ms | +6 % |
| Review of 150 files opened | 69 ms | 65 ms | 81 ms | +17 % |
| Review of 150 files opened again | 56 ms | 39 ms | 56 ms | = |
| Diff opened | 41 ms | 26 ms | 33 ms | −20 % |
| Diff opened again | 47 ms | 28 ms | 41 ms | −14 % |
| Diff of 150 files opened | 587 ms | 368 ms | 340 ms | −42 % |
| Diff of 150 files opened again | 583 ms | 334 ms | 330 ms | −43 % |
| Wizard opened | 60 ms | 48 ms | 52 ms | −13 % |
| Wizard opened again | 33 ms | 31 ms | 28 ms | −15 % |
| Files opened | 180 ms | 52 ms | 56 ms | −69 % |
| Files opened again | 143 ms | 30 ms | 45 ms | −68 % |
| Files, 20,000 lines opened | 60 ms | 44 ms | 47 ms | −22 % |
| Docs opened | 64 ms | 40 ms | 38 ms | −40 % |
| PRs opened | 58 ms | 27 ms | 28 ms | −51 % |
| 150 files' cards scrolled, a slow frame (95th percentile) | 17 ms | 17 ms | 17 ms | = |
| A card folded | 11 ms | 10 ms | 14 ms | +29 % |
| A card unfolded | 13 ms | 13 ms | 9.5 ms | −25 % |
| Nine letters in the box, listed | 70 ms | 84 ms | 72 ms | +4 % |
| Heap after twelve rounds of the views | 39 MB | 38 MB | 51 MB | +28 % |
| Nodes after twelve rounds | 4,076 | 2,548 | 5,412 | +33 % |

A view "opened again" was open before in the same window. Times come in steps of a frame, 17 ms, and those under 60 ms move by one from run to run.

| A change of a size nobody reads at once | v0.44.1 | before round two | now | |
| --- | ---: | ---: | ---: | ---: |
| 1,500 files: Review opened | 1,408 ms | 137 ms | 120 ms | −92 % |
| 1,500 files: Review opened, the page's work | 1,858 ms | 205 ms | 357 ms | −81 % |
| 1,500 files: S to the next node | 72 ms | 16 ms | 21 ms | −71 % |
| 1,500 files: S, the page's work | 145 ms | 20 ms | 59 ms | −59 % |
| 1,500 files: Space, marked and on to the next | 76 ms | 19 ms | 25 ms | −67 % |
| 1,500 files: Space, the page's work | 257 ms | 39 ms | 127 ms | −50 % |
| 1,500 files: the whole tree unfolded, the page's work | – | 4.8 ms | 44 ms | new |
| 1,500 files: the whole tree folded, the page's work | – | 4.3 ms | 14 ms | new |
| 1,500 files: Review's whole page opened | – | 905 ms | 28 ms | new |
| 1,500 files: Review's whole page scrolled, a slow frame (95th percentile) | – | 50 ms | 17 ms | new |
| 1,500 files: a letter of a note | 17 ms | 9.8 ms | 4.4 ms | −74 % |
| 1,500 files: the Wizard opened | 994 ms | 752 ms | 765 ms | −23 % |
| 1,500 files: a step of the Wizard marked | 333 ms | 309 ms | 294 ms | −12 % |
| 1,500 files: Diff opened | 1,384 ms | 696 ms | 672 ms | −51 % |
| 1,500 files: Diff opened, the page's work | 1,875 ms | 1,077 ms | 1,040 ms | −45 % |
| 1,500 files: Diff scrolled, a slow frame (95th percentile) | 50 ms | 34 ms | 50 ms | = |
| 1,500 files: Since your last check turned off in Diff | – | – | 23 ms | new |
| 2,000 nodes: Review opened | 1,362 ms | 153 ms | 129 ms | −91 % |
| 2,000 nodes: Review opened, the page's work | 1,586 ms | 216 ms | 342 ms | −78 % |
| 2,000 nodes: S to the next node | 121 ms | 12 ms | 12 ms | −90 % |
| 2,000 nodes: S, the page's work | 257 ms | 12 ms | 30 ms | −88 % |
| 2,000 nodes: Space, marked and on to the next | 130 ms | 19 ms | 24 ms | −82 % |
| 2,000 nodes: Space, the page's work | 416 ms | 27 ms | 58 ms | −86 % |
| 2,000 nodes: the whole tree unfolded, the page's work | – | 4.6 ms | 12 ms | new |
| 2,000 nodes: the whole tree folded, the page's work | – | 4.1 ms | 13 ms | new |
| 2,000 nodes: Review's whole page opened | – | 239 ms | 19 ms | new |
| 2,000 nodes: Review's whole page scrolled, a slow frame (95th percentile) | – | 17 ms | 17 ms | new |
| 2,000 nodes: a letter of a note | 30 ms | 1.8 ms | 3.4 ms | −89 % |
| 2,000 nodes: the Wizard opened | 1,986 ms | 518 ms | 579 ms | −71 % |
| 2,000 nodes: a step of the Wizard marked | 3,205 ms | 453 ms | 439 ms | −86 % |
| 20,000 lines: Review opened | 68 ms | 78 ms | 82 ms | +20 % |
| 20,000 lines: Review opened, the page's work | 283 ms | 293 ms | 303 ms | +7 % |
| 20,000 lines: Review's whole page opened | – | 61 ms | 38 ms | new |
| 20,000 lines: Review's whole page scrolled, a slow frame (95th percentile) | – | 17 ms | 17 ms | new |
| 20,000 lines: a letter of a note | 2.1 ms | 1.9 ms | 2.1 ms | = |
| 20,000 lines: the Wizard opened | 76 ms | 71 ms | 66 ms | −13 % |
| 20,000 lines: Diff opened | 62 ms | 53 ms | 53 ms | −14 % |
| 20,000 lines: Diff opened, the page's work | 283 ms | 266 ms | 276 ms | = |
| 20,000 lines: Diff scrolled, a slow frame (95th percentile) | 17 ms | 17 ms | 17 ms | = |
| 20,000 lines: Since your last check turned off in Diff | – | – | 38 ms | new |

"The page's work" is what the page's own thread did for it in the second after, most often all of it; the time beside it is up to the first frame that shows it. "Review's whole page" is its first node picked, with all of the change on the page: before round two that was the one way to see it all, and every node was drawn at once.

| At rest, and beside an agent that saves a file | v0.44.1 | now | |
| --- | ---: | ---: | ---: |
| A page open for a minute: its own work | 2,688 ms | 34 ms | −99 % |
| A page open for a minute: the server's work | 75 ms | 60 ms | −20 % |
| A page open for a minute: processes | 0 | 0 | = |
| The server's memory | 76 MB | 82 MB | +7 % |
| A file saved, Overview open: the page's work | 237 ms | 25 ms | −89 % |
| A file saved, Overview open: processes | 118 | 118 | = |
| A file saved, Review open: the page's work | 18 ms | 12 ms | −31 % |
| A file saved, Review open: the server and its git | 350 ms | 360 ms | = |
| A file saved, Review open: processes | 54 | 52 | −4 % |
| A file saved, the tab in the background: processes | 2 | 2 | = |

| The command as installed, in a worktree of a submodule | v0.44.1 | before round two | now |
| --- | ---: | ---: | ---: |
| `treefy --version` | 10 ms | 9 ms | 9 ms |
| `treefy docs <file>` | 18 ms | 19 ms | 19 ms |
| `treefy review` | 141 ms | 143 ms | 144 ms |
| `treefy check /dev/null` | 137 ms | 138 ms | 140 ms |
| `treefy ready` | 523 ms | 523 ms | 528 ms |
| `treefy next` | 538 ms | 527 ms | 532 ms |
| `treefy task` | 32 ms | 32 ms | 32 ms |
| `treefy notes --json` | 13 ms | 15 ms | 15 ms |

| The page's own files | v0.44.1 | now | |
| --- | ---: | ---: | ---: |
| JS at the start | 791 KB | 787 KB | = |
| JS at the start, gzipped | 260 KB | 267 KB | +3 % |
| CSS at the start | 218 KB | 204 KB | −7 % |
| CSS at the start, gzipped | 42 KB | 41 KB | −3 % |
| JS in all | 2,025 KB | 2,021 KB | = |

The commands were timed in turns, the three versions one after another, fifteen times each. The server's start and its requests are as they were. What it holds once every change was read twice is one reading a run, 174 MB on v0.44.1 and 274 here this time; earlier runs had it from 175 to 326 on v0.44.1 alone, so it can't be told whether that grew.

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
| A line down the pick's blocks is said on each block, not by a rule on the block before it | Every block of Review's page was styled again at each one that came near: 1.6 s of three seconds' scroll |
| The ground of the tree's pick asks where its row is once the frame is laid out | Each pick a scroll makes had the page laid out for it alone |
| A card of Diff is kept while what it shows is the same (`useKept`) | As the pane's width was known, the list of files came, a card was picked or a long list grew, all 1,500 were drawn again |
| The switch's record is written with no second drawing, and a shut menu asks nothing of where it is | Each had the page drawn or laid out once more before its first frame |
| A form of date is made as it's first asked for | Every command of the CLI made four as it started, 4 ms of `treefy --version`'s 15 |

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
| Review opened on a small change | 66 ms, from 48; opened again 41, from 39 | A frame: the page has the change's nodes one after another, where it had one. A change of 150 files takes 81 ms, from 69, and one of 1,500 is there in 120, from 1,408 |
| The start | 380 ms of the page's work, from 363, and 137 before round two | Overview has its numbers, its maps and its rows again, and the picture is drawn. Its rows are there in 209 ms, from 251; 146 before round two |
| Heap and nodes | 51 MB and 5,412, from 39 and 4,076 | The same Overview, and the pages of Review kept |
| S and Space on a change of 1,500 files | 59 and 127 ms of the page's work, from 20 and 39 before round two; the press itself 21 and 25 ms, from 16 and 19 | The page goes along to the node, a glide of some frames, and draws what comes near. v0.44.1 took 72 and 76 |
| The whole tree unfolded on 1,500 files | 44 ms of the page's work, from 5 before round two; new since v0.44.1 | What the change leaves alone comes to the page too, and what was read there stays drawn |
| The Wizard opened on 2,000 nodes | 579 ms, from 518 before round two; v0.44.1 took 1,986 | The same nodes, a fourth longer to style and lay out. Which rule of the stylesheet does it wasn't looked for |
| A 20,000-line file opened first in Review | 82 ms, from 68 | The page does nearly the same work, 303 ms in all, from 283; v0.44.1 drew the card in two goes and showed it after the first |
| `treefy review`, `check` and `ready` | 3 to 5 ms | They ask git for two things v0.44.1 never said: the files not committed yet, and the answers an agent keeps |
| Diff of 1,500 files, scrolled | 50 ms a slow frame, as on v0.44.1; 34 before round two, when the same work ended just under a frame sooner | Every card is on the page, and each scroll goes over all of them: the page is at work all the way, in all three. At 150 files it holds 60 a second. To win it back, Diff has to draw its cards as they come near, as Review's page does |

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
- **No rule of the stylesheet goes by the block before** in a list that's drawn as you scroll, neither any sibling after any (`* + *`) nor one with an attribute (`.blk[data-on] + .blk`): `.chglist > * + *` had every card styled again at each one drawn, 28 ms a frame, and Review's page the same. Say it on the block itself. Nor from an element to any after it (`~ *`), wherever that element is: a test refuses one.
- **A long list comes from what's in view outward** (apps/local/app/shared/grow.tsx#Grow): Review's tree as it opens, and Diff's cards and a Wizard's long step as Since your last check turns, a few a frame, each by itself, so what's around isn't drawn again with them.
- **A card of Diff goes by what it's drawn from** (apps/local/app/shared/grow.tsx#useKept): what a card shows goes into that list, and what a press in it does is asked of the page as it is then.
- **An algorithm is one block of the page**, so it's capped at 60 cases (apps/local/app/modules/review/algorithms.ts#algosOf): past that each is a node by itself, drawn as it comes near.
- **A node's name is asked of every node of a change**, twice, to see whether it's another now: `nameOf` (apps/local/app/modules/review/prose.ts#nameOf) reads its line to the first arrow and no further, and two names that are the same are compared as they are, not by their words.

## Tried and dropped

| Tried | What came of it |
| --- | --- |
| Hiding a flow's far nodes from layout in the Wizard, as the tree's rows are | A step of 1,000 cards opened in 4.9 s, from 0.8: each card asks where it is, which lays out what was hidden |
| Drawing a card's minimap only once it comes near | Diff of 150 files 4 % faster to open; a long file's card drawn twice, a fifth more work |
| Taking the colors that came since the last frame in one go | 5 % less work a frame over 1,500 cards, no frame faster |
| Reading all of a sliding pill's place before setting any of it | Nothing |
| Leaving the repo's list of files unread till it's asked for | Files opened first in 110 ms, from 55; it's read ahead again |
| Cards of Diff that hold their layout and style to themselves (`contain`), headers that don't stick, the list of files away | A slow frame of 1,500 files stayed at 50 ms |
| Review's first screen drawn from the heights guessed, with no second drawing | 5 ms of 65, no more than two runs differ |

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

## What the third round costs

The branch before its third round (6cd996c7) and after it, the same bench on the same laptop, one after the other in one night, the median of five runs, with Moving off, as it comes. v0.44.1's numbers are those of 2026-12-25 above, so only the last two columns are of one night.

| The page | v0.44.1 | before | now | |
| --- | ---: | ---: | ---: | ---: |
| Address opened to Overview's rows | 251 ms | 189 ms | 220 ms | +16 % |
| Main thread used by the start | 363 ms | 396 ms | 379 ms | −4 % |
| Review opened | 48 ms | 70 ms | 74 ms | +5 % |
| Review opened again | 39 ms | 43 ms | 44 ms | +2 % |
| Review of 150 files opened | 69 ms | 75 ms | 80 ms | +7 % |
| Review of 150 files opened again | 56 ms | 56 ms | 58 ms | +3 % |
| Diff opened | 41 ms | 34 ms | 35 ms | = |
| Diff opened again | 47 ms | 41 ms | 41 ms | = |
| Diff of 150 files opened | 587 ms | 360 ms | 357 ms | = |
| Diff of 150 files opened again | 583 ms | 337 ms | 338 ms | = |
| Wizard opened | 60 ms | 54 ms | 55 ms | +2 % |
| Wizard opened again | 33 ms | 27 ms | 28 ms | +4 % |
| Files opened | 180 ms | 57 ms | 63 ms | +10 % |
| Files opened again | 143 ms | 43 ms | 55 ms | +27 % |
| Files, 20,000 lines opened | 60 ms | 47 ms | 50 ms | +7 % |
| Docs opened | 64 ms | 40 ms | 44 ms | +8 % |
| PRs opened | 58 ms | 35 ms | 29 ms | −17 % |
| 150 files' cards scrolled, a slow frame (95th percentile) | 17 ms | 17 ms | 17 ms | = |
| A card folded | 11 ms | 12 ms | 15 ms | +25 % |
| A card unfolded | 13 ms | 11 ms | 10 ms | −3 % |
| Nine letters in the box, listed | 70 ms | 87 ms | 75 ms | −13 % |
| Heap after twelve rounds of the views | 39 MB | 51 MB | 51 MB | = |
| Nodes after twelve rounds | 4,076 | 5,407 | 5,412 | = |

What a row is off by here is what two runs of one build are off by: in another run of the same night, Overview's rows were there in 188 and 197 ms, and Files opened again in 55 and 47.

| A change of a size nobody reads at once | v0.44.1 | before | now | |
| --- | ---: | ---: | ---: | ---: |
| 1,500 files: Review opened, the page's work | 1,858 ms | 367 ms | 362 ms | = |
| 1,500 files: Space, the page's work | 257 ms | 134 ms | 133 ms | = |
| 1,500 files: the Wizard opened, the page's work | – | 876 ms | 910 ms | +4 % |
| 1,500 files: Diff opened, the page's work | 1,875 ms | 1,100 ms | 1,116 ms | = |
| 1,500 files: Diff scrolled, a slow frame (95th percentile) | 50 ms | 50 ms | 50 ms | = |
| 2,000 nodes: Review opened | 1,362 ms | 137 ms | 135 ms | = |
| 2,000 nodes: Review opened, the page's work | 1,586 ms | 352 ms | 355 ms | = |
| 2,000 nodes: Review's whole page opened, the page's work | – | 60 ms | 74 ms | +23 % |
| 2,000 nodes: the Wizard opened | 1,986 ms | 623 ms | 671 ms | +8 % |
| 2,000 nodes: the Wizard opened, the page's work | – | 653 ms | 704 ms | +8 % |
| 2,000 nodes: a step of the Wizard marked | 3,205 ms | 457 ms | 487 ms | +6 % |
| 20,000 lines: Review opened, the page's work | 283 ms | 319 ms | 314 ms | −2 % |
| 20,000 lines: Diff opened, the page's work | 283 ms | 290 ms | 286 ms | = |

The rows of the first section that aren't here are within 5 %, or a frame of 17 ms.

**What had got slower, and was won back:** a change of 2,000 nodes opened in 175 ms, from 148, and in the Wizard in 744, from 672. For each node its name before the change was worked out through all its line says, two names already the same were parsed to be compared, and each doc was parsed again for an answer that was kept. Review is where it was. The Wizard keeps 50 ms of it: its step reads the words of all 2,000, each line now compared by its words alone, chips and backticks aside.

**The rest:** the commands, the server's start and its answers, a page at rest and a file saved beside it are as they were, processes too. A file saved with Overview open starts some 95, and now and then 200, on both builds, as the project is read a second time. The server held 309 MB once every change was read twice, from 187: one reading a run, as loose as before, 175 to 326 on v0.44.1 alone. The page's own files grew by a thirtieth: 810 KB of JS at the start, from 787 (275 gzipped, from 267), 211 KB of CSS, from 204, for five more pictures, Settings and zen's tab.

**Moving on**, off at first, by the integrated graphics card and with none, where the processor draws each pixel:

| With Moving | off | on | on, with no card |
| --- | ---: | ---: | ---: |
| A page open for a minute: its own work | 2 ms | 10 ms | 9 ms |
| A page open for a minute: the browser's other threads and its graphics process | 0 to 30 ms | 1,250 to 2,200 ms | 9,000 to 12,400 ms |
| 150 files' cards scrolled, a slow frame (95th percentile) | 17 ms | 17 ms | 33 ms |
| The same at 2560 px, frames over 20 ms | 0.1 % | 1.0 % | not measured |

So it's 2 to 4 % of a core with a card, and up to a fifth of one with none. Behind another window it stands still. A picture is drawn once, 38 to 48 ms at the blur of 12 on a 1440 px screen, 44 to 78 at 2560, whichever it is. Settings opens in 28 to 38 ms, again in 12 to 18, its six small pictures there in a quarter of a second the first time.

## What the fourth round costs

Round four (ADR-171) against v0.45.0, in the cloud session's container: four cores, no graphics card, about half as fast as the laptop above, so no number here is to be read beside those. The median of five runs of the page, of three of the rest, one version after another. "Before" is round four as it was first pushed.

| The page | v0.44.1 | v0.45.0 | before | now |
| --- | ---: | ---: | ---: | ---: |
| 150 files' cards scrolled in Review, a slow frame (95th percentile) | 17 ms | 33 ms | 67 ms | 33 ms |
| The same, the styling of a second and a half of it | – | – | 534 ms | 187 ms |
| Review opened | 103 ms | 143 ms | 146 ms | 121 ms |
| Review opened again | 77 ms | 100 ms | 121 ms | 100 ms |
| Review of 150 files opened | 153 ms | 192 ms | 183 ms | 179 ms |
| Diff of 150 files opened | – | 676 ms | – | 658 ms |
| Wizard opened | – | 105 ms | – | 95 ms |
| Overview's rows, from the address | 464 ms | 404 ms | 386 ms | 422 ms |
| Nodes after twelve rounds of the views | 4,065 | 5,409 | 6,528 | 6,461 |

Two runs of one build are up to 15 % apart here, some rows of a few frames more, so only the first four rows say anything.

**A rule that slowed the scroll:** `.mo-title ~ *`, for the merge order's titles, had every card that a scroll brings into Review style the page again, though no title was on it. It colored nothing either: what comes after a title is its pen, which has its own color. It's gone, and a test refuses another (apps/local/app/styles.test.ts).

**Why a small change opens later than in v0.44.1:** what's past the view was to be drawn a frame after the page shows, and was drawn in that same frame, before it: the effect that asks for the next frame runs before the first one is painted. It waits for one more now. Review's opening on a small change alone, fourteen times a run, to its first paint: 56 ms on v0.44.1, 82 before, 67 to 71 now; on 150 files 97, 122 and 106. What's left is the page itself: six cards where there were two, and the tree beside them.

**The rest:** the processes of each answer, the server's start, its memory and its answers are as they were. A file saved with Overview open started 209 processes, from 118, as the project is at times read a second time, on both. The page's own files are 841 KB of JS at the start, from 812 (286 gzipped, from 275), and 223 KB of CSS, from 212. The commands took 5 to 25 % longer in one run of three, with the same processes; whether that is the machine wasn't looked into.

**Tried and dropped:** every list of rows measured in one go once all of them are drawn, not each by itself: Review opened with 11 layouts for 15, and 1 to 5 ms sooner, no more than two runs differ.

### Another model's review: the core, the commands and the server

A model of another maker read the code alone and named 25 things, each held here against a real size before it was touched. These numbers are of the laptop, 32 threads, the median of three to five runs, the first two rows measured twice, by turns, on this repo or on made-up ones.

| | before | now |
| --- | ---: | ---: |
| A commit of this repo reviewed, its 70 tree docs left alone | 241 ms | 159 ms |
| Five releases of it as one change, 555 files | 697 ms | 630 ms |
| What there is to check in a change of 1,500 files with 9,000 links | 149 ms | 23 ms |
| The flags of code no node explains, in the same | 123 ms | 1 ms |
| The marks of a file with 500 changes, with 5,000 | 3 ms, 133 ms | under 1 ms, 2 ms |
| A repo of 30 branches: its PRs read, GitHub aside | 243 ms, 186 processes | 75 ms, 156 |
| The same, its lanes the first time | 129 ms | 54 ms |
| A search that meets a line of 5 MB, of 20 MB | 32 ms, 295 ms | 13 ms, 37 ms |

**What made the difference:** a tree doc a change leaves alone was compared with itself, its tree read five times for one answer; it's read once. Links are looked up by their place, not gone through for each change. Branches are read six at a time.

**Real, and not felt, so left as they are:**

- A check writes the whole file of marks: 3 ms at 1.2 MB, 20 changes of 60 marks each, and 35 at 12 MB, a hundred open changes of 100 each.
- "Since your last check" holds each change against each one you had checked in its file: 7 ms for 400 of them in 40 files, 82 where one file holds all, and 400 are the most it remembers.
- A peek at a name's uses searches twice, side by side: 29 ms, from 23 for the one search.
- A file of 20,000 lines with 500 symbols named takes 1.4 s to link, nearly all of it finding the symbols; with 40 named, 0.1 s. Asking each of 500 changes about each symbol is 70 ms of it.
- `treefy task` asks five repos twice for a branch, side by side, some 3 ms of 50; `treefy review` lists the worktrees once more, 2 ms of 100.

### The same review: the page

The page's part of those 25, on the same laptop, on the bench's made-up repo: 150 files a big review, 1,500 the large end.

| | before | now |
| --- | ---: | ---: |
| The box opened, to its first row | 119 ms | 48 ms |
| The page kept as it opens | 6 times | none |
| Diff of 150 files open, 20 commits later: the heap, from 13 MB | 31.5 MB | 15.7 MB |
| The same of 1,500 files, from 62 MB | 120 MB | 69 MB |
| A word selected in Diff of 1,500 files, the page's work | 89 ms | 20 ms |
| The same of 150 files | 12 ms | 6 ms |

**What made the difference:** the box finds where a view opens as you go there, not for each view as it draws. The cards and the file list's rows kept what they had drawn of files no longer in the change, and each held the whole review it came from (apps/local/app/shared/grow.tsx#useKept, apps/local/app/shared/FileTree.tsx#FileTree). A minimap hears of a selection itself, and only one in sight draws it, where each was set up again (apps/local/app/shared/Minimap.tsx#Minimap).

**Real, and not felt, so left as they are:**

- With the Lab's Split a file by its changes, each card puts the file before the change together again: 2 ms a card in a file of 20,000 lines.
- The Wizard's search for what's left in a step goes over its cards for each of them: 0.1 ms at 150 cards, 0.5 at 500, 2.8 at 1,500.

### A third model's review: the core, the commands and the server

Another model read the code with those fixes in it and named 23 more. The same laptop, on two made-up workspaces of five repos with 30 branches each, by turns with the version before: an ordinary one, a worktree a repo, and a large one, four a repo, each with changes.

| | ordinary, before | now | large, before | now |
| --- | ---: | ---: | ---: | ---: |
| The project read, as the app opens and after each save | 131 ms | 72 ms | 222 ms | 93 ms |
| A branch in all five reviewed, a tree doc in it changed | 154 ms | 85 ms | 259 ms | 109 ms |
| The same with no doc changed | 91 ms | 58 ms | 90 ms | 59 ms |
| A worktree with 200 new files reviewed | 68 ms | 39 ms | 64 ms | 40 ms |
| The folders found to watch | 60 ms | 25 ms | 103 ms | 38 ms |
| The most gits a review runs at once | 18 | 8 | 17 | 8 |

Held to four threads, two cores, the large one is as much better: the project 105 ms, from 299, that review 133, from 210. A commit of this repo is reviewed in 124 ms, from 173, as the words of a section left alone are read once and not as before and after. `treefy ready`, `flags` and `review --body` on six repos take 0.7 s, from 3.2, with a stand-in for GitHub that answers in half a second.

**What made the difference:** repos and worktrees were read one after another, and are read four at a time, with one line for all their gits, eight at once (packages/core/src/review/repo.ts#atMost). It's the waiting that went: the processes are as many.

**Looked at, and left:**

- A path that is no worktree of the repo is asked its top folder before it's refused. Fifteen settings that name a program, and hooks, planted there ran nothing: `git rev-parse` runs none of them.
- Paths with octal codes read as Latin-1: every diff treefy reads asks for them unquoted.
- A definition's search takes 37 to 62 ms on 20,000 lines, 34 at most of it the server's own.
- `treefy verdict` reads each tree doc three times: 50 ms on five releases as one change.
- A new doc of 2,000 nodes asked what's behind each: 1.5 ms. The parts named in this repo's docs, found twice: 2.6 ms each time.
- A review's copy of 6.5 MB written to disk: 1 ms. Which base its PR has, asked four times a build: no process while a page is open.

### A third model's review: the page

Its three ways to a faster press were measured and none taken: at 150 files each press shows in the next frame as it is.

| To the frame that shows it | 150 files | 1,500 files |
| --- | ---: | ---: |
| S in Review, Diff, the Wizard | 5, 8, 15 ms | 8, 33, 81 ms |
| Space in the same | 13, 13, 15 ms | 15, 48, 91 ms |

- The shell draws the page again as a toast comes, fades and goes: 6 to 9 ms each time at 150 files, 43 in Diff at 1,500, and none of it before a press shows.
- A check has the whole view read the marks again: some 10 ms of drawing in Diff at 150 files, 31 at 1,500, where most of a press is the page measuring its cards after the scroll.
- Each card of Diff watches for itself whether it's near: 1,500 watchers are made in 3.5 ms, one for all in 2.1, and scroll the same.

### What hid from all of these: the scrollbar

Every browser measured here ran without a window, and one so hides its scrollbars. With them shown, on 2026-12-31, a layout of a long page was two, one without the bar and one with it, and a check of a node was some nine: 115 ms at worst on the owner's screen, where 36 was the most seen here. A pane keeps the bar's room now, and the bench and the speed tests show it (ADR-180), so figures of Review and Diff from before aren't to be put beside ones from after.
