# The app read twice, and made faster

```tree
The app read twice, then made faster and lighter: cut from v0.40.0 on 2026-12-24 as the branch wt/review-perf, released as v0.41.0
├── 1. What it costs → main and the branch side by side, on a made-up workspace; how to measure it again → apps/local/bench/run.ts, apps/local/bench/workspace.ts, apps/local/bench/page.ts
├── 2. What made the difference → each change a commit that can be read or dropped alone
│   ├── A change builds again only what it can have changed → apps/local/modules/repos/scene.ts#sceneOf, apps/local/modules/repos/keep.ts#keep
│   ├── A page behind another asks for nothing, and none is sent what it holds → apps/local/app/store.ts#listen, apps/local/app/source.ts
│   ├── One git for many files, many merges and many branches → apps/local/shared/io.ts#io, apps/local/shared/merges.ts#mergeAhead, packages/core/src/review/repo.ts#once
│   ├── A saved file has the watcher ask git once → apps/local/modules/live/watch.ts#watchRepo
│   ├── A start builds only what moved, one repo after another → apps/local/modules/repos/repo.ts#repoAt
│   ├── The agents' hooks → treefy docs reads further only the docs that write a file's name; a repo without treefy asked once → packages/core/src/review/catalog.ts#docsNaming, mod/guard.ts#handOver
│   ├── The installed binary's code compiled ahead → apps/cli/build-bin.ts#compile
│   └── The page → an outline of only the rows in sight, colors kept within bounds, the build kept by the browser → apps/local/app/shared/FileSide.tsx#Outline, apps/local/app/shared/highlight.ts#color, apps/local/server.ts#serve
├── 3. What the two reviews found → 131 findings, the worst first
├── 4. What was left, and why
├── 5. Tried and dropped
├── 6. Not checked
└── 7. Yours to decide → each with what I'd do
```

This is the record of one night's work on the branch `wt/review-perf`: two reviews of the whole code, their fixes, and what each part of treefy costs before and after. The look, the keys and the defaults are as they were; the few new words the fixes brought are in the last table. Read the first table, then the last.

## What it costs

Measured on one machine, four cores and no graphics card, with nothing else running: a made-up workspace of five repos, four of them submodules, with 12,000 commits, 100 PRs from a stand-in `gh` that takes 0.3 s, 15 worktrees, a 20,000-line file and a branch of 150 files. Times are the median of five runs. Processes are the `git` and `gh` that treefy starts itself; on main some of them are `git submodule status`, a script that starts some thirty more, which aren't counted.

To measure again, on any checkout:

```sh
cd apps/local && pnpm build
pnpm bench <a folder for the workspace> --runs 5 --out after.json
pnpm bench <the same folder> --app <another checkout> --runs 5 --out before.json
pnpm bench --compare before.json after.json
```

| An agent saves a file, the app open beside it | main | the branch | |
| --- | ---: | ---: | ---: |
| Overview open: processes started | 2,419 | 206 | −91 % |
| Overview open: the server and its git, CPU | 17.1 s | 0.61 s | −96 % |
| Overview open: the page's own work | 2.3 s | 0.81 s | −64 % |
| Review open: processes | 499 | 54 | −89 % |
| Review open: CPU | 2.6 s | 0.30 s | −89 % |
| Diff open: processes | 499 | 52 | −90 % |
| Diff open: CPU | 2.6 s | 0.37 s | −86 % |
| The tab in the background: processes | 499 | 2 | −100 % |
| The tab in the background: CPU | 3.0 s | 0.02 s | −99 % |

| At rest, a minute | main | the branch | |
| --- | ---: | ---: | ---: |
| A page open: processes | 0 | 0 | = |
| The bell on: processes | 15 | 27 | +80 % |
| The bell on: server CPU | 0.85 s | 0.43 s | −49 % |
| Folders watched | 637 | 637 | = |
| The server's memory | 158 MB | 96 MB | −39 % |

