import { docDiff, treeDoc } from "../doc";
import type { TreeDoc } from "../doc";
import type { Io } from "../git";
import type { Diff } from "../parse";
import { walk } from "./refs";
import { EMPTY, docPaths, filesAt } from "./repo";
import type { Part } from "./target";
import type { DocChange } from "./types";

/** One repo's part, loaded: its files at either version, the files each version holds, its tree docs read, and its code changes. */
export async function load(io: Io, p: Part) {
  const run = (...args: string[]) => io.git(["-C", p.dir, ...args]);
  const cache = new Map<string, Promise<string | undefined>>();
  const at = (rev: string, path: string) => {
    const key = `${rev}:${path}`;
    if (!cache.has(key)) {
      cache.set(
        key,
        rev ? run("show", key).catch(() => undefined) : io.read(p.dir, path)
      );
    }
    return cache.get(key)!;
  };
  const left = p.tip ?? p.head;
  const [after, before, found] = await Promise.all([
    filesAt(io, p.dir, p.head),
    p.base === EMPTY ? new Set<string>() : filesAt(io, p.dir, p.base),
    docPaths(io, p.dir, left),
  ]);
  const files: Record<Diff, Set<string>> = { "+": after, "-": before };

  // The tree docs the change touched, then the rest, unchanged
  const docs: DocChange[] = [];
  const make = (
    path: string,
    from: string | undefined,
    status: DocChange["status"],
    a?: TreeDoc,
    b?: TreeDoc
  ) =>
    docs.push({
      path,
      ...(from && { from }),
      status,
      title: (b ?? a)!.title,
      ...docDiff(a, b),
      attach: [],
    });
  for (const f of p.changes) {
    if (!/\.md$/i.test(f.path) && !/\.md$/i.test(f.from ?? "")) {
      continue;
    }
    const a =
      f.status === "added"
        ? undefined
        : treeDoc((await at(p.base, f.from ?? f.path)) ?? "");
    const b =
      f.status === "deleted"
        ? undefined
        : treeDoc((await at(p.head, f.path)) ?? "");
    if (a || b) {
      make(f.path, f.from, f.status, a, b);
    }
  }
  const changed = new Set(docs.map((d) => d.path));
  // A doc the change renamed is read at its new path alone: never again at its old one, which main's tip may still hold
  const moved = new Set(docs.flatMap((d) => d.from ?? []));
  for (const path of found) {
    const d =
      changed.has(path) || moved.has(path)
        ? undefined
        : treeDoc((await at(left, path)) ?? "");
    if (d) {
      make(path, undefined, "unchanged", d, d);
    }
  }
  return {
    io,
    p,
    at,
    files,
    docs: docs.map(walk),
    code: p.changes.filter((f) => !changed.has(f.path)),
    out: (path: string) => `${p.prefix}${path}`,
  };
}
export type Loaded = Awaited<ReturnType<typeof load>>;
