import { merge } from "./diff";
import type { FileChange, Hunk } from "./git";
import { namesOf } from "./nodes";
import type { ReviewNote } from "./notes";
import { parse } from "./parse";
import type { Node } from "./parse";
import { name } from "./review/refs";
import type { DocChange, Review } from "./review/types";
import { onlyChips } from "./same";
import { sha256 } from "./sha256";
import { textOf } from "./spans";
import { mustRead, nodes } from "./view";
import { grouped } from "./works";

// Your review of each entry as every part reads it: the server and the app write it (apps/local/shared/notes.ts), the mod reads
// it; this is what they share, with no file access of its own

export const plural = (n: number, word: string, many = `${word}s`) =>
  `${n} ${n === 1 ? word : many}`;

/** A short hash of a text (FNV-1a), for marks that last only while what they mark stays the same. */
export const hash = (s: string) => {
  let h = 0x81_1c_9d_c5;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x01_00_01_93);
  }
  return (h >>> 0).toString(36);
};

/** What a code change is told by: its lines, and its file's blob where they aren't UTF-8, which only that tells apart; with no lines, the blob or the status. */
const toldBy = (f: FileChange, i: number) =>
  i < 0
    ? (f.blob ?? f.status)
    : `${f.hunks[i]!.lines.join("\n")}${f.blob ?? ""}`;

/**
 * What tells each hunk of a file from the others, in its mark: its hash, and from its second time there `:2` and on. Counted by the
 * hash and not the lines, as others can be written to have it too, and each has to be its own to check. Worked out once a file, as each
 * hunk held against all before it is millions of looks in a file of thousands.
 */
const told = new WeakMap<Hunk[], string[]>();
const toldIn = (f: FileChange) => {
  let list = told.get(f.hunks);
  if (list?.length !== f.hunks.length) {
    const seen = new Map<string, number>();
    list = f.hunks.map((_, i) => {
      const key = hash(toldBy(f, i));
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return n > 1 ? `${key}:${n}` : key;
    });
    told.set(f.hunks, list);
  }
  return list;
};

/**
 * A code change's mark: its file and what its lines say, so a new commit that leaves it alone keeps it reviewed, and one that changes
 * it doesn't. A hunk its file holds again is numbered from its second time (`:2`), so each is its own (`toldIn`). A file with no
 * hunks is marked by its new blob id when it has one (a binary), else by its status, and its size when it has one. What was done to the
 * file's mode is checked with its first change, so one made executable after you checked it is to check again.
 */
export function changeMark(f: FileChange, i: number) {
  const mode =
    i > 0 || f.executable === undefined ? "" : f.executable ? ":+x" : ":-x";
  if (i < 0) {
    return `c:${f.path}:${f.blob ? hash(f.blob) : f.status}${f.size === undefined ? "" : `:${f.size}`}${mode}`;
  }
  return `c:${f.path}:${toldIn(f)[i]!}${mode}`;
}

/** A review's must-read code changes, as their marks: each hunk a link ties to a must-read node of its doc (`mustRead`). */
export function mustReads(r: Review): Set<string> {
  const must = new Map(
    r.docs.map((d) => [d.path, mustRead(parse(d.tree), d.pairs)])
  );
  const files = new Map(r.files.map((f) => [f.path, f]));
  return new Set(
    r.links
      .filter((l) => must.get(l.doc)?.has(l.node) && files.has(l.file))
      .map((l) => changeMark(files.get(l.file)!, l.hunk))
  );
}

/** A doc's sections by the node each is of. */
const sectionsOf = (doc: DocChange) =>
  grouped(doc.sections, (s) => s.node ?? "");
/** What a node's words are told by: its line, notes and section, one of `sections`. */
const saidBy = (id: string, n: Node, sections: ReturnType<typeof sectionsOf>) =>
  [
    `${n.diff ?? " "}${textOf(n.spans)}`,
    ...n.notes.map((x) => `${x.diff ?? " "}${textOf(x.spans)}`),
    ...(sections.get(id) ?? []).flatMap((s) => s.lines),
  ].join("\n");
/** The mark of a node's words, `text`: the doc, its name, and what they say. */
const nodeMark = (doc: DocChange, n: Node, text: string) =>
  `n:${doc.path}#${name(n)}:${hash(text)}`;

/**
 * Each change of words in a doc, by its mark and the node it's read with: a node whose line, notes or section changed, whatever code its
 * hunks are checked as, but one whose chips alone did (`chipsIn`); and the sections no node holds, once some of them changed, with the first node. A blank line is nothing to read.
 * Of nodes of one name that say the same, each is its own to check: the first has the mark it would have alone, the next ones another.
 */
