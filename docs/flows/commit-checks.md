# Before a commit and a push

```tree
Legend: ① must read
Commit checks: git hooks format and lint what is staged, check the message and the flags of what it holds, and run CI's steps before a push leaves (ADR-114)
├── 1. Installed → `pnpm install` runs `lefthook install`, which wires the hooks → ./lefthook.yml
├── 2. pre-commit → the staged files are fixed by Ultracite (oxlint and oxfmt, `.astro` included, no Prettier) → ./.lintstagedrc.json
│   ├── The lint rules → Ultracite's presets, with the project's own exceptions each carrying a reason → ./oxlint.config.ts
│   ├── The formatter → Oxfmt, with Tailwind class sorting read from the skin's stylesheet; it ignores the tree docs, which it would rewrite → ./oxfmt.config.ts
│   └── Re-run the tests → a few autofixes change semantics (`sort-keys` on ordering objects, shared mock responses)
├── 3. commit-msg → Conventional Commits, scoped by workspace package name or `agents`, `ci`, `deps`, `docs`, `release`, `repo` → ./commitlint.config.ts
│   ├── The prompt → `pnpm commit` asks the same, through cz-git
│   └── treefy's flags → what's staged, reviewed as the commit it makes, each flag fixed or answered under "Flags answered:" in the message, else refused → apps/cli/verbs/commit.ts#commitFlags ← see [[docs/pr]]
├── 4. ① pre-push → what CI ran, every step whatever failed before it, so one run names all there is to fix, Turbo replaying what passed; `pnpm checks` runs it by hand (ADR-145) → ./lefthook.yml
│   ├── Lint, the catalog, knip, typecheck, the treefy packages' tests with coverage and thresholds, build, size
│   ├── The app's look and speed → again only when what the app is built from changed since they passed: the look on several workers, each its own server, then the speed alone; no Chromium or no baselines, it says so and goes on → ./scripts/app-checks.sh, apps/local/e2e/test.ts#test
│   └── The plugin's mod → its tests, then a typecheck against the core and Claude Code's declarations where a copy is here; no claude, it says so and goes on → ./scripts/mod-checks.sh
└── 5. CI a backstop for a hook skipped, and a pull request lists what to confirm ← see [[docs/flows/ci-deploy]] → .github/workflows/ci.yml, .github/pull_request_template.md
```

## pre-commit

`pnpm check` is `ultracite check`; `pnpm fix` is `ultracite fix`.

## commit-msg

The scopes are computed from the workspace's package names, so a new package is a valid scope without edits. Then `bun apps/cli/treefy.ts check --commit <message file>` reviews what's staged as the commit it makes (`git write-tree`, then `git commit-tree` on HEAD), every flag of it, so a doc the commit leaves alone is flagged when the commit breaks its reference, and refuses it while a flag is neither fixed nor answered: a "Flags answered:" paragraph in the message, a line each naming the flag's place before its `: ` and why (ADR-114). The message is read as git keeps it, its comment lines and what follows `git commit -v`'s scissors line left out. The review's git calls run without the hook's `GIT_DIR`, `GIT_INDEX_FILE` and `GIT_WORK_TREE`, so another worktree is read as it is. A merge's commit goes through.

## pre-push

The steps CI ran, here, the messages first, as the lint reads their generated module and a string just added must be in it: the i18n build, then `pnpm check`, `pnpm exec sherif`, `pnpm exec knip`, typecheck, the tests (the treefy packages with coverage and thresholds) and the build in one `turbo run`, `pnpm size`. Each runs whatever the one before said, so one run names every failure (ADR-145); Turbo replays what passed, so a repeat is quick. `pnpm checks` is the same run by hand: run it once the last edit is made, fix all it names, then push. Then the local app's look, `test:visual`, on several workers side by side, each with its own sample and server, and its speed, `test:speed`, alone after it, as it measures time; both are Turbo's too, so they run again only when what the app is built from changed since they passed (`apps/local`, `packages/look`, `packages/core`, the baselines). With no Chromium for Playwright, as on the phone dev box, or no baselines yet, it says so and lets the push go. It unsets git's `GIT_DIR`, `GIT_INDEX_FILE` and `GIT_WORK_TREE` first: from a linked worktree git hands the hook that worktree's git folder, and the sample's git calls would commit onto its branch. Then the plugin's mod: its tests (`pnpm test:mod`), and a typecheck of `mod/` against the core and Claude Code's declarations of its API, so a change to the core can't break the plugin with every other check green. No command prints those declarations: the newest copy here is used, laid in `.claude-plugin/types/` by a session that loads the repo as a plugin folder (`--plugin-dir .`), or in the plugin-authoring skill's folder as that skill loads. With no claude it says so and lets the push go; with no copy, it says so after the tests. Never skip it with `--no-verify`: CI's one job is only a backstop (ADR-114).
