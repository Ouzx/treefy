import { docDiff, treeDoc } from "../doc";
import type { TreeDoc } from "../doc";
import type { Io } from "../git";
import { wordMarks } from "../marks";
import type { Diff, Tree } from "../parse";
import { onlyChips } from "../same";
import { walk } from "./refs";
import { docPaths, filesAt, isEmpty, texts } from "./repo";
import type { Part } from "./target";
import type { DocChange } from "./types";

/** One repo's part, loaded: its files at either version, the files each version holds, its tree docs read, and its code changes. */
export async function load(io: Io, p: Part) {
  const text = texts(io, p.dir);
  const cache = new Map<string, Promise<string | undefined>>();
  const at = (rev: string, path: string) => {
    const key = `${rev}:${path}`;
    if (!cache.has(key)) {
      cache.set(key, rev ? text(key) : io.read(p.dir, path));
    }
    return cache.get(key)!;
  };
  const left = p.tip ?? p.head;
  const [after, before, found] = await Promise.all([
    filesAt(io, p.dir, p.head),
    isEmpty(p.base) ? new Set<string>() : filesAt(io, p.dir, p.base),
    docPaths(io, p.dir, left),
  ]);
  const files: Record<Diff, Set<string>> = { "+": after, "-": before };

  // The tree docs the change touched, then the rest, unchanged
  const docs: ReturnType<typeof walk>[] = [];
  const make = (
    path: string,
    from: string | undefined,
    status: DocChange["status"],
    a?: TreeDoc,
    b?: TreeDoc
  ) => {
    const drawn: Tree[] = [];
    const diff = docDiff(a, b, drawn);
    docs.push(
      walk(
        {
          path,
          ...(from && { from }),
          status,
          title: (b ?? a)!.title,
          ...diff,
          attach: [],
        },
        drawn[0]
      )
    );
  };
  const docAt = async (rev: string, path: string) =>
    treeDoc((await at(rev, path)) ?? "");
  const touched = p.changes.filter(
    (f) => /\.md$/i.test(f.path) || /\.md$/i.test(f.from ?? "")
  );
  const versions = await Promise.all(
    touched.map((f) =>
      Promise.all([
        f.status === "added" ? undefined : docAt(p.base, f.from ?? f.path),
        f.status === "deleted" ? undefined : docAt(p.head, f.path),
      ])
    )
  );
  for (const [i, f] of touched.entries()) {
    const [a, b] = versions[i]!;
    if (a || b) {
      make(f.path, f.from, f.status, a, b);
    }
  }
  const changed = new Set(docs.map(({ doc }) => doc.path));
  // One that is a tree doc on one side alone is a plain file on the other, whose words no tree holds: its lines are read too
  const plain = new Set(
    touched.flatMap((f, i) =>
      f.status !== "added" &&
      f.status !== "deleted" &&
      versions[i]!.filter(Boolean).length === 1
        ? [f.path]
        : []
    )
  );
  // One changed in no word a node or a section has, as renamed alone, by its title or how its tree is fenced: nothing else says so
  const quiet = new Set(
    docs.flatMap(({ doc, tree }) =>
      (doc.status === "modified" || doc.status === "renamed") &&
      !wordMarks(doc, tree).length &&
      !onlyChips(doc, tree).size
        ? [doc.path]
        : []
    )
  );
  // A doc the change renamed is read at its new path alone: never again at its old one, which main's tip may still hold
  const moved = new Set(docs.flatMap(({ doc }) => doc.from ?? []));
  const rest = found.filter((path) => !changed.has(path) && !moved.has(path));
  const same = await Promise.all(rest.map((path) => docAt(left, path)));
  for (const [i, path] of rest.entries()) {
    if (same[i]) {
      make(path, undefined, "unchanged", same[i], same[i]);
    }
  }
  return {
    io,
    p,
    at,
    files,
    docs,
    // A tree doc's lines are its nodes' to show; a new mode is in none of them, so it's a change of the file, with no lines
    code: p.changes.flatMap((f) =>
      !changed.has(f.path) || plain.has(f.path) || quiet.has(f.path)
        ? [f]
        : f.executable === undefined
          ? []
          : [{ ...f, hunks: [] }]
    ),
    out: (path: string) => `${p.prefix}${path}`,
  };
}
export type Loaded = Awaited<ReturnType<typeof load>>;
