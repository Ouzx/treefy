#!/bin/sh
# The local app's look and speed, from the pre-push hook (lefthook.yml, ADR-114), and only where they can run: with no Chromium for
# Playwright (the phone dev box) or no baselines yet, it says so and lets the push go. Turbo keeps what passed, so a push that changes
# nothing the app is made of runs neither.
# From a linked worktree git gives the hook that worktree's git folder and index: the sample's git calls in a folder of their own
# would commit onto its branch
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
if ! (cd apps/local && node -e 'const p=require("@playwright/test").chromium.executablePath(); process.exit(require("node:fs").existsSync(p)?0:1)') 2>/dev/null; then
  echo "app checks: skipped, no Chromium for Playwright here (pnpm exec playwright install chromium)"
  exit 0
fi
if ! ls apps/local/e2e/.shots/*.png >/dev/null 2>&1; then
  echo "app checks: skipped, no baselines yet (pnpm --filter @treefy/local test:visual --update-snapshots records them)"
  exit 0
fi
# The look first, its tests side by side; then the speed alone, as it measures time. Both run, whatever the first says
failed=0
for checks in test:visual test:speed; do
  pnpm exec turbo run "$checks" --output-logs=errors-only || failed=1
done
exit $failed
