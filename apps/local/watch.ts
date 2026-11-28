import { watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { dirname, join } from "node:path";

import type { Io } from "@treefy/core";

// In the git folder: what changes as git reads, as objects pile up, or as the server keeps its copies, which no review shows
const QUIET =
  /(^|\/)(objects|logs)\/|(^|\/)index$|\.lock$|^treefy$|^treefy\/cache(\/|$)/;

/**
 * Watches a repo for what a review would show: its git folder whole (refs, HEAD, its worktrees' and submodules' own, the review
 * sessions in .git/treefy), but for its objects, logs, index and locks; and each folder its tracked files sit in, in it, its
 * worktrees and its submodules. Calls `changed` once things settle, `wait` ms after the last change, then finds the folders again,
 * as worktrees, submodules and folders come and go. Gives a function that stops it.
 */
export function watchRepo(
  io: Io,
  top: string,
  changed: () => void,
  wait = 300
): () => void {
  let watchers: FSWatcher[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (stopped) {
        return;
      }
      changed();
      void arm();
    }, wait);
  };
  const lines = (out: string) => out.split("\n").filter(Boolean);
  const arm = async () => {
    try {
      const git = (
        await io.git([
          "-C",
          top,
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ])
      ).trim();
      const trees = lines(
        await io.git(["-C", top, "worktree", "list", "--porcelain"])
      )
        .filter((l) => l.startsWith("worktree "))
        .map((l) => l.slice(9));
      const subs = lines(
        await io
          .git(["-C", top, "submodule", "status", "--recursive"])
          .catch(() => "")
      ).map((l) => join(top, l.trim().split(/\s+/)[1]!));
      const dirs = new Set<string>();
      for (const t of [...trees, ...subs]) {
        for (const f of (
          await io.git(["-C", t, "ls-files", "-z"]).catch(() => "")
        ).split("\0")) {
          if (f) {
            dirs.add(join(t, dirname(f)));
          }
        }
      }
      if (stopped) {
        return;
      }
      for (const w of watchers) {
        w.close();
      }
      watchers = [];
      const add = (
        path: string,
        recursive: boolean,
        keep: (file: string) => boolean
      ) => {
        try {
          watchers.push(
            watch(
              path,
              { recursive },
              (_, file) => (!file || keep(String(file))) && settle()
            )
          );
        } catch {}
      };
      add(git, true, (f) => !QUIET.test(f));
      for (const d of dirs) {
        add(d, false, () => true);
      }
    } catch {}
  };
  void arm();
  return () => {
    stopped = true;
    clearTimeout(timer);
    for (const w of watchers) {
      w.close();
    }
  };
}
