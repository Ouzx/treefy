# Releasing treefy

```tree
Legend: ① must read
Releasing: a tag becomes a GitHub Release holding the CLI as one binary for each OS, the installers, the app's icon and their checksums (.github/workflows/release.yml)
├── 1. ① A tag v* is pushed → the workflow runs; a manual run (workflow_dispatch) builds all of it, keeps the files as artifacts and publishes nothing
│     the tag must name the version the repo, @treefy/cli and the plugin hold, or the CLI job stops (.github/workflows/release.yml, ./package.json, apps/cli/package.json, .claude-plugin/plugin.json)
├── 2. The CLI binary → five cross-compiled on one Linux runner, after the local app is built, their code compiled ahead, so a start reads it instead of parsing it → apps/cli/build-bin.ts#compile
│     treefy-cli-linux-x64, -linux-arm64, -macos-x64, -macos-arm64 and -windows-x64.exe, each a Bun runtime with the CLI and the built app inside
│     it reads no .env and no bunfig.toml of the folder it's started in, so nothing of a repo under review runs in it; your own environment stays
│     treefy.ts run by bun from a clone does read them: use that in your own repos alone
│   ├── The app's files imported into a generated entry as files to embed, handed to the server before the CLI loads → apps/local/modules/app/assets.ts#embedded
│   └── The Linux binary run once, as `--version` → apps/cli/treefy.ts
├── 3. ① The checksums → only for a tag: the five binaries, install.sh, install.ps1 and the icon gathered, SHA256SUMS over them
│     treefy.png the site's mark (apps/web/public/icon-512.png), treefy.ico its sizes for Windows, PNGs packed in one file (scripts/treefy.ico)
├── 4. ① The release → once CI's build and tests pass on the tag too, one made from it with generated notes, holding them all (.github/workflows/ci.yml)
│     a tag with a dash in it (v0.2.0-rc.1) is a pre-release, never the latest
├── 5. ① Installing → the CLI and the app together: the treefy command, and the app in the menu and on the desktop
│   ├── Linux and macOS → curl -fsSL https://treefy.ouzx.me/install.sh | sh, the site sending it to the latest release's → scripts/install.sh
│   │   ├── The OS and the CPU, from uname → macos or linux, x64 or arm64
│   │   │   └── Anything else → an error saying what is covered; on Windows, install.ps1
│   │   ├── treefy-cli-<os>-<arch>, SHA256SUMS and treefy.png when the release has it → from the latest release, or v$TREEFY_VERSION's; $TREEFY_BASE_URL names another place, as the tests do
│   │   ├── Each file's sha256 against its line in SHA256SUMS, all before anything is installed
│   │   │   ├── They match → the binary moved over $TREEFY_INSTALL/treefy, $HOME/.local/bin by default; a folder not on the PATH → the line that adds it
│   │   │   └── One doesn't, or the binary has no line → an error, nothing installed, an older treefy left as it was
│   │   ├── The app on Linux → treefy.desktop running `treefy app` in the menu, the icon in hicolor; no desktop shortcut, as Linux opens apps from its menu
│   │   │     its StartupWMClass the window's Wayland app id, as Chromium names an --app window from its page and profile, so Plasma shows its icon
│   │   └── The app on macOS → treefy.app in ~/Applications that starts `treefy app` and steps aside, its .icns made by sips and iconutil; a link on the desktop
│   │         tested against a local server of made-up files, a uname that lies, and a curl that only says what it was asked: no test reaches GitHub (apps/cli/install.test.ts)
│   │         started from the Dock it has the system's PATH alone, so Homebrew's folders are put before it, where gh is
│   └── Windows → irm https://treefy.ouzx.me/install.ps1 | iex, the site sending it to the latest release's → scripts/install.ps1
│         treefy.exe in %LOCALAPPDATA%\Programs\treefy, checked as install.sh checks, put on the user's PATH; a Start menu and a desktop shortcut that run `treefy app`, minimized
│         the new one copied whole beside the old, which is renamed aside, as it may run, and comes back when the new one can't take its place; the PATH written in the registry as it is, so its %VAR% entries keep expanding
│         not run on a real Windows yet: no test runs PowerShell
└── 6. The binary serving the app → treefy app in a binary builds nothing and installs nothing; the files it carries are the build → apps/local/modules/app/assets.ts#asset
    ├── A binary → the file by its path in the build, read from inside it; a path the build has no file for → none, and the server answers index.html
    ├── From source → the file in apps/local/dist, as before; dev mode still serves the UI's source through Vite
    └── The copies it keeps on disk → named by what the binary was built from, as it has no source to hash
          tested by building the binary for the machine, starting it in another folder with no Bun on its path, and loading its pages (apps/cli/binary.test.ts, apps/local/modules/app/assets.test.ts)
```

## The release

Nothing is signed: Windows shows SmartScreen's warning for the `.exe`. The site's `/install.sh` and `/install.ps1` redirects and the repo's visibility are set by hand, and a tag is pushed by hand. The v0.1.x releases, the last with the desktop app's packages, were deleted on 2026-11-29; from v0.2.0 a release holds the CLI alone, and from v0.3.0 the installers put the app beside it.
