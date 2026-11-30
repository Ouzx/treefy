# treefy v2: PR reviews

```tree
treefy v2: "Make my PR reviews simple": review a branch, a worktree or a commit with its tree docs on one side and its code changes on the other (packages/core/src/review.ts)
├── Status → v2 built and pushed on 2026-11-25 after eight review rounds ← see [[docs/review]]
├── The problem → agents write nearly all the code, and reviewing is the bottleneck
├── The idea → sloth at the core, treefy on top, a PR review tool beside them; a review screen of three columns
├── Trees as the app's docs → each feature, feature set and ruleset becomes a tree, and changes are made on these ← see [[docs/tree]]
├── Where it runs first → the Claude Code mod, fully shaped before anything else, checked against its API on 2026-11-24
├── Decided → flows live as tree docs, scrolling like VS Code's Markdown preview, sloth's source in the treefy repo
├── Plan → the goal and its five phases, test-first, straight to main
│   ├── 1. Tree docs → FORMAT.md gains tree docs → packages/core/src/doc.ts#treeDoc
│   ├── 2. Review model → a git layer shared by the CLI and the mod → packages/core/src/review.ts
│   ├── 3. Review pane → a slash command opens a pane with the flows, the tree diff and the code changes
│   ├── 4. Skill → tree docs become the app's docs → skills/treefy/SKILL.md
│   └── 5. Review and hand-off → a multi-agent review, fixes and this doc updated
└── Open questions, with a first take → who writes a flow change, whether review effort can follow risk, how to know it helps
```

Goal: "Make my PR reviews simple." Written down on 2026-11-24 from the first talk about it. Nothing here is decided yet.

## Status

v2 is built and pushed: main `8e5c9f5`, on 2026-11-25, after eight review rounds whose last found only Notes. 143 core and CLI tests, 39 mod tests and 38 VS Code tests pass; `tsc` is clean and the plugin validates.

- **Try it without installing:** start Claude Code with `claude --plugin-dir ~/Projects/orkide-solutions/treefy`, then run `/treefy-review`. In a terminal, only fullscreen gets clicks and the wheel. From a shell: `bun ~/Projects/orkide-solutions/treefy/cli/treefy.ts review <branch>`.
- **Preview:** [treefy Review Pane](demos/review-pane.html) runs the pane's own code on real `treefy review` output.
- **Not checked live:** the pane has run only in the test kit, not in a real terminal or the desktop app.
- **Choices to review:** the root tree is `index.md`, else `docs/index.md`, after seven rounds of guessing it from the links broke. The command is `/treefy-review`, since Claude Code already ships `/review`. Tests, Markdown and submodule pointers need no node.
- **Known limits:** finding a symbol is a heuristic, so a C# method with an inline attribute is missed. A review compares against local `main` when it is ahead of `origin/main`. The mod reads at most 4 MiB per git command, so a very large diff fails with an error.
- **Next:** the user's design review of v1 and v2, then installing. A license is needed only to publish.
- **v2.5, a web UI (2026-11-25, main `d0d3a6a`):** `bun cli/treefy.ts web` serves any repo's reviews in the browser: an overview, each change's flows beside its code, a coverage map, flags with a PR body, an atlas of every tree doc, docs and files. Its flow is `docs/web.md`. Demo on real data: [treefy Web](demos/web.html).
- **Web UI, feedback round (2026-11-25, main `3fb05f8`):** the review in four panels that the flow drives, a Wizard that plays an agent's tour, notes to the agent, and settings. Details in [Web UI](web-ui.md). The next session starts from the [hand-off](handoff.md).

## The problem

- Agents write nearly all the code now, at work and in hobby projects. Several agents work on several tasks at once.
- Projects move much faster, but the code written per hour grew far more than one person's review time. Reviewing is now the bottleneck.
- Some changes can be left to an agent completely; most still need a human read.
- Long AI-written docs and long diff lists are slow to read and hard to keep track of. With many tasks at once, every review is another context switch.
- sloth already trims the load: minimum code, short reviews, and a tree for anything complex. Trees work best: a complex thing explained as a tree is quick to understand. On recent runs, reading the existing flow with the diffs attached made a change much easier to follow.
- Most people who work with agents likely hit the same wall.

## The idea

- One base: sloth at the core, including its worktree rule (where worktrees go, how they are named, cleaning them up after a merge); treefy on top; a PR review tool beside them.
- The review screen has three columns, inspired by Postman's generated API docs:
  - Left: every flow in the project. Each folds open to its worktree variants, if there are any.
  - Center: the flow as a tree, shown as a diff against the flow before the change.
  - Right: the PR or commit diffs, if there are any. Parts of the changes link to parts of the tree; each side scrolls on its own, and the two stay in sync.
- Built for one user first, so sloth can sit in the core. More modes come later.
- Changes to v1's look wait until every phase is done.

## Trees as the app's docs

The idea: each feature, feature set and ruleset becomes a tree, or part of one, and changes are made on these entities instead of in prose docs.

- A node can carry paragraphs that open when it is expanded. Plain Markdown docs can still exist where they fit better.
- Agents read the docs and the flows at once.
- Reading a change becomes: the flow, its change on top of the existing flow, and the references.
- Trees attach to other trees, so the whole app can be navigated from one root tree.

First take (not decided):

