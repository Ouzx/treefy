import { execFile, spawn } from "node:child_process";

import { io } from "../../shared/io";

/** Each repo's fetch now running: a second ask for it, as a workspace's and its submodule's own at once, gets that one. */
const fetching = new Map<string, Promise<boolean>>();

/** Fetches a repo's remote (fetchFrom), never twice at once. */
export function fetchRemote(
  top: string,
  how?: Parameters<typeof fetchFrom>[1]
): Promise<boolean> {
  let run = fetching.get(top);
  if (!run) {
    run = fetchFrom(top, how).finally(() => fetching.delete(top));
    fetching.set(top, run);
  }
  return run;
}

/** Words a shell reads as they are: no command of its own, no variable but your home. */
const WORD = String.raw`(?:(?:~|\$HOME)?[\w@%+=:,./-]+|"(?:\$HOME)?[\w@%+=:,./ -]+"|'[\w@%+=:,./ ~-]+')`;
/** ssh itself, with options that name a key, a user, a port or a config of your own in ~/.ssh: none that runs a program. */
const SSH = new RegExp(
  String.raw`^(?:(?:/usr/bin/|C:/Windows/System32/OpenSSH/)?ssh(?:\.exe)?)(?: +(?:-i *${WORD}|-[lp] *[\w.-]+|-[46aqTvx]+|-F *(?:/dev/null|(?:~|\$HOME)/\.ssh/[\w.-]+)|-o *["']?(?:IdentitiesOnly|IdentityFile|IdentityAgent|User|Port|HostName|HostKeyAlias|AddKeysToAgent|StrictHostKeyChecking|UserKnownHostsFile|ConnectTimeout|ServerAliveInterval|ServerAliveCountMax|LogLevel|BatchMode|PreferredAuthentications)[= ][\w@%+:,./~-]+["']?))*$`,
  "i"
);
/** Every setting by which a fetch runs a program, and the values a repo's own config may give it; the others are refused. */
const RUNS: [key: RegExp, fine?: RegExp][] = [
  [/^core\.sshcommand$/, SSH],
  // git's own helpers by name or where git is installed, and gh
  [
    /^credential\.(.*\.)?helper$/,
    new RegExp(
      `^(?:(?:/(?:usr|usr/local|opt/homebrew|opt/homebrew/opt/git|Library/Developer/CommandLineTools/usr)/lib(?:exec)?/git-core/git-credential-)?[\\w-]+(?: +${WORD})*|!(?:/usr/bin/|/usr/local/bin/|/opt/homebrew/bin/)?gh auth git-credential)?$`
    ),
  ],
  [/^protocol\.(ext\.)?allow$/, /^never$/],
  [/^hook\..*\.event$/, /^(?!reference-transaction$|pre-auto-gc$)/],
  [
    /^(core\.(gitproxy|alternaterefscommand)|remote\..*\.(uploadpack|vcs)|gc\.recentobjectshook)$/,
  ],
];

/**
 * The setting of the repo's own config by which a fetch there would run a program treefy doesn't know, if any: a folder you were
 * given brings its .git/config along, and nobody pressed anything. Your own config, by includeIf for one folder too, is yours.
 */
async function runsIn(top: string) {
  const all = (
    await io.git(["-C", top, "config", "--list", "--show-scope", "-z"])
  ).split("\0");
  for (let i = 0; i + 1 < all.length; i += 2) {
    const [key = "", ...value] = all[i + 1]!.split("\n");
    const rule =
      /^(local|worktree)$/.test(all[i]!) && RUNS.find(([k]) => k.test(key));
    if (
      rule &&
      !rule[1]?.test(value.join("\n")) &&
      !(key === "core.sshcommand" && process.env.GIT_SSH_COMMAND)
    ) {
      return key;
    }
  }
  return undefined;
}

/** Ends a program and all it started: its group, or on Windows, which has none, its tree. */
const end = (pid: number) => {
  try {
    if (process.platform === "win32") {
      execFile("taskkill", ["/T", "/F", "/PID", String(pid)], {
        windowsHide: true,
      }).on("error", () => {});
    } else {
      process.kill(-pid, "SIGKILL");
    }
  } catch {}
};

/**
 * Fetches a repo's remote, origin else the first it has, pruning the branches gone from it, as the app does by itself (ADR-117):
 * nothing asks for a password, neither git nor ssh, on a terminal or in a window (an askpass, as a desktop's password dialog), and
 * git is ended after `limit` ms with everything it started, so a sign-in or a dead network never holds it. ssh runs in batch mode
 * on top of the command your setup gives git (GIT_SSH_COMMAND, else the repo's core.sshCommand; with only GIT_SSH, its program as
 * it is). A repo whose own config has the fetch run a program is left to you, as are its hooks (`runsIn`). Its submodules are left to a fetch of their own. False for a repo with no remote, left alone; a failure rejects with git's
 * words, or that the remote didn't answer in time.
 * `git` is the program run, a test's stand-in.
 */
async function fetchFrom(
  top: string,
  { git = "git", limit = 60_000 }: { git?: string; limit?: number } = {}
) {
  const remotes = (await io.git(["-C", top, "remote"]))
    .split("\n")
    .filter(Boolean);
  const remote = remotes.includes("origin") ? "origin" : remotes[0];
  if (!remote) {
    return false;
  }
  const program = await runsIn(top);
  if (program) {
    throw new Error(
      `this repo's own .git/config sets ${program}, which can run a program: run git fetch yourself, or set it in your ~/.gitconfig`
    );
  }
  const ssh =
    process.env.GIT_SSH_COMMAND ||
    (
      await io
        .git(["-C", top, "config", "--get", "core.sshCommand"])
        .catch(() => "")
    ).trim() ||
    (process.env.GIT_SSH ? "" : "ssh");
  await new Promise<void>((done, failed) => {
    // A session of its own, with no terminal to prompt on, so its whole group is ended at the limit, an askpass or ssh with it
    const run = spawn(
      git,
      [
        "-c",
        "core.fsmonitor=false",
        "-c",
        "credential.interactive=false",
        "-c",
        "core.hooksPath=/dev/null",
        "-C",
        top,
        "fetch",
        "--prune",
        "--quiet",
        "--no-recurse-submodules",
        remote,
      ],
      {
        detached: true,
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          // Empty, so git skips core.askPass and SSH_ASKPASS too
          GIT_ASKPASS: "",
          SSH_ASKPASS_REQUIRE: "never",
          ...(ssh && { GIT_SSH_COMMAND: `${ssh} -o BatchMode=yes` }),
        },
      }
    );
    let said = "";
    run.stderr.setEncoding("utf-8").on("data", (d: string) => (said += d));
    const timer = setTimeout(() => {
      end(run.pid!);
      failed(new Error(`${remote} didn't answer in ${limit / 1000} s`));
    }, limit);
    run.on("error", (e) => (clearTimeout(timer), failed(e)));
    run.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        done();
      } else {
        failed(new Error(said.trim() || `git fetch ${remote} failed`));
      }
    });
  });
  return true;
}
