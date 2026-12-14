#!/bin/sh
# The local app's look and speed, from the pre-push hook (lefthook.yml, ADR-114): only when what's pushed changes what the app is
# built from (apps/local, the look's tokens, the core), and only where they can run. With no Chromium for Playwright (the phone dev
# box) or no baselines yet, it says so and lets the push go.
set -e
# From a linked worktree git gives the hook that worktree's git folder and index: the sample's git calls in a folder of their own
# would commit onto its branch
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
base=$(git rev-parse -q --verify '@{push}' 2>/dev/null || git rev-parse -q --verify origin/main 2>/dev/null || true)
if [ -n "$base" ] && [ -z "$(git diff --name-only "$base" HEAD -- apps/local packages/look packages/core)" ]; then
  echo "app checks: nothing pushed changes apps/local, packages/look or packages/core"
  exit 0
fi
cd apps/local
if ! node -e 'const p=require("@playwright/test").chromium.executablePath(); process.exit(require("node:fs").existsSync(p)?0:1)' 2>/dev/null; then
  echo "app checks: skipped, no Chromium for Playwright here (pnpm exec playwright install chromium)"
  exit 0
fi
if ! ls e2e/.shots/*.png >/dev/null 2>&1; then
  echo "app checks: skipped, no baselines yet (pnpm --filter @treefy/local test:visual --update-snapshots records them)"
  exit 0
fi
# test:visual and test:speed in one run, so the sample and the build are made once
pnpm exec playwright test -c e2e/playwright.config.ts visual speed