| The server's start | main | the branch | |
| --- | ---: | ---: | ---: |
| With no copy kept: the project first answered | 2.4 s | 0.71 s | −70 % |
| With no copy kept: at rest | 43.1 s | 22.9 s | −47 % |
| With no copy kept: CPU | 84.4 s | 24.8 s | −71 % |
| With no copy kept: git processes | 13,760 | 4,395 | −68 % |
| Started again: the project answered | 46 ms | 25 ms | −45 % |
| Started again: CPU | 7.5 s | 2.5 s | −67 % |
| Started again: git processes | 769 | 534 | −31 % |
| Started again: memory | 107 MB | 81 MB | −24 % |

| A request, asked again | answered, main | the branch | CPU, main | the branch | processes, main | the branch |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Project | 12 ms | 9 ms | 1,260 ms | 530 ms | 320 | 88 |
| Review, a small branch | 3 ms | 2 ms | 880 ms | 370 ms | 114 | 66 |
| Review, 150 files | 5 ms | 4 ms | 2,210 ms | 760 ms | 463 | 120 |
| Review, a commit | 3 ms | 4 ms | 230 ms | 120 ms | 26 | 18 |
| PRs of the repo | 723 ms | 736 ms | 200 ms | 220 ms | 57 | 57 |
| PRs of every repo | 3 ms | 2 ms | 100 ms | 20 ms | 1 | 5 |
| Lanes | 3 ms | 3 ms | 130 ms | 20 ms | 47 | 5 |
| About | 3 ms | 3 ms | 130 ms | 60 ms | 20 | 24 |
| Tasks | 2 ms | 2 ms | 10 ms | 10 ms | 0 | 0 |
| Marks | 2 ms | 3 ms | 10 ms | 10 ms | 0 | 0 |
| Sessions | 2 ms | 3 ms | 0 ms | 0 ms | 0 | 0 |
| Files | 5 ms | 5 ms | 10 ms | 0 ms | 1 | 1 |
| A 20,000-line file | 6 ms | 6 ms | 10 ms | 10 ms | 0 | 0 |
| Blame, 120 lines | 84 ms | 59 ms | 90 ms | 80 ms | 2 | 1 |
| Log of a file | 49 ms | 68 ms | 50 ms | 70 ms | 1 | 1 |
| Search in files | 9 ms | 11 ms | 20 ms | 20 ms | 1 | 1 |
| Definitions | 9 ms | 11 ms | 20 ms | 30 ms | 1 | 1 |
| A sync of every repo | 910 ms | 862 ms | 840 ms | 800 ms | 254 | 258 |

| The CLI, run in a worktree of a submodule | main | the branch | | processes, main | the branch |
| --- | ---: | ---: | ---: | ---: | ---: |
| `treefy --version` | 43 ms | 44 ms | +3 % | 0 | 0 |
| `treefy docs <file>` | 142 ms | 64 ms | −55 % | 5 | 2 |
| `treefy review` | 484 ms | 250 ms | −48 % | 104 | 35 |
| `treefy check /dev/null` | 461 ms | 232 ms | −50 % | 101 | 32 |
| `treefy ready` | 1,293 ms | 693 ms | −46 % | 207 | 54 |
| `treefy next` | 1,298 ms | 729 ms | −44 % | 217 | 62 |
| `treefy order` | 1,580 ms | 1,235 ms | −22 % | 668 | 240 |
| `treefy task` | 151 ms | 97 ms | −36 % | 20 | 22 |
| `treefy notes --json` | 58 ms | 59 ms | +1 % | 2 | 2 |

