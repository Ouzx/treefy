# treefy

Interactive views for the plain-text trees Claude writes (`├──`, `└──`, `│`). The tree stays plain text that reads fine anywhere; treefy adds folding, search, the path to a line, a marker filter and colored marks on top.

The repository is derived from [Orkide](https://github.com/Ouzx/orkide) (its `upstream`): treefy's parts are apps and packages of Orkide's monorepo, beside the site's Workers.

```text
Legend: ① first fix · ② second fix
Upload job outcome
├── 1. success → mark files copied
│   ├── real copy ....... VERIFIED
│   └── spare / empty ... log line only
└── 2. failed → alert
    └── ② nothing sent → slots handed back ← see the nightly retry
          (spare → placeholder; real → requeued)
```

One dependency-free TypeScript core (`packages/core/src/`, to the spec in [FORMAT.md](FORMAT.md)) serves every part:

| Part | What it does | Where |
| --- | --- | --- |
| Claude Code mod | Draws each tree in Claude's replies as an interactive view, in the terminal, the desktop app, the VS Code panel and the mobile app; gives the agent treefy's tools; keeps the review where the agent works: a band above the prompt, the review pane with the session, the tour and the PRs | `.claude-plugin/`, `hooks/`, `mod/` |
| Skill and CLI | Teaches Claude the tree format and to keep a repo's flows as tree docs, read before the code they cover changes and updated with it, and builds each pull request's body from them: the flows it changes with their changes marked, every flag answered, and its changed files | `skills/treefy/`, `apps/cli/` |
| VS Code extension | Renders trees in the Markdown preview and colors them in the editor; draws each flow over the code it names, the review session as comment threads and its counts in the status bar; gives VS Code's agents treefy's tools and `treefy mcp`; shows the app in a panel | `apps/vscode/` |

The plan, the decisions and the status are in [design/](design/README.md).

## Install the CLI and the desktop app

The CLI is one binary with the web app inside it: no Bun, Node or pnpm to install. On Linux and macOS:

```bash
curl -fsSL https://treefy.ouzx.me/install.sh | sh
```

It puts `treefy` in `~/.local/bin` (`TREEFY_INSTALL` names another folder, `TREEFY_VERSION` another version), after checking the download against the release's `SHA256SUMS`. Then `treefy --version`, `treefy review` in any repo, and `treefy web` for the browser app. On Windows, download `treefy-cli-windows-x64.exe` from the [latest release](https://github.com/Ouzx/treefy/releases/latest).

The desktop app, which carries its own copy of the CLI, is on the same page:

| OS | Download |
| --- | --- |
| macOS | `treefy-desktop-macos-arm64.dmg` (Apple silicon), `treefy-desktop-macos-x64.dmg` (Intel) |
| Linux | `treefy-desktop-linux-x64.tar.gz`, `treefy-desktop-linux-arm64.tar.gz` |
| Windows | `treefy-desktop-windows-x64.zip` |

So that **Open in treefy** links reach it: on Linux, unpack the archive and run `./install.sh` in its folder (the app goes to `~/.local/bin`, its menu entry beside your other apps, and `treefy://` links to it, no root); on Windows, unzip it where it will stay and run `register.cmd` there once (for you alone, no admin). The macOS app registers them itself.

The builds are unsigned. macOS blocks the app the first time: open **System Settings**, then **Privacy & Security**, and choose **Open Anyway** beside treefy. Windows shows a SmartScreen warning: **More info**, then **Run anyway**. How a release is made is in [docs/release.md](docs/release.md).

## Install the mod and the skill

The repository is a Claude Code plugin: installing it adds both the mod and the `treefy` skill. At the prompt of a terminal session:

```text
/plugin install treefy --marketplace Ouzx/treefy
```

Answer `y` to add the marketplace, then pick a scope. From a shell, run the same as `claude plugin install treefy --marketplace Ouzx/treefy`. In the desktop app: **+** next to the prompt box, then **Plugins**, **Add marketplace** with `Ouzx/treefy`, then **Add plugin**.

While the repository is private, installing needs read access to it on GitHub and a git credential for github.com (`gh auth login`, then `gh auth setup-git`).

To try it for one session without installing: `claude --plugin-dir /path/to/treefy`.

The skill's commands need [Bun](https://bun.sh), which runs the CLI from the plugin's copy with nothing to install, and its PR step the GitHub CLI (`gh`).

## Use the CLI

```bash
bun apps/cli/treefy.ts diff before.md after.md
bun apps/cli/treefy.ts diff "$(git merge-base origin/main HEAD):docs/flow.md" docs/flow.md
bun apps/cli/treefy.ts files origin/main https://github.com/OWNER/REPO/pull/7/files
bun apps/cli/treefy.ts docs src/upload.ts
bun apps/cli/treefy.ts review wt/topic
bun apps/cli/treefy.ts review --body > body.md
bun apps/cli/treefy.ts check body.md
bun apps/cli/treefy.ts notes
bun apps/cli/treefy.ts notes --resolve <id> --reply "Made the size a setting."
bun apps/cli/treefy.ts tour --write tour.md
```

`docs` lists the tree docs whose nodes name the given files, each with those nodes and the references that name them (on a node's line, its notes or its section); with no files, every tree doc with its title.

`review` reads a change beside the tree docs that explain it: a branch (its commits since it left `main`, in the repo and each submodule with that branch), a worktree's uncommitted changes, or a commit, named by a word (a path to a worktree starts with `.` or `/`). It prints each flow the change touches as a diff tree with its changed sections, the flags (a change no node explains, a node change with no code behind it, a stale reference, a section with no node, a tree doc the root tree can't reach, two worktrees changing one tree doc), and each hunk with the nodes it links to; `--json` prints the same as JSON, with every branch and worktree there is to review. See [FORMAT.md](FORMAT.md#review).

`review --body` prints the parts of a pull request's body (an `@` outside code written `@<!-- -->`, so a doc mentions no one): `## Flow` with each flow's diff tree and changed sections, `## Flags` with a line for each flag, to answer as `- <flag> → <answer>`, and the `## Changed files` heading `files` writes under. `check` reviews what `review` with no word does and fails, naming them, when the body leaves a flag unanswered.

`notes` prints the open notes of the review session the person has open in the web UI, in the order they wrote them, with the session's file (`--session <id>` reads another, `--all` every one, `--sessions` lists them, `--json` prints JSON). `notes --resolve` marks one done, with a reply the web UI shows beside it. `tour --write` checks a tour of a change (an intro, then steps, each at a node of a tree doc and lines of a file) against the change's review, and saves it for the web UI to play; `tour` prints it back. Both are kept in the outermost repo, so they reach a workspace's submodules and their worktrees. The flow is in [docs/notes.md](docs/notes.md).

`diff` prints a `diff` block for each tree that changed between two versions: plain tree files, the tree blocks of Markdown docs, or `<rev>:<path>` from Git (`/dev/null` for a doc that is new or deleted). `files` prints the files changed since the branch left `<base>` as a tree with the lines each adds and removes, each file linked to its first hunk on the PR's diff page; given a body file as a third argument, it writes the tree under the body's `## Changed files` heading.

## Review a change in the pane

In a session with the mod, `/treefy-review` opens a pane beside the chat: a change beside the flows that explain it. It takes a branch, a worktree or a commit, as `treefy review` does; with no word, the current branch when it has commits of its own, else the uncommitted changes here.

| Part | What it does |
| --- | --- |
| Top | The tabs (the change, the review session, the tour, the PRs), then the variant under review: pick another branch or worktree to read its review. **Ask about this** puts a draft about the selected node or hunk in the prompt; **Open in treefy** opens the desktop app at this review, by its `treefy://review` link. |
| Flows | In a pane 120 columns wide or more, the root tree in a column of its own: a node that links to a tree doc opens that tree in place, open where it leads to a change, and `±` marks the paths to changed trees; a press shows that flow. Narrower, a picker above the tree, each flow by its path from the root. |
| Tree | The flow as a diff tree. A press on a node opens its section and brings the hunks it explains to the top of the code. |
| Code | Each changed file's hunks, named by the nodes that explain them. A press on a hunk brings its nodes to the top of the tree. |

Scrolling one side moves the other to the matching part, as VS Code's Markdown preview follows its source; the scroll keys move the side scrolled last.

The other tabs: **Session**, the review session the app shows, each note with what it asks, its place, its words and the agent's reply, and whose turn the change is; **Tour**, the change's tour a step at a time, **Show in review** opening a step's node; **PRs**, the repo's PRs as `treefy web` serves them, as stacks with their checks, conflicts and whose turn, with **Merge when ready** and **Restack**, each done only after its confirm (`treefy web --no-open` must be running).

Around the pane, the mod also:

- gives the agent treefy's tools in its prompt from the start, `mcp__treefy__notes`, `resolve`, `tour`, `review` and `docs`, so notes and tours need no shell line and no Bun;
- keeps a band above the prompt with the open notes, the flags and whether the change has its tour, which opens the pane;
- adds **Add to the review session** to the desktop app's right-click menu, making the words picked a note;
- writes under each edit's row the nodes it touched;
- starts its tour writer, a subagent, when a stop finds a branch's change with no tour, instead of asking the agent you work with.

- `claude plugin test` covers the pane on every surface; it hasn't been tried in a live terminal or the desktop app yet. In the terminal, clicks and the wheel reach it only in the fullscreen layout.
- The mod reads at most 4 MiB of each git command's output: a review that needs more (a diff that large) fails and says so, rather than showing part of the change.
- A wide character (CJK, an emoji) counts as one column, so a line that holds one can run past its column's edge, where it is cut.

## Review in the browser

```bash
bun apps/cli/treefy.ts web
```

The outermost repo around the current folder opens at `http://127.0.0.1:8733`: in a submodule, or a worktree of one, its workspace. More repos join from the project switcher: **Connect a folder…** takes a folder's absolute path and opens the git repo that holds it, a submodule as a repo of its own, with its own branches and PRs. The repos you connect are kept for you in `~/.config/treefy/repos.json` (`$XDG_CONFIG_HOME/treefy/repos.json` when that is set), so the next `treefy web` serves them too, wherever it starts; disconnect one with its ×. The repo `treefy web` started in always stays.

| View | What it shows |
| --- | --- |
| Overview | Each branch, worktree and recent commit with its flows, lines and flags; the repo's health; a small atlas. |
| Review | Four panels: the root tree, every doc's review state in it; the flow, where pressing a node brings up the code changes it explains; those changes, each checked off with a chime; the changed files, off until asked for. A map of each flow's nodes against the files, and the flags, each with an answer, and the PR body that passes `treefy check`. |
| Wizard | The tour your agent wrote with `treefy tour --write`, a step at a time; without one, every node with something to review. |
| Atlas | Every tree doc around the root tree, lit along the paths to a change. |
| Docs | A tree doc read whole: its tree, its sections, what links to it, the code it names, its history. |
| Files | A file with each line under the nodes whose symbol holds it. |

The first run installs the UI's packages with [pnpm](https://pnpm.io) where they're missing, and builds it into `apps/local/dist` with Vite. `⌘K` searches everything, `?` lists the keys, and `,` opens the settings. From any page, the **review session** floating at the bottom right keeps your notes, questions and references for your agent in the order you write them: press `c` on a node or a change, a note button, a line number in Files, or write straight in. The session you have open is the one your agent reads with `treefy notes`, so you never pass it an id; its answers show beside yours. Copy the open notes as one prompt, then start a new session or keep going. To share a review without a server, build a snapshot page: one HTML file holding the app and the repo's reviews (`cd apps/local && bun run build`, then `bun apps/local/snapshot.ts --out page.html <repo>`). The flow is in [docs/web.md](docs/web.md).

## Install the VS Code extension

```bash
cd apps/vscode
pnpm build
```

Then in VS Code run **Developer: Install Extension from Location...** and pick the `apps/vscode` folder. VS Code uses the folder in place: after a rebuild, run **Developer: Reload Window**. Open a Markdown file and run **Markdown: Open Preview to the Side**.

In a window whose folder is in a git repo, it also draws a lens over each symbol a tree-doc node names (the path from the root tree on hover, and **treefy: flows of this file** in the Explorer), shows the notes of the review session on lines of a file as comment threads you resolve there, keeps the open notes and the flags in the status bar (a press opens the desktop app), gives VS Code's agents treefy's tools (`treefy_notes` and the rest) and `treefy mcp`, and opens the app in a panel with **treefy: Show the web app**. `treefy mcp` and the panel's server run the CLI beside the extension's folder under Bun; installed from a `.vsix`, set `treefy.cli` to your clone's `apps/cli/treefy.ts`.

Or package it and install the `.vsix`. Its workspace package is named `@treefy/vscode`, and `vsce` takes only a plain name, so package a copy of the built extension whose manifest names it `treefy`, with no scripts or packages to run:

```bash
cd apps/vscode
pnpm build
d=$(mktemp -d) && cp -r README.md preview.css syntaxes dist "$d"
node -e 'const p = require("./package.json"); p.name = "treefy"; for (const k of ["scripts", "dependencies", "devDependencies"]) delete p[k]; require("fs").writeFileSync(process.argv[1] + "/package.json", JSON.stringify(p, null, 2))' "$d"
(cd "$d" && pnpm dlx @vscode/vsce package --skip-license) && code --install-extension "$d/treefy-0.2.0.vsix"
```

## Develop

```bash
pnpm install
pnpm check
pnpm typecheck
pnpm test
pnpm test:mod
pnpm build
```

The repository is an [Orkide](https://github.com/Ouzx/orkide) monorepo: pnpm workspaces, turbo, Vitest and Ultracite. `pnpm test` runs every package's tests, treefy's and the site's; `pnpm test:mod` runs the mod's with `claude plugin test` on every surface. Bun runs the CLI and the local server, and isn't the test runner. Agents working here start from [CLAUDE.md](CLAUDE.md).

## License

MIT, in [LICENSE](LICENSE). If treefy helps your work, [CITATION.cff](CITATION.cff) says how to cite it; that is a request, not a condition.

## Limits

- In the terminal, a tree folds by click only in fullscreen; elsewhere it shows as its colored text view. Keys reach a tree after a click on its rails or toolbar, and Esc stays with the prompt: the search box's × clears a search.
- In the mod, code references are links only in the terminal in fullscreen; elsewhere they show as underlined text. The VS Code extension's preview opens them. The mod's Copy doesn't reach the clipboard in the desktop app yet.
- A renamed file shows in a PR's changed files as a delete and an add.
