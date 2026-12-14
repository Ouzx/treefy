import { docDiff, label } from "../doc";
import type { TreeDoc } from "../doc";
import type { FileChange, Io } from "../git";
import { attached, resolveLink } from "../links";
import type { Diff, Node } from "../parse";
import { symbolLines } from "../symbols";
import type { Loaded } from "./load";
import { resolve } from "./paths";
import { name, walk } from "./refs";
import type { Ref } from "./refs";
import { EMPTY, baseOf, uncommitted, worktrees, z } from "./repo";
import type { Flag, Link } from "./types";
import type { Far, Shelved, Workspace } from "./workspace";

export const isTest = (path: string) =>
  /(^|[/.])(tests?|__tests__|__snapshots__|spec)\//i.test(path) ||
  /[._-](test|spec)\.[^/]+$/i.test(path) ||
  /(^|\/)test_[^/]*$/i.test(path);
export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** A submodule's pointer: each line its change adds or removes is a `Subproject commit`. */
const pointer = (f: FileChange) =>
  f.hunks.length > 0 &&
  f.hunks.every((h) =>
    h.lines.every((l) => !/^[-+]/.test(l) || /^[-+]Subproject commit /.test(l))
  );

/** Code changes no node explains: code only, not tests, Markdown, a submodule's pointer or `.gitmodules`. */
export function unexplained({ code, out }: Loaded, links: Link[]): Flag[] {
  return code.flatMap((f): Flag[] => {
    if (
      /\.md$/i.test(f.path) ||
      isTest(f.path) ||
      f.path === ".gitmodules" ||
      pointer(f)
    ) {
      return [];
    }
    const linked = new Set(
      links.filter((l) => l.file === out(f.path)).map((l) => l.hunk)
    );
    const loose = f.hunks.length
      ? f.hunks.map((_, i) => i).filter((i) => !linked.has(i))
      : linked.has(-1)
        ? []
        : [-1];
    if (!loose.length) {
      return [];
    }
    const what = f.hunks.length
      ? `${plural(loose.length, "hunk")} no node explains`
      : "no node explains the change";
    return [
      {
        kind: "unexplained",
        file: out(f.path),
        hunks: loose.filter((i) => i >= 0),
        text: `${out(f.path)}: ${what}`,
      },
    ];
  });
}

/** The ids of the nodes above one, nearest first. */
export const up = (id: string) =>
  id
    .split(".")
    .slice(0, -1)
    .map((_, i, parts) => parts.slice(0, i + 1).join("."))
    .reverse();

/**
 * Nodes reworded: in each run of changed siblings, the removed nodes paired in order with the added ones that took their place.
 * Under a reworded parent the removed children sit under its old words and the added ones under its new words, so those pair too.
 */
function twins(all: [string, Node][]) {
  const out = new Map<string, string>();
  const byId = new Map(all);
  const kids = (id: string) =>
    byId.get(id)!.children.map((c, i): [string, Node] => [`${id}.${i}`, c]);
  const pair = (removed: [string, Node][], added: [string, Node][]) =>
    removed.forEach(([id], i) => {
      const twin = added[i]?.[0];
      if (twin) {
        (out.set(id, twin), out.set(twin, id));
      }
    });
  const runs = (list: [string, Node][]) => {
    let run: [string, Node][] = [];
    for (const kid of [...list, undefined]) {
      if (kid?.[1].diff) {
        run.push(kid);
      } else {
        (pair(
          run.filter(([, n]) => n.diff === "-"),
          run.filter(([, n]) => n.diff === "+")
        ),
          (run = []));
      }
    }
  };
  runs(all.filter(([id]) => !id.includes(".")));
  for (const [id, n] of all) {
    runs(kids(id));
    const twin = n.diff === "-" && out.get(id);
    const loose = (list: [string, Node][], d: Diff) =>
      list.filter(([k, c]) => c.diff === d && !out.has(k));
    if (twin) {
      pair(loose(kids(id), "-"), loose(kids(twin), "+"));
    }
  }
  return out;
}

/**
 * Node changes with no code behind them: no link to the node or below it, nor, where nothing below it names code, to the
 * nearest node above that does. Navigation, a node that names no code and attaches other trees, needs none. A node reworded
 * is one change, said on its new words. Once for a new branch of nodes: below a flagged node, nothing more is.
 */