| The page | main | the branch | |
| --- | ---: | ---: | ---: |
| Browser started to Overview's rows | 476 ms | 439 ms | −8 % |
| Address opened to Overview's rows | 436 ms | 506 ms | +16 % |
| Main thread used by the start | 1,233 ms | 954 ms | −23 % |
| Review opened | 835 ms | 96 ms | −88 % |
| Review opened again | 109 ms | 80 ms | −27 % |
| Review of 150 files opened | 178 ms | 166 ms | −7 % |
| Review of 150 files opened again | 145 ms | 123 ms | −15 % |
| Diff opened | 90 ms | 86 ms | −4 % |
| Diff opened again | 114 ms | 149 ms | +31 % |
| Diff of 150 files opened | 1,230 ms | 1,130 ms | −8 % |
| Diff of 150 files opened again | 1,732 ms | 1,614 ms | −7 % |
| Wizard opened | 216 ms | 192 ms | −11 % |
| Wizard opened again | 51 ms | 56 ms | +10 % |
| Files opened | 327 ms | 282 ms | −14 % |
| Files opened again | 275 ms | 243 ms | −12 % |
| Files, 20,000 lines opened | 2,352 ms | 140 ms | −94 % |
| Files, 20,000 lines opened again | 2,406 ms | 281 ms | −88 % |
| Docs opened | 366 ms | 156 ms | −58 % |
| Docs opened again | 135 ms | 126 ms | −7 % |
| PRs opened | 104 ms | 98 ms | −5 % |
| PRs opened again | 113 ms | 87 ms | −23 % |
| A 20,000-line file scrolled, a slow frame (95th percentile) | 350 ms | 33 ms | −90 % |
| 150 files' cards scrolled, a slow frame (95th percentile) | 17 ms | 17 ms | = |
| A card folded | 12 ms | 12 ms | = |
| A card unfolded | 28 ms | 27 ms | −4 % |
| Nine letters in the box, listed | 139 ms | 150 ms | +8 % |
| Heap after each view | 92 MB | 67 MB | −27 % |
| Heap after twelve rounds of the views | 93 MB | 66 MB | −29 % |
| Nodes after twelve rounds | 3,883 | 3,883 | = |
| Listeners after twelve rounds | 578 | 586 | +1 % |

| The page's own files | main | the branch | |
| --- | ---: | ---: | ---: |
| JS at the start | 776 KB | 782 KB | +1 % |
| JS at the start, gzipped | 253 KB | 257 KB | +1 % |
| JS in all | 2010 KB | 2016 KB | +0 % |
| JS in all, gzipped | 448 KB | 451 KB | +1 % |
| CSS at the start | 217 KB | 217 KB | = |
| CSS at the start, gzipped | 42 KB | 42 KB | = |
| CSS in all | 217 KB | 217 KB | = |
| CSS in all, gzipped | 42 KB | 42 KB | = |

The requests were asked with no page open, so the server built each again behind its answer: the CPU and the processes are that build's. With a page open, one whose stamp stayed builds nothing.

At rest the server uses 0.1 to 0.2 s of CPU a minute on both, and starts nothing. The page's own work at rest, 7 to 9 s a minute, is its endless motions drawn with no graphics card (the fourth question below).

Times under a fifth of a second move by a third from one run to the next. Diff opened again reads as slower here, 114 ms to 149, and is 89 and 84 when the two versions take turns in one run; the log of a file is one `git log`, the same on both.

## What made the difference

Most of the cost was work done again: every change on disk had each open page ask for all it shows, and the server built each of it from git. So most of the gain is work not done.

| What changed | What it does |
| --- | --- |
| Each review, the list of changes and the lanes keep a stamp of what they were read from (ADR-148) | A save builds that worktree's review, and nothing else |
| A page out of sight asks for nothing, and one in sight isn't sent what it holds | An app behind a game costs next to nothing |
| One git reads all files a review needs, one tries all merges of a repo, one lists all branches | Hundreds of processes less a build |
| Copies on disk keep their stamp; repos are read ahead one after another, without the reviews of done branches | A start builds only what moved. The first opening of a done branch's review waits for its build, some tenths of a second |
| A review and `treefy ready` ask git for each thing once | The CLI's verbs, which agents and hooks run at each stop |
| `treefy docs <file>` reads further only the docs that write the file's name; a repo without treefy is asked once, not at each file | The plugin's hooks at an agent's edits |
| The installed binary holds its code compiled | 56 ms of CPU a start to 16, for 4 MB more on disk |
| The outline of a long file draws only the rows near its view | A file of 11,600 symbols opened in 4 s of work, and takes 0.75 |
| Colors are kept for 4 million characters, not 500 texts of any length | Diff open on a 20,000-line file that an agent edits grew 13 MB an edit, without end |
| The browser keeps the build's files between starts | The first rows in 404 ms, from 455 |

