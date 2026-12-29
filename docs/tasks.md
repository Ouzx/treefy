# Tasks

```tree
Legend: ① read each time from what GitHub and the agents say, so a merge, a new base, a new line or a new arrangement moves it at once
Tasks: one piece of work, whatever repos it's in, and the order to merge them, as the agents arrange it → packages/core/src/works.ts#worksOf
│     what the agents say read by the app from GET /api/tasks, files alone, with the PRs, and again as the server tells a change (apps/local/modules/tasks/tasks.routes.ts#tasksRoutes, apps/local/app/shared/tasks.ts#readTasks)
│     drawn as Overview's Merge order, the right column's first card (ADR-142, apps/local/app/modules/overview/MergeOrder.tsx#MergeOrder) ← see [[docs/web]]
│     by the core's rules, the same for the page and for treefy order (apps/local/app/shared/merge.ts, packages/core/src/works.ts)
├── 1. What one task is → a branch name, in every repo of the workspace that has it → packages/core/src/task.ts#taskOf
│   ├── Two names, one piece of work → linked by hand: treefy task <branch> --with <branch> → apps/local/shared/tasks.ts#joinTask, apps/local/shared/tasks.ts#joined, apps/local/shared/tasks.ts#branchesOf, apps/local/shared/tasks.ts, apps/cli/verbs/task.ts#taskText
│   │     the task keeps the second one's name; what had joined the first goes with it
│   └── --alone → a task of its own again, the ones that had joined it staying together → apps/local/shared/tasks.ts#aloneTask
├── 2. What its agent says of it → one line a branch
│   ├── What it does → one sentence, 140 characters at most → packages/core/src/task.ts#saysOf
│   ├── Its title → the feature in two or three words, 40 characters at most, by --title; the person's own, written in the app, wins, and with no words is the agent's again → packages/core/src/task.ts#titleOfTask, packages/core/src/task.ts#titleIn, apps/local/shared/tasks.ts#nameTask
│   ├── --after → the branches that merge before it, past its PRs' own bases, one only origin has too; none clears them; the task waits for what any of its branches says → apps/cli/verbs/task.ts#taskText, packages/core/src/task.ts#waitsOf
│   ├── --repos → with a PR in several repos, the one that merges first, first
│   └── Not said, not placed, or waiting for work that waits for it → treefy ready lists it → apps/cli/verbs/ready.ts#placeLeft
├── 3. ① The order to merge in, of the work with a PR open → packages/core/src/task.ts#mergeOrder
│   ├── Arranged by the agents → the first to merge first, one list for the workspace
│   ├── After what it's stacked on, as the atlas has it, and what its agents said it waits for; one that isn't here holds nothing, nor does a release from the branch work lands on; that holds whatever was arranged → packages/core/src/works.ts#landsOn
│   ├── Of those free to go, as arranged; the ones not placed yet last, the fewest lines first, drafts after them
│   ├── Two that wait for each other → as if they didn't, and what waits for one of them after it → packages/core/src/task.ts#waitsFor
│   └── Its own PRs → in the order its agent gave its repos, the workspace's own last, as it points at the others' commits
└── 4. An action on its PRs → the PR's own route with repo=<the repo's path in the workspace> → apps/local/modules/prs/prs.routes.ts#prsRoutes
      one of the submodules here, else 400; gh runs there, on that repo's own PRs
```

What each branch does and waits for is its own agent's to say; the order is one list the agents arrange together, each with the whole of it in front of it. An order written down goes stale as soon as another PR opens, so nothing rests on it alone: what a PR is stacked on always holds, one that merged leaves, and a new one waits at the end until its agent, asked by `treefy ready`, gives it a place.

## What its agent says of it

`treefy task set --says` (apps/cli/verbs/task.ts#taskText); `treefy task delete` takes it back. A line is a file of its own in the store (packages/core/src/task.ts#TaskLine), changed under its lock, so two calls at once never write over each other's (apps/local/shared/notes.ts#changeTaskLine). A joined branch with none reads its task's, by one rule for the CLI and the app (packages/core/src/task.ts#lineOf, packages/core/src/task.ts#linesOf, apps/local/shared/tasks.ts#tasksSaid, apps/local/app/shared/tasks.ts#tasksHere).

## Arranged by the agents

`treefy order` prints it: each piece's PRs, lines, commits, what it merges after and whose lines it changes too, which an agent weighs. `treefy order set <branch> <branch> …` arranges it (apps/cli/verbs/order.ts#orderText, apps/local/shared/tasks.ts#arrange).

- The last list said stands, in the store's order.json; one left out that had a place keeps it after them (apps/local/shared/tasks.ts#arranged, packages/core/src/task.ts#TasksSaid).
- Refused, nothing changed: work before what it's stacked on or waits for, or a branch with no PR open. Two that wait for each other hold nobody.
- A repo GitHub doesn't answer for is named, its work's places kept (apps/cli/shared/prs.ts#prsHere).
- Asked for by the card's Arrange, a note to your agent, and by `treefy ready` once a branch has its PR (apps/cli/verbs/ready.ts#placeLeft).
