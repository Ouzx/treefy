import type { Io } from "./git";
import type { Diff } from "./parse";
import {
  cutOff,
  orphans,
  overlaps,
  stale,
  strays,
  unbacked,
  unexplained,
  unreachable,
} from "./review/flags";
import { linksOf } from "./review/links";
import { load } from "./review/load";
import type { Loaded } from "./review/load";
import { partsOf } from "./review/parts";
import { atMost, each, once, selfOf, SIDE, worktrees } from "./review/repo";
import { parts } from "./review/target";
import type { Flag, Review, Target } from "./review/types";
import { around, linkedDocs, shelve, version } from "./review/workspace";
import type { Far, Shelved, Workspace } from "./review/workspace";

/** One repo's review: its tree docs and code changes, the links between them, and the flags. */
async function one(
  c: Loaded,
  ws: Workspace,
  mine: string | undefined,
  far: Far,
  changed: ReadonlySet<string>
) {
  const links = await linksOf(c);
  const loose = await unexplained(c, links);
  const flags = [
    ...loose.flags,
    ...unbacked(c, links),
    ...(await stale(c, ws, far, changed)),
    ...orphans(c),
    ...unreachable(c, ws),
    ...(await overlaps(c, mine)),
  ];
  const kept = c.docs.filter(
    ({ doc }) =>
      doc.status !== "unchanged" || links.some((l) => l.doc === c.out(doc.path))
  );
  return {
    docs: kept.map(({ doc, byId }) => {
      const path = c.out(doc.path);
      // Each node's links in its own version: a removed node's as they were, the rest as they are now
      const before =
        doc.status === "added"
          ? []
          : (ws["-"].graph.get(c.out(doc.from ?? doc.path))?.attach ?? []);
      const attach = [
        ...(ws["+"].graph.get(path)?.attach ?? []),
        ...before.filter((a) => byId.get(a.node)!.diff === "-"),
      ];
      const order = [...byId.keys()];
      attach.sort((a, b) => order.indexOf(a.node) - order.indexOf(b.node));
      return {
        ...doc,
        path,
        ...(doc.from && { from: c.out(doc.from) }),
        attach,
      };
    }),
    files: c.code.map((f) => ({
      ...f,
      path: c.out(f.path),
      ...(f.from && { from: c.out(f.from) }),
    })),
    links,
    flags,
    parts: await partsOf(c, kept),
    needless: loose.needless,
  };
}

/**
 * Reviews a target in the repo at `root`: the tree docs it touches, its code changes, the links between them, and the flags. `linked`
 * is the repos linked to the project (`treefy link`), each one's folder by its name: a link whose first folder names one resolves there,
 * in a branch's review in its worktree on that branch when it has one (`linkedDocs`). One whose first folder is a name the repo
 * itself goes by resolves in it (`selfOf`).
 */
export async function review(
  given: Io,
  root: string,
  target: Target,
  linked: Readonly<Record<string, string>> = {}
): Promise<Review> {
  const io = once(atMost(given));
  const list = await parts(io, root, target);
  const loaded = await Promise.all(list.map((p) => load(io, p)));
  const others = await around(io, root, list);
  // The tree docs a version holds: one the change deleted or added isn't in the other, nor is one it leaves, or finds, no tree doc
  const side = (v: Diff): Shelved[] => [
    ...loaded.flatMap((c) =>
      c.docs
        .map(({ doc, all }) => ({
          path: c.out(v === "-" ? (doc.from ?? doc.path) : doc.path),
          prefix: c.p.prefix,
          all: version(all, v === "+" ? "-" : "+"),
        }))
        // A tree has a node under its root
        .filter((d) => d.all.some(([id]) => id.includes(".")))
    ),
    ...others,
  ];
  const self = await selfOf(io, root);
  const ws: Workspace = {
    "+": shelve(side("+"), self),
    "-": shelve(side("-"), self),
  };
  const far = linkedDocs(io, linked, target, self);
  // The tree docs the change touched, in every repo it reviews, by their paths after it and before
  const changed = new Set(
    loaded.flatMap((c) =>
      c.docs
        .filter(({ doc }) => doc.status !== "unchanged")
        .flatMap(({ doc }) => [
          c.out(doc.path),
          ...(doc.from ? [c.out(doc.from)] : []),
        ])
    )
  );
  const mine = target.kind === "worktree" ? target.path : undefined;
  const out: Review = {
    target,
    repos: [],
    docs: [],
    files: [],
    links: [],
    flags: [],
  };
  const found = await each(loaded, SIDE, async (c) => {
    const { p } = c;
    const own =
      target.kind === "branch"
        ? (await worktrees(io, p.dir)).find((w) => w.branch === target.name)
            ?.path
        : mine;
    return { p, r: await one(c, ws, own, far, changed) };
  });
  for (const { p, r } of found) {
    out.repos.push({
      path: p.prefix.slice(0, -1),
      base: p.base,
      head: p.head,
    });
    out.docs.push(...r.docs);
    out.files.push(...r.files);
    out.links.push(...r.links);
    out.flags.push(...r.flags);
    if (r.parts.length) {
      out.parts = [...(out.parts ?? []), ...r.parts];
    }
    if (r.needless.length) {
      out.needless = [...(out.needless ?? []), ...r.needless];
    }
  }
  // A doc of a repo the review left out: one its root reached before the change and can't after it, and a link of it the change broke
  for (const { path } of others) {
    out.flags.push(...cutOff(ws, path, false));
  }
  out.flags.push(...(await strays(others, ws, far, changed)));
  const order: Flag["kind"][] = [
    "unexplained",
    "unbacked",
    "stale",
    "orphan",
    "unreachable",
    "overlap",
  ];
  out.flags.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return out;
}
