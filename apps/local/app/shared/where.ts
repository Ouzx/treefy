import { signal } from "@preact/signals";
import { repoIn, symbolLines } from "@treefy/core";

import { project, readFile, reviews, route, src, toast } from "../store";
import type { Side } from "../types";
import { appWindow } from "./appwin";
import { body } from "./derive";
import { githubUrl, vscodeUrl } from "./editor";
import { codeOf } from "./named";
import { allPrs } from "./prs";
import { model } from "./tree";
import { copy } from "./util";

/** The line the pointer is on in Files' viewer, else the line it shows first: where `.` opens the editor. */
export const here = signal<
  { path: string; line: number; at?: { entry: string; side: Side } } | undefined
>(undefined);

/**
 * Where you are, as a file and a line: the line in Files; in a review, the change picked (its first changed line), else the node
 * picked; in Docs, the node picked. A node is at its first code place, a symbol where the core finds it.
 */
export async function placeHere(): Promise<
  { path: string; line: number; at?: { entry: string; side: Side } } | undefined
> {
  const r = route.value;
  if (r.view === "files") {
    return here.value;
  }
  const review = r.entry ? reviews.value.get(r.entry) : undefined;
  if (r.view === "review" && review && r.file) {
    const f = review.files.find((x) => x.path === r.file);
    const h = r.hunk === undefined ? undefined : f?.hunks[r.hunk];
    let n = h?.new ?? 1;
    for (const l of h ? body(h.lines) : []) {
      if (l[0] === "+") {
        break;
      }
      if (l[0] !== "-") {
        n++;
      }
    }
    if (f) {
      return { path: f.path, line: Math.max(1, n) };
    }
  }
  if (
    (r.view === "review" || r.view === "docs") &&
    r.doc &&
    r.node !== undefined
  ) {
    // A review's node ids are its diff tree's
    const tree =
      r.view === "review"
        ? review?.docs.find((d) => d.path === r.doc)?.tree
        : project.value?.catalog.flows.find((f) => f.path === r.doc)?.tree;
    const n = tree === undefined ? undefined : model(tree).byId.get(r.node);
    const pl = n
      ? codeOf(r.doc, n, r.view === "review" ? review : undefined)[0]
      : undefined;
    if (!pl) {
      return undefined;
    }
    const text = pl.symbol && !pl.line ? await readFile(pl.path) : undefined;
    return {
      path: pl.path,
      line:
        pl.line ??
        (text && pl.symbol ? symbolLines(text, pl.symbol)?.[0] : undefined) ??
        1,
    };
  }
  return undefined;
}

/**
 * Goes to a link outside the app: an editor's in place, a web page in a new tab of your browser. The app window's own new tab is in
 * treefy's browser profile, which has none of your sign-ins (ADR-076), so there the server has the system open it; where that can't, it
 * says so, the address copied.
 */
export function visit(url: string) {
  if (url.startsWith("vscode:")) {
    return Object.assign(document.createElement("a"), { href: url }).click();
  }
  const { visit: outside } = src.value;
  if (!(outside && appWindow(location.search, false))) {
    return void open(url, "_blank", "noopener");
  }
  outside(url).catch(async () =>
    toast(
      (await copy(url))
        ? `Your browser didn't open. The address is copied: ${url}`
        : `Your browser didn't open: ${url}`
    )
  );
}

/** A link's press in the app window, whichever button: a web page in a new tab goes by `visit`; any other link is the browser's. */
export function leave(e: MouseEvent) {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>(
    'a[target="_blank"]'
  );
  if (
    a &&
    !e.defaultPrevented &&
    e.button < 2 &&
    /^https?:$/.test(a.protocol)
  ) {
    e.preventDefault();
    visit(a.href);
  }
}

/** Opens a change's PR on GitHub, as its button in the top bar, Shift and G and the box do; a change with none says so. */
export const openPr = (url: string | undefined) =>
  url ? visit(url) : toast("This change has no PR on GitHub");

/**
 * `.`: VS Code at the line you're on, in the working tree it's in: a worktree's, or the one its branch is checked out in. A
 * submodule's worktree holds its files without the submodule's folder a review's paths start with; a file outside it, in the repo.
 */
export async function openInEditor() {
  const p = project.value;
  if (!p?.root || src.value.snapshot) {
    return toast("Opening VS Code needs the local server: treefy app");
  }
  const at = await placeHere();
  if (!at) {
    return toast("Point at a line in Files, or pick a change or a node, first");
  }
  const e = p.entries.find((x) => x.id === route.value.entry);
  const dir = e?.target.kind === "worktree" ? e.target.path : e?.worktree;
  const sub = p.catalog.variants.find((v) => v.id === e?.id)?.repos[0] ?? "";
  const mine = !sub || at.path.startsWith(`${sub}/`);
  visit(
    dir && mine
      ? vscodeUrl(dir, sub ? at.path.slice(sub.length + 1) : at.path, at.line)
      : vscodeUrl(p.root, at.path, at.line)
  );
}

/**
 * The same place on GitHub: the line at its commit or branch (a worktree's, the branch checked out there), else the PR, commit or
 * branch picked, else the repo. In a workspace, on the page of the repo that holds it, at its path there; where that repo hasn't the
 * branch, on the one checked out at the top, or a repo inside's default one.
 */
export async function openOnGitHub() {
  const p = project.value;
  const r = route.value;
  // A PR of a repo inside is on that repo's page
  const pr =
    r.view === "prs" ? allPrs.value.find((x) => x.id === r.pr) : undefined;
  if (pr?.url) {
    return visit(pr.url);
  }
  const at = await placeHere();
  const entry = r.entry ?? "";
  const kind = entry.slice(0, entry.indexOf(":"));
  const review = reviews.value.get(entry);
  // The repos that have the change, by their paths from the top; and the file's, the deepest whose folder holds it
  const has = review?.repos.map((x) => x.path) ??
    p?.catalog.variants.find((v) => v.id === entry)?.repos ?? [""];
  const repo = at
    ? (repoIn(Object.keys(p?.inner ?? {}), at.path) ?? "")
    : (has[0] ?? "");
  const page = repo ? p?.inner?.[repo] : p?.github;
  if (!p || !page) {
    return toast("This repo's origin isn't on GitHub");
  }
  const elsewhere = repo ? "HEAD" : (p.head.branch ?? p.head.rev);
  const rev =
    at?.at?.side === "base"
      ? review?.repos.find((x) => x.path === repo)?.base
      : has.includes(repo)
        ? kind === "branch" || kind === "commit"
          ? entry.slice(kind.length + 1)
          : (p.entries.find((x) => x.id === entry)?.branch ?? elsewhere)
        : elsewhere;
  if (at && rev) {
    const path = repo ? at.path.slice(repo.length + 1) : at.path;
    return visit(githubUrl(page, rev, path, at.line));
  }
  visit(
    kind === "commit"
      ? `${page}/commit/${rev}`
      : kind === "branch"
        ? `${page}/tree/${rev}`
        : page
  );
}
