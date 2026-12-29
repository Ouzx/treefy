---
name: treefy
description: Plain-text trees (├── └── │) that explain flows, hierarchies and decisions; tree docs, the Markdown files that hold a repo's flows, read before the code they cover changes; and pull requests that carry the flows a change touches. Use whenever you explain something complex (a flow, a hierarchy, how parts fit, a decision), draw a tree in a reply or a doc, finish a task that took more than a quick answer (its session story), are asked for the full trees, change code, set treefy up in a repo, open or update a pull request, and when its work is done.
---

# treefy

Agents write the code, the person reviews it. They read and judge in treefy's app, a few calm lines at a time; the rest is yours, through the `treefy` command. `treefy --help` lists what it does, and `treefy <command> --help` is all you need to call one: read it before the first call. Not installed? `curl -fsSL https://treefy.ouzx.me/install.sh | sh`, or on Windows `irm https://treefy.ouzx.me/install.ps1 | iex`.

Beside this file, each read when its work comes:

- [tree-docs.md](tree-docs.md), before you write in a tree doc, or set treefy up in a repo
- [pull-requests.md](pull-requests.md), before you open or update a pull request
- [full-trees.md](full-trees.md), when the person asks for "the full trees"

## A tree

Lead with one when you explain anything complex, then a few brief notes; options compared or parallel facts read better as a table. Keep facts, assumptions and proposals apart; for code, read the current source and point at it. Explaining is not leave to edit.

```tree How an order leaves the shelf
Legend: ① first fix
Sending an order: packed, handed over and paid for once
├── 1. http#"POST /orders/{id}/send" ... asked by the shop
│     src/orders.ts#send
│   ├── Not packed yet → http#409, nothing changes
│   └── Packed → on to the van
│
├── 2. Hand it over → state#ON_DELIVERY
│   ├── A. Our own van ... the default
│   └── B. A courier ... when the van is full
└── 3. ① The van never came → back on the shelf ← see 2. Hand it over
```

- The root at the left edge: the topic and its purpose. Branch by what fits (parts, stages, options, causes), the failures and tradeoffs too; every leaf ends in a concrete outcome.
- 4 columns a level: `├── `, `└── ` for the last child, `│   ` under a node with siblings below it. More words go in a note line under the node. A lone `│` spaces groups. No tabs.
- Marks: `1.` an ordered step; `A.` an option they answer by letter; `condition → outcome`; `label ... description`; `(an aside)`; `a │ b` alternatives; `← see …` something they can open; `src/job.ts#retry`, `src/job.ts:120`; `pr#42@wt/upload` (always with its branch), `branch#wt/upload`, `repo#owner/name`, `commit#1a2b3c4`; `[[docs/retry]]` a tree doc; ① to ⑳, named by the legend.
- Chips, for the few words a reader has to follow or look up: `state#SENT`, `http#404`, `event#order.shipped`, `table#orders.status`, `role#`, `env#`, `job#`, and `tag#` for anything else, a value with spaces in double quotes. You say what a word is, nothing is guessed; bare, as in backticks it's code. One or two on a line at most: a page full of chips highlights nothing.
- Name it on its fence, after `tree`; one from a file by its path, a change's as `review <branch>`. How a tree changed: `treefy diff before.txt after.txt`, never lines marked by hand.

## Session stories

A task that took more than a quick answer ends with one tree, unasked, named `Session story`: what was asked; what you did, in order, each step with its outcome; the decisions and why; what failed and how it was fixed; what is left, their decisions as options. Told from what happened, not the plan: check what was committed first.

## Changing code

1. **Before:** `treefy docs <file>...` lists the nodes that name those files. Read them. `treefy next`, here and whenever the person says they reviewed, says what waits: their open notes first. Look at each image, act on each note (a BTW: answer briefly, change nothing), then `treefy note set <id> --resolve --reply "<what you did>"`; to ask back, `--reply` alone.
2. **In the same change,** update the nodes it makes wrong, and give a process with no tree doc one: the person reads the nodes you touched as one page, each with its code under it, and a change with none is an empty page. Write only through `treefy node`, `section` and `doc`, never by an edit of the file.
   - A node's section says in a sentence or two what happens now and why, in words that still hold after the merge, and names that code (`src/upload.ts#send`).
   - A function's cases are read beside it. Name the function on their node's line, not in its section, and end the line of each case you write with its part of it, `#` and the first words of its code in backticks:
     ```
     ├── Send a batch → src/upload.ts#send
     │   └── Nothing to send → done #`if (!batch.length)`
     ```
     Copy the words, a few, just enough to fit one place there; never a line number, never a guess.
   - Where you guess (an assumption, a case you didn't try), say so: `treefy doubt add <file>:<line> "<why>"`, always in must-read code. Delete it once it's settled; what only the person can settle stays for them.
3. **After,** `treefy review`: fix what each flag points at. What is right as it is, answer: `treefy flag set <id> "<why>"`. Say why the code needs no node; that no doc covers it yet is no answer.
4. **Last,** with all of it committed and its pull request open, `treefy ready`. **Never tell the person a change is done before `treefy ready` says nothing is left.** Do what it lists, each item with its command, and run it again, until nothing is left but a ✗ you leave with why in the PR's body. Run it where your change is: "Nothing to review" means nothing changed there. If you stop with work left, say what is left.

Merging is theirs, and so is the verdict: `treefy verdict` says what they said of the change. That is their signature: you only read it.
