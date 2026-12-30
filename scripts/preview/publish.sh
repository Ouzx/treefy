#!/usr/bin/env bash
# The preview's snapshots, rebuilt and uploaded at each release: every sample repo snapshotted with treefy's own builder
# (apps/local/snapshot.ts), checked for anything of this machine, then put in R2 as `treefy-media/previews/<repo>.html`,
# which https://treefy.ouzx.me/try/<repo> serves. The repos named by --try go in one page together, `previews/try.html`, which
# /try itself serves: the hero's Try, its repos switched inside the app. The upload purges the cached preview pages by itself
# (the bucket's event notification for `previews/`, see docs/operations.md); a new repo is a new sample, with no code.
#
# --notes has each page hold its review sessions' notes too, which it leaves out unless told: they are published with it.
#
#   scripts/preview/publish.sh [--no-upload] [--notes] [--try <repo>]... <out-dir> <repo>...
set -euo pipefail
cd "$(dirname "$0")/../.."

usage="usage: scripts/preview/publish.sh [--no-upload] [--notes] [--try <repo>]... <out-dir> <repo>..."
upload=1
together=()
held=()
while [[ ${1:-} == --* ]]; do
  case $1 in
    --no-upload) upload=0; shift ;;
    --notes) held+=(--notes); shift ;;
    --try) together+=("${2:?$usage}"); shift 2 ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
out=${1:?$usage}
shift
(($#)) || { echo "$usage" >&2; exit 2; }
mkdir -p "$out"
out=$(realpath "$out")

# publish <name> <repo>...: one page holding the repos, checked, then uploaded as previews/<name>.html
publish() {
  local name=$1 file="$out/$1.html"
  shift
  bun apps/local/snapshot.ts --out "$file" "${held[@]}" "$@"
  # Nothing of this machine: no home or temp folder, no token (GitHub, Resend), no secret's value.
  # (treefy's own CI workflow holds a made-up BETTER_AUTH_SECRET, the one value let through)
  leak=$(grep -oE "$HOME|/tmp/|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|re_[A-Za-z0-9]{24,}|BETTER_AUTH_SECRET=[A-Za-z0-9_+/=-]{8,}" "$file" || true)
  if [[ -n $(grep -vxF "BETTER_AUTH_SECRET=ci-only-secret-ci-only-secret-0000" <<<"$leak") ]]; then
    echo "treefy: $file holds a path or a secret of this machine; not uploaded" >&2
    exit 1
  fi
  echo "$name: $(du -h "$file" | cut -f1)"
  if ((upload)); then
    pnpm --filter @orkide/api exec cf r2 objects put "previews/$name.html" --bucket-name treefy-media \
      --file "$file" --content-type "text/html; charset=utf-8"
  fi
}

# A sample's name is its clone's folder, which /try/<name> takes only in this shape: checked before anything is built
name() { basename "$(git -C "$1" rev-parse --show-toplevel)"; }
for repo in "$@"; do
  if [[ ! $(name "$repo") =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
    echo "treefy: $(name "$repo") isn't a sample's name (a-z, 0-9 and -, a letter or digit first): /try/ would be a 404; nothing built" >&2
    exit 1
  fi
done

pnpm --filter @treefy/local build
for repo in "$@"; do
  publish "$(name "$repo")" "$repo"
done
if ((${#together[@]})); then
  publish try "${together[@]}"
fi
