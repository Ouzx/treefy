# Before a commit and a push

```tree
Legend: ① must read
Commit checks: git hooks format and lint what is staged, check the message, and keep a push from leaving without passing types and tests
├── 1. Installed → `pnpm install` runs `lefthook install`, which wires the hooks → ./lefthook.yml
├── 2. pre-commit → the staged files are fixed by Ultracite (oxlint and oxfmt, `.astro` included, no Prettier) → ./.lintstagedrc.json
│   ├── The lint rules → Ultracite's presets, with the project's own exceptions each carrying a reason → ./oxlint.config.ts
│   ├── The formatter → Oxfmt, with Tailwind class sorting read from the skin's stylesheet; it ignores the tree docs, which it would rewrite → ./oxfmt.config.ts
│   └── Re-run the tests → a few autofixes change semantics (`sort-keys` on ordering objects, shared mock responses)
├── 3. commit-msg → Conventional Commits, scoped by workspace package name or `agents`, `ci`, `deps`, `docs`, `release`, `repo` → ./commitlint.config.ts
│   └── The prompt → `pnpm commit` asks the same, through cz-git
├── 4. ① pre-push → typecheck and test everything, replaying cached results → ./lefthook.yml
└── 5. The same checks run on CI, and a pull request lists what to confirm ← see [[docs/flows/ci-deploy]] → .github/pull_request_template.md
```

## pre-commit

`pnpm check` is `ultracite check`; `pnpm fix` is `ultracite fix`.

## commit-msg

The scopes are computed from the workspace's package names, so a new package is a valid scope without edits.
