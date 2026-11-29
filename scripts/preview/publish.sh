#!/usr/bin/env bash
# The preview's snapshots, rebuilt and uploaded at each release: every sample repo snapshotted with treefy's own builder
# (apps/local/snapshot.ts), checked for anything of this machine, then put in R2 as `treefy-media/previews/<repo>.html`,
# which https://treefy.ouzx.me/try/<repo> serves. The upload purges the cached preview pages by itself (the bucket's event
# notification for `previews/`, see docs/operations.md); a new repo is a new sample, with no code.
#
#   scripts/preview/publish.sh [--no-upload] <out-dir> <repo>...
set -euo pipefail
cd "$(dirname "$0")/../.."

usage="usage: scripts/preview/publish.sh [--no-upload] <out-dir> <repo>..."
upload=1
if [[ ${1:-} == --no-upload ]]; then
  upload=0
  shift
fi
out=${1:?$usage}
shift
(($#)) || { echo "$usage" >&2; exit 2; }
mkdir -p "$out"
out=$(realpath "$out")

pnpm --filter @treefy/local build
for repo in "$@"; do
  name=$(basename "$(git -C "$repo" rev-parse --show-toplevel)")
  file="$out/$name.html"
  bun apps/local/snapshot.ts --out "$file" "$repo"
  # Nothing of this machine: no home or temp folder, no token (GitHub, Resend), no secret's value.
  if grep -qE "$HOME|/tmp/|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|re_[A-Za-z0-9]{24,}|BETTER_AUTH_SECRET=[^\\\"]" "$file"; then
    echo "treefy: $file holds a path or a secret of this machine; not uploaded" >&2
    exit 1
  fi
  echo "$name: $(du -h "$file" | cut -f1)"
  if ((upload)); then
    pnpm --filter @orkide/api exec wrangler r2 object put "treefy-media/previews/$name.html" \
      --remote --file "$file" --content-type "text/html; charset=utf-8"
  fi
done