export const wordMarks = (
  doc: DocChange,
  tree = parse(doc.tree)
): { node: string; mark: string }[] =>
  wordsOf(doc, tree).map(({ node, mark }) => ({ node, mark }));
/** Those, each with the text its mark is of. */
function wordsOf(doc: DocChange, tree = parse(doc.tree)) {
  const sections = sectionsOf(doc);
  const loose = sections.get("") ?? [];
  const chips = onlyChips(doc, tree);
  const times = new Map<string, number>();
  const markOf = (id: string, n: Node) => {
    const text = saidBy(id, n, sections);
    const mark = nodeMark(doc, n, text);
    const before = times.get(mark) ?? 0;
    times.set(mark, before + 1);
    const own = before ? `${text}\0${before + 1}` : text;
    return { node: id, mark: nodeMark(doc, n, own), text: own };
  };
  const apart = loose.flatMap((s) => [s.heading, ...s.lines]).join("\n");
  return nodes(tree).flatMap(([id, n], i) => {
    const changed =
      !chips.has(id) &&
      (!!n.diff ||
        n.notes.some((x) => x.diff) ||
        !!sections.get(id)?.some((s) => s.change));
    return [
      ...(changed ? [markOf(id, n)] : []),
      ...(i === 0 && loose.some((s) => s.change)
        ? [{ node: id, mark: `n:${doc.path}#:${hash(apart)}`, text: apart }]
        : []),
    ];
  });
}

/** How the mark of the nodes whose chips alone changed starts: of no one doc, and with no path, so a workspace and the repo in it that holds them all have the same one. */
export const CHIPS = "n:#chips:";
/** The nodes of a review whose chips alone changed (`onlyChips`), each by its id now, and the one mark they're checked by, all together. */
export function chipsIn(r: Pick<Review, "docs">) {
  const said: string[] = [];
  const out: { doc: string; node: string }[] = [];
  for (const doc of r.docs) {
    const chips = onlyChips(doc);
    const sections = sectionsOf(doc);
    for (const [id, n] of chips.size ? nodes(parse(doc.tree)) : []) {
      if (chips.has(id)) {
        // Its doc by its title: its path is another one in the workspace around its repo
        said.push(
          doc.title +
            nodeMark(doc, n, saidBy(id, n, sections)).slice(
              `n:${doc.path}`.length
            )
        );
        out.push(...(n.diff === "-" ? [] : [{ doc: doc.path, node: id }]));
      }
    }
  }
  return out.length
    ? { mark: `${CHIPS}${hash(said.join("\n"))}`, nodes: out }
    : undefined;
}

/** One thing to check in a change: a run of changed lines, or with no `file` a node's words in its doc, or the nodes whose chips alone changed. */
export interface Check {
  mark: string;
  done: boolean;
  must?: true;
  /** A node the change removes, by the name it had. */
  gone?: true;
  /** Every node whose chips alone changed, one thing to check. */
  chips?: true;
  /** The changed file, and the lines there after the change. */
  file?: string;
  lines?: [number, number];
  /** The nodes that explain it, or the one whose words it is, each `<doc>#<label>`. */
  nodes: string[];
}

/** What there is to check in a change, each once and in its order, with whether the reviewer did (`marks`, theirs): each code change, then each change of a doc's words (`wordMarks`). */
export function checksOf(
  r: Review,
  marks: ReadonlySet<string> = new Set()
): Check[] {
  const trees = new Map(
    r.docs.map((d) => {
      const tree = parse(d.tree);
      const now = new Map(d.pairs);
      return [d.path, { doc: d, tree, names: namesOf(tree), now }];
    })
  );
  // A node that got another name is one, by the name it has now
  const at = (doc: string, id: string) => {
    const d = trees.get(doc);
    return `${doc}#${d?.names.get(d.now.get(id) ?? id) ?? id}`;
  };
  const must = mustReads(r);
  const links = grouped(r.links, (l) => `${l.file}\0${l.hunk}`);
  const code = r.files.flatMap((f) =>
    (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).map((i): Check => {
      const mark = changeMark(f, i);
      const lines = span(f.hunks[i]);
      return {
        mark,
        done: marks.has(mark),
        ...(must.has(mark) && { must: true as const }),
        file: f.path,
        ...(lines && { lines }),
        nodes: [
          ...new Set(
            (links.get(`${f.path}\0${i}`) ?? []).map((l) => at(l.doc, l.node))
          ),
        ],
      };
    })
  );
  const words: Check[] = [];
  for (const { doc, tree, now } of trees.values()) {
    const read = mustRead(tree, doc.pairs);
    const byId = new Map(nodes(tree));
    for (const { node, mark } of wordMarks(doc, tree)) {
      words.push({
        mark,
        done: marks.has(mark),
        ...(read.has(node) && { must: true as const }),
        ...(byId.get(node)!.diff === "-" &&
          !now.has(node) && { gone: true as const }),
        nodes: [at(doc.path, node)],
      });
    }
  }
  const chips = chipsIn(r);
  return [
    ...code,
    ...words,
    ...(chips
      ? [
          {
            mark: chips.mark,
            done: marks.has(chips.mark),
            chips: true as const,
            nodes: chips.nodes.map((x) => at(x.doc, x.node)),
          },
        ]
      : []),
  ];
}

