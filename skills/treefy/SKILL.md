---
name: treefy
description: Rules for the plain-text trees (├── └── │) that explain flows, hierarchies and decisions, and the pull-request step that puts the flow a PR changes, with its changes marked, into the PR body. Use whenever you draw a tree in a reply or a doc, and every time you open a pull request.
---

# treefy

A tree is plain text drawn with box characters. treefy renders it as an interactive view (folding, search, colored marks), but the text stays the source of truth: it must read right in a terminal, a diff or an email. Never add markup that plain text can't carry.

```text
Legend: ① first fix · ② second fix
Upload job: send each batch to storage before its window closes
├── 1. pick the batch → `nextBatch()` (src/upload.ts:42)
│   ├── fast pool ... the default
│   └── slow tier ... when the fast pool is full
│
├── 2. send it
│   ├── success → mark files copied
│   └── failed → alert ← see 3. nightly retry
│       ├── ① timeout → retry the same batch (3 tries)
│       └── ② nothing sent → slots handed back
│             (spare → placeholder; real → requeued)
└── 3. nightly retry: every placeholder while the window is open
```

## What goes in

- Root it at the left edge: the topic and its purpose.
- Branch by whatever fits (parts, stages, options, causes); every leaf ends in a concrete meaning or outcome.
- Number ordered steps (`1.` at the start of a node) and write decisions as `condition → outcome`.
- Include the failure and recovery paths and the tradeoffs, not only the happy path.
- Mark with `←` the cross-links a hierarchy would hide.
- For code, read the current source and point at it: `src/upload.ts:42` or `upload.ts#nextBatch`.

## How it is drawn

The canonical form, which treefy's Tidy would rewrite any tree into:

- Fence a tree as a `text` block. Two trees in one block are split by one blank line, each root at the left edge.
- Branches `├── ` and `└── ` (the last child). Indent 4 columns: `│` plus 3 spaces under a node with siblings below it, else 4 spaces.
- A node too long for one line continues on a note line: no branch, at the node's rail plus 5 spaces.
- A lone `│` at the rail leaves a gap between groups of siblings.
- No tabs, no trailing spaces.

## Marks

Marks change how a line looks, never its words. A line reads `[step] [label ... ] condition → outcome [← cross-link]`.

| Write | For |
| --- | --- |
| `condition → outcome → next` | a decision or a step's result |
| `text ← see the retry branch` | a cross-link, to the end of the line |
| `label ... description` | label and description pairs: siblings' dots line up, the longest label gets 3 |
| `(an aside)`, after a space | a muted aside; `confirm(input)` stays plain text |
| `` `code` ``, `src/job.ts:120`, `job.ts#retry` | code, and code references that open the source |
| `"quoted"` | a literal string |
| `landed: read it │ not landed: send it` | alternatives, a `│` with a space each side |
| ① to ⑳, named on a first line `Legend: ① name · ② name` | markers a reader can filter by (a fix, a round, an owner) |
| `#42`, `90210` | references and long numbers |

To show how a tree changed, don't mark lines by hand: write both versions and let `treefy diff` (below) mark exactly the lines that changed.

## Pull requests

Every PR you open carries the flow it changes, so a reviewer sees the change on GitHub with no extension: a `diff` block holding the whole flow after the PR, added lines green and removed lines red, and under it the changed files as a tree, each file linked to its hunk. The steps below take `main` as the branch the PR merges into; Git compares against where the branch left `origin/main`, so run `git fetch origin main` first. The commands below name that point as `$(git merge-base origin/main HEAD)`: changes `main` got since are not the PR's.

1. Get the flow, with its changes marked.
   - A doc the PR changes holds the flow (a tree in a `.md` that `git diff --name-only origin/main...HEAD` lists) → compare its base and PR versions; for a doc the PR adds, the base is `/dev/null`, and for one it deletes, the PR version is:
     `bun "${CLAUDE_PLUGIN_ROOT}/cli/treefy.ts" diff "$(git merge-base origin/main HEAD):docs/flow.md" docs/flow.md`
   - Otherwise → write the flow by the rules above as two trees in scratch files outside the repo: `before.txt` from the base code (read it with `git show "$(git merge-base origin/main HEAD):<path>"`, not from memory) and `after.txt` from the PR's code. Then:
     `bun "${CLAUDE_PLUGIN_ROOT}/cli/treefy.ts" diff before.txt after.txt`
   - It prints nothing → no tree changed: check that the right doc or files were compared.
2. Write the body in a scratch file outside the repo: what changed and why in a few sentences, then `## Flow` with the `diff` blocks exactly as printed, then a `## Changed files` heading. Lines that close a body, such as an attribution line, go after the heading.
3. Open the PR, then put the changed files, linked into its diff, under that heading and update the body, in one shell call:

   ```bash
   body=/path/to/body.md
   url=$(gh pr create --base main --title "<title>" --body-file "$body") &&
   bun "${CLAUDE_PLUGIN_ROOT}/cli/treefy.ts" files origin/main "$url/files" "$body" &&
   gh pr edit "$url" --body-file "$body"
   ```

Updating a PR you opened: rebuild the body the same way with its URL, and `gh pr edit` it. A PR that changes no flow at all (a typo, a version bump) skips `## Flow` and keeps the changed files.