export function unbacked({ docs, out }: Loaded, links: Link[]): Flag[] {
  const flags: Flag[] = [];
  for (const { doc, all, byId, refs } of docs) {
    if (doc.status === "unchanged") {
      continue;
    }
    const linked = new Set(
      links.filter((l) => l.doc === out(doc.path)).map((l) => l.node)
    );
    const code = (id: string) => refs.get(id)!.some((r) => r.path);
    const below = (id: string) =>
      all.filter(([x]) => x === id || x.startsWith(`${id}.`)).map(([x]) => x);
    // Navigation, a node that names no code and attaches other trees (it or a node below it), needs none behind it
    const nav = (id: string) =>
      !below(id).some(code) &&
      below(id).some((x) => attached(byId.get(x)!).length > 0);
    const backed = (id: string) =>
      nav(id) ||
      below(id).some((x) => linked.has(x)) ||
      (!below(id).some(code) && linked.has(up(id).find(code) ?? ""));
    const twin = twins(all);
    const quiet = new Set<string>();
    for (const [id, n] of all) {
      const section = doc.sections.some((s) => s.node === id && s.change);
      if (!n.diff && !n.notes.some((x) => x.diff) && !section) {
        continue;
      }
      if (backed(id) || (twin.has(id) && backed(twin.get(id)!))) {
        continue;
      }
      quiet.add(id);
      if (quiet.has(up(id)[0] ?? "") || (n.diff === "-" && twin.has(id))) {
        continue;
      }
      const word = twin.has(id)
        ? "changed"
        : n.diff === "+"
          ? "added"
          : n.diff === "-"
            ? "removed"
            : "changed";
      flags.push({
        kind: "unbacked",
        doc: out(doc.path),
        node: id,
        text: `${out(doc.path)} › ${name(byId.get(id)!)}: ${word}, with no code change behind it`,
      });
    }
  }
  return flags;
}

/** Why a link, from a doc of the repo at `prefix`, names nothing in a version, '+' after the change or '-' before it. */
async function unlinked(
  r: Ref,
  prefix: string,
  ws: Workspace,
  far: Far,
  side: Diff
): Promise<string | undefined> {
  // A doc here, its own name as its first folder too, else one in the repo linked by the link's first folder
  const here = resolveLink(ws[side].paths, r.doc!, prefix, ws[side].self);
  const to = here === undefined ? await far(r.doc!) : ws[side].shelf.get(here);
  if (!to) {
    return `no tree doc ${r.doc}`;
  }
  if (
    r.node &&
    !to.all.some(([, n]) => label(n) === r.node!.replaceAll(/\s+/g, " "))
  ) {
    return `no ${r.node} in ${to.path}`;
  }
  return undefined;
}

/** Whether a link, from a doc of the repo at `prefix`, named a tree doc the change touched (`changed`) before it. */
const touches = (
  r: Ref,
  prefix: string,
  ws: Workspace,
  changed: ReadonlySet<string>
) =>
  changed.has(resolveLink(ws["-"].paths, r.doc!, prefix, ws["-"].self) ?? "");

/**
 * References that name nothing there: a file, symbol, line, tree doc or node; in the docs the change touched, or naming a file or
 * a doc it touched, `changed` holding the tree docs it touched in every repo it reviews.
 */
export async function stale(
  { p, at, files, docs, out }: Loaded,
  ws: Workspace,
  far: Far,
  changed: ReadonlySet<string>
): Promise<Flag[]> {
  const touched = new Set(
    p.changes.flatMap((f) => [f.path, ...(f.from ? [f.from] : [])])
  );
  /** Why a reference names nothing in a version, '+' after the change or '-' before it. */
  const why = async (
    r: Ref,
    from: string,
    side: Diff = "+"
  ): Promise<string | undefined> => {
    if (r.doc !== undefined) {
      return unlinked(r, p.prefix, ws, far, side);
    }
    const hit = resolve(files[side], from, r.path!);
    if (!hit.length) {
      return "no such file";
    }
    if (hit.length > 1) {
      return `${hit.length} files match`;
    }
    const text =
      r.symbol || r.line
        ? await at(side === "+" ? p.head : p.base, hit[0]!)
        : "";
    if (r.symbol && text !== undefined && !symbolLines(text, r.symbol)) {
      return `no ${r.symbol} in ${out(hit[0]!)}`;
    }
    const count = text
      ? text.split("\n").length - (text.endsWith("\n") ? 1 : 0)
      : 0;
    if (r.line && r.line > count) {
      return `${out(hit[0]!)} has ${plural(count, "line")}`;
    }
    return undefined;
  };
  /** In a doc the change left alone, only what the change touched: a file, or a tree doc it links to. */
  const mine = (r: Ref, doc: string) =>
    r.path
      ? resolve(files["-"], doc, r.path).some((f) => touched.has(f))
      : touches(r, p.prefix, ws, changed);
  const flags: Flag[] = [];
  for (const { doc, all, byId, refs } of docs) {
    if (doc.status === "deleted") {
      continue;
    }
    for (const [id] of all) {
      for (const r of refs.get(id)!) {
        if (
          !r.sides.includes("+") ||
          (doc.status === "unchanged" && !mine(r, doc.path))
        ) {
          continue;
        }
        const reason = await why(r, doc.path);
        // In a doc the change left alone (read from main's tip, it may name what main added since), only what the change broke
        if (
          reason &&
          !(doc.status === "unchanged" && (await why(r, doc.path, "-")))
        ) {
          flags.push({
            kind: "stale",
            doc: out(doc.path),
            node: id,
            ref: r.text,
            text: `${out(doc.path)} › ${name(byId.get(id)!)}: ${r.text}: ${reason}`,
          });
        }
      }
    }
  }
  return flags;
}

