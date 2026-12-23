# Tasks

```tree
Legend: ① worked out each time from what GitHub and the agents say, so a merge, a new base or a new line moves it at once
Tasks: one piece of work, whatever repos it's in, and the order to merge them → apps/local/app/shared/merge.ts#worksOf
│     what the agents say read by the app from GET /api/tasks, files alone, with the PRs, and again as the server tells a change (apps/local/modules/tasks/tasks.routes.ts#tasksRoutes, apps/local/app/shared/tasks.ts#readTasks)
│     drawn as Overview's Merge order, the right column's first card (ADR-142, apps/local/app/modules/overview/MergeOrder.tsx#MergeOrder) ← see [[docs/web]]
│     and the rest of its file, the project's own order kept worked out among it (apps/local/app/shared/merge.ts)
├── 1. What one task is → a branch name, in every repo of the workspace that has it → apps/local/app/shared/tasks.ts#taskOf
│   ├── Two names, one piece of work → linked by hand: treefy task <branch> --with <branch> → apps/local/shared/tasks.ts#joinTask, apps/cli/verbs/task.ts#taskText
│   │     the task keeps the second one's name; what had joined the first goes with it
│   └── --alone → a task of its own again, the ones that had joined it staying together → apps/local/shared/tasks.ts#aloneTask
├── 2. What its agent says of it → treefy task --says, or the MCP tool task: one line a branch → packages/core/src/task.ts#TaskLine, apps/cli/verbs/task.ts#taskText
│     a file each in the store, so two agents never write over each other's (apps/local/shared/notes.ts#saveTaskLine)
│     a joined branch with none reads its task's (apps/local/shared/tasks.ts#lineOf, apps/local/app/shared/tasks.ts#lineOf)
│   ├── What it does → one sentence, 140 characters at most → packages/core/src/task.ts#saysOf
│   ├── --after → the branches that merge before it, past its PRs' own bases; none clears them
│   ├── --repos → with a PR in several repos, the one that merges first, first
│   └── Not said, or waiting for work that waits for it → treefy ready lists it → apps/cli/verbs/ready.ts#placeLeft
├── 3. ① The order to merge in, of the work with a PR open → packages/core/src/task.ts#mergeOrder
│   ├── After what it's stacked on, by its PRs' bases, and what its agent said it waits for; one that isn't here holds nothing
│   ├── Of those free to go, the fewest lines first, drafts last
│   ├── Two that wait for each other → as if they didn't
│   └── Its own PRs → in the order its agent gave its repos, the workspace's own last, as it points at the others' commits
└── 4. An action on its PRs → the PR's own route with repo=<the repo's path in the workspace> → apps/local/modules/prs/prs.routes.ts#prsRoutes
      one of the submodules here, else 400; gh runs there, on that repo's own PRs
```

No agent keeps the order: each says one thing about its own branch, and treefy works the rest out. An order written down by one of ten agents would be wrong as soon as another opened a PR.
