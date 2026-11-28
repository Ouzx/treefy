import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";

import type { Io } from "@treefy/core";

/** Git and the files on disk, as the review reaches them from a shell. Git's exit 1 is its "no" (no match, no merge base), not a failure. */
export const io: Io = {
  git: (args) =>
    new Promise((resolve, reject) =>
      execFile(
        "git",
        args,
        { encoding: "utf-8", maxBuffer: Infinity },
        (err, out, text) =>
          err && err.code !== 1
            ? reject(new Error(text.trim() || err.message))
            : resolve(out)
      )
    ),
  // Regular files only: a link a repo holds to a device (/dev/zero) would never end
  read: async (path) =>
    (await stat(path).catch(() => undefined))?.isFile()
      ? readFile(path, "utf-8").catch(() => undefined)
      : undefined,
};
