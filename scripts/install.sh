#!/bin/sh
# Installs treefy, the CLI and the app together: the binary for this OS and CPU from GitHub Releases, its checksum checked, as
# the treefy command in ~/.local/bin; and the app, which runs `treefy app`: a menu entry on Linux, treefy.app in ~/Applications
# and a desktop link on macOS, with the release's icon when it has one.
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

sum_of() { awk -v n="$1" '$2 == n || $2 == "*" n { print $1; exit }' "$tmp/SHA256SUMS"; }
check() { # check <file>: its checksum, as SHA256SUMS says it
  want=$(sum_of "$1")
  [ -n "$want" ] || die "SHA256SUMS has no checksum for $1"
  have=$(sha256 "$tmp/$1")
  [ "$want" = "$have" ] || die "checksum mismatch for $1 (expected $want, got $have); nothing installed"
}
check "$name"
# The app's icon, when the release has one (older ones don't), checked before anything is installed
icon=
if [ -n "$(sum_of treefy.png)" ]; then
  get "$base/treefy.png" "$tmp/treefy.png" || die "could not download $base/treefy.png"
  check treefy.png
  icon=$tmp/treefy.png
fi

mkdir -p "$dir"
chmod +x "$tmp/$name"
# Moved in two steps, so a copy of treefy that is running is replaced whole
cp "$tmp/$name" "$dir/.treefy.$$"
mv -f "$dir/.treefy.$$" "$dir/treefy"
say "installed $dir/treefy"

# The app: an entry that runs `treefy app`, in the app menu (Linux), or in ~/Applications and on the desktop (macOS)
on_desktop=
if [ "$os" = linux ]; then
  data=${XDG_DATA_HOME:-$HOME/.local/share}
  mkdir -p "$data/applications"
  entry=$data/applications/treefy.desktop
  # The window's class, which Plasma and other Wayland desktops find the entry and its icon by: Chromium names an --app window
  # after its page, chrome-<host>_<path, each / a _>-<profile folder>, and treefy app opens the page beside its key in its own
  # browser profile, whose folder is Default (apps/local/modules/app/open.ts#windowArgs)
  page=${XDG_CONFIG_HOME:-$HOME/.config}/treefy/keys/8733.html
  class=chrome-_$(printf '%s' "$page" | tr / _)-Default
  cat >"$entry" <<EOF
[Desktop Entry]
Type=Application
Name=treefy
GenericName=Code review
Comment=Review a change by the flows that explain it
Exec="$dir/treefy" app
Icon=treefy
Terminal=false
Categories=Development;RevisionControl;
StartupWMClass=$class
EOF
  if [ -n "$icon" ]; then
    mkdir -p "$data/icons/hicolor/512x512/apps"
    cp "$icon" "$data/icons/hicolor/512x512/apps/treefy.png"
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$data/applications" 2>/dev/null || true
  fi
  say "installed the app in your app menu"
else
  app=$HOME/Applications/treefy.app
  rm -rf "$app"
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
  cat >"$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>treefy</string>
<key>CFBundleIdentifier</key><string>me.ouzx.treefy</string>
<key>CFBundleExecutable</key><string>treefy</string>
<key>CFBundleIconFile</key><string>treefy</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
EOF
  # It starts the app and steps aside: the app runs on as the command's server, and opens its own window. An app opened from the
  # Dock or the Finder has the system's folders alone on its PATH, so Homebrew's are added, where gh and a newer git are
  cat >"$app/Contents/MacOS/treefy" <<EOF
#!/bin/sh
PATH="/opt/homebrew/bin:/usr/local/bin:$dir:\$PATH" "$dir/treefy" app >/dev/null 2>&1 &
EOF
  chmod +x "$app/Contents/MacOS/treefy"
  # macOS draws a .icns: made from the release's icon with the Mac's own sips and iconutil
  if [ -n "$icon" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
    iconset=$tmp/treefy.iconset
    mkdir -p "$iconset"
    for s in 16 32 128 256 512; do
      sips -z "$s" "$s" "$icon" --out "$iconset/icon_${s}x${s}.png" >/dev/null 2>&1 || true
      d=$((s * 2))
      sips -z "$d" "$d" "$icon" --out "$iconset/icon_${s}x${s}@2x.png" >/dev/null 2>&1 || true
    done
    iconutil -c icns "$iconset" -o "$app/Contents/Resources/treefy.icns" 2>/dev/null || true
  fi
  # Only a link of ours is replaced: never a real folder or file the user keeps there
  if [ -d "$HOME/Desktop" ] && { [ -L "$HOME/Desktop/treefy" ] || [ ! -e "$HOME/Desktop/treefy" ]; }; then
    ln -sfn "$app" "$HOME/Desktop/treefy"
    on_desktop=" and on your desktop"
  fi
  say "installed the app in ~/Applications$on_desktop"
fi
say "the app opens in a window of its own with Chrome, Edge, Brave, Chromium or Vivaldi; without one, in your default browser"

case ":$PATH:" in
  *":$dir:"*) ;;
  *) say "$dir is not on your PATH; add it with: export PATH=\"$dir:\$PATH\"" ;;
esac
