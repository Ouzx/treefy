import type { EngineInterface } from "claude-code";

import type { Io } from "../packages/core/src";

/** Whether git's exit 1 is its "no" for these arguments: no match, no merge base, no such ref. */
const no = (args: string[]) => {
  const cmd = args.find(
    (a, i) => !a.startsWith("-") && args[i - 1] !== "-C" && args[i - 1] !== "-c"
  );
  return (
    cmd === "grep" ||
    cmd === "merge-base" ||
    ((cmd === "rev-parse" || cmd === "symbolic-ref") && args.includes("-q"))
  );
};

/**
 * Git and the files on disk, as the mod reaches them. Git's exit 1 is its "no", not a failure, from a command whose 1
 * means that and that printed nothing: the session reads git ended by a signal as exit 1 too. That, and output the
 * session cut short, fail, so a review is whole or not at all. A file it can't read is no file.
 */
export function ioOf($: EngineInterface): Io {
  return {
    git: async (args) => {
      const done = await $.process.run(["git", ...args]);
      if (
        done.exitCode > 1 ||
        (done.exitCode === 1 && (done.stdout || !no(args)))
      ) {
        throw new Error(
          done.stderr.trim() || `git exited with ${done.exitCode}`
        );
      }
      if (done.isStdoutTruncated) {
        throw new Error("git printed more than the mod can read (4 MiB)");
      }
      return done.stdout;
    },
    read: (root, path) => $.fs.read(`${root}/${path}`).catch(() => undefined),
  };
}
