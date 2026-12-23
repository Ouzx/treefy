import { mkdirSync, readdirSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { basename, dirname, join } from "node:path";

import type { Io } from "@treefy/core";

// In the git folder: what changes as git reads, as objects pile up, as a fetch writes what it brought (FETCH_HEAD, each time, if
// nothing), or as the server keeps its copies, or an image for a note, which no review shows; and the review file, which watchReview tells apart
const QUIET =
  /(^|\/)(objects|logs)\/|(^|\/)index$|\.lock$|(^|\/)FETCH_HEAD$|^treefy$|^treefy\/(cache|images)(\/|$)|^treefy\/review\.json/;

/**
 * Watches a repo for what a review would show: each folder of its git folder (refs, HEAD, its worktrees' and submodules' own, the
 * review sessions in .git/treefy), and of a submodule's that keeps its own in its checkout, but for their objects, logs, index and
 * locks; and each folder its files sit in, tracked or new and not ignored, the folders above them and a new one still empty, in it,
 * its submodules and the worktrees of each. Folders, not files: git replaces a ref's file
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
  // What changed since things last settled: a name in a git folder, or none, is a change; a worktree's files, by worktree, are
  // one unless git ignores each (an editor's swap file, a build's output), which asks git nothing more
  let sure = false;
  let written = new Map<string, Set<string>>();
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
      const subs = lines(
        await io
          .git(["-C", top, "submodule", "status", "--recursive"])
          .catch(() => "")
      ).map((l) => join(top, l.trim().split(/\s+/)[1]!));
      // The top's worktrees and each submodule's, an agent's among them, but a git folder git lists for an absorbed submodule's
      // own checkout; and each submodule's git folder outside the top's, as one that keeps it in its checkout does
      const trees = new Set([top, ...subs]);
      const gits = [git];
      for (const r of [top, ...subs]) {
        for (const l of lines(
          await io
            .git(["-C", r, "worktree", "list", "--porcelain"])
            .catch(() => "")
        )) {
          if (
            l.startsWith("worktree ") &&
            !`${l.slice(9)}/`.startsWith(`${git}/`)
          ) {
            trees.add(l.slice(9));
          }
        }
      }
      for (const s of subs) {
        const g = (
          await io
            .git([
              "-C",
              s,
              "rev-parse",
              "--path-format=absolute",
              "--git-common-dir",
            ])
            .catch(() => "")
        ).trim();
        if (g && !`${g}/`.startsWith(`${git}/`)) {
          gits.push(g);
        }
      }
      // Each folder to watch, with what a name in it is: a change, none, or a worktree's file, its path there
      const want = new Map<
        string,
        (file: string) => boolean | [string, string]
      >();
      for (const t of trees) {
        const ls = (...args: string[]) =>
          io
            .git(["-C", t, "ls-files", "-z", ...args, "--exclude-standard"])
            .catch(() => "");
        for (const f of (await ls("-co")).split("\0")) {
          // Its folder and those above it, where a new folder shows up
          for (let d = f && dirname(f); d && !want.has(join(t, d));) {
            want.set(join(t, d), inTree(t, d));
            d = d === "." ? "" : dirname(d);
          }
        }
        // A new folder with no file yet, where one may come much later
        for (const d of (await ls("-o", "--directory")).split("\0")) {
          if (d.endsWith("/") && !want.has(join(t, d.slice(0, -1)))) {
            want.set(join(t, d.slice(0, -1)), inTree(t, d.slice(0, -1)));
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
      for (const g of gits) {
        walk(g, "");
      }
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
              const what = file ? keep(String(file)) : true;
              if (what) {
                settle(what);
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
  const inTree = (t: string, d: string) => (f: string) =>
    [t, join(d, f)] as [string, string];
  /** Whether git ignores every file written, each in its worktree; when git can't say, they are a change. */
  const ignored = async (files: Map<string, Set<string>>) => {
    for (const [t, names] of files) {
      const out = await io
        .git(["-C", t, "check-ignore", "--", ...names])
        .catch(() => "");
      // A line each it ignores, an unusual name quoted on its line
      if (out.split("\n").filter(Boolean).length < names.size) {
        return false;
      }
    }
    return true;
  };
  // One at a time, in order, so the last to finish read git last
  let arming = arm();
  const settle = (what: true | [string, string]) => {
    if (what === true) {
      sure = true;
    } else {
      written.set(what[0], (written.get(what[0]) ?? new Set()).add(what[1]));
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      const [all, files] = [sure, written];
      [sure, written] = [false, new Map()];
      arming = arming.then(async () => {
        if (!all && (await ignored(files))) {
          return;
        }
        await arm();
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

/**
 * Watches a home's store, for a repo served on its own whose git folder doesn't hold it, as a submodule's doesn't: its sessions,
 * tours, pre-reviews, lines, doubts and links, not the review file (watch.ts#watchReview), the copies kept, the locks or the temp files.
 * Calls `changed` once writes settle, `wait` ms after the last. Its folders are made where there are none, as a folder is watched,
 * not a file a rename replaces. None when `store` gives none; `ready` once it watches; `stop` stops it.
 */
export function watchStore(
  store: Promise<string | undefined>,
  changed: () => void,
  wait = 300
) {
  const watchers: FSWatcher[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const ready = store
    .then((dir) => {
      if (!dir || stopped) {
        return;
      }
      const folders = [
        "",
        "sessions",
        "tours",
        "prereviews",
        "messages",
        "lines",
      ].map((f) => join(dir, f));
      // All made first: a folder made after the store is watched would be a change
      for (const f of folders) {
        mkdirSync(f, { recursive: true });
      }
      for (const f of folders) {
        watchers.push(
          watch(f, (_, file) => {
            if (
              !file ||
              !/^(review\.json|cache)$|\.(lock|tmp)$/.test(String(file))
            ) {
              clearTimeout(timer);
              timer = setTimeout(changed, wait);
            }
          })
        );
      }
    })
    .catch(() => {});
  return {
    ready,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      for (const w of watchers) {
        w.close();
      }
    },
  };
}
