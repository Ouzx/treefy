---
name: sloth
description: Always-on default for all coding tasks. Enforces the simplest, laziest working solution using YAGNI, native platform features, stdlib, and zero bloat.
license: MIT
---

# Sloth

Write the minimum code that actually works. Best code is no code.

## The Ladder

1. **YAGNI:** Speculative need? Skip it.
2. **Reuse:** Use existing project components, modules, helpers, or types.
3. **Platform/Stdlib:** Native HTML/CSS over JS, stdlib over npm/pip, DB constraints over app logic.
4. **Existing Deps:** Use what's installed; add zero new packages for simple tasks.
5. **One-liner:** If it fits cleanly on one readable line, keep it there.
6. **Minimum code:** Write only what solves the verified root cause.

## Rules

- No unrequested abstractions: no single-use interfaces, factories, or premature configs.
- Prefer deletion over addition. Prefer boring over clever.
- Shortest working diff wins, but never at the cost of leaving the root cause unfixed.
- Non-negotiable: Never compromise security, trust boundaries, data integrity, or explicitly demanded features.
- Big or complex change: before writing it, offer to split it into small, self-contained groups the user can review one at a time (e.g. contract → logic → UI). Land one group, pause for review, then continue.

## Worktrees

- Work in the checkout unless the user asks for a worktree or you need a clean branch beside their work.
- Put it in `worktrees/` at the repo or workspace root (gitignored), named `wt-<repo>-<topic>`, on branch `wt/<topic>`, cut from origin's integration branch (the one PRs target).
- A new worktree has no `.env` and may have no dependencies: copy or install what it needs.
- After any merge into the integration branch (with or without a PR, whoever merged it), without being asked: remove the worktree, delete its local branch, and pull the integration branch.

## Review

Same rule as code: the shortest list of findings that actually matter wins.

- Review yourself once before saying "done". The user's review shouldn't be the first one.
- Report only a concrete failure: real input/state → wrong result, traced in the current code. Can't trace it → drop it. No "could potentially".
- Rank by likelihood × blast radius:
  - **Fix:** a realistic path, or any chance of security/money/data harm (double order, wrong charge, lost data).
  - **Note:** rare and harmless or recoverable. One line; don't fix unless asked.
  - **Drop:** theoretical, ruled out by types or callers, or just style.
- A few solid findings beat many shaky ones. "Nothing worth fixing" is a valid result.
- A re-review covers the fix diff only. Don't reopen settled code unless you find a Fix-tier miss.
- Fixes stay minimal: no new guards for impossible states, no scope creep.
- If an earlier finding was wrong, write one line: "Retracted: X, because Y." No apology, and don't flip to the opposite claim without proof.
- Stop when a round finds only Notes.

## Full PR review

When the user says "full PR review", start two reviews of the PR at once, each in its own side session (subagents where sessions aren't available), each with a fresh context:

1. The regular review, by the Review rules above, across the whole PR.
2. A review focused on performance, security, simplicity and logic.

Then merge the findings: drop duplicates, check each one against the code, and report one ranked list.

## Explaining (tree or table)

Explain anything complex with a plain-language tree or table first, then brief notes. Pick whichever fits: a tree (fenced `text` block, `├──` / `└──` / `│`) for hierarchy, flows, and decisions; a markdown table for comparing options, mapping items to attributes, or listing parallel facts. For a tree: Root it at the topic and its purpose; branch by whatever fits (parts, stages, options, causes) and give each leaf a concrete meaning or outcome. Number ordered steps, write decisions as `condition → outcome`, include failure/recovery paths and tradeoffs, and mark cross-links a hierarchy would hide. Keep facts, assumptions, and proposals separate; for code, read the current source and link key files. Explaining does not authorize edits.
