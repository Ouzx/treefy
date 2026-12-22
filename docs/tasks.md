# Tasks

```tree
Tasks: the work here, one piece at a time, whatever repos it's in → apps/local/modules/tasks/tasks.ts#tasksOf
│     read by the app from GET /api/tasks, kept as a project is and read again behind the copy (apps/local/modules/tasks/tasks.routes.ts#tasksRoutes)
├── 1. What one task is → a branch name, in every repo of the workspace that has it
│     the branches the project lists: here, with changes of their own (apps/local/shared/data.ts#project)
│   ├── Two names, one piece of work → linked by hand: treefy task <branch> --with <branch>, or POST /api/tasks → apps/local/shared/tasks.ts#joinTask, apps/cli/verbs/task.ts#taskText
│   │     the task keeps the second one's name, and that branch's card; what had joined the first goes with it
│   ├── --alone → a task of its own again, the ones that had joined it staying together → apps/local/shared/tasks.ts#aloneTask
│   ├── Every PR of it merged, and no work left without one → listed apart, to clean up → apps/local/modules/tasks/tasks.ts#readTask
│   └── No one's turn, as the inbox has it, and no open PR → no task → apps/local/modules/tasks/tasks.ts#readTask, apps/local/app/shared/inbox.ts#benched
├── 2. ① What is read of it, each branch's review as its tips stand now → apps/local/modules/tasks/tasks.ts#current
│   │     the project and the PRs as they are, never an old copy first; the PRs a minute on (apps/local/modules/repos/keep.ts#keep, apps/local/modules/repos/keep.ts#Kept)
│   │     each repo of the workspace, by its path (packages/core/src/review/repo.ts#submodules); one that can't be read is listed still, saying why (apps/local/modules/tasks/tasks.ts#unread)
│   ├── Its part in each repo → the lines it changes there, its PR, its worktree
│   ├── Its card, the runs behind it, its tour and pre-review → apps/local/shared/ready.ts#checked ← see [[docs/notes]]
│   │     a joined branch reads its task's card, and a run on any of its branches counts (apps/local/shared/ready.ts#cardEntry, apps/local/shared/ready.ts#runsOf, apps/local/shared/ready.ts#currentRuns)
│   │     with no card, its PR's title and the first paragraph of its description; with no PR either, its branch's name (apps/local/modules/prs/prs.ts#leadOf, apps/local/modules/tasks/tasks.ts#readTask)
│   ├── What's left for its agent → what treefy ready lists: open flags, tour, pre-review, card, runs, notes; and its PRs' failing checks and conflicts → apps/local/modules/tasks/tasks.ts#blocked, apps/local/shared/ready.ts#flagsLeft, packages/core/src/card.ts#Left ← see [[docs/pr]]
│   │     each in two: what's left, in a few words, which you read; how to settle it, which the agent does (packages/core/src/card.ts#leftLines)
│   │     but one: a PR whose flows are out of date, as its comments aren't read here
│   └── What it costs to review, all its branches together → a lane: quick, look, sample or deep → apps/local/modules/tasks/tasks.ts#readTask, packages/core/src/card.ts#laneOf
├── 3. The order they're best merged in → apps/local/modules/tasks/order.ts#ordered
│     after what each waits on: the task its PR or its branch is stacked on, and the ones its card's Merge order names
│     of those free to go, the simplest first: by lane, then by the lines of code to read
├── 4. Which collide → apps/local/modules/tasks/tasks.ts#colliding
│     only two that change a file both, neither built on the other
│   ├── The same lines → the files git's merge-tree can't merge, in each repo → apps/local/modules/prs/prs.ts#clash
│   │     a submodule's pointer both moved is none: whoever merges last sets it again
│   └── The same number for two migrations in one folder → git merges them, and one never runs, or out of order → apps/local/modules/tasks/order.ts#numbered
└── 5. An action on its PRs → the PR's own route with repo=<the repo's path in the workspace>, once for each part → apps/local/modules/prs/prs.routes.ts#prsRoutes
      one of the submodules here, else 400; gh runs there, on that repo's own PRs
```
