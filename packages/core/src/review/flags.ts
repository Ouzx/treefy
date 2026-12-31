import { docDiff, label, wordsIn } from "../doc";
import type { TreeDoc } from "../doc";
import type { Io } from "../git";
import { attached, resolveLink } from "../links";
import { mergeDocs } from "../merged";
import type { Diff } from "../parse";
import { saidIn } from "../same";
import { bare } from "../spans";
import { symbolLines } from "../symbols";
import { mustRead } from "../view";
import { grouped } from "../works";
import type { Loaded } from "./load";
import { alone, generated, needless } from "./needless";
import type { Needless, NeedlessKind } from "./needless";
import { placed } from "./parts";
import { resolve } from "./paths";
import { name, up, walk } from "./refs";
import type { Ref } from "./refs";
import {
  each,
  SIDE,
  baseOf,
  integration,
  isEmpty,
  uncommitted,
  worktrees,
  z,
} from "./repo";
import type { Flag, Link } from "./types";
import type { Far, Shelved, Workspace } from "./workspace";

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** The files a doc's must-read nodes name: code in one is read by its node, never waved through. */
const guarded = ({ files, docs }: Loaded) =>
  new Set(
    docs.flatMap(({ doc, tree, refs }) =>
      [...mustRead(tree, doc.pairs)].flatMap((id) =>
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
  const marked = async (rev: string, held: ReadonlySet<string>) =>
    generated(
      await Promise.all(
        [...held]
          .filter((f) => /(^|\/)\.gitattributes$/.test(f))
          .map(async (f): Promise<[string, string]> => [
            f.replace(/\/?\.gitattributes$/, ""),
            (await at(rev, f)) ?? "",
          ])
      )
    );
  // Only what was marked before the change too: one can't call its own code generated
  const [now, was] = await Promise.all([
    marked(p.head, files["+"]),
    marked(p.base, files["-"]),
  ]);
  const gen = (path: string) => now(path) && was(path);
  const flags: Flag[] = [];
  const spare: Needless[] = [];
  const by = grouped(links, (l) => l.file);
  for (const f of code) {
    const linked = new Set(by.get(out(f.path))?.map((l) => l.hunk));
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
          alone(f)
            ? f.unread
            : f.hunks.length
              ? `${plural(missing.length, "hunk")} no node explains`
              : "no node explains the change"
        }${must.has(f.path) ? ", beside must-read code: it needs its node" : ""}`,
        ...(must.has(f.path) && { must: true as const }),
      });
    }
  }
  return { flags, needless: spare };
}

/**
 * Node changes with no code behind them: no link to the node or below it, nor, where nothing below it names code, to the
 * nearest node above that does. Navigation, a node that names no code and attaches other trees, needs none, nor does a node
 * that still says the same in its place (`saidIn`): what its links name got another name, or only its chips changed. A node renamed, reworded or moved (`DocDiff.pairs`) is one change, said on its new words, but one that says another thing under another node, which is asked about at both ends. Once for a new branch of nodes: below a flagged node, nothing more is.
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
    const now = new Map(doc.pairs);
    const above = (id: string) => up(id)[0] ?? "";
    const twin = new Map(
      (doc.pairs ?? [])
        // One of the same name under another node, that says another thing there, may be another one: each is asked for what's behind it
        .filter(
          ([was, id]) =>
            (now.get(above(was)) ?? above(was)) === above(id) ||
            bare(byId.get(was)!.spans) === bare(byId.get(id)!.spans)
        )
        .flatMap(([was, id]) => [
          [was, id],
          [id, was],
        ])
    );
    const same = saidIn(doc, all, wordsIn, true);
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
      if (same(id)) {
        continue;
      }
      quiet.add(id);
      if (quiet.has(above(id)) || (n.diff === "-" && twin.has(id))) {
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

/** How far behind the change a worktree's last commit is before its branch counts as left alone: 7 days, in seconds. */
const LEFT = 7 * 24 * 60 * 60;

/**
 * Tree docs the change touches where another worktree changes the same node or section in another way (ADR-175), each naming them: what
 * the two can be made one of by themselves is nothing to say. A worktree whose head holds the change's own head (its branch, or one
 * stacked on it) is not another; for one whose head ours holds, only what it hasn't committed counts; and one a week behind the change with
 * nothing uncommitted there is left alone. In a worktree's review, ours is the worktree's HEAD, so a worktree stacked on another's branch
 * holds that branch's commits.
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
  const ask = (dir: string, ...args: string[]) =>
    io.git(["-C", dir, ...args]).catch(() => "");
  const when = async (rev: string) =>
    Number(
      await ask(p.dir, "log", "-1", "--no-show-signature", "--format=%ct", rev)
    );
  // A clock set wrong may date a commit ahead of now, and every other branch would read as left alone
  const now = Math.min(ourHead ? await when(ourHead) : 0, Date.now() / 1000);
  const refs = await integration(io, p.dir);
  const found = await each(await worktrees(io, p.dir), SIDE, async (w) => {
    /** The newest commit both heads hold. */
    const both =
      ourHead && w.head
        ? (await ask(p.dir, "merge-base", ourHead, w.head)).trim()
        : "";
    if (w.path === mine || (both && both === p.head)) {
      return [];
    }
    // Under ours (our branch is stacked on theirs): their commits are ours, only what they haven't committed is theirs
    const theirs = await changesOf(
      io,
      w,
      both && both === w.head ? undefined : refs
    );
    const shared = ours.filter((x) => theirs.has(x));
    if (!shared.length) {
      return [];
    }
    const last = w.head ? await when(w.head) : 0;
    if (last && now - last > LEFT) {
      const open = await changesOf(io, w);
      if (!shared.some((x) => open.has(x))) {
        return [];
      }
    }
    return (
      await each(shared, SIDE, async (path): Promise<Flag[]> => {
        const [was, own, other] = await Promise.all([
          both ? ask(p.dir, "show", `${both}:./${path}`) : "",
          p.head
            ? ask(p.dir, "show", `${p.head}:./${path}`)
            : io.read(p.dir, path).then((x) => x ?? ""),
          io.read(w.path, path).then((x) => x ?? ""),
        ]);
        // A doc one of them took out, or that is none, is told by its text alone
        const merged = mergeDocs(was, own, other);
        const at = merged ? merged.both : own === other ? [] : ["all of it"];
        return at.length
          ? [
              {
                kind: "overlap",
                doc: out(path),
                worktree: w.path,
                ...(w.branch && { branch: w.branch }),
                text: `${out(path)}: also changed in the worktree ${w.path}${w.branch ? ` (${w.branch})` : ""}: ${at.join(", ")}`,
              },
            ]
          : [];
      })
    ).flat();
  });
  return found.flat();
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
