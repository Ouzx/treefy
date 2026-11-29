#!/bin/sh
# Installs the treefy CLI: the binary for this OS and CPU from GitHub Releases, its checksum checked, into ~/.local/bin.
#
#   curl -fsSL https://treefy.ouzx.me/install.sh | sh
#
# TREEFY_VERSION  a version to install, as 0.1.0 (the latest release by default)
# TREEFY_INSTALL  the folder to install into (default: $HOME/.local/bin)
# TREEFY_BASE_URL where the files are, instead of GitHub's (for tests)
set -eu

say() { printf 'treefy: %s\n' "$*" >&2; }
die() { say "$*"; exit 1; }

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=macos ;;
  MINGW* | MSYS* | CYGWIN* | Windows_NT)
    die "this installs on Linux and macOS; on Windows, download treefy-cli-windows-x64.exe from https://github.com/Ouzx/treefy/releases/latest" ;;
  *) die "no treefy binary for $(uname -s); releases cover Linux, macOS and Windows: https://github.com/Ouzx/treefy/releases/latest" ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) die "no treefy binary for the $(uname -m) CPU; releases cover x64 and arm64" ;;
esac

if [ -n "${TREEFY_BASE_URL:-}" ]; then
  base=$TREEFY_BASE_URL
elif [ -n "${TREEFY_VERSION:-}" ]; then
  base=https://github.com/Ouzx/treefy/releases/download/v${TREEFY_VERSION#v}
else
  base=https://github.com/Ouzx/treefy/releases/latest/download
fi
base=${base%/}

name=treefy-cli-$os-$arch
dir=${TREEFY_INSTALL:-$HOME/.local/bin}

get() { # get <url> <file>
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$2" "$1"
  else
    die "needs curl or wget"
  fi
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d ' ' -f 1
  else
    die "needs sha256sum or shasum to check the download"
  fi
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM

say "downloading $name from $base"
get "$base/$name" "$tmp/$name" || die "could not download $base/$name"
get "$base/SHA256SUMS" "$tmp/SHA256SUMS" || die "could not download $base/SHA256SUMS"

want=$(awk -v n="$name" '$2 == n || $2 == "*" n { print $1; exit }' "$tmp/SHA256SUMS")
[ -n "$want" ] || die "SHA256SUMS has no checksum for $name"
have=$(sha256 "$tmp/$name")
[ "$want" = "$have" ] || die "checksum mismatch for $name (expected $want, got $have); nothing installed"

mkdir -p "$dir"
chmod +x "$tmp/$name"
# Moved in two steps, so a copy of treefy that is running is replaced whole
cp "$tmp/$name" "$dir/.treefy.$$"
mv -f "$dir/.treefy.$$" "$dir/treefy"
say "installed $dir/treefy"

case ":$PATH:" in
  *":$dir:"*) ;;
  *) say "$dir is not on your PATH; add it with: export PATH=\"$dir:\$PATH\"" ;;
esac
