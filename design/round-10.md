# Round 10: the owner's review of v0.28.0

```tree
Round 10: the owner's review of v0.28.0, agreed 2026-12-14, built in one go and shipped as v0.29.0
├── 1. Bugs and polish → done on 2026-12-14: the popover, the dashes, the header, the loading state, the triple backtick, the Shift+S jump
│     and treefy on git 2.43: an absorbed submodule's checkout, a date's UTC as Z
├── 2. Keys for one hand → done on 2026-12-14: Alt+W/S open lines, Shift+W/S scroll the side the keys are on, the arrows always the right side
│     the flows move to Alt+Q/E; a new session on Alt+N too; F4 shows or hides the session, from its text box too
├── 3. The session panel → done on 2026-12-14: renamed by a double-click on its name (never F2), a sent note edited back to a draft, resized from its edges
├── 4. Reading the code → done on 2026-12-14: the whole file by default, a minimap for long files, one press opens a whole gap, your agent's marks coloured by call
├── 5. Find → done on 2026-12-14: matches lit in the code on the page, and a selection's other matches lit, as VS Code does
├── 6. GitHub → done on 2026-12-14: the verdict sent with gh pr review, asked each time by default; a file checked whole marked Viewed
├── 7. Hooks heavy, CI light → done on 2026-12-14: pre-push runs what CI ran, a commit-msg gate on flags, coverage with thresholds; CI one backstop job
├── 8. Your agent's tools → done on 2026-12-14: open notes handed over when a session starts; treefy next, what to do now
├── 9. The site → done on 2026-12-14: a line on the reading polish under Diff; the /try previews rebuilt on the owner's PC after the round
└── How it's built → test first, tree docs through the verbs, every check before each push, one release at the end: v0.29.0 on 2026-12-14
      installing it on the owner's PC, the workspace's pointer and the /try previews wait for the owner's machine
```

## Bugs and polish

Each one a failing test first where it is logic, a visual check where it is look.

- **Your agent's call popover overflows** (Review and the Wizard, near the footer): opened, it flips upward or keeps inside the window at once, not after a scroll (apps/local/app/shared/AgentCall.tsx).
- **The agent's purple dashed edge vanishes against the blue rail** of a picked hunk or card: draw the agent's edge clear of the blue line, both visible, in light and dark.
- **Review's header**: its left part (the change's title and facts) and right part (GitHub, the verdict, the progress, the tabs) align to the top, not the middle.
- **Loading**: a project opened shows that it is loading; the change switcher says "Loading PRs…" with a spinner until gh answers, then lists them, or says there are none. Today it says "No other branch" while it waits, which reads as no PRs.
- **The triple backtick** opens the box at `prs:` and types one backtick instead of turning it to `projects:`. Likely the third key lands before the caret moves to the end of `prs: `: handle it on the key, not on the field's text, and test three backticks typed within 400 ms.
- **Shift+S (now Alt+S, see Keys) opening lines below** scrolls the view to the first line opened: the view stays where it was, the lines opening under it. The same for opening above: what was in view stays in view.

## Keys for one hand

