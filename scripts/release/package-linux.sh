#!/bin/sh
# package-linux.sh <arch> <desktop-binary> <cli-binary> <out-dir>
# treefy-desktop-linux-<arch>.tar.gz: a folder holding the app, the CLI it starts as its sidecar, the .desktop file, an icon, and
# install.sh, which installs them for you and registers treefy:// links.
#
# Reads from the desktop crate's packaging folder (TREEFY_PACKAGING, default apps/desktop/packaging):
#   linux/treefy.desktop   required
#   linux/install.sh       required
#   icon.png               optional, square, 512 px or more (TREEFY_ICON names another); with none, the package has no icon
set -eu
arch=$1 desktop=$2 cli=$3 out=$4
pack=${TREEFY_PACKAGING:-apps/desktop/packaging}
icon=${TREEFY_ICON:-$pack/icon.png}
name=treefy-desktop-linux-$arch

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/$name" "$out"
cp "$desktop" "$work/$name/treefy-desktop"
cp "$cli" "$work/$name/treefy-cli"
chmod 755 "$work/$name/treefy-desktop" "$work/$name/treefy-cli"
cp "$pack/linux/treefy.desktop" "$work/$name/treefy.desktop"
cp "$pack/linux/install.sh" "$work/$name/install.sh"
chmod 755 "$work/$name/install.sh"
if [ -f "$icon" ]; then
  cp "$icon" "$work/$name/treefy.png"
else
  echo "package-linux: no icon at $icon; packaging without one" >&2
fi
tar -C "$work" -czf "$out/$name.tar.gz" "$name"
echo "$out/$name.tar.gz"
