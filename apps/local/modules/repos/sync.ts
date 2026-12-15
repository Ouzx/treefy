import { execFile } from "node:child_process";

import { io } from "../../shared/io";

/**
 * Fetches a repo's remote, origin else the first it has, pruning the branches gone from it, as the app does by itself (ADR-117):
 * git never asks for a password (GIT_TERMINAL_PROMPT=0) and is ended after `limit` ms, so a sign-in or a dead network never holds
 * it. False for a repo with no remote, left alone; a failure rejects with git's words, or that the remote didn't answer in time.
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
  const args = ["-C", top, "fetch", "--prune", "--quiet", remote];
  await new Promise<void>((done, failed) =>
    execFile(
      git,
      ["-c", "core.fsmonitor=false", ...args],
      {
        encoding: "utf-8",
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        timeout: limit,
        killSignal: "SIGKILL",
      },
      (e, _, said) =>
        e
          ? failed(
              new Error(
                e.killed
                  ? `${remote} didn't answer in ${limit / 1000} s`
                  : said.trim() || e.message
              )
            )
          : done()
    )
  );
  return true;
}
