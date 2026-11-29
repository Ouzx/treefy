#!/bin/sh
# package-macos.sh <arch> <desktop-binary> <cli-binary> <out-dir>   (VERSION: the release's, as 0.1.0)
# treefy-desktop-macos-<arch>.dmg: treefy.app, with the CLI beside the app's executable, and a link to /Applications. Unsigned apart from
# the ad-hoc signature the app bundle needs to run at all on Apple silicon; a Mac opens it through System Settings, Privacy & Security.
# Runs on a Mac (PlistBuddy, sips, iconutil, hdiutil).
#
# Reads from the desktop crate's packaging folder (TREEFY_PACKAGING, default apps/desktop/packaging):
#   macos/Info.plist       required: registers the treefy:// scheme; its two version keys are set to VERSION
#   icon.png               optional, square, 1024 px best (TREEFY_ICON names another); made into treefy.icns here; with none, no icon
set -eu
arch=$1 desktop=$2 cli=$3 out=$4
version=${VERSION:?set VERSION to the release version}
pack=${TREEFY_PACKAGING:-apps/desktop/packaging}
icon=${TREEFY_ICON:-$pack/icon.png}
name=treefy-desktop-macos-$arch

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
app=$work/dmg/treefy.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$out"
cp "$desktop" "$app/Contents/MacOS/treefy-desktop"
cp "$cli" "$app/Contents/MacOS/treefy-cli"
chmod 755 "$app/Contents/MacOS/treefy-desktop" "$app/Contents/MacOS/treefy-cli"
cp "$pack/macos/Info.plist" "$app/Contents/Info.plist"
plist=$app/Contents/Info.plist
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $version" -c "Set :CFBundleVersion $version" "$plist"

if [ -f "$icon" ]; then
  iconset=$work/treefy.iconset
  mkdir -p "$iconset"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$icon" --out "$iconset/icon_${size}x${size}.png" >/dev/null
    sips -z "$((size * 2))" "$((size * 2))" "$icon" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil -c icns "$iconset" -o "$app/Contents/Resources/treefy.icns"
  /usr/libexec/PlistBuddy -c "Add :CFBundleIconFile string treefy" "$plist"
else
  echo "package-macos: no icon at $icon; packaging without one" >&2
fi
plutil -lint "$plist" >/dev/null

# Ad hoc ("-"): no identity, so nothing is claimed about who made it
codesign --force --deep --sign - "$app"
ln -s /Applications "$work/dmg/Applications"
hdiutil create -volname treefy -srcfolder "$work/dmg" -ov -format UDZO "$out/$name.dmg" >/dev/null
echo "$out/$name.dmg"
