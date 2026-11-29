#!/bin/sh
# install.sh: the desktop app for you alone, no root, run from the unpacked folder. The app and the CLI it starts as its sidecar go
# to ~/.local/bin (TREEFY_BIN names another folder), its .desktop file and icon where your desktop finds them, and treefy:// links
# to it (xdg-mime), so "Open in treefy" opens it.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
bin=${TREEFY_BIN:-$HOME/.local/bin}
data=${XDG_DATA_HOME:-$HOME/.local/share}
mkdir -p "$bin" "$data/applications"
for f in treefy-desktop treefy-cli; do
  cp "$here/$f" "$bin/$f.new"
  chmod 755 "$bin/$f.new"
  mv -f "$bin/$f.new" "$bin/$f"
done
# Its Exec names the app where it is now: a desktop session's PATH may not hold ~/.local/bin
sed "s|^Exec=treefy-desktop |Exec=\"$bin/treefy-desktop\" |" "$here/treefy.desktop" >"$data/applications/treefy.desktop"
if [ -f "$here/treefy.png" ]; then
  mkdir -p "$data/icons/hicolor/512x512/apps"
  cp "$here/treefy.png" "$data/icons/hicolor/512x512/apps/treefy.png"
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$data/applications" || true
fi
if command -v xdg-mime >/dev/null 2>&1; then
  xdg-mime default treefy.desktop x-scheme-handler/treefy
  echo "treefy: installed in $bin; treefy:// links open it"
else
  echo "treefy: installed in $bin; no xdg-mime here, so treefy:// links don't reach it yet: register treefy.desktop for x-scheme-handler/treefy"
fi
