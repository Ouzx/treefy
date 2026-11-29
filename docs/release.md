# Releasing treefy

```text
Releasing: a tag becomes a GitHub Release holding the CLI as one binary for each OS, the install script and their checksums (.github/workflows/release.yml)
├── 1. a tag v* is pushed → the workflow runs; a manual run (workflow_dispatch) builds all of it, keeps the files as artifacts and publishes nothing
│     the tag must name the version @treefy/cli holds, or the CLI job stops (apps/cli/package.json)
├── 2. the CLI binary → five cross-compiled on one Linux runner, after the local app is built → apps/cli/build-bin.ts#compile
│     treefy-cli-linux-x64, -linux-arm64, -macos-x64, -macos-arm64 and -windows-x64.exe, each a Bun runtime with the CLI and the built web app inside
│   ├── the app's files imported into a generated entry as files to embed, handed to the server before the CLI loads → apps/local/assets.ts#embedded
│   └── the Linux binary run once, as `--version` → apps/cli/treefy.ts
├── 3. the checksums → only for a tag: the five binaries and install.sh gathered, SHA256SUMS over them
├── 4. the release → one made from the tag with generated notes, holding them all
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

## the release

Nothing is signed: Windows shows SmartScreen's warning for the `.exe`. The site's `/install.sh` redirect and the repo's visibility are set by hand, and a tag is pushed by hand. The v0.1.x releases keep the desktop app's packages they were made with; from v0.2.0 a release holds the CLI alone.
