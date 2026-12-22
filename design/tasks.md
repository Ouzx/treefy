# Tasks: many changes reviewed as answers

```tree
Round 18: the owner's month of agents' work reviewed as tasks, agreed 2026-12-22
├── Who it's for → one developer whose agents do a team's work, across several repos of one workspace
├── 1. Three states for changed code → explained by a node, needs none, or missing
├── 2. The task card → what it does, does it work, needs you, merge order: one fixed format an agent fills
├── 3. Proof → treefy runs the repo's own command and keeps what it said with the code it ran on
├── 4. A task → one branch name in every repo of the workspace, or names linked by hand
├── 5. The queue → the second tab, after Overview: tasks by what they cost you, yours once nothing is left for the agent; each card its trees
├── 6. Review+ → a layout beside Review, on the same marks, notes and verdicts: the task's trees down its side, what needs you first, the walk, the rest folded
├── 7. The Wizard shorter → the agent's tour, then one closing step; with no tour, a step per flow
├── 8. Zen, slim → the headers of what you read cut to one line each, a hover bringing them back
├── 9. A recorder → how the owner uses the app, in a file of theirs, read together later to see where it is hard
└── Left out → merging a task by treefy, a gate on plans, notes turned to rules, time measured
```

## Who it's for

The owner starts more work in a week than anyone can read, and trusts agents with syntax and small logic, not with money, live data or product decisions. Of each task they ask three things: is it valid, does it work, and what do you need from me. The answers were there, in long PR descriptions under a different heading each time, one description a repo. So the unit is the task, not the PR, and the first page is a list of answers, not of files.

## Three states for changed code

- **Explained:** a node of a tree doc names it.
- **Needs none:** tests, styles, generated files, imports and version lines, by rule; else an unexplained flag the agent answered in the PR's body, its reason shown to the reviewer and counted. Must-read code can't be answered away: it needs its node.
- **Missing:** the agent's job before the reviewer sees it. Only this fails `treefy ready`.

A red number anywhere counts open flags alone, those no one answered.

## The task card

Four headings, always the same, refused when one is missing or says nothing:

- **What it does**, in a line or two.
- **Does it work**, each line proven, or openly not proven.
- **Needs you**, only real questions, each with the answer the agent goes on with if you say nothing.
- **Merge order**, what goes first, or any order.

A fifth, Reviews, is asked of a deep task alone: the two fresh reviews the owner runs, what each found and what was fixed.

## Proof

`treefy proof -- <command>` runs the command, passes its output and exit code through, and keeps them with the tree of the commit it ran on. A line of the card naming that command is proven while the change's code is what it ran on; after another commit it says so, and a line with no run behind it is marked as the agent's word.

## A task

Repos of one workspace share a branch name for one piece of work, so that name is the task. Two names for one task are linked by hand, in the app or with `treefy task`. A task built on another's branch comes after it.

## The queue

Lanes say what a task costs: Quick (read the card), Look (answer its questions, open a few places), Sample (one rule over many files: check the rule), Deep (must-read code, a wrong call, or a lot of code). Within a lane, the suggested merge order: what others wait on first, then the smaller. A clash between two tasks, the same lines or a database migration with the same number, shows on both before either merges.

## Review+

Review is the owner's own detailed page and stays as it is. Review+ takes its cards, keys, notes, marks and verdicts and changes the layout alone, so a check in one shows in the other. The two are compared on real work, then brought together piece by piece.

## Left out

Decided or deferred on 2026-12-22: treefy shows the merge order and merges nothing by itself; a plan approved before the code, a repeated note turned into a rule, and measuring review time stay ideas ([[design/ideas]]).
