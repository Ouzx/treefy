import { signal } from "@preact/signals";
import { normal, resolve } from "@treefy/core";
import type { Node, Review } from "@treefy/core";
import { useEffect } from "preact/hooks";

import { go, name, project, src } from "../store";
import type { Route } from "../store";
import { places } from "./tree";

// The files a doc's code references name: each repo's docs name its files from its own top, or by the end of their path, so every part
// of the app asks here which file that is, as the review reads it (core's paths.ts#resolve)

/** Every file the repo tracks, its submodules' too, as the server last listed them for the project open. */
const listed = signal<
  { name: string; files: ReadonlySet<string>; cut: boolean } | undefined
>(undefined);
/** The list of the project open, none before it's read, nor in a snapshot, which has none. */
export const repoFiles = () =>
  listed.value?.name === name.value ? listed.value : undefined;

let reading: { name: string; done: Promise<void> } | undefined;
/** Reads the project's files, one read at a time: the list already here stays shown till then. */
function readFiles() {
  const at = name.value;
  if (reading?.name !== at) {
    const mine = {
      name: at,
      done: Promise.resolve(src.value.files?.(at))
        .then((l) => {
          if (l && name.value === at) {
            listed.value = { name: at, cut: l.cut, files: new Set(l.files) };
          }
        })
        .catch(() => {})
        .finally(() => reading === mine && (reading = undefined)),
    };
    reading = mine;
  }
  return reading!.done;
}
/** The project's files, read as the view opens and again each time it does. */
export function useRepoFiles() {
  const at = name.value;
  useEffect(() => void readFiles(), [at]);
  return repoFiles();
}

/** The repo inside the workspace that holds a path, by its folder from the top, the deepest; "" for the workspace's own. */
const repoOf = (path: string) =>
  Object.keys(project.value?.inner ?? {})
    .filter((x) => path.startsWith(`${x}/`))
    .sort((a, b) => b.length - a.length)[0] ?? "";

/** A list's files by the repo each is in, each by its path there: made once a list, and again as the project says which repos it holds. */
const byRepo = new WeakMap<
  ReadonlySet<string>,
  { inner: unknown; repos: Map<string, Set<string>> }
>();
function filesIn(files: ReadonlySet<string>, repo: string) {
  const inner = project.value?.inner;
  const known = byRepo.get(files);
  const repos: Map<string, Set<string>> = known && known.inner === inner
    ? known.repos
    : new Map();
  if (!repos.size) {
    for (const f of files) {
      const at = repoOf(f);
      const own = at ? f.slice(at.length + 1) : f;
      const list = repos.get(at);
      if (list) {
        list.add(own);
      } else {
        repos.set(at, new Set([own]));
      }
    }
    byRepo.set(files, { inner, repos });
  }
  return repos.get(repo) ?? new Set<string>();
}

/** The files a change holds after it, with the ones the repo has: what a reference read in a review may name. */
const withChange = new WeakMap<
  Review,
  { of: ReadonlySet<string> | undefined; all: ReadonlySet<string> }
>();
function filesOf(review?: Review) {
  const of = repoFiles()?.files;
  if (!review) {
    return of;
  }
  let known = withChange.get(review);
  if (!known || known.of !== of) {
    const changed = review.files.flatMap((f) =>
      f.status === "deleted" ? [] : [f.path]
    );
    known = { of, all: new Set([...(of ?? []), ...changed]) };
    withChange.set(review, known);
  }
  return known.all;
}

/**
 * The file a doc's reference names, by its path from the workspace's top: in the doc's own repo, from its top, from the doc's folder, or
 * the one file whose path ends so; else as written from the workspace's top. One that is nowhere, or not listed yet, is where the doc's
 * repo would have it.
 */
export function fileNamed(doc: string, path: string, review?: Review): string {
  const repo = repoOf(doc);
  const under = (p: string) => (repo ? `${repo}/${p}` : p);
  const files = filesOf(review);
  const own = files && filesIn(files, repo);
  const [hit] = own
    ? resolve(own, repo ? doc.slice(repo.length + 1) : doc, path)
    : [];
  const p = normal(path);
  return hit === undefined ? (files?.has(p) ? p : under(p)) : under(hit);
}

/** Every code place a node of a doc names, each by its file from the workspace's top. */
export const codeOf = (doc: string, n: Node, review?: Review) =>
  places(n).map((pl) => ({ ...pl, path: fileNamed(doc, pl.path, review) }));

/** Opens the file a doc's reference names, at its line or symbol; the repo's files read first where they weren't, to find it by. */
export async function openRef(
  doc: string,
  { path, line, symbol }: { path: string; line?: number; symbol?: string },
  more: Partial<Route> = {},
  review?: Review
) {
  const at = name.value;
  if (!repoFiles()) {
    await readFiles();
  }
  if (name.value === at) {
    go({
      view: "files",
      file: fileNamed(doc, path, review),
      line,
      symbol,
      ...more,
    });
  }
}

/** The same from prose, where a code reference is an element that carries its place (shared/md.ts); whether the press was on one. */
export function openRefAt(
  doc: string,
  e: MouseEvent,
  more?: Partial<Route>,
  review?: Review
) {
  const ref = (e.target as HTMLElement).closest<HTMLElement>("[data-path]");
  if (ref) {
    const { path, line, symbol } = ref.dataset;
    void openRef(
      doc,
      { path: path!, line: line ? Number(line) : undefined, symbol },
      more,
      review
    );
  }
  return !!ref;
}