/**
 * In the docs of the repos a review leaves out, as their working trees hold them, the links the change broke: to a tree doc it
 * touched (`changed`), naming nothing there after the change where it held before.
 */
export async function strays(
  docs: (Shelved & { doc: TreeDoc })[],
  ws: Workspace,
  far: Far,
  changed: ReadonlySet<string>
): Promise<Flag[]> {
  const flags: Flag[] = [];
  for (const d of changed.size ? docs : []) {
    const { all, byId, refs } = walk({
      path: d.path,
      status: "unchanged",
      title: d.doc.title,
      ...docDiff(d.doc, d.doc),
      attach: [],
    });
    for (const [id] of all) {
      for (const r of refs.get(id)!) {
        if (r.doc === undefined || !touches(r, d.prefix, ws, changed)) {
          continue;
        }
        const reason = await unlinked(r, d.prefix, ws, far, "+");
        if (reason && !(await unlinked(r, d.prefix, ws, far, "-"))) {
          flags.push({
            kind: "stale",
            doc: d.path,
            node: id,
            ref: r.text,
            text: `${d.path} › ${name(byId.get(id)!)}: ${r.text}: ${reason}`,
          });
        }
      }
    }
  }
  return flags;
}

/** Sections that name no node, in the docs the change touched. */
export const orphans = ({ docs, out }: Loaded): Flag[] =>
  docs.flatMap(({ doc }) =>
    doc.status === "unchanged" || doc.status === "deleted"
      ? []
      : doc.sections.flatMap((s): Flag[] =>
          s.node || s.change === "-"
            ? []
            : [
                {
                  kind: "orphan",
                  doc: out(doc.path),
                  heading: s.heading,
                  text: `${out(doc.path)}: the section "${s.heading}" names no node`,
                },
              ]
        )
  );

/** What another worktree changes: on its branch since its base, and not committed yet. None for one git can't read (a branch with no commits yet). */
async function changesOf(
  io: Io,
  w: { path: string; head: string; branch?: string },
  committed = true
) {
  try {
    const out = new Set(await uncommitted(io, w.path));
    if (committed && w.branch && w.head) {
      for (const f of z(
        await io.git([
          "-C",
          w.path,
          "diff",
          "--name-only",
          "-z",
          await baseOf(io, w.path, w.head),
          w.head,
        ])
      )) {
        out.add(f);
      }
    }
    return out;
  } catch {
    return new Set<string>();
  }
}

/**
 * Tree docs the change touches that another worktree changes too. A worktree whose head holds the change's own head (its branch,
 * or one stacked on it) is not another; for one whose head ours holds, only what it hasn't committed counts. In a worktree's
 * review, ours is the worktree's HEAD, so a worktree stacked on another's branch holds that branch's commits.
 */
export async function overlaps(
  { io, p, docs, out }: Loaded,
  mine: string | undefined
): Promise<Flag[]> {
  const ours = docs
    .filter((d) => d.doc.status !== "unchanged")
    .map((d) => d.doc.path);
  if (!ours.length) {
    return [];
  }
  // Ours: the change's head; in a worktree's review, the HEAD its uncommitted changes sit on
  const ourHead = p.head || (p.base === EMPTY ? "" : p.base);
  /** The newest commit both heads hold. */
  const shared = async (head: string) =>
    ourHead && head
      ? (
          await io
            .git(["-C", p.dir, "merge-base", ourHead, head])
            .catch(() => "")
        ).trim()
      : "";
  const flags: Flag[] = [];
  for (const w of await worktrees(io, p.dir)) {
    const both = await shared(w.head);
    if (w.path === mine || (both && both === p.head)) {
      continue;
    }
    // Under ours (our branch is stacked on theirs): their commits are ours, only what they haven't committed is theirs
    const theirs = await changesOf(io, w, !(both && both === w.head));
    for (const path of ours.filter((x) => theirs.has(x))) {
      const text = `${out(path)}: also changed in the worktree ${w.path}${w.branch ? ` (${w.branch})` : ""}`;
      flags.push({
        kind: "overlap",
        doc: out(path),
        worktree: w.path,
        ...(w.branch && { branch: w.branch }),
        text,
      });
    }
  }
  return flags;
}

/** A doc its root can't reach after the change: one it touched, or one its root reached before; none without a root. */
export function cutOff(ws: Workspace, path: string, touched: boolean): Flag[] {
  const root = ws["+"].rootFor(path);
  return root && !ws["+"].reaches(path) && (touched || ws["-"].reaches(path))
    ? [
        {
          kind: "unreachable",
          doc: path,
          text: `${path}: the root tree, ${root}, can't reach it`,
        },
      ]
    : [];
}

/** Tree docs their root doc can't reach after the change: the ones it touched, and the ones it cut off. */
export const unreachable = ({ docs, out }: Loaded, ws: Workspace): Flag[] =>
  docs.flatMap(({ doc }) =>
    doc.status === "deleted"
      ? []
      : cutOff(ws, out(doc.path), doc.status !== "unchanged")
  );
