import { signal } from "@preact/signals";
import { normal, resolve, resolveLink } from "@treefy/core";
import type { Catalog, Node, Review } from "@treefy/core";
import { useEffect } from "preact/hooks";

import { name, project, src } from "../store";
import type { ReadAt } from "../store";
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
export function readFiles() {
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

/** Where a reference is read: a side of a review, none the working tree; a linked repo's, by its project. */
type On = Partial<ReadAt>;
/** The docs of the linked repos opened here, by their project: what a link in one of them leads to. */
export const linkedDocs = new Map<string, Catalog>();
const docsOf = (repo?: string) =>
  (repo === undefined ? undefined : linkedDocs.get(repo)) ??
  project.value?.catalog;

/**
 * What a peek shows: a name of code, where it's defined or used; a file, at its symbol or line; a tree doc, at a node by its name; or what
 * a PR, a branch, a repo or a commit named in words is.
 * `at` is where it's read, none the working tree.
 */
export type Peeked = { at?: ReadAt } & (
  | {
      word: string;
      path: string;
      line?: number;
      mode: "defs" | "uses";
      /** The place picked among them, for a peek opened again as it was left: what it shows is decided already. */
      pick?: { path: string; line: number };
    }
  | { path: string; line?: number; symbol?: string }
  | { doc: string; node?: string }
  // A PR, a branch, a repo or a commit, as its writer names it (chips.ts#gitOf)
  | { git: string }
);
/** The peek open: what it opened at, and what it showed, each step in it a press further, the last the one shown. */
export interface Peeking {
  id: number;
  on?: Element | Range;
  steps: Peeked[];
}
export const peeking = signal<Peeking | undefined>(undefined);

let opened = 0;
/** What was pressed last, by the pointer or the keys: what a peek opens at when its opener doesn't say. */
let pressed: Element | undefined;
if (typeof window !== "undefined") {
  addEventListener(
    "click",
    (e) => {
      const el = e.target as Element;
      pressed = el.closest(".s-wiki, button, a, [role=button]") ?? el;
    },
    true
  );
}

/**
 * Opens something right where it was pressed, over the page, which stays as it is (modules/peek/Peek.tsx); pressed in a peek, that
 * peek goes a step on.
 */
export function peek(to: Peeked, on: Element | Range | undefined = pressed) {
  const open = peeking.peek();
  const from = on && "closest" in on ? on : on?.startContainer.parentElement;
  peeking.value =
    open && from?.closest(".pk")
      ? { ...open, steps: [...open.steps, to] }
      : { id: ++opened, on, steps: [to] };
}

const sideOf = ({ entry, side, repo }: On): { at?: ReadAt } =>
  entry || repo
    ? {
        at: { entry: entry ?? "", side: side ?? "head", ...(repo && { repo }) },
      }
    : {};

/**
 * Opens the file a doc's reference names, in place, at its line or symbol, a tree doc as its tree; the repo's files read first where
 * they weren't, to find it by.
 */
export async function openRef(
  doc: string,
  { path, line, symbol }: { path: string; line?: number; symbol?: string },
  on: On = {},
  review?: Review
) {
  const at = name.value;
  const where = pressed;
  if (!repoFiles()) {
    await readFiles();
  }
  if (name.value === at) {
    // A linked repo's files aren't listed here: as its doc writes them, from its top
    const file = on.repo ? normal(path) : fileNamed(doc, path, review);
    const cat = docsOf(on.repo);
    const tree = !line && !symbol && cat?.flows.some((f) => f.path === file);
    peek(
      {
        ...(tree ? { doc: file } : { path: file, line, symbol }),
        ...sideOf(on),
      },
      where
    );
  }
}

/** A wikilink's doc as a path in the catalog. */
export const resolveDoc = (cat: Catalog, link: string) =>
  resolveLink(
    cat.flows.map((f) => f.path),
    link
  );

/** Opens the tree doc a wikilink names, in place, at its node; one in a linked repo by its path there. */
export const openDoc = (
  { doc, node }: { doc: string; node?: string },
  on: On = {}
) =>
  peek({
    doc: resolveDoc(docsOf(on.repo)!, doc) ?? `${doc.replace(/\.md$/i, "")}.md`,
    node,
    ...sideOf(on),
  });

/** The same from prose, where a reference is an element that carries its place (shared/md.ts); whether the press was on one. */
export function openRefAt(
  doc: string,
  e: MouseEvent,
  on?: On,
  review?: Review
) {
  const ref = (e.target as HTMLElement).closest<HTMLElement>(
    "[data-path], [data-doc]"
  );
  if (ref) {
    const { path, line, symbol, doc: link, node } = ref.dataset;
    if (link) {
      openDoc({ doc: link, node }, on);
    } else {
      void openRef(
        doc,
        { path: path!, line: line ? Number(line) : undefined, symbol },
        on,
        review
      );
    }
  }
  return !!ref;
}
