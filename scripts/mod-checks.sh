#!/bin/sh
# The plugin's mod, from the pre-push hook (lefthook.yml): its tests through claude plugin test, then a typecheck of mod/ against the
# core and Claude Code's declarations of its API, so a change to the core can't break the plugin with every other check green.
# With no claude it says so and lets the push go; with no copy of those declarations here, it says so after the tests.
set -e
if ! command -v claude >/dev/null 2>&1; then
  echo "mod checks: skipped, no claude command here"
  exit 0
fi
pnpm test:mod
# No command prints the declarations: Claude Code lays them beside a mod it hot-reloads (here, a session that loads the repo as a
# plugin folder), and in its plugin-authoring skill's folder as that skill loads. The newest copy here
types=$(ls -t .claude-plugin/types/claude-code/index.d.ts "${TMPDIR:-/tmp}/claude-$(id -u)"/bundled-skills/*/*/plugin-authoring/types/claude-code.d.ts 2>/dev/null | head -n 1)
if [ -z "$types" ]; then
  echo "mod checks: typecheck skipped, no copy of Claude Code's declarations here (a session with --plugin-dir . lays them in .claude-plugin/types)"
  exit 0
fi
# The options Claude Code gives a hooks module (the declarations' header)
config=$(mktemp -d)
trap 'rm -rf "$config"' EXIT
cat >"$config/tsconfig.json" <<EOF
{
  "compilerOptions": {
    "target": "es2023", "lib": ["es2023"], "types": [],
    "module": "esnext", "moduleResolution": "bundler",
    "strict": true, "noUncheckedIndexedAccess": true, "noEmit": true, "skipLibCheck": true,
    "jsx": "react", "jsxFactory": "h", "jsxFragmentFactory": "Fragment"
  },
  "include": ["$types", "$PWD/mod"]
}
EOF
pnpm exec tsc -p "$config"