/** How many files these checks are in, a node's words in its doc's, the nodes whose chips alone changed as one of their own, and how many are reviewed: a file once each check in it is done, as the app counts them. */
export function filesChecked(checks: readonly Check[]) {
  const files = new Map<string, boolean>();
  for (const {
    file,
    nodes: [node = ""],
    chips,
    done,
  } of checks) {
    const path = chips ? "" : (file ?? node.slice(0, node.indexOf("#")));
    files.set(path, done && files.get(path) !== false);
  }
  return { done: [...files.values()].filter(Boolean).length, all: files.size };
}

/** The must-read nodes a change touches, code or doc, each `<doc>#<label>`. */
export const mustNodes = (r: Review) => {
  const must = new Set(
    r.docs.flatMap((d) => {
      const tree = parse(d.tree);
      const names = namesOf(tree);
      return [...mustRead(tree, d.pairs)].map(
        (id) => `${d.path}#${names.get(id)}`
      );
    })
  );
  return [
    ...new Set(
      checksOf(r).flatMap((c) =>
        c.chips ? [] : c.nodes.filter((n) => must.has(n))
      )
    ),
  ];
};

/** The lines a hunk spans after the change, for notes and tours; a removal is where it was. */
export const span = (h: Hunk | undefined): [number, number] | undefined =>
  h
    ? [Math.max(1, h.new), Math.max(1, h.new + Math.max(h.newLines, 1) - 1)]
    : undefined;

/** What you said of a change, at the revision you said it: approved, or changes requested. */
export interface Verdict {
  kind: "approved" | "changes";
  rev: string;
  at: string;
}
/** When you last looked at a change, and at what revision. */
export interface Seen {
  rev: string;
  at: string;
}

/**
 * When a mark was made (ISO 8601), at what revision of its change (`revOf`), and for a code change its file, the path that had before a
 * rename (`from`), and the lines it marked. One made with the last thing left to check in its file, `whole`: how many things the file
 * held then. `gone`: you know that the change holds it no more.
 */
export interface Marked {
  rev: string;
  at: string;
  file?: string;
  from?: string;
  lines?: string[];
  whole?: number;
  gone?: true;
}

/**
 * Your review of one entry, as every app keeps it: what is marked reviewed (see apps/local/app/lib/marks), what each mark remembers
 * (the newest 400), the answers to its flags by flag text, what you said of it, and when you last looked at it.
 */
export interface Reviewed {
  marks: string[];
  marked: Record<string, Marked>;
  answers: Record<string, string>;
  /** What each mark was of, whole, as its SHA-256 (`sumsIn`): kept for every mark; one made before v0.47.0 has none. */
  sums?: Record<string, string>;
  verdict?: Verdict;
  seen?: Seen;
}

/** Each doc's words with their marks, worked out once a review: every check of one of its nodes asks for them. */
const saids = new WeakMap<DocChange, ReturnType<typeof wordsOf>>();
const saidIn = (d: DocChange) => {
  const said = saids.get(d) ?? wordsOf(d);
  saids.set(d, said);
  return said;
};
/** The sums of a review's marks asked for before, by mark. */
const summed = new WeakMap<object, Map<string, string>>();
/**
 * What each mark's sum was last worked out from, in any review: one read again, as after each edit of an agent, is all new objects with
 * most of its lines as they were, which are compared in a hundredth of the time they take to sum.
 */