The owner reviews with the left hand on W A S D. The keys after this round (apps/local/app/shared/keys.ts#KEYS, the Help's shortcuts, the tours, README's keys table and the landing's motions where they name them):

| Keys | Do |
| --- | --- |
| Alt+W / Alt+S | open the lines above / below the picked change, the whole gap at once (they were the flows') |
| Shift+W / Shift+S | scroll the side the keys are on, as the arrows did (they opened lines) |
| ↑ / ↓ | always scroll the right side: Review's changes, the Wizard's cards, Diff's cards, whatever side the keys are on |
| Alt+Q / Alt+E | the flow before / after (they were Alt+W/S) |
| Alt+N | a new review session, beside Alt+T, which stays: Ctrl+N and Ctrl+Shift+N are Chrome's own, which no page sees (ADR-045) |
| F4 | shows or hides the review session, as T does, from inside its text box too |

Check every key for a clash with the ones already there (the keys' tests list them all) and with what Chrome keeps. An ADR (ADR-111) records the left-hand model, with updates on ADR-094 and ADR-098 where they assigned these keys.

## The session panel

- **Rename a session**: a double-click on its name turns it into a field; Enter keeps it, Esc leaves it. Never F2. Kept in the session's file (apps/local/shared/notes.ts), shown in the list and the panel; `treefy notes --sessions` shows the name.
- **Edit a sent note**: a sent note can go back to the composer as a draft, its words and places as they were, and be sent again. If the agent has read it since (it ran `treefy notes` after the note was sent), the note is marked edited, so `treefy notes` hands it over again; a note the agent resolved can't go back, it gets a new note instead.
- **Resize** the floating panel from its top-left corner and its left and top edges, its size kept in the browser, within the window.

## Reading the code

- **The whole file by default.** A new setting, "Unchanged lines": whole file (default) or around the changes. With whole file, a card shows the file's whole text after the change with the changes in it, old beside new too; the gaps and their rows go. Lines draw only near the view (VList), so the 7,000-line speed check must still pass.
- **One press opens a whole gap.** With "around the changes", a gap's row or Alt+W/S opens all of it, never twenty at a time.
- **A minimap**, a setting on by default: a thin strip at a long card's right edge, the file's changes and your agent's marks on it, the view's place drawn, a click or drag jumping there. Shown only for a file longer than about two screens of lines.
- **Your agent's marks coloured by call**: ✓ keeps the agent's orchid; ? is amber and ✗ red, each still the dashed square with the spark, so a mark never reads as your round check (an update on ADR-079 and ADR-083). Check the contrast in both themes (4.5:1 text, 3:1 icons).

## Find

- **Matches lit on the page**: Ctrl+F's matches lit in the code the page shows (Review's and Diff's cards, Files), the current one stronger, as in VS Code; its list stays as it is.
- **A selection's other matches lit**: selecting text in code lights every other place that text appears in the code on screen, after a short pause, two characters or more, whitespace alone never; it goes when the selection does.

## GitHub

For a PR's change only; a branch, worktree or commit has nothing on GitHub.

- **The verdict**: Approve runs `gh pr review <n> --approve`, Request changes `gh pr review <n> --request-changes --body <words>`. A setting, "Send my verdict to GitHub": ask each time (default), always, never. Asking shows what will be posted, under the owner's name, with a field for the words Request changes needs (from the session's open notes when there are any); Esc posts nothing. A verdict taken back says it can't be taken back on GitHub. gh's failure is said, the verdict kept here.
- **Viewed**: a file whose every change is checked is marked Viewed on GitHub (the GraphQL `markFileAsViewed` mutation through `gh api graphql`), and unmarked when one is unchecked (`unmarkFileAsViewed`). On by default, a setting off; Viewed is the reviewer's own, so nobody is told.
- Tests with a fake gh, as the PR tests have it; never the owner's real repos. ADR-113.

## Hooks heavy, CI light

The owner wants CI as light as it can be and the repo guarded by git hooks, the heavy work local and automatic, never left to an agent's initiative.

- **pre-push** (lefthook.yml) runs what CI ran: `pnpm check`, `pnpm exec sherif`, the i18n build then `pnpm exec knip`, `pnpm typecheck`, `pnpm test` with coverage, `pnpm build`, `pnpm size`; and, when apps/local changed, `test:visual` and `test:speed`. Where those can't run (no Chromium, as on the phone dev box, or no baselines yet) it says so and goes on. Turbo's cache keeps a repeat fast.
- **commit-msg**: `treefy review` on what the commit holds, and the commit refused while a flag is neither fixed nor answered in its message under a "Flags answered:" paragraph naming the flag's place (a doc › node, or a file). A verb or an option for it in the CLI (`treefy check --commit <file>` or the like), tested; the rule in CLAUDE.md made automatic.
- **Coverage**: the tests run on Vitest, so its coverage (`@vitest/coverage-v8`, added through the catalog), with thresholds per treefy package (core, cli, local) set just under today's numbers, raised as they rise; run in pre-push.
- **CI**: one backstop job, a clean install, build and test, for a hook skipped with --no-verify; the release workflow stays. ADR-114, with CLAUDE.md's rules on what runs where updated.

## Your agent's tools

Automatic first, so nothing waits on an agent remembering.

- **Open notes at a session's start**: the plugin's mod, on a session's start in a repo with treefy's store, runs the installed treefy (`treefy notes`) and hands the open notes to the agent, said once; none, nothing said. Tested with the mod's tests (`pnpm test:mod`).
- **`treefy next`**: one call for what to do now in the change where it runs, a line each: the open notes, the flags neither fixed nor answered, the doubts, and what `treefy ready` would list, each with the command that settles it; `--json` too, and an MCP tool `next`. The skill names it where it says to start work.
- Later, in design/ideas.md: `treefy pr`, one verb for a PR's body, check, create and files; `treefy tour --draft`, a tour's skeleton from the review. ADR-115.

## The site

- Under the landing's Diff section, a line, in the voice there: the app is made for reading code, its scale, line height, fonts, colours, diff colours, blur and sounds tuned for a review (packages/i18n/messages/en.json, apps/web/src/modules/landing/Diff.astro).
- The online /try previews are rebuilt and uploaded after the round on the owner's PC, where the site's storage keys are: not in the cloud.

## How it's built

For the session that builds it, in the cloud (Ouzx/treefy, main):

- Read CLAUDE.md first; its rules hold. Commit straight to main, Conventional Commits, headers under 100 characters, each ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Test first: each rule a failing test, seen failing, then the code.
- Tree docs only through the verbs: `bun apps/cli/treefy.ts doc edit <path>` (the tree on stdin), `section set <path>#<label>`, `doc add`. Read the docs that name a file before changing it; `bun apps/cli/treefy.ts review` lists no flags before a commit, or only doc-only ones answered in its message.
- Before each push, every CI step passes here: `pnpm check`, `pnpm exec sherif`, `pnpm --filter @orkide/i18n build` then `pnpm exec knip`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm size`. Never skip the pre-push hook. If it fails on a test that depends on git's version (Ubuntu 24.04's git 2.43 failed two core tests before), that is treefy not working on that git: fix it, test first.
- The visual checks: install Playwright's Chromium, record baselines on main before any change (`pnpm --filter @treefy/local test:visual --update-snapshots` after `pnpm build`), then check against them; only the views this round changes may differ, and each difference looked at.
- Nothing from the owner's work projects: samples are made up.
- At the end: v0.29.0 released as the earlier releases were (the version in package.json, apps/cli/package.json and .claude-plugin/plugin.json, design/handoff.md and design/plan.md through the verbs, a `chore(release): 0.29.0` commit, tag v0.29.0 on that commit in the same chain, push), the release workflow and CI checked green. Installing it on the owner's PC and the workspace's pointer wait for the owner's machine.
- A report at the end: what was built, the checks, what is left, and anything decided along the way.
