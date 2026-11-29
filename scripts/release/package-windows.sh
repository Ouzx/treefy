#!/bin/sh
# package-windows.sh <arch> <desktop-exe> <cli-exe> <out-dir>   (run in Git Bash on a Windows runner, where 7z is on the path)
# treefy-desktop-windows-<arch>.zip: treefy-desktop.exe and treefy-cli.exe side by side, unsigned. Needs nothing from apps/desktop/packaging.
set -eu
arch=$1 desktop=$2 cli=$3 out=$4
name=treefy-desktop-windows-$arch

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/$name" "$out"
cp "$desktop" "$work/$name/treefy-desktop.exe"
cp "$cli" "$work/$name/treefy-cli.exe"
(cd "$work" && 7z a -tzip "$name.zip" "$name" >/dev/null)
mv "$work/$name.zip" "$out/$name.zip"
echo "$out/$name.zip"
