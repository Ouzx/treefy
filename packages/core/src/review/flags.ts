import { bareLines, docDiff, label, wordsIn } from "../doc";
import type { TreeDoc } from "../doc";
import type { Io } from "../git";
import { attached, resolveLink } from "../links";
import { parse } from "../parse";
import type { Diff, Node } from "../parse";
import { bare, textOf } from "../spans";
import { symbolLines } from "../symbols";
import { mustRead } from "../view";
import type { Loaded } from "./load";
import { generated, needless } from "./needless";
import type { Needless, NeedlessKind } from "./needless";
import { placed } from "./parts";
import { resolve } from "./paths";
import { name, up, walk } from "./refs";
import type { Ref } from "./refs";
import {
  baseOf,
  integration,
  isEmpty,
  uncommitted,
  worktrees,
  z,
} from "./repo";
import type { DocChange, Flag, Link } from "./types";
import type { Far, Shelved, Workspace } from "./workspace";

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** The files a doc's must-read nodes name: code in one is read by its node, never waved through. */
const guarded = ({ files, docs }: Loaded) =>
  new Set(
    docs.flatMap(({ doc, refs }) =>
      [...mustRead(parse(doc.tree), doc.pairs)].flatMap((id) =>
        (refs.get(id) ?? []).flatMap((r) => {
          const hit = r.path ? resolve(files["+"], doc.path, r.path) : [];
          return hit.length === 1 ? hit : [];
        })
      )
    )
  );

/**
 * Code changes no node explains, told in two: the ones that need none, by rule (`needless`), each with why; and the ones that miss
 * theirs, each file a flag.
 */
export async function unexplained(
  c: Loaded,
  links: Link[]
): Promise<{ flags: Flag[]; needless: Needless[] }> {
  const { p, at, files, code, out } = c;
  const must = guarded(c);
  const gen = generated(
    await Promise.all(
      [...files["+"]]
        .filter((f) => /(^|\/)\.gitattributes$/.test(f))
        .map(async (f): Promise<[string, string]> => [
          f.replace(/\/?\.gitattributes$/, ""),
          (await at(p.head, f)) ?? "",
        ])
    )
  );
  const flags: Flag[] = [];
  const spare: Needless[] = [];
  for (const f of code) {
    const linked = new Set(
      links.filter((l) => l.file === out(f.path)).map((l) => l.hunk)
    );
    const missing: number[] = [];
    const whys = new Map<NeedlessKind, number[]>();
    for (const i of f.hunks.length ? f.hunks.keys() : [-1]) {
      if (linked.has(i)) {
        continue;
      }
      const why = needless(f, i, gen);
      if (why) {
        whys.set(why, [...(whys.get(why) ?? []), i]);
      } else {
        missing.push(i);
      }
    }
    for (const [why, hunks] of whys) {
      spare.push({
        file: out(f.path),
        hunks: hunks.filter((i) => i >= 0),
        why,
      });
    }
    if (missing.length) {
      flags.push({
        kind: "unexplained",
        file: out(f.path),
        hunks: missing.filter((i) => i >= 0),
        text: `${out(f.path)}: ${
          f.hunks.length
            ? `${plural(missing.length, "hunk")} no node explains`
            : "no node explains the change"
        }${must.has(f.path) ? ", beside must-read code: it needs its node" : ""}`,
        ...(must.has(f.path) && { must: true as const }),
      });
    }
  }
  return { flags, needless: spare };
}

/** Words with each link by its place alone: the same before and after what the links name got another name. */
const linkless = (lines: readonly string[]) =>
  lines.join("\n").replaceAll(/\[\[[^[\]\n]+\]\]/g, "[[]]");
/**
 * Whether a node still says the same: only what its links name got another name, or a word became a chip or code, or stopped being one
 * (`bare`), on its line, in its notes and in its section. `was`, its line before where that is another, else itself; `ids`, both.
 */
