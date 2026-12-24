import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { changes, fileNow, name, readFile } from "../store";
import type { Side } from "../types";

/** A side of a change a file is read on; none, the working tree. */
type At = { entry: string; side: Side };

const keyOf = (path: string, at?: At) =>
  JSON.stringify([name.value, at?.entry, at?.side, path]);

// The files read since the change the server told last
let last = 0;
const since = new Set<string>();
/** A file's text as of the change the server told last: read once for it, however many show it; what a commit holds never changes. */
export function readSince(path: string, at?: At) {
  if (last !== changes.peek()) {
    last = changes.peek();
    since.clear();
  }
  const key = keyOf(path, at);
  const stale = last > 0 && !since.has(key) && !at?.entry.startsWith("commit:");
  since.add(key);
  return readFile(path, at, stale);
}

/**
 * A file's text for a view that shows it: null while it's first read, undefined where there is none, or, with `orTree`, the working
 * tree's then. Read again as the server tells a change, while the view is there, and as `links` changes; the view draws again only
 * when it says something else.
 */
export function useText(
  path: string | undefined,
  at?: At,
  { orTree = false, links = "" } = {}
): string | undefined | null {
  const key = path === undefined ? undefined : keyOf(path, at);
  const [got, setGot] = useState<{ of: string; text?: string }>();
  // Read before, it draws at once
  const before = useMemo(() => {
    const text = path === undefined ? null : fileNow(path, at);
    return text === undefined && at && orTree ? fileNow(path!) : text;
  }, [key]);
  const read = useRef<string>(undefined);
  useEffect(() => {
    if (path === undefined || key === undefined) {
      return;
    }
    let live = true;
    let asked = 0;
    let shown = 0;
    const ask = async (one: typeof readFile) => {
      const mine = ++asked;
      const text =
        (await one(path, at)) ?? (at && orTree ? await one(path) : undefined);
      // An answer a newer one overtook says what the file was
      if (live && mine > shown) {
        shown = mine;
        setGot((was) =>
          was?.of === key && was.text === text ? was : { of: key, text }
        );
      }
    };
    // The same file again: only what's linked changed, which no change told; one not there may be in a repo linked now
    if (read.current !== key) {
      void ask(readSince);
    } else if (got?.of !== key || got.text === undefined) {
      void ask((p, a) => readFile(p, a, true));
    }
    read.current = key;
    // Called at once with the changes so far, then as each is told
    let first = true;
    const stop = changes.subscribe(() => {
      if (!first) {
        void ask(readSince);
      }
      first = false;
    });
    return () => {
      live = false;
      stop();
    };
  }, [key, links]);
  return got && got.of === key ? got.text : before;
}
