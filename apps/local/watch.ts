import { mkdirSync, readdirSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { basename, dirname, join } from "node:path";

import type { Io } from "@treefy/core";

// In the git folder: what changes as git reads, as objects pile up, or as the server keeps its copies, which no review shows; and
// the review file, which watchReview tells apart
const QUIET =
  /(^|\/)(objects|logs)\/|(^|\/)index$|\.lock$|^treefy$|^treefy\/cache(\/|$)|^treefy\/review\.json/;

/**
 * Watches a repo for what a review would show: each folder of its git folder (refs, HEAD, its worktrees' and submodules' own, the
 * review sessions in .git/treefy), but for its objects, logs, index and locks; and each folder its files sit in, tracked or new and
 * not ignored, and the folders above them, in it, its worktrees and its submodules. Folders, not files: git replaces a ref's file
 * each time it moves it, and a file's watch would stay on the one replaced. Once things settle, `wait` ms after the last change, it finds the folders again, as worktrees, submodules and
 * folders come and go, watches the new ones and drops the gone, keeping the rest, so no change is lost while it does; then calls
 * `changed`. `ready` is kept once the first folders are watched; `stop` stops it.
 */
export function watchRepo(
  io: Io,
  top: string,
  changed: () => void,
  wait = 300
): { ready: Promise<void>; stop: () => void } {
  const watchers = new Map<string, FSWatcher>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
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
      // Each folder to watch, with what in it counts
      const want = new Map<string, (file: string) => boolean>();
      for (const t of [...trees, ...subs]) {
        for (const f of (
          await io
            .git(["-C", t, "ls-files", "-z", "-co", "--exclude-standard"])
            .catch(() => "")
        ).split("\0")) {
          // Its folder and those above it, where a new folder shows up
          for (let d = f && dirname(f); d && !want.has(join(t, d));) {
            want.set(join(t, d), () => true);
            d = d === "." ? "" : dirname(d);
          }
        }
      }
      const walk = (dir: string, rel: string) => {
        want.set(dir, (f) => !QUIET.test(rel + f));
        try {
          for (const e of readdirSync(dir, { withFileTypes: true })) {
            if (e.isDirectory() && !QUIET.test(`${rel}${e.name}/`)) {
              walk(join(dir, e.name), `${rel}${e.name}/`);
            }
          }
        } catch {}
      };
      walk(git, "");
      if (stopped) {
        return;
      }
      for (const [dir, keep] of want) {
        if (!watchers.has(dir)) {
          try {
            const w = watch(dir, (kind, file) => {
              // Its folder removed or moved: the watch dropped, to be set again if it comes back
              if (kind === "rename" && file === basename(dir)) {
                (w.close(), watchers.delete(dir));
              }
              if (!file || keep(String(file))) {
                settle();
              }
            });
            watchers.set(dir, w);
          } catch {}
        }
      }
      for (const [dir, w] of watchers) {
        if (!want.has(dir)) {
          (w.close(), watchers.delete(dir));
        }
      }
    } catch {}
  };
  // One at a time, in order, so the last to finish read git last
  let arming = arm();
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      arming = arming.then(arm).then(() => {
        if (!stopped) {
          changed();
        }
      });
    }, wait);
  };
  return {
    ready: arming,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      for (const w of watchers.values()) {
        w.close();
      }
    },
  };
}

/**
 * Watches the store's review file, which every app showing a repo of its home writes: calls `changed` once its writes settle,
 * `wait` ms after the last. The store's folder is made when there is none, as a folder is watched, not the file a rename replaces.
 * `ready` is kept once it's watched; `stop` stops it.
 */
export function watchReview(
  store: Promise<string>,
  changed: () => void,
  wait = 50
): { ready: Promise<void>; stop: () => void } {
  let watcher: FSWatcher | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const ready = store
    .then((dir) => {
      if (stopped) {
        return;
      }
      mkdirSync(dir, { recursive: true });
      watcher = watch(dir, (_, file) => {
        if (!file || String(file) === "review.json") {
          clearTimeout(timer);
          timer = setTimeout(changed, wait);
        }
      });
    })
    .catch(() => {});
  return {
    ready,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      watcher?.close();
    },
  };
}