const summedLast = new Map<string, { of: readonly string[]; sum: string }>();
const sumOf = (mark: string, of: readonly string[]) => {
  const last = summedLast.get(mark);
  if (last && sameLines(last.of, of)) {
    return last.sum;
  }
  if (summedLast.size >= 20_000) {
    summedLast.clear();
  }
  const sum = sha256(of.join("\n"));
  summedLast.set(mark, { of, sum });
  return sum;
};
/**
 * What these marks are of in a review, whole, as SHA-256: a mark's own hash is short, so other lines can be written to have it, and
 * none can for this one. Each is worked out once a review, as it's asked for; one the review doesn't have has none.
 */
export function sumsIn(
  r: Pick<Review, "files"> & Partial<Pick<Review, "docs">>,
  asked: Iterable<string>
): Map<string, string> {
  const known = summed.get(r) ?? new Map<string, string>();
  summed.set(r, known);
  const want = new Set([...asked].filter((m) => !known.has(m)));
  const put = (mark: string, of: () => readonly string[]) => {
    if (want.delete(mark)) {
      known.set(mark, sumOf(mark, of()));
    }
  };
  if ([...want].some((m) => m.startsWith("c:"))) {
    for (const f of r.files) {
      for (const i of f.hunks.length ? f.hunks.keys() : [-1]) {
        put(changeMark(f, i), () =>
          i < 0 || f.blob ? [toldBy(f, i)] : f.hunks[i]!.lines
        );
      }
    }
  }
  if ([...want].some((m) => m.startsWith("n:"))) {
    // The docs asked about alone: reading each tree again for the check of one node held up the press
    for (const d of r.docs ?? []) {
      if ([...want].some((m) => m.startsWith(`n:${d.path}#`))) {
        for (const { mark, text } of saidIn(d)) {
          put(mark, () => [text]);
        }
      }
    }
  }
  // One it doesn't have isn't looked for again
  for (const m of want) {
    known.set(m, "");
  }
  return known;
}

export const sameLines = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((l, i) => l === b[i]);

/** Each file's changes by their marks, worked out once. */
const placed = new WeakMap<FileChange, Map<string, number>>();
/** Which change of a file has a mark, -1 for the whole of one with no lines; none when no change does. */
const placeOf = (f: FileChange, mark: string) => {
  let by = placed.get(f);
  if (!by) {
    const all = f.hunks.length ? [...f.hunks.keys()] : [-1];
    by = new Map(all.map((i) => [changeMark(f, i), i]));
    placed.set(f, by);
  }
  return by.get(mark);
};

/**
 * Your marks as they hold in a review: all but one that a change has now which isn't the one you checked. A mark's hash is short, so
 * other lines can be written to have it, and it says nothing of a renamed file's old path: what the mark remembers tells, or its sum.
 * One that has neither holds as it is. Only the files marked are looked at.
 */
export function marksFor(
  r: (Pick<Review, "files"> & Partial<Pick<Review, "docs">>) | undefined,
  mine: Pick<Reviewed, "marks" | "marked" | "sums"> | undefined
): Set<string> {
  const out = new Set(mine?.marks);
  // Lines remembered are held against the ones there, below, which takes no sum
  const held = Object.entries(mine?.sums ?? {}).filter(
    ([mark]) => !(mine!.marked[mark]?.file && mine!.marked[mark].lines)
  );
  if (r && held.length) {
    const now = sumsIn(
      r,
      held.map(([mark]) => mark)
    );
    for (const [mark, sum] of held) {
      if (now.get(mark) && now.get(mark) !== sum) {
        out.delete(mark);
      }
    }
  }
  const files = new Map(r?.files.map((f) => [f.path, f]));
  for (const [mark, m] of Object.entries(mine?.marked ?? {})) {
    const f = files.get(m.file ?? "");
    if (!f || !(m.lines || m.from)) {
      continue;
    }
    const { lines } = m;
    const moved = !!m.from && m.from !== f.from;
    // The one that has the mark now, whatever others of the file read as what you checked
    const i = placeOf(f, mark);
    const h = i === undefined ? undefined : f.hunks[i];
    if (
      i !== undefined &&
      (moved || (lines && !(h && sameLines(lines, h.lines))))
    ) {
      out.delete(mark);
    }
  }
  return out;
}

/**
 * The file review.json in the store: by repo (its path from the home's root, "" for the home's own), then by entry. Each repo holds what
 * was marked in it; a workspace and its inner repos read theirs as one (apps/local/shared/joined.ts).
 */
export interface ReviewFile {
  version: 1;
  projects: Record<string, { entries: Record<string, Reviewed> }>;
}