function sameWords(n: Node, was: Node, doc: DocChange, ids: string[]) {
  const notes = [...new Set([...n.notes, ...was.notes])];
  const said = (side: Diff) =>
    linkless(
      [
        side === "+" ? n.spans : was.spans,
        ...notes.flatMap((x) => (x.diff === side ? [x.spans] : [])),
      ].map(bare)
    );
  return (
    said("+") === said("-") &&
    doc.sections.every((s) => {
      const side = (d: Diff) => {
        // Read whole, as a fence a few lines up says what a line is
        const lines = wordsIn(s).filter((l) => l[0] === " " || l[0] === d);
        const words = bareLines(lines.map((l) => l.slice(1)));
        return linkless(words.filter((_, i) => lines[i]![0] === d));
      };
      return !ids.includes(s.node ?? "") || side("+") === side("-");
    })
  );
}

/**
 * Node changes with no code behind them: no link to the node or below it, nor, where nothing below it names code, to the
 * nearest node above that does. Navigation, a node that names no code and attaches other trees, needs none, nor does a node
 * that still says the same in its place (`sameWords`). A node renamed, reworded or moved (`DocDiff.pairs`) is one change, said on its new words. Once for a new branch of nodes: below a flagged node, nothing more is.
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
    const place = new Map(all.map(([id], i) => [id, i]));
    /** A node and all under it: a run of the list, so a doc whose every node changed is read once, not once a node. */
    const below = (id: string) => {
      const from = place.get(id)!;
      let to = from + 1;
      while (all[to]?.[0].startsWith(`${id}.`)) {
        to++;
      }
      return all.slice(from, to).map(([x]) => x);
    };
    // Navigation, a node that names no code and attaches other trees (it or a node below it), needs none behind it
    const nav = (id: string) =>
      !below(id).some(code) &&
      below(id).some((x) => attached(byId.get(x)!).length > 0);
    const backed = (id: string) =>
      nav(id) ||
      below(id).some((x) => linked.has(x)) ||
      (!below(id).some(code) && linked.has(up(id).find(code) ?? ""));
    const twin = new Map(
      (doc.pairs ?? []).flatMap(([was, now]) => [
        [was, now],
        [now, was],
      ])
    );
    /** Whether a node's two lines are in two places: written alike, under other nodes, or with one the change leaves alone between them. */
    const moved = (was: string, now: string) => {
      const [a, b] = [was, now].map((id) => textOf(byId.get(id)!.spans));
      if (a === b) {
        return true;
      }
      const [from, to] = [up(was)[0], up(now)[0]];
      if (from !== to) {
        return twin.get(from ?? "") !== to;
      }
      const at = [was, now]
        .map((id) => Number(id.split(".").at(-1)))
        .sort((a, b) => a - b);
      return !!byId
        .get(from ?? "")
        ?.children.slice(...at)
        .some((k) => !k.diff);
    };
    const said = new Set(
      doc.sections
        .filter((s) => wordsIn(s).some((l) => l[0] !== " "))
        .map((s) => s.node)
    );
    const quiet = new Set<string>();
    for (const [id, n] of all) {
      if (!n.diff && !n.notes.some((x) => x.diff) && !said.has(id)) {
        continue;
      }
      const other = twin.get(id);
      if (backed(id) || (other !== undefined && backed(other))) {
        continue;
      }
      const old = other === undefined ? n : byId.get(other)!;
      const [now, was] = n.diff === "-" ? [old, n] : [n, old];
      const still =
        other === undefined
          ? !n.diff
          : !(n.diff === "-" ? moved(id, other) : moved(other, id));
      if (
        still &&
        sameWords(now, was, doc, other === undefined ? [id] : [id, other])
      ) {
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
 * References that name nothing there: a file, symbol, line, tree doc or node, or the words of a part, gone or in two places; in the docs the change touched, or naming a file or
 * a doc it touched, `changed` holding the tree docs it touched in every repo it reviews.
 */
export async function stale(
  c: Loaded,
  ws: Workspace,
  far: Far,
  changed: ReadonlySet<string>
): Promise<Flag[]> {
  const { p, at, files, docs, out } = c;
  const touched = new Set(
    p.changes.flatMap((f) => [f.path, ...(f.from ? [f.from] : [])])
  );
  /** Why a reference names nothing in a version, '+' after the change or '-' before it. */
  const why = async (
    r: Ref,
    d: Loaded["docs"][number],
    id: string,
    side: Diff = "+"
  ): Promise<string | undefined> => {
    const from = d.doc.path;
    if (r.doc !== undefined) {
      return unlinked(r, p.prefix, ws, far, side);
    }
    if (r.part !== undefined) {
      const found = await placed(c, d, id, r.part, side);
      return "why" in found ? found.why || undefined : undefined;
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
  /** In a doc the change left alone, only what the change touched: a file, a part in one it may be in, or a tree doc it links to. */
  const mine = (
    r: Ref,
    { doc, refs }: Loaded["docs"][number],
    id: string
  ): boolean =>
    r.part === undefined
      ? r.path
        ? resolve(files["-"], doc.path, r.path).some((f) => touched.has(f))
        : touches(r, p.prefix, ws, changed)
      : [id, ...up(id)].some((x) =>
          refs
            .get(x)!
            .some(
              (o) =>
                o.path && mine(o, { doc, refs } as (typeof docs)[number], x)
            )
        );
  // Each reference checked, all at once, so the files they name are read by one git; the flags in the docs' order
  const checks = docs.flatMap((d) => {
    const { doc, all, byId, refs } = d;
    return doc.status === "deleted"
      ? []
      : all.flatMap(([id]) =>
          refs
            .get(id)!
            .filter(
              (r) =>
                r.sides.includes("+") &&
                (doc.status !== "unchanged" || mine(r, d, id))
            )
            .map((r) => ({ d, doc, id, node: byId.get(id)!, r }))
        );
  });
  const found = await Promise.all(
    checks.map(async ({ d, doc, id, node, r }): Promise<Flag[]> => {
      const reason = await why(r, d, id);
      // In a doc the change left alone (read from main's tip, it may name what main added since), only what the change broke
      return reason &&
        !(doc.status === "unchanged" && (await why(r, d, id, "-")))
        ? [
            {
              kind: "stale",
              doc: out(doc.path),
              node: id,
              ref: r.text,
              text: `${out(doc.path)} › ${name(node)}: ${r.text}: ${reason}`,
            },
          ]
        : [];
    })
  );
  return found.flat();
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

/** What another worktree changes: on its branch since its base, and not committed yet. Of one git can't read, what it could: a clone may lack its branch's base. */
async function changesOf(
  io: Io,
  w: { path: string; head: string; branch?: string },
  /** The integration branch's refs, the same in every worktree of a repo; none given, only what isn't committed counts. */
  refs?: string[]
) {
  let out = new Set<string>();
  try {
    out = new Set(await uncommitted(io, w.path));
    if (refs && w.branch && w.head) {
      for (const f of z(
        await io.git([
          "-C",
          w.path,
          "diff",
          "--name-only",
          "-z",
          await baseOf(io, w.path, w.head, refs),
          w.head,
        ])
      )) {
        out.add(f);
      }
    }
  } catch {}
  return out;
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
  const ourHead = p.head || (isEmpty(p.base) ? "" : p.base);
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
  const refs = await integration(io, p.dir);
  for (const w of await worktrees(io, p.dir)) {
    const both = await shared(w.head);
    if (w.path === mine || (both && both === p.head)) {
      continue;
    }
    // Under ours (our branch is stacked on theirs): their commits are ours, only what they haven't committed is theirs
    const theirs = await changesOf(
      io,
      w,
      both && both === w.head ? undefined : refs
    );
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
    ws["+"].shelf.has(out(doc.path))
      ? cutOff(ws, out(doc.path), doc.status !== "unchanged")
      : []
  );
