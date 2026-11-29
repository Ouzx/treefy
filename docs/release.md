# Releasing treefy

```text
Releasing: a tag becomes a GitHub Release holding the CLI as one binary for each OS, the desktop app for each, and the install script (.github/workflows/release.yml)
├── 1. a tag v* is pushed → the workflow runs; a manual run (workflow_dispatch) builds all of it, keeps the files as artifacts and publishes nothing
│     the tag must name the version @treefy/cli holds, or the CLI job stops (apps/cli/package.json)
├── 2. the CLI binary → five cross-compiled on one Linux runner, after the local app is built → apps/cli/build-bin.ts#compile
│     treefy-cli-linux-x64, -linux-arm64, -macos-x64, -macos-arm64 and -windows-x64.exe, each a Bun runtime with the CLI and the built web app inside
│   ├── the app's files imported into a generated entry as files to embed, handed to the server before the CLI loads → apps/local/assets.ts#embedded
│   └── the Linux binary run once, as `--version` → apps/cli/treefy.ts
├── 3. the desktop jobs → one per OS and CPU on a runner of its own, each after the CLI job, the app built by cargo and packaged with the CLI of its OS and CPU
│     GPUI compiles its shaders only on the OS it builds for; the two Mac builds both run on an Apple silicon runner, the x64 one cross-compiled
│     the app starts the CLI as its sidecar from beside its own executable, as treefy-cli
│   ├── Linux → treefy-desktop-linux-x64.tar.gz and -arm64.tar.gz: the app, the CLI, the .desktop file, an icon and install.sh → scripts/release/package-linux.sh
│   │     install.sh, run from the unpacked folder: the two into ~/.local/bin, the .desktop file and the icon for your desktop, treefy:// to the app by xdg-mime; no root (apps/desktop/packaging/linux/install.sh)
│   ├── macOS → treefy-desktop-macos-arm64.dmg and -x64.dmg: treefy.app, its Info.plist registering treefy://, ad-hoc signed only → scripts/release/package-macos.sh
│   └── Windows → treefy-desktop-windows-x64.zip: the two .exe files and register.cmd → scripts/release/package-windows.sh
│         register.cmd, run once from the unzipped folder: treefy:// to the app beside it, in HKCU, no admin (apps/desktop/packaging/windows/register.cmd)
├── 4. the release → only for a tag: every file, SHA256SUMS over them, and install.sh, on one release made with generated notes
│     a tag with a dash in it (v0.2.0-rc.1) is a pre-release, never the latest
├── 5. installing the CLI → curl -fsSL https://treefy.ouzx.me/install.sh | sh, which the site sends to the latest release's install.sh → scripts/install.sh
│   ├── the OS and the CPU, from uname → macos or linux, x64 or arm64
│   │   └── anything else → an error saying what is covered; on Windows, download the .exe from the release
│   ├── treefy-cli-<os>-<arch> and SHA256SUMS → from the latest release, or v$TREEFY_VERSION's; $TREEFY_BASE_URL names another place, as the tests do
│   └── the file's sha256 against its line in SHA256SUMS
│       ├── it matches → moved over $TREEFY_INSTALL/treefy, $HOME/.local/bin by default; a folder not on the PATH → the line that adds it
│       └── it doesn't, or the file has no line → an error, nothing installed, an older treefy left as it was
│             tested against a local server of made-up files, a uname that lies, and a curl that only says what it was asked: no test reaches GitHub (apps/cli/install.test.ts)
└── 6. the binary serving the app → treefy web in a binary builds nothing and installs nothing; the files it carries are the build → apps/local/assets.ts#asset
    ├── a binary → the file by its path in the build, read from inside it; a path the build has no file for → none, and the server answers index.html
    ├── from source → the file in apps/local/dist, as before; dev mode still serves the UI's source through Vite
    └── the copies it keeps on disk → named by what the binary was built from, as it has no source to hash
          tested by building the binary for the machine, starting it in another folder with no Bun on its path, and loading its pages (apps/cli/binary.test.ts, apps/local/assets.test.ts)
```

## the desktop jobs

The desktop crate (apps/desktop) builds with the toolchain its rust-toolchain.toml pins and names its program treefy-desktop. The packaging scripts read, from its packaging folder, treefy.desktop under linux and Info.plist under macos (its two version keys are set to the release's), and icon.png if it exists; without an icon they package without one and say so. The Linux package carries linux/install.sh from it too, the Windows package windows/register.cmd. Neither is run by a build: each registers `treefy://` for the person who runs it, and a test runs install.sh in a scratch home with an `xdg-mime` that only writes down what it was asked, and checks what register.cmd writes (`apps/cli/package.test.ts`); register.cmd itself runs only on Windows. The Mac packages are made on a Mac (PlistBuddy, sips, iconutil, hdiutil), so only the Linux script has a test.

## the release

Nothing is signed. The Mac apps carry only the ad-hoc signature Apple silicon needs to run them, so a Mac opens them through System Settings, Privacy & Security, Open Anyway; Windows shows SmartScreen's warning. The site's `/install.sh` redirect and the repo's visibility are set by hand, and a tag is pushed by hand.
