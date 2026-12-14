# treefy ideas

```tree
treefy ideas: what it could become, so reviewing what agents write takes less of you
├── A. Moving through a change → order, depth, noise and decisions inside one review (14)
├── B. Many agents at once → one queue, readiness, collisions, picking between attempts (10)
├── C. A second pair of eyes → agents on your side: pre-review, doubts, the task, provenance (14)
├── D. Agents and their tree docs → docs that reach the agent, stay true and learn your rules (13)
├── E. Seeing flows and impact → weight, blast radius, history and real runs on the tree (8)
├── F. Memory over time → what you reviewed, what you know, what you can trust (7)
├── G. Every surface → the CLI, the status line, the pane, VS Code, a TUI, the phone (14)
├── H. Sharing a review → a page, GitHub, a reviewer's tour, a profile, audio (5)
├── I. Delight → a tree that grows, inbox zero, light on the rails, flows in their own key (5)
├── J. Wild bets → flows you write and agents build, trees that run, a skip lane (6)
└── Top 7 to build next → the cheap levers first, then the big ones they feed
```

A brainstorm of what treefy could become, written on 2026-11-27 in full creative mode: wide on purpose, nothing here is decided. Each idea says what it is, why it helps you review what agents write, its size (S one session, M a few, L a round like the web UI's, XL a version like v2) and how wild it is (sane: a known shape; bold: a new habit for you or the agents; wild: may not work, worth a look). The UI round being built now (checked files folding, the dark theme, a lighter tree, smooth resizing, the diff and highlight package, the file tree, back and forward, the legend, a chime per kind) isn't repeated; a few ideas build on it and say so.

The top 7 to build next close the page.

## Moving through a change

The review itself: what comes first, how deep to read, what to fold away, and what you hand back.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| A1 | Pair a reworded node | A reworded node is one step with its changed words lit, not a removed step and an added one | On `3fb05f8` the Wizard walked three nodes twice each; one step per node reads faster | S | sane |
| A2 | Word diff in trees | Inside a changed tree line or section, only the words that changed are lit (builds on this round's diff package) | Agents reword long nodes; finding the one new word in two long lines is slow | S | sane |
| A3 | Trim unchanged context | A node that names an unchanged whole file shows its outline or its symbol, not the file from line 1 | On `3fb05f8` the Wizard showed all of `cli/treefy.ts` for one node; context should be a glance | S | sane |
| A4 | Fold the noise | Import-only edits, renames, formatting, lockfiles and generated files fold to one counted line each | Agents touch many incidental lines; folded, what's left is the change, and the import-only `unexplained` flag goes away | M | sane |
| A5 | Moved code shows as moved | Code cut in one place and pasted in another reads as one move, with only its edits marked | An agent's refactor read as 200 lines removed and 200 added costs minutes for nothing | M | sane |
| A6 | Must-read marks | A node carries a must-read mark (money, data, auth, migrations) as a legend marker; its changes come first and can't be checked in bulk | Review effort follows risk, as v2's open questions proposed | M | sane |
| A7 | Depth dial | One control: skim (flow diffs and flags), read (plus the changes), deep (plus context, tests and callers); must-reads force deep | `3fb05f8` alone has 57 things to check; most agent changes need a skim, and one dial beats retuning settings | M | sane |
| A8 | Verdicts | A change or node gets ✓ fine, ? a question or ✗ wrong, and each ? and ✗ becomes a note to the agent | "I looked" isn't "it's right"; the questions are what the agent needs back | S | sane |
| A9 | Send back in one key | `b` returns the change: your ? and ✗ notes go out as one message, and it shows "returned" until they're resolved | The review's output is a decision; returning should be as fast as checking | S | sane |
| A10 | Since your last look | Reopened, a change shows only what moved since your review, and each resolved note beside the code that answered it | Agents iterate; the second and third rounds should take minutes, not a full re-read | M | sane |
| A11 | Commits as chapters | A branch reads commit by commit, each with its own flow diff, when the agent made tidy commits | A 2,000-line branch reads faster as five short stories than as one long one | M | sane |
| A12 | The agent's flag answers | The Flags view shows the answers the agent gave (saved when it runs `treefy check`); you accept or reject each | The agent knows why it renamed something; you judge instead of writing | S | sane |
| A13 | Re-entry card | Switching to a change opens a ten-second card: the task, the tour's intro, your last notes, what changed since | Each switch between agents' tasks costs a context reload; the card does the reload | S | sane |
| A14 | Room for the tree on a narrow window | Below about 1400 pixels, the root tree folds by itself, or a deep node's badges step aside, so its name never shrinks to a letter | Found in the visual review of 2026-12-13: at a third of a 1,040-pixel window, a node three deep with a flag, a count and a check showed only "s…" (ADR-073 keeps the tree at a third) | S | sane |

## Many agents at once

The work between reviews: which change is next, which are ready, which collide.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| B1 | One inbox | Every change waiting for you, across all your repos, in one list: ready or not, size, flows, flags, doubts, a suggested order | With several agents on several tasks, the first cost is finding what's next; one list ends the hunt | L | bold |
| B2 | Ready signal | An agent marks a change ready (`treefy ready`) once its flags are answered and its tour saved; the inbox chimes | You review only finished work, and never poll agents to see if they're done | S | sane |
| B3 | Fit the queue to your time | Each change gets an estimated review time from its size, risk and how well you know its flows; "30 minutes" picks what fits | Short gaps between other work become real review time | M | bold |
| B4 | Review by flow | All waiting changes that touch one flow, reviewed together: the flow loads once, then each agent's change on it | Three agents touching one flow cost one context load, not three | M | bold |
| B5 | Best of N | Several agents' attempts at one task, side by side on the same flow; pick one, and the others' good parts become notes | Running agents in parallel on one task is cheap; choosing by flow diff beats reading N diffs | M | bold |
| B6 | Collision forecast | Which worktrees touch the same flows, symbols or files right now, before anything merges | Today's `overlap` flag covers tree docs only; a code collision caught early saves a painful merge review | M | bold |
| B7 | Scope fence | A task names the flows it may touch; an edit outside them raises a flag, or a hook asks the agent why | Agents wander into "while I'm here" refactors; a fence shows scope creep before you read it | M | bold |
| B8 | Morning digest | After agents work overnight, one page: what each did as flows changed, flags, readiness, and an order to review in | The day starts from a two-minute plan, not from opening each branch | M | bold |
| B9 | Review a PR by its URL | `treefy review <url>` fetches the PR into a scratch worktree and reviews it like a local branch | Cloud agents and other machines push branches too; v2 listed "PRs that aren't on this machine" | M | sane |
| B10 | Notes that travel | Notes, marks and tours kept in git (notes or a ref of their own) that push and fetch with the branch | A note left on one machine reaches the agent that picks the branch up on another; today they stay in one `.git/treefy` | M | bold |

## A second pair of eyes

Agents on your side of the review, not only on the writing side.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| C1 | Pre-review | A fresh agent reviews the change against its task and flows first, and marks each changed node ✓, ? or ✗ with a reason | You read the ? and ✗ first and skim the ✓; v2 floated it as a second agent's marks | L | bold |
| C2 | Doubts | While it works, the agent records where it guessed (`treefy doubt <file:lines> "why"`); doubts show first, as must-reads | The agent knows where it was unsure; asking costs one skill line and points you at the soft spots | S | sane |
| C3 | The task beside the change | The ask, split into items, each tied to the nodes that answer it; an item with none is "missed", a change under no item "extra" | Missing part of the task and doing extra are agents' two commonest misses; both show at a glance | M | bold |
| C4 | Provenance | Each change carries the agent's own words from when it made it: a hook logs each edit with its session and message | A diff has no intent; the agent's reasoning at that edit answers "why is this here?" without asking | L | bold |
| C5 | Explain under the node | A short, kept explanation per changed node (what changed, why, what could break) from an agent that didn't write it | A plain gloss speeds the first read, and a second agent's words catch the author's blind spots | M | bold |
| C6 | What's missing | An agent lists what the change lacks (an error path, a sibling flow that should have changed, a test) as dashed ghost nodes | Reviewing what's there is easy; absence is where human review misses most | L | bold |
| C7 | Risk radar | Each changed node scored for risk (money, auth, data, concurrency, deleted tests, many callers), shown as heat on the root tree and the Atlas | Inferred risk covers the code nobody has marked must-read yet | M | bold |
| C8 | Tour coverage | The Wizard shows which changes the agent's tour skipped, and plays them as a last chapter | An agent's tour can skip the awkward parts; coverage keeps it honest | S | sane |
| C9 | Tours without asking | With no tour, the server has a headless agent write one, instead of copying a prompt for you to paste | Every review gets a guided path, with no copy and paste | M | bold |
| C10 | Place the loose code | For code no node explains, an agent drafts where it belongs (a new node or an existing one) as a tree diff you send back in one press | Loose code is the slowest to review; a place in the flow turns it into a normal review | M | bold |
| C11 | Quiz me | After a review, three questions on the change ("what happens to an empty batch now?"); you answer in a line, an agent grades | Shows you understood rather than scrolled, and keeps your picture of code you no longer write | M | bold |
| C12 | Ask the flows | A chat beside the review that answers from tree docs first, then code, and lights the nodes it cites | Questions mid-review get answered in place, not in another window | L | bold |
| C13 | Debate | On a risky node, one agent defends the change and another attacks it; you read a five-line verdict | Judging two arguments is faster than finding the flaw yourself | L | wild |
| C14 | Break it | For a changed node, an agent writes inputs meant to break it and runs them as throwaway tests; the results show under the node | Tests the agent's code adversarially without you writing anything | L | wild |

## Agents and their tree docs

How agents write, keep and use the docs your reviews lean on.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| D1 | Guardrail hooks | A hook on Edit and Write hands the agent the nodes that name the file it's about to change; a Stop hook won't let it finish with open flags or no tour | "Read the docs first" and "answer every flag" stop depending on the agent remembering the skill; the change reaches you clean | S | sane |
| D2 | Promote a note to a rule | One press turns a note into a standing rule for the repo's agents (in AGENTS.md or a rules tree doc), with the note as its example | The same review comment stops coming back; you teach once | S | sane |
| D3 | Plan first | The agent commits the flow change before any code; you approve it or leave notes; the final review flags code and nodes that drifted from the plan | A wrong direction is cheap to catch in 20 tree lines and costly in 2,000 code lines; v2 floated it | L | bold |
| D4 | Review budget | Each change gets a budget of things to check; one over it is flagged, and the skill tells agents to split work to fit | Agents optimize for done; a budget makes them optimize for reviewable | S | bold |
| D5 | Pinned decisions | A node's section can hold `Decided: …`; a change to that node raises a `decision` flag that needs your yes | Agents undo decisions they never knew about; a pin makes them visible and protected | M | bold |
| D6 | Truth check | An agent checks each node's words against its code and raises a `mismatch` flag where they disagree | A tree doc that lies costs more than none; your review leans on the docs, so they must be true | L | bold |
| D7 | Doc rot | Nodes whose code changed a lot since the node last did are listed as suspect; an overnight agent refreshes them into a worktree for the morning | Drift gets caught before a review depends on a stale flow | M | sane |
| D8 | Dark code | The share of code no node names, per folder: shaded in Files, counted in the Overview | Unexplained code is where review falls back to raw diffs; it shows where the next tree doc pays off | M | sane |
| D9 | Adopt a repo | `treefy adopt` drafts a root tree and a tree doc per process from the code and its old docs, as one change to review | A repo with no tree docs gets flow-first review in an afternoon; v2 listed "moving existing docs to trees" | L | bold |
| D10 | Tree lint | `treefy lint`: a node too long, a tree too deep or too big, a decision with no failure branch, a leaf with no outcome | Long agent-written trees slow review just as long prose does | S | sane |
| D11 | Exact symbols | Symbols found with a real parser (tree-sitter) where one exists, the heuristic elsewhere | Links decide what shows under each node; a missed symbol (a C# method with an inline attribute, today) puts a change under no node | M | sane |
| D12 | treefy as tools | The plugin serves docs, review, notes and tours as MCP tools instead of CLI paths in the skill | Agents call tools more reliably than they follow shell recipes, so fewer steps get skipped | M | sane |
| D13 | Evergreen tours | Tours that explain a flow, not a change, kept in `docs/tours/` and playable any time | You no longer write the code, so you forget it; a two-minute tour reloads a flow before you review a change to it | S | bold |

## Seeing flows and impact

Where a change sits, how heavy it is, and what it reaches.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| E1 | Blast radius | From a changed node: its symbols' callers, the nodes in other flows that name them, and the cross-links pointing at it, as rings on the Atlas | A change's risk lives in what it touches indirectly; you see which other flows deserve a glance | L | bold |
| E2 | Weighted rails | A node's rail is as thick as the code it explains changed | Where the change's weight sits, at a glance, without opening the Map | S | sane |
| E3 | Minimap | A strip beside a long flow with changed, flagged and reviewed bands; a click jumps | Your place in a 200-line flow, and the next unreviewed part one click away | S | sane |
| E4 | Two trees | The flow before and after side by side, moved nodes joined by lines, for changes that restructure it | A reshuffled flow reads badly as one diff tree and well as two linked ones | M | sane |
| E5 | Time-lapse | A slider through a tree doc's history: the flow grows, and the Atlas morphs as docs come and go | Shows how a flow got here and where it churns, which is where agents keep breaking things | M | bold |
| E6 | Code trees | Under a node, its symbol's call tree, drawn as a treefy tree from the code | When the doc stops at a level, you keep drilling in the same view instead of switching to raw code | L | bold |
| E7 | Live trace | A real run's logs or traces mapped onto the tree: the path a request took lights up, and a changed branch no run reaches is flagged | Shows whether the code you reviewed ever runs, and which branches real use takes | XL | wild |
| E8 | Galaxy | The Atlas as a 3D sky to fly through: flows as star systems, changes glowing, history as orbits | Mostly joy; a big codebase becomes a place you know your way around | L | wild |

## Memory over time

What you reviewed, what you still know, and what you can trust.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| F1 | Review ledger | Every review kept per commit: marks, verdicts, notes, depth and minutes | When a bug shows up, you know whether that change was read, skimmed or trusted; F2 to F5 build on it | M | sane |
| F2 | What you know | Each node shaded by when you last read it closely; changes in faded areas get more context and longer tours | You write no code now, so your picture fades; the app knows where and helps right there | M | bold |
| F3 | Earned trust | Per flow and kind of change, how often agents' changes needed fixes, and the depth it suggests ("the last ten here passed clean: skim") | Review depth follows evidence, not mood | M | bold |
| F4 | Bug backtrace | A bug tied to the commit and nodes it came from, with how that change was reviewed | Tunes must-reads and trust with real misses instead of guesses | M | bold |
| F5 | Does it help? | A local page: time to a confident merge, flags that found real problems, notes per change, week by week | v2's open question "how do we know it helps?" gets numbers | S | sane |
| F6 | Flow changelog | A weekly page of how the flows changed (the merged tree-doc diffs), read in two minutes | Keeps your picture of the codebase current without reading every review | S | sane |
| F7 | Spaced flows | Two questions a day on a flow you haven't looked at in a while | Keeps you able to judge agents' changes in code you no longer write | M | wild |

## Every surface

The CLI, the mod and its pane, VS Code, a terminal UI and the phone.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| G1 | `treefy next` | Prints the next change to review across your worktrees, and opens it in the web app | One command from any terminal to the next thing that needs you | S | sane |
| G2 | Status line | Claude Code's status line shows "3 to review · 2 notes open" for the repo | The queue stays in view while you work with agents | S | sane |
| G3 | Keep this tree | A tree in a reply gets "Save as tree doc": the explanation becomes a doc, attached under the root | Flows agents explain in chat stop evaporating; later reviews use them | S | sane |
| G4 | Reply vs doc | When Claude draws a flow that has a tree doc, the mod shows where its tree differs from the doc | Catches an agent working from a wrong picture of the flow before it writes the code | M | bold |
| G5 | Talk to the agent from the review | Ask Claude sends the question to the session working in that worktree and shows the reply in place, instead of copying a draft | The review loop becomes a conversation where the code is, not copy and paste across windows | L | bold |
| G6 | One review UI | The web app becomes the one review; the pane shrinks to a launcher and a small queue | Two review UIs means every feature twice; the web app already does more, and the pane was never tried live | S | bold |
| G7 | Open in editor | Every code line and node opens in VS Code at that line | When a change needs more context than the panel shows, it's one click, not a search | S | sane |
| G8 | Flow in the editor | The VS Code extension shows the nodes that name the open file: a side view, CodeLens over symbols, the flow path on hover | While you read code, its flow is a glance away | M | sane |
| G9 | Live review | The review refreshes as the agent writes, and your notes reach it mid-task | You steer a long task early instead of reviewing the finished wrong thing | M | bold |
| G10 | TUI review | `treefy review --tui`: the four panels in a terminal, marks shared with the web app | Review over ssh, on any machine with no browser; v2 listed a TUI | L | bold |
| G11 | Phone review | The inbox and verdicts on a phone, through a tunnel you set up (the server stays on 127.0.0.1): swipe right ✓, left to send back, up for ? | Short changes fit idle minutes and don't need a desk | M | wild |
| G12 | A newer treefy, said in the app | The app tells you a release newer than the one running is out, with the one line that installs it | Each release is installed by hand; a quiet note saves looking it up | S | sane |
| G13 | `treefy pr` | One verb for a PR: its body from `treefy review --body`, `treefy check` on it, `gh pr create`, and its changed files under the body (round 10, ADR-115) | An agent's PR is four commands it must remember in order; one can't be half done | S | sane |
| G14 | `treefy tour --draft` | A tour's skeleton from the review: a step per flow the change touches and per file no node explains, each with its `at:`, for the agent to fill in (round 10, ADR-115) | The tour starts from what the change holds, so no part of it goes unwalked | S | sane |

## Sharing a review

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| H1 | Share this review | One HTML page of one change as you saw it (your marks, verdicts and notes), ready to publish as a private link; since 2026-12-13, a press away: `apps/local/snapshot.ts` already builds such a page for the previews | Shows a teammate, or your future self, what you checked and why | S | sane |
| H2 | Post to GitHub | Your verdicts and notes posted as one GitHub review with inline comments, after you confirm; the review session's notes too, raised again on 2026-12-13 | Work that needs a GitHub trail gets one without retyping the review | M | sane |
| H3 | Reviewer's tour | Your path through a review (order, time, notes) saved as a tour someone else can play | Shows a colleague, or a reviewer agent, how you review | M | bold |
| H4 | Review profile | Your verdicts, rules and returned changes distilled into a profile the pre-review agent (C1) reads | The pre-review learns what you care about, so its ✓ means more | M | bold |
| H5 | Listen to the change | The tour read aloud while the flow plays a node at a time | A first pass on a walk; you sit down already knowing the story | M | wild |

## I. Delight

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| I1 | The review tree grows | Each reviewed change grows a leaf on a tree in the Overview; a day that ends with an empty inbox grows a ring | Review is a chore; a small, quiet reward keeps the queue short | S | bold |
| I2 | Inbox zero | The last waiting change done: a short moment with the long chord, a leaf or two falling, and the day's numbers | Closing the loop should feel like something | S | sane |
| I3 | Light on the rails | On a check, the change folds into its node and light runs up the rails to the root, filling each ancestor's ring | You see the check land, and how close the flow is to done | S | sane |
| I4 | Streaks | Days in a row with nothing in the queue older than a day; a calm counter, no guilt when it breaks | A nudge toward small, frequent reviews, which agents' output needs | S | bold |
| I5 | Flows in their own key | Each flow gets a musical key; its checks chime in that key, and finishing it plays its motif (builds on this round's chime per kind) | Your ear knows which flow you're in, and a finished flow sounds like itself | S | wild |

## J. Wild bets

The far end: each could change what reviewing means.

| # | Idea | What it is | Why it helps | Size | Wildness |
| --- | --- | --- | --- | --- | --- |
| J1 | Flow-first development | You edit a tree doc in the app ("3. retry once on timeout"), an agent implements exactly that diff, and the review checks the code against your nodes | Your job becomes designing flows and checking them, never reading raw code first | XL | wild |
| J2 | Executable trees | Each node's outcome becomes a test skeleton, and nodes show red or green from the last run | A flow that runs can't lie, and review checks green nodes | XL | wild |
| J3 | Behavior diff | The old and new code run on recorded inputs, and each node shows what its outcomes did differently | You review what changed in behavior, not in lines | XL | wild |
| J4 | Skip lane | Changes that are low-risk, flag-free, pre-reviewed ✓, tested and in trusted flows merge without you; one in five gets a spot check later | v2's problem says some changes can be left to an agent completely; this makes it a rule, not a hope | L | wild |
| J5 | Voice review | You talk while you review: "fine", "send back: a batch of one isn't handled" become marks and notes | Hands-free review on a walk, with the phone | M | wild |
| J6 | Watch the agents work | The Atlas shows where each running agent is editing right now, live from hooks | The whole fleet's work on one map, and an agent wandering off its task stands out | L | wild |

## Top 7 to build next

In order: the cheap levers that improve every review first, then the big ones they feed.

| # | Idea | Size | Why now |
| --- | --- | --- | --- |
| 1 | D1 Guardrail hooks | S | The cheapest lever: every change arrives with its docs read and updated, its flags answered and a tour, so everything after starts from good data |
| 2 | C2 Doubts | S | One skill line and a small store tell you where the agent guessed, and those parts get read first |
| 3 | A10 Since your last look | M | Every review with an agent runs two or three rounds; this makes the later ones take minutes |
| 4 | D2 Promote a note to a rule | S | Each comment you promote is one you never write again, and the saving compounds |
| 5 | C1 Pre-review | L | The biggest cut in reading time: a fresh agent's ✓ ? ✗, fed by doubts and the tour, sends you to the doubtful parts and lets the ✓ get a skim |
| 6 | B1 One inbox | L | With several agents running, finding the next ready change is a cost of its own; one ordered list with B2's ready signal ends it |
| 7 | D3 Plan first | L | Approving twenty lines of flow before the code exists catches a wrong direction at its cheapest, and the drift check reuses `docDiff` |
