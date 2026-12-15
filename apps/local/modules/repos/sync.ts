import { spawn } from "node:child_process";

import { io } from "../../shared/io";

/**
 * Fetches a repo's remote, origin else the first it has, pruning the branches gone from it, as the app does by itself (ADR-117):
 * nothing asks for a password, neither git nor ssh, on a terminal or in a window (an askpass, as a desktop's password dialog), and
 * git is ended after `limit` ms with everything it started, so a sign-in or a dead network never holds it. ssh runs in batch mode
 * on top of the command your setup gives git (GIT_SSH_COMMAND, else the repo's core.sshCommand; with only GIT_SSH, its program as
 * it is). False for a repo with no remote, left alone; a failure rejects with git's words, or that the remote didn't answer in time.
 * `git` is the program run, a test's stand-in.
 */
export async function fetchRemote(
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
        "-C",
        top,
        "fetch",
        "--prune",
        "--quiet",
        remote,
      ],
      {
        detached: true,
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
      try {
        process.kill(-run.pid!, "SIGKILL");
      } catch {}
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
