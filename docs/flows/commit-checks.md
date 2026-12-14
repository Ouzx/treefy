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
│   └── treefy's flags → what the commit holds, each flag fixed or answered under "Flags answered:" in the message, else refused → apps/cli/verbs/commit.ts#commitFlags ← see [[docs/pr]]
├── 4. ① pre-push → what CI ran, in its order, stopping at the first that fails, Turbo replaying cached results → ./lefthook.yml
│   ├── Lint, the catalog, knip, typecheck, the treefy packages' tests with coverage and thresholds, build, size
│   └── The app's look and speed → only when what's pushed changes apps/local; no Chromium or no baselines, it says so and goes on → ./scripts/app-checks.sh
└── 5. CI a backstop for a hook skipped, and a pull request lists what to confirm ← see [[docs/flows/ci-deploy]] → .github/workflows/ci.yml, .github/pull_request_template.md
```

## pre-commit

`pnpm check` is `ultracite check`; `pnpm fix` is `ultracite fix`.

## commit-msg

The scopes are computed from the workspace's package names, so a new package is a valid scope without edits. Then `bun apps/cli/treefy.ts check --commit <message file>` reviews what the commit holds and refuses it while a flag on a staged file or doc is neither fixed nor answered: a "Flags answered:" paragraph in the message, a line each naming the flag's place and why (ADR-114). A merge's commit goes through.

## pre-push

The steps CI ran, here: `pnpm check`, `pnpm exec sherif`, the i18n build then `pnpm exec knip`, `turbo run typecheck`, `turbo run test` (the treefy packages with coverage and thresholds), `turbo run build`, `pnpm size`, in that order, stopping at the first that fails; Turbo replays what it cached, so a repeat is quick. Then the local app's look and speed, `test:visual` and `test:speed`, when what's pushed changes `apps/local`; with no Chromium for Playwright, as on the phone dev box, or no baselines yet, it says so and lets the push go. Never skip it with `--no-verify`: CI's one job is only a backstop (ADR-114).