/** The review file as read from disk (undefined: none yet). A version it doesn't know, or no JSON, is an error: never written over. */
export function reviewFile(text: string | undefined, path: string): ReviewFile {
  let f = { version: 1, projects: {} } as ReviewFile;
  try {
    f = text === undefined ? f : JSON.parse(text);
  } catch (e) {
    throw new Error(`${path} can't be read: ${(e as Error).message}`, {
      cause: e,
    });
  }
  if (f.version !== 1) {
    throw new Error(
      `${path} is version ${f.version}: this treefy reads version 1`
    );
  }
  return f;
}

/**
 * The revision a change is at: a branch's or a commit's head commits, each with the commit it's compared with (`<head>@<base>`), as
 * another base shows other lines of the same head; or a hash of what a worktree changed, its code and its tree docs,
 * new as soon as it changes; its paths from its own repo's top, so a workspace and the repo in it read the same one.
 */
export const revOf = (r: Review) => {
  const known = revs.get(r);
  if (known !== undefined) {
    return known;
  }
  const rev = revIn(r);
  revs.set(r, rev);
  return rev;
};
/** Each review's revision, asked for at every draw: a worktree's takes all its lines, 13 ms for 6 MB. A review read stays as it is; one that changed is another. */
const revs = new WeakMap<Review, string>();
const revIn = (r: Review) => {
  if (r.target.kind !== "worktree") {
    return r.repos.map((x) => `${x.head}@${x.base.slice(0, 12)}`).join(",");
  }
  const top = r.repos[0]?.path ? `${r.repos[0].path}/` : "";
  const own = <T extends { path: string; from?: string }>(x: T): T => ({
    ...x,
    path: x.path.slice(top.length),
    ...(x.from && { from: x.from.slice(top.length) }),
  });
  return `w:${hash(
    JSON.stringify([
      ...r.files.map(own),
      // What a doc attaches follows other docs too, and its pairs its words: only those count
      ...r.docs.flatMap(({ attach: _, pairs: __, moved: ___, ...d }) =>
        d.status === "unchanged" ? [] : [own(d)]
      ),
    ])
  )}`;
};

/**
 * Whether what was said of a change at the revision `was` holds at `now`: at the same one, or with a repo less, as a part merged with
 * its branch gone leaves the other repos' commits the ones it was said of; one merged whose branch is still here has nothing left to
 * show. A head kept with no base, as they were before v0.46, holds whatever it's compared with.
 */
export const heldAt = (was: string, now: string) => {
  const had = was.split(",");
  return (
    was === now ||
    (!!now &&
      now.split(",").every((part) => {
        const [head = "", base] = part.split("@");
        return (
          had.includes(part) ||
          had.includes(head) ||
          (!!base &&
            head.startsWith(base) &&
            had.some((x) => x.startsWith(`${head}@`)))
        );
      }))
  );
};

/** Whose move a change waits on: yours, the agent's, or nobody's once you approved it. */
export type Turn = "yours" | "agent" | "done";

/**
 * A change's state and whose turn it is, from its revision, the notes on it in every session, when you last looked and what you
 * said of it. Changes requested while a must-fix is open or you asked for them, approved at the revision you approved. Your turn when
 * it changed or the agent answered since you looked, or nothing waits on the agent; the agent's while a must-fix is open.
 */
export function turnOf({
  rev,
  notes,
  seen,
  verdict,
}: {
  rev: string;
  notes: readonly Pick<ReviewNote, "kind" | "resolved">[];
  seen?: Seen;
  verdict?: Verdict;
}): { state?: "approved" | "changes"; turn: Turn; why: string } {
  const must = notes.filter((n) => n.kind === "must-fix" && !n.resolved).length;
  const state: "approved" | "changes" | undefined =
    must || verdict?.kind === "changes"
      ? "changes"
      : verdict?.kind === "approved" && heldAt(verdict.rev, rev)
        ? "approved"
        : undefined;
  const out = (turn: Turn, why: string) => ({
    ...(state && { state }),
    turn,
    why,
  });
  if (!seen) {
    return out("yours", "not reviewed yet");
  }
  if (!heldAt(seen.rev, rev)) {
    return out("yours", "new changes since you looked");
  }
  const answers = notes.filter(
    (n) => n.resolved && Date.parse(n.resolved) > Date.parse(seen.at)
  ).length;
  if (answers) {
    return out("yours", `${plural(answers, "answer")} since you looked`);
  }
  if (must) {
    return out("agent", `${plural(must, "must-fix", "must-fixes")} open`);
  }
  if (state === "changes") {
    return out("agent", "changes requested");
  }
  if (state === "approved") {
    return out("done", "approved");
  }
  return out("yours", "waiting on your review");
}