- It makes v2 smaller, not bigger: flows and docs become one thing, so a PR's tree diff is also its doc update.
- One file per tree: the tree in a `text` fence at the top, then a section for each node that needs more words, its heading matching the node's label. It still reads fine on GitHub, and treefy folds each section into its node.
- Guardrails: a node is something a person would name, and its details go in its paragraph. A rule that applies across flows gets its own tree and is linked, not copied. Tables, state machines and reasons can stay as tables or prose under a node.
- The checks cover the docs too: every code reference resolves, every section matches a node, and every code change maps to a node.
- It allows a next step: approve the tree diff before any code is written, then check the code against the approved tree.
- Existing docs move over only when a change touches them; an agent drafts the tree from the old doc.
- Attaching: a node whose own text links to another tree doc (`[[path]]`, or `[[path#Node label]]` for one node) opens that tree in place; a link after `←` stays a plain link. The root is index.md, else docs/index.md, and only then does a check flag tree docs it can't reach. In review, the paths from the root to changed trees light up.

## Where it runs first

One app at a time: the Claude Code mod, fully shaped before the VS Code extension is reworked or anything new starts. A standalone desktop app (maybe in Rust) or a TUI may come later; not decided.

What a mod can do, checked against Claude Code's mod API on 2026-11-24:

| Need | In a mod |
| --- | --- |
| Diffs with syntax colors | Yes: the `Code` element draws unified-diff hunks on every surface |
| Click a tree node, jump to its changes | Yes: `$.ui.scroll` to an element's key |
| Rows lined up across columns in one scroll, like Postman | Yes, with plain boxes |
| Two columns that scroll on their own | Yes: the pane's `ui.scroll` event says which column the wheel is over, so the mod scrolls each column itself and moves the other to match |
| A full-window, three-column screen | No: a pane sits beside the chat, or above the prompt |
| Send review feedback to an agent | Yes: fill or submit the prompt, or message another session |
| Very large PRs | In parts: one drawing holds at most 100,000 characters |

## Decided

Decided on 2026-11-24:

- Flows live as tree docs in each repo.
- Scrolling works like VS Code's Markdown preview: scroll one side, and the other follows to the related part.
- sloth's one source moves into the treefy repo. It gains a worktree rule, and "full PR review" starts two reviews at once: the regular one, and one on performance, security, simplicity and logic.

## Plan

Goal: review a branch, a worktree or a commit inside the Claude Code mod, with the tree docs it changes on one side and its code changes on the other, scrolling together. Started on 2026-11-24 as one goal: built test-first, committed straight to main, and reviewed by the user once at the end.

| Phase | What lands | Done when |
| --- | --- | --- |
| 1. Tree docs | FORMAT.md gains tree docs: a Markdown file whose first block after its title is a tree. A section whose heading matches a node's label holds that node's details, and `[[wikilinks]]` link trees. The core reads a tree doc and diffs its sections. treefy's own flows become tree docs in `docs/`. | Every new rule has a test |
| 2. Review model | A git layer shared by the CLI and the mod; the runner is passed in, so tests use fixtures. For a branch, a worktree's uncommitted state or one commit: the changed tree docs with tree and section diffs, the code hunks, and links from hunks to nodes by `path#symbol` or path. Flags: a change no node explains, a node change with no code behind it, a stale reference, a section with no node, and two worktrees changing one tree doc. Variants: the repo's worktrees and branches, its submodules, and one task's `wt/<topic>` across repos as one group. `treefy review` prints it, as JSON with `--json`. | Fixture repos in tests cover every flag and link rule |
| 3. Review pane | A slash command opens a pane: flows with their variants (a column when the pane is wide, a picker when it isn't), the tree diff with sections that open on click, and the code changes. Scrolling either side moves the other to the matching part; clicking a node or a hunk jumps to its match; "Ask about this" puts a draft in the prompt. | `claude plugin test` covers the sync, the jumps, the picker and the narrow layout |
| 4. Skill | The treefy skill makes tree docs the app's docs: read the ones that cover the code before changing it, update nodes and sections in the same change, and build the PR body from the tree-doc diff, answering every flag. | The mechanical rules have CLI tests |
| 5. Review and hand-off | A multi-agent review, fixes, and this doc updated with what was built and its limits. Then the user's design review of v1 and v2. | A review round finds only Notes |

Added on 2026-11-24, across phases 1 to 3: navigation from one root tree. A node whose own text links to a tree doc opens that tree in place; a link after `←` stays a plain link. The root is index.md, else docs/index.md, and only then does a flag mark tree docs it can't reach. In the review pane, the flows column becomes the root tree: pick a variant at the top, and the paths to changed trees light up.

Phase 2 follows phase 1. Phases 3 and 4 run in parallel once phase 2's JSON shape is fixed.

Later, not in v2: a second agent's ✓ / ? / ✗ marks on nodes, risk tiers, the VS Code extension, a Rust app or TUI, moving existing docs to trees, and PRs that aren't on this machine.

## Open questions, with a first take

| Question | First take (not decided) |
| --- | --- |
| Who writes a flow change, and who checks it? | The author agent updates the flow in the same PR. A second agent, starting fresh, checks each changed node against its code. |
| Can review effort follow risk? | Yes: mark what must always be read (money, data, auth, migrations) and what can be skimmed. The must-reads come first. |
| How do we know it helps? | Use it on real PRs for a week. Compare the time to a confident merge with GitHub's diff view, and count how many flags pointed at real problems. |