No package was added.

## What the two reviews found

Ten readings, five for each kind of review, each by an agent that had not seen the code or another's findings, over a frozen copy of v0.40.0. A finding counts once it was traced from an input to a wrong result, most by running it on made-up repos; each fix has a test that failed before it. 131 findings, some seen by two readers; six were left whole and three in part, each said below or asked in the last section. The worst, all fixed here:

| What was wrong | Now |
| --- | --- |
| The installed treefy read the `.env` and `bunfig.toml` of the repo it was started in, which may be a repo under review | It reads neither |
| Words of a repo or a PR shown in the app could run as script in its page | HTML in Markdown is drawn, never run, and the page runs the build's own scripts alone |
| One submodule git couldn't read, or a nested repo committed by `git add -A`, stopped every review, the app's project and the commit hook | It is left out, the rest goes on |
| In a shallow or single-branch clone the whole repo was reviewed as new, with "Flags: None" | The review says what to fetch, with the command |
| When GitHub failed for a moment, a stacked branch was reviewed against main, and open PRs left the list | What was read before stays, and the app says so |
| An approval of uncommitted changes survived any rewrite of a tree doc in them | It ends with the rewrite |
| Restack and Clean up said they were done where git had refused, and Clean up could delete a commit made after its plan | Each says what git said, and counts again before it deletes |
| Links of tasks, tours, or a whole store were lost for a submodule not checked out just now, or with a worktree of the workspace | They are kept, and the notes live in the workspace's store |
| Six windows of the app open stopped all of them | One window listens for all |
| Back over a project switch showed, and marked, another project's change | Each step names its project |
| One long line, or a long change marked reviewed and then edited, froze a review for minutes | Read in milliseconds |

An eleventh reader went over the speed commits themselves and found eleven mistakes, most of them an old answer given as a new one. Two would have been met every day: a window closed and opened again within a minute, and a `git add` after a file was moved by hand. All eleven are fixed, each with its test.

Running every check, over and over, found three more: a link's project was forgotten when the page was reloaded before the repos were listed, Back stayed where it was after a reload when the clock had been set back, and ten page checks could be sent to Overview when they went on too soon. Two page checks that failed now and then are steady too, one of them since before this branch.

The commits say the rest, one fix each: `git log --oneline v0.40.0..v0.41.0`.

## What was left, and why