/**
 * A hunk as a diff from what it was when you checked it: from its lines then and now, the lines of the file that came since (`+`), those
 * gone since (`-`) and those as you left them. Both are diffs from the change's base, so a line is in the file at either time unless its
 * hunk takes it away; one only the hunk's lines around it have, or no longer have, is the file's own at both.
 * What moved past either end of the hunk now, as a line it took away and that's back, is shown in its place, with the file's lines between:
 * `room` lines at most, up to the hunks before and after it. `above`: how many of the file's lines now come before the hunk's first.
 */
export function movedSince(
  then: readonly string[],
  now: readonly string[],
  room: { above: number; below: number } = { above: Infinity, below: Infinity }
): { lines: string[]; above: number } {
  const own = (list: readonly string[]) => list.filter((l) => l[0] !== "\\");
  const steps = merge(own(then), own(now), (a, b) => a.slice(1) === b.slice(1));
  const first = steps.findIndex((s) => s.b !== undefined);
  const last = steps.findLastIndex((s) => s.b !== undefined);
  /** What was past an end of the hunk now, from it outwards: up to the last of its lines that says something. */
  const past = (list: readonly (string | undefined)[], most: number) => {
    const out: string[] = [];
    let [held, end] = [0, 0];
    for (const l of list) {
      if (held >= most) {
        break;
      }
      out.push(
        `${l![0] === "+" ? "-" : l![0] === "-" ? "+" : " "}${l!.slice(1)}`
      );
      held += Number(l![0] !== "+");
      end = l![0] === " " ? end : out.length;
    }
    return out.slice(0, end);
  };
  const above = past(
    steps
      .slice(0, Math.max(first, 0))
      .map((s) => s.a)
      .toReversed(),
    room.above
  ).toReversed();
  const below = past(
    steps.slice(last + 1).map((s) => s.a),
    room.below
  );
  const lines = steps
    .slice(Math.max(first, 0), last + 1)
    .flatMap(({ a, b }) => {
      // One the hunk no longer holds, with lines of it on both sides, is out of the file
      if (b === undefined) {
        return a[0] === "+" ? [`-${a.slice(1)}`] : [];
      }
      const [was, is] = [
        a === undefined ? b[0] !== "+" : a[0] !== "-",
        b[0] !== "-",
      ];
      return was || is ? [`${was ? (is ? " " : "-") : "+"}${b.slice(1)}`] : [];
    });
  return {
    lines: [...above, ...lines, ...below],
    above: above.filter((l) => l[0] !== "-").length,
  };
}

/**
 * The lines each hunk reviewed shares with a hunk now, by its mark, then by the hunk's lines: a check elsewhere keeps both, so the
 * pair is diffed once (lastReviewed).
 */
const sharedBy = new WeakMap<object, WeakMap<readonly string[], number>>();

/**
 * The earlier version of a hunk you reviewed, of the hunks reviewed in its file: the one sharing most of its lines after the change,
 * half of them at least, or all it had, as one that has grown since; the newest on a tie.
 */
export function lastReviewed<T extends { lines: string[]; at: string }>(
  now: readonly string[],
  reviewed: readonly T[]
): T | undefined {
  const after = (lines: readonly string[]) => lines.filter((l) => l[0] !== "-");
  const mine = after(now);
  let best: { r: T; shared: number } | undefined;
  for (const r of reviewed) {
    const theirs = after(r.lines);
    // They share the shorter one's lines at most, and one of a line or two says little by being there
    if (
      mine.length * 2 < theirs.length ||
      (theirs.length * 2 < mine.length && theirs.length < 3)
    ) {
      continue;
    }
    const known = sharedBy.get(r) ?? new WeakMap<readonly string[], number>();
    sharedBy.set(r, known);
    const shared =
      known.get(now) ??
      merge(theirs, mine, (a, b) => a === b).filter((s) => s.op === " ").length;
    known.set(now, shared);
    if (
      !shared ||
      (shared * 2 < Math.max(theirs.length, mine.length) &&
        shared < theirs.length)
    ) {
      continue;
    }
    if (
      !best ||
      shared > best.shared ||
      (shared === best.shared && r.at > best.r.at)
    ) {
      best = { r, shared };
    }
  }
  return best?.r;
}
