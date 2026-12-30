import { existsSync, mkdirSync, readdirSync, statSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { basename, dirname, join, sep } from "node:path";

import { each, SIDE, submodules, worktrees } from "@treefy/core";
import type { Io } from "@treefy/core";

// In the git folder: what changes as git reads, as objects pile up, as a fetch writes what it brought (FETCH_HEAD, each time, if
// nothing), or as the server keeps its copies, or an image for a note, which no review shows; and the review file, which watchReview tells apart
const QUIET =
  /(^|\/)(objects|logs)\/|\.lock$|(^|\/)FETCH_HEAD$|^treefy$|^treefy\/(cache|images)(\/|$)|^treefy\/review\.json/;

/**
 * Watches a repo for what a review would show: each folder of its git folder (refs, HEAD, its worktrees' and submodules' own, the
 * review sessions in .git/treefy), and of a submodule's that keeps its own in its checkout, but for their objects, logs, index and
 * locks; and each folder its files sit in, tracked or new and not ignored, the folders above them and a new one still empty, in it,
 * its submodules and the worktrees of each. Folders, not files: git replaces a ref's file
 * each time it moves it, and a file's watch would stay on the one replaced. Once things settle, `wait` ms after the last change and
 * `most` ms after the first at the latest, it calls `changed`, once for all that changed while the time before was told. Only when a
 * folder, a worktree or a submodule came or went, or what git ignores changed, does it find the folders again first, watch the new
 * ones and drop the gone, keeping the rest, so no change is lost while it does. `ready` is kept once the first folders are watched;
 * `stop` stops it.
 */
export function watchRepo(
  io: Io,
  top: string,
  changed: () => void,
  wait = 300,
  most = 1000
): {
  ready: Promise<void>;
  /** How many changes its folders told so far, an index's too, but for the store's: the same number twice, and nothing changed between; undefined while a folder may be missing. */
  seen: () => number | undefined;
  stop: () => void;
} {
  const watchers = new Map<string, FSWatcher>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = 0;
  let queued = false;
  let stopped = false;
  // What changed since things last settled: a name in a git folder, or none, is a change; a worktree's files, by worktree, are
  // one unless git ignores each (an editor's swap file, a build's output), which asks git nothing more
  let sure = false;
  let written = new Map<string, Set<string>>();
  // Whether the folders to watch may be others than the ones watched
  let moved = false;
  // Whether each one it needs is watched: not while it sets them, nor when one was missed
  let whole = false;
  let count = 0;
  const arm = async () => {
    whole = false;
    let all = true;
    // What git couldn't say, or a folder that couldn't be watched (the system's limit), is asked again the next time
    const missed = () => ((all = false), "");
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
      const subs = (await submodules(io, top)).map(([dir]) => dir);
      // The top's worktrees and each submodule's, an agent's among them; and each submodule's git folder outside the top's, as one
      // that keeps it in its checkout does
      const trees = new Set([top, ...subs]);
      const gits = [git];
      const listed = await each([top, ...subs], SIDE, (r) =>
        worktrees(io, r).catch(() => (missed(), []))
      );
      for (const w of listed.flat()) {
        if (existsSync(w.path)) {
          trees.add(w.path);
        }
      }
      const kept = await each(subs, SIDE, (s) =>
        io
          .git([
            "-C",
            s,
            "rev-parse",
            "--path-format=absolute",
            "--git-common-dir",
          ])
          .catch(missed)
      );
      for (const g of kept.map((x) => x.trim())) {
        if (g && !`${g}/`.startsWith(`${git}/`)) {
          gits.push(g);
        }
      }
      // Each folder to watch, with what a name in it is: a change, none, or a worktree's file, its path there
      const want = new Map<
        string,
        (file: string) => boolean | "store" | "index" | [string, string]
      >();
      const held = await each([...trees], SIDE, async (t) => {
        const ls = (...args: string[]) =>
          io
            .git(["-C", t, "ls-files", "-z", ...args, "--exclude-standard"])
            .catch(missed);
        return [t, await ls("-co"), await ls("-o", "--directory")] as const;
      });
      for (const [t, files, fresh] of held) {
        for (const f of files.split("\0")) {
          // Its folder and those above it, where a new folder shows up
          for (let d = f && dirname(f); d && !want.has(join(t, d));) {
            want.set(join(t, d), inTree(t, d));
            d = d === "." ? "" : dirname(d);
          }
        }
        // A new folder with no file yet, where one may come much later
        for (const d of fresh.split("\0")) {
          if (d.endsWith("/") && !want.has(join(t, d.slice(0, -1)))) {
            want.set(join(t, d.slice(0, -1)), inTree(t, d.slice(0, -1)));
          }
        }
      }
      const walk = (dir: string, rel: string) => {
        want.set(dir, (f) =>
          f === "index"
            ? "index"
            : !QUIET.test(rel + f) &&
              (/^treefy(\/|$)/.test(rel + f) ? "store" : true)
        );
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
              const name = file ? String(file) : undefined;
              // Its folder removed or moved, or a file of its name in it: the watch dropped, to be set again, and the ones under
              // it, which went along with it
              if (kind === "rename" && name === basename(dir)) {
                for (const [at, x] of watchers) {
                  if (at === dir || at.startsWith(dir + sep)) {
                    (x.close(), watchers.delete(at));
                  }
                }
                count++;
                return settle(true, true);
              }
              const what = name ? keep(name) : true;
              // An index is written as git reads too, so no page is told; whoever asks is given what it holds now
              if (what === "index") {
                count++;
              } else if (what) {
                count += what === "store" ? 0 : 1;
                settle(
                  what === "store" ? true : what,
                  !name || folders(kind, dir, name)
                );
              }
            });
            // Windows says a folder removed as an error, which would end the app with no one listening
            w.on("error", () => {
              w.close();
              if (watchers.get(dir) === w) {
                watchers.delete(dir);
              }
              count++;
              settle(true, true);
            });
            watchers.set(dir, w);
          } catch {
            missed();
          }
        }
      }
      for (const [dir, w] of watchers) {
        if (!want.has(dir)) {
          (w.close(), watchers.delete(dir));
        }
      }
      whole = all;
    } catch {}
  };
  /** Whether what was written in a folder may change the folders to watch: a folder made, what git ignores, a submodule, a worktree moved. */
  const folders = (kind: string, dir: string, name: string) =>
    /^(\.gitignore|\.gitmodules|exclude|gitdir)$/.test(name) ||
    (kind === "rename" &&
      !!statSync(join(dir, name), {
        throwIfNoEntry: false,
      })?.isDirectory());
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
  // One at a time, in order, and one waiting at most, which takes all that changed until it starts
  let arming = arm();
  const pass = async () => {
    queued = false;
    const [all, files, anew] = [sure, written, moved];
    // Till they're found again, a new folder's files are in no watch
    const was = whole;
    whole &&= !anew;
    [sure, written, moved] = [false, new Map(), false];
    if (!all && (await ignored(files))) {
      whole = was;
      return;
    }
    if (anew || !whole) {
      await arm();
    }
    if (!stopped) {
      changed();
    }
  };
  const settle = (what: true | [string, string], anew: boolean) => {
    moved ||= anew;
    if (what === true) {
      sure = true;
    } else {
      written.set(what[0], (written.get(what[0]) ?? new Set()).add(what[1]));
    }
    if (timer === undefined) {
      first = Date.now();
    }
    clearTimeout(timer);
    // A file written all the time, as a log is, holds no other change back
    timer = setTimeout(
      () => {
        timer = undefined;
        if (!queued) {
          queued = true;
          arming = arming.then(pass);
        }
      },
      Math.max(0, Math.min(wait, first + most - Date.now()))
    );
  };
  return {
    ready: arming,
    seen: () => (whole && !moved ? count : undefined),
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
      watcher.on("error", () => watcher?.close());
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
      const folders = ["", "sessions", "tours", "prereviews", "lines"].map(
        (f) => join(dir, f)
      );
      // All made first: a folder made after the store is watched would be a change
      for (const f of folders) {
        mkdirSync(f, { recursive: true });
      }
      for (const f of folders) {
        const w = watch(f, (_, file) => {
          if (
            !file ||
            !/^(review\.json|cache)$|\.(lock|tmp)$/.test(String(file))
          ) {
            clearTimeout(timer);
            timer = setTimeout(changed, wait);
          }
        });
        w.on("error", () => w.close());
        watchers.push(w);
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