| What | Why it stays |
| --- | --- |
| The Wizard says "Its doc changed with no code behind it" of a moved file and of a changed picture | It needs a sentence you haven't written; a question below |
| A session's start hands every open note to every agent | Decided in ADR-115 and held by a test; a question below |
| After origin's default branch is renamed, a branch with no PR is compared with the old one | The fix writes a ref in your repo; a question below |
| In a worktree of the workspace with its own submodules, `treefy ready` reads the main checkout | It needs a decision on what such a worktree is; a question below |
| A check button inside a button in the list of files, which a screen reader reads as one | Taking it apart changes the row |
| A file taken out with `git rm --cached` and kept in the folder is listed twice | Rare, and both lines are true |
| A fresh lock left by a killed writer holds the app for 5 s | Rare, and shorter would break a slow writer |
| Two first starts from a clone right after a pull can build into one `dist` at once | Only from a clone, not from the installed app |
| Typed fields (`private final int n`, a C# property) are never found, so a node naming one reads as stale | FORMAT.md promises functions after a type alone |
| A brace that starts a line inside a text ends the function around it early | Met on the way, in this branch's own commit; a parser of strings is more than the case is worth |
| Undo of a hunk in a file whose name holds a tab, or starts with a colon at the top | It fails and says so |

## Tried and dropped

| Tried | What came of it |
| --- | --- |
| Asking for the project before the shell is drawn | 455 ms against 458 to Overview's rows, over 16 launches each: nothing |
| `content-visibility: auto` on the outline's rows, in place of drawing fewer | One scroll of a long file took 212 s of layout |
| Keeping the outline's rows between draws | Its script went from 329 ms to 241, its frames stayed as slow |
| Marking a change as looked at only when its revision moves | Nothing left to save: an unchanged review isn't sent again |
| Splitting the page's first script | 792 KB, but it takes 15 to 25 ms to run |
| A ten-minute limit on a stamp, in case something isn't in it | What was missing is in it now, git's settings first, then what the fresh reader found, each with a test; a day is the limit |

## Not checked

- Windows and macOS: nothing ran there. The places to look at first went to the owner in the session's last message.
- A real GitHub: `gh` was a stand-in in every measure and test. Review in a worktree needs a `gh` that knows `pr checkout --worktree`; which version brought it I couldn't confirm, and the README names none.
- git other than 2.43, a real graphics card, Firefox and Safari, a screen reader, a snapshot page's speed, dragging the atlas.
- Playwright's own Chromium couldn't be downloaded here, so the page's checks ran on an earlier build that this machine had (1243, not 1259), against pictures of v0.40.0 taken with the same one.
- Your own repos: the workspace is made up, so your numbers will differ.
- Timed checks at the main machine's limits: this machine has four cores, so `pnpm checks` ran with `CI=1`, which allows five times the time. The core's huge input takes one second alone, on main and here, and near six beside every other suite.

## Yours to decide

| # | The question | What I'd do |
| --- | --- | --- |
| 1 | When does this ship? The installed copies run the old code until a release, and this branch, public, says what it fixes | Answered: merged, and released as v0.41.0 the same day |
| 2 | A session's start hands every open note to every agent, whosever change it is on (ADR-115) | Hand over the notes on that session's own change, and a count of the rest, as `treefy next` does |
| 3 | Diff reads and colors every file as it opens: 153 reads for a 150-file change. A trial that reads only near the view took 12, and the page's work went from 2.1 s to 0.9; after a far jump the code is plain for a moment | Answered: yes, built (ADR-150) |
| 4 | A window in sight but not in front, as beside a game, keeps its endless motions going: 20 % of a core on Overview and 32 % on PRs here, where no graphics card draws them | Answered: yes, built (ADR-150) |
| 5 | The app's server and its git run at your programs' own priority | Answered: built another way, as a priority changes nothing between two programs here: treefy's share of the processor follows its window (ADR-150) |
| 6 | In a worktree of the workspace with its own submodules checked out, `treefy ready` reads the main checkout and misses a branch that is only there; `treefy review` doesn't | Have `ready` review from that worktree, the notes staying where they are |
| 7 | When origin's default branch is renamed, git keeps the old one here, and a branch with no PR is compared with it | Run `git remote set-head origin --auto` after a sync's fetch, once a run: it writes that one ref |
| 8 | The Wizard needs a sentence for a moved file and a changed picture | "Moved as it is, or a picture: no line to read, so it comes late." |
| 9 | The title of a section's chip in Docs names a key, (o), that doesn't exist | Drop it |
| 10 | New words the fixes brought: "X is no longer connected", "The session wasn't opened: …", "Perhaps sent" where GitHub didn't answer in time, "type changed" on a file that became a link, and the errors of the commands | Keep them, or say how you'd word them |
| 11 | A setting picked in one window shows in the others when they open again | Leave it |
| 12 | treefy run from its source in a repo reads that repo's `.env` and `bunfig.toml`, as Bun does; the installed one doesn't | Use the installed one in repos that aren't yours, as docs/release.md says |
