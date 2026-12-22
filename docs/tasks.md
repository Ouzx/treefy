# Tasks

```tree
Tasks: the work here, one piece at a time, whatever repos it's in → apps/local/modules/tasks/tasks.ts#tasksOf
│     read by the app from GET /api/tasks, kept as a project is and read again behind the copy (apps/local/modules/tasks/tasks.routes.ts#tasksRoutes)
│     how far a read of them is, from ?far=1: which repo's PRs, which task's code, which pairs (apps/local/modules/tasks/tasks.ts#counted, apps/local/modules/repos/repo.ts#repoAt)
│     the workspace read once for all of them: its repos, their branches and PRs, your marks, where there are uncommitted changes (apps/local/modules/tasks/tasks.ts#hereOf, apps/local/modules/tasks/tasks.ts#Here)
├── 1. What one task is → a branch name, in every repo of the workspace that has it
│     the branches the project lists: here, with changes of their own (apps/local/shared/data.ts#project)
│   ├── Two names, one piece of work → linked by hand: treefy task <branch> --with <branch>, or POST /api/tasks → apps/local/shared/tasks.ts#joinTask, apps/cli/verbs/task.ts#taskText
│   │     in the queue, the menu beside a task's verdict (apps/local/app/modules/queue/Queue.tsx#Same)
│   │     the task keeps the second one's name, and that branch's card; what had joined the first goes with it
│   ├── --alone → a task of its own again, the ones that had joined it staying together → apps/local/shared/tasks.ts#aloneTask
│   ├── Every PR of it merged, and no work left without one, in any repo that has it → listed apart, to clean up → apps/local/modules/tasks/tasks.ts#readTask
│   └── No one's turn, as the inbox has it, in each repo that has it: no open PR, nothing uncommitted → no task → apps/local/modules/tasks/tasks.ts#readTask, apps/local/app/shared/inbox.ts#benched
├── 2. ① What is read of it, each branch's review as its tips stand now → apps/local/modules/tasks/tasks.ts#current
│     read again too once the branch it merges into moves, as the one under a stacked task does when it's merged, or its PR's base changes (apps/local/modules/tasks/tasks.ts#ontoNow, apps/local/modules/tasks/tasks.ts#Here, apps/local/modules/tasks/tasks.ts#From, apps/local/modules/prs/prs.ts#baseIn, apps/local/modules/repos/repo.ts#repoAt)
│     the project and the PRs as they are, never an old copy first; the PRs a minute on (apps/local/modules/repos/keep.ts#keep, apps/local/modules/repos/keep.ts#Kept)
│     each repo of the workspace, by its path (packages/core/src/review/repo.ts#submodules); one that can't be read is listed still, saying why (apps/local/modules/tasks/tasks.ts#unread)
│   ├── Its part in each repo → the lines it changes there, its PR, at the head the review read there, with what its description answers, its worktree → apps/local/modules/tasks/tasks.ts#partsOf
│   ├── Its card, the runs behind it, its tour and pre-review → apps/local/shared/ready.ts#checked ← see [[docs/notes]]
│   │     a joined branch reads its task's card, its own while the task has none, and a run on any of its branches counts (apps/local/shared/ready.ts#cardEntry, apps/local/shared/ready.ts#runsOf, apps/local/shared/ready.ts#currentRuns)
│   │     with no card, its PR's title, read as a sentence, and the first paragraph of its description, cut at a word's end past 300 characters (apps/local/modules/prs/prs.ts#leadOf); with no PR either, its branch's name (apps/local/modules/tasks/tasks.ts#plain, apps/local/modules/prs/prs.ts#leadOf)
│   ├── No open PR, where GitHub has its repo → not up for review: last in the list, in no one's order or clashes, as the branch the others merge into is → apps/local/modules/tasks/tasks.ts#readTask, apps/local/app/types.ts#Task
│   │     a repo GitHub can't be asked of has only branches, so none there is held against one
│   │     with a PR in one repo and none in another, it's up for review, and that part says it has none (apps/local/modules/tasks/tasks.ts#partsOf, apps/local/app/types.ts#TaskPart)
│   ├── What's left for its agent → what treefy ready lists: open flags, tour, pre-review, card, runs, notes; and its PRs' failing checks and conflicts → apps/local/modules/tasks/tasks.ts#blocked, apps/local/shared/ready.ts#flagsLeft, packages/core/src/card.ts#Left ← see [[docs/pr]]
│   │     each in two: what's left, in a few words, which you read; how to settle it, which the agent does (packages/core/src/card.ts#leftLines)
│   │     but one: a PR whose flows are out of date, as its comments aren't read here
│   └── What it costs to review, all its branches together, each by its own review → a lane: quick, look, sample or deep → apps/local/modules/tasks/tasks.ts#readTask, packages/core/src/card.ts#laneOf, packages/core/src/card.ts#sizeOf
│         quick → 60 lines at most, nothing asked, and a card with a run behind what it says works, as its card is all it asks you to read
│         a doubt is something to look at, as a ? is, here and for treefy ready (apps/local/shared/ready.ts#checked, apps/local/shared/ready.ts#Checked)
│         sample → 20 files at least, 30 lines in each as a rule and 25 on average, nothing marked in it (packages/core/src/card.ts#sampled, packages/core/src/card.ts#Found)
│         deep → a ✗, must-read code, or over 400 lines that aren't one to sample (packages/core/src/card.ts#deep)
├── 3. The order they're best merged in → apps/local/modules/tasks/order.ts#ordered
│     after what each waits on: the task its PR or its branch is stacked on, and the ones its card's Merge order names
│     of those free to go, the simplest first: by lane, then by the lines of code to read (apps/local/app/shared/queue.ts#LANES)
├── 4. Which collide → apps/local/modules/tasks/tasks.ts#colliding
│     only two with an open PR that change a file both, neither built on the other; each task's by the other's name, so an answer that says the same is the same
│     Said by what they collide over, not by each other: a file ten tasks change is one line, the ten folded under it; docs apart, folded last, and never in the list → apps/local/app/shared/queue.ts#holdsOf, apps/local/app/modules/queue/TaskCard.tsx#Order, apps/local/app/modules/queue/TaskCard.tsx#Titled, apps/local/app/modules/queue/TaskCard.tsx#Meets
│   ├── The same lines → the files git's merge-tree can't merge, in each repo → apps/local/modules/prs/prs.ts#clash
│   │     a submodule's pointer both moved is none: whoever merges last sets it again
│   └── The same number for two migrations in one folder → git merges them, and one never runs, or out of order → apps/local/modules/tasks/order.ts#numbered
├── 5. An action on its PRs → the PR's own route with repo=<the repo's path in the workspace>, once for each part → apps/local/modules/prs/prs.routes.ts#prsRoutes
│     one of the submodules here, else 400; gh runs there, on that repo's own PRs
├── 6. The queue, the second tab → how many tasks wait for you, what each needs, and the one picked judged on its card → apps/local/app/modules/queue/Queue.tsx#Queue
│     the app opens on Overview, the tab before it; a snapshot page, which reads no tasks, has neither it nor Review+ (apps/local/app/store.ts#home, apps/local/app/store.ts#offered)
│     read as the page opens, and again as the server tells a change, once in three seconds at most (apps/local/app/shared/tasks.ts#useTasks)
│     a project's first read takes seconds, GitHub's answers most of them: the page says what's being read, and how much of it is done (apps/local/app/shared/queue.ts#farWords, apps/local/app/shared/tasks.ts#far)
│   ├── Whose each is → yours; its agent's, while anything is left before you look or once you sent it back; approved, on every branch of it as it stands; no one's with no PR yet → apps/local/app/shared/queue.ts#standOf
│   │     a card, or the runs behind it, missing alone holds nothing back here, though treefy ready asks for both (apps/local/app/shared/queue.ts#held, apps/local/shared/ready.ts#ofCard)
│   │     asked for, it's its agent's till it answers (apps/local/app/shared/queue.ts#waiting)
│   ├── Yours, by lane, the cheapest first: Quick, Look, Sample, Deep, each saying what it takes → apps/local/app/shared/queue.ts#queueOf, apps/local/app/shared/queue.ts#LANE
│   │     a row: its title, the code in it drawn as code, its lines, and what it asks past its lane: changed since your verdict, wrong calls, must-read code, questions, places to look at, those of its trees (apps/local/app/shared/needs.ts#needCount, apps/local/app/modules/queue/Queue.tsx#Row, apps/local/app/modules/queue/TaskCard.tsx#Ticks, apps/local/app/shared/queue.ts#asksOf)
│   ├── Its card → what it does, what it asks, where it is; beside them does it work, its PR in each repo, what holds its merge, its agent's session → apps/local/app/modules/queue/TaskCard.tsx#TaskCard
│   │   ├── Where it is → its trees across its repos, a branch's review each, read as the card is shown and while it is (ADR-137) → apps/local/app/modules/plus/TaskTree.tsx#TaskTree, apps/local/app/modules/plus/TaskTree.tsx#BranchTree, apps/local/app/modules/plus/TaskTree.tsx#CardTrees
│   │   │   ├── A flow → the nodes the change touched with those above them; the rest one line, a press away → apps/local/app/shared/needs.ts#touchedIn, apps/local/app/modules/plus/TaskTree.tsx#Flow
│   │   │   ├── Past 40 nodes in all → only the flows that need you, by the nodes that do and what's read now, the others one line; a press at a time shows more → apps/local/app/shared/needs.ts#flowsOf, apps/local/app/shared/needs.ts#MANY
│   │   │   ├── Needs you, edged → a ✗, a ?, a doubt or must-read code, each on one place: the node it names, or the first that explains its code; the queue counts the same places → apps/local/app/shared/needs.ts#needsOf, apps/local/app/shared/needs.ts#needCount
│   │   │   ├── Code no node explains → by file under the trees; what needs none in one line, with why → apps/local/app/shared/needs.ts#bareOf, apps/local/app/modules/plus/TaskTree.tsx#BareFile
│   │   │   ├── No flow covers it → said so, and one press asks its agent for the nodes → apps/local/app/modules/plus/TaskTree.tsx#NoTree
│   │   │   └── A press on any of them → Review+, at the step that reads it → apps/local/app/modules/plus/steps.ts#stepAt
│   │   ├── No card yet → its PR's first paragraph in its place, said quietly, with one press that asks its agent for a card, or for the runs one lacks → apps/local/app/modules/queue/TaskCard.tsx#AskCard
│   │   ├── Does it work → each line by its run: passed, passed on code that changed since, failed, the agent's word alone, not proven; pressed, what the run printed → apps/local/app/modules/queue/TaskCard.tsx#PROOF
│   │   ├── A question → what its agent goes on with if you say nothing, picked already; Answer otherwise keeps yours and writes it as a must-fix note → apps/local/app/modules/queue/TaskCard.tsx#answerWith
│   │   │     an answer and its taking back told one after the other, so an undo at once leaves no note behind
│   │   │     in place of the one before it, resolved or not, in whichever session holds it, so the agent has the last answer alone (apps/local/shared/notes.ts#deleteNote)
│   │   │     kept as yours once its agent has it, its words in the field till then, and why when it can't (apps/local/app/modules/queue/TaskCard.tsx#Question, apps/local/app/modules/queue/TaskCard.tsx#why); taken back after the agent did it, the agent is told to go back to its own (apps/local/app/modules/queue/TaskCard.tsx#answerWith)
│   │   └── Not ready yet → what's left for its agent, and one press that asks for all of it but your notes, which it has already → apps/local/app/modules/queue/TaskCard.tsx#LeftList, apps/local/app/shared/queue.ts#askReady, apps/local/app/shared/queue.ts#toAsk
│   │         the ask a must-fix on its branch in the review session, known again by its id, so it's sent once; undo takes it back; of a long list its first 20 and how many more, as a note has a longest length; one refused is named, and the others still go (apps/local/app/shared/queue.ts#few, apps/local/app/modules/queue/TaskCard.tsx#askLeft, apps/local/app/modules/queue/TaskCard.tsx#tell, apps/local/app/shared/queue.ts#askId, apps/local/app/shared/queue.ts#canAsk)
│   │         when it was asked, and that it waits in the session unanswered; then when its agent answered, with what, and it can be asked again (apps/local/app/modules/queue/TaskCard.tsx#Told, apps/local/app/shared/queue.ts#askedOf)
│   │         read by the server from every session's notes, and left out of the open notes on it (apps/local/modules/tasks/tasks.ts#notAsks)
│   ├── Your verdict → on each branch of it at the revision its card was read at, and to the PR in each repo, open or a draft, as the setting says → apps/local/app/modules/review/Verdict.tsx#judgeTask, apps/local/app/modules/review/Verdict.tsx#takes, apps/local/app/modules/queue/Judge.tsx#Judge
│   │     approved, its row leaves and the next task is picked; sent back, it stays picked, for the must-fix; undo takes either back
│   │     a commit after it makes it nothing: the task is yours again, and says it changed since (apps/local/app/shared/queue.ts#saidOf)
│   ├── Folded under yours → Not ready yet; Approved, in the order to merge, each with what it waits for: a PR in each repo it has work in, a draft made ready, a task before it, a clash in code, what's left but its card; No PR yet; Merged → apps/local/app/modules/queue/Queue.tsx#Queue, apps/local/app/shared/queue.ts#waitsFor, apps/local/app/shared/queue.ts#queueOf
│   │     Not ready yet's Ask 7 agents, or C: the agent of each task not asked yet, asked for what's left of its own; the number says how many (apps/local/app/modules/queue/Queue.tsx#AskAll)
│   │     Merged's Clean up deletes their branches in every repo, asked once, after a dry run in each (apps/local/app/modules/prs/actions.tsx#askCleanup, apps/local/app/modules/prs/actions.tsx#planOf)
│   └── Keys → W and S the tasks, Space its next question, R and Shift+R the verdict, C asks every agent, D or Enter its code in Review+ → apps/local/app/modules/queue/Queue.tsx#Queue, apps/local/app/modules/queue/Queue.tsx#open
└── 7. Review+, beside Review → one task walked on one page: its card, what needs you, the walk, what's folded, your verdict → apps/local/app/modules/plus/steps.ts#plusSteps
      the Wizard under another head: its steps, cards, marks and keys, so a mark made in either is the other's (apps/local/app/modules/wizard/Wizard.tsx#Wizard, apps/local/app/modules/wizard/steps.ts#Step) ← see [[docs/web]]
    ├── Its card, the first stop → as the queue shows it; until the tasks are read, how far that is → apps/local/app/modules/plus/parts.tsx#CardStop
    ├── Down its side, the same trees → what's read now lit, a call's own line (apps/local/app/modules/plus/TaskTree.tsx#callKey), a file and the folded ones too, a check on each node; a press goes there, while W, S, next and back keep the reading order → apps/local/app/modules/plus/TaskTree.tsx#TaskTree, apps/local/app/modules/plus/steps.ts#stepAt
    ├── Needs you first → the steps with a ✗, a ?, a doubt or a must-read change, a tour's too; and the pre-review's own, where nothing changed → apps/local/app/modules/wizard/walk.ts#urgent, apps/local/app/modules/wizard/steps.ts#fromTour
    ├── One line on top → the task, its PR in each repo with its checks, the files reviewed, the verdict; in zen, slim as Review's → apps/local/app/modules/plus/parts.tsx#PlusHead ← see [[docs/web]]
    ├── Your verdict, the last stop → the steps not read yet, each a press away, and the open must-fix notes; given, the next task that waits → apps/local/app/modules/plus/parts.tsx#VerdictStop
    └── A commit, or a change that is no task → the steps alone, and for a branch the verdict as Review keeps it → apps/local/app/modules/plus/parts.tsx#judgeHere
```
