import { merge } from "./diff";
import type { FileChange, Hunk } from "./git";
import { namesOf } from "./nodes";
import type { ReviewNote } from "./notes";
import { parse } from "./parse";
import type { Node } from "./parse";
import { name } from "./review/refs";
import type { DocChange, Review } from "./review/types";
import { textOf } from "./spans";
import { mustRead, nodes } from "./view";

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

/**
 * A code change's mark: its file and what its lines say, so a new commit that leaves it alone keeps it reviewed, and one that changes
 * it doesn't. A hunk its file holds again, line for line, is numbered from its second time (`:2`), so each is its own. A file with no
 * hunks is marked by its new blob id when it has one (a binary), else by its status, and its size when it has one. What was done to the
 * file's mode is checked with its first change, so one made executable after you checked it is to check again.
 */
export function changeMark(f: FileChange, i: number) {
  const mode =
    i > 0 || f.executable === undefined ? "" : f.executable ? ":+x" : ":-x";
  if (i < 0) {
    return `c:${f.path}:${f.blob ? hash(f.blob) : f.status}${f.size === undefined ? "" : `:${f.size}`}${mode}`;
  }
  const { lines } = f.hunks[i]!;
  const before = f.hunks
    .slice(0, i)
    .filter(
      (h) =>
        h.lines.length === lines.length &&
        h.lines.every((l, k) => l === lines[k])
    ).length;
  // Lines that aren't UTF-8 are told apart by their file's blob
  return `c:${f.path}:${hash(`${lines.join("\n")}${f.blob ?? ""}`)}${before ? `:${before + 1}` : ""}${mode}`;
}

/** A review's must-read code changes, as their marks: each hunk a link ties to a must-read node of its doc (`mustRead`). */
export function mustReads(r: Review): Set<string> {
  const must = new Map(r.docs.map((d) => [d.path, mustRead(parse(d.tree))]));
  const files = new Map(r.files.map((f) => [f.path, f]));
  return new Set(
    r.links
      .filter((l) => must.get(l.doc)?.has(l.node) && files.has(l.file))
      .map((l) => changeMark(files.get(l.file)!, l.hunk))
  );
}

/** The mark of a node's words: the doc, its name, and what its line, notes and section say. */
const nodeMark = (doc: DocChange, id: string, n: Node) => {
  const text = [
    `${n.diff ?? " "}${textOf(n.spans)}`,
    ...n.notes.map((x) => `${x.diff ?? " "}${textOf(x.spans)}`),
    ...doc.sections.flatMap((s) => (s.node === id ? s.lines : [])),
  ].join("\n");
  return `n:${doc.path}#${name(n)}:${hash(text)}`;
};

/**
 * Each change of words in a doc, by its mark and the node it's read with: a node whose line, notes or section changed, whatever code its
 * hunks are checked as; and the sections no node holds, once some of them changed, with the first node. A blank line is nothing to read.
 */
export function wordMarks(
  doc: DocChange,
  tree = parse(doc.tree)
): { node: string; mark: string }[] {
  const loose = doc.sections.filter((s) => !s.node);
  return nodes(tree).flatMap(([id, n], i) => {
    const changed =
      !!n.diff ||
      n.notes.some((x) => x.diff) ||
      doc.sections.some((s) => s.node === id && s.change);
    return [
      ...(changed ? [{ node: id, mark: nodeMark(doc, id, n) }] : []),
      ...(i === 0 && loose.some((s) => s.change)
        ? [
            {
              node: id,
              mark: `n:${doc.path}#:${hash(loose.flatMap((s) => [s.heading, ...s.lines]).join("\n"))}`,
            },
          ]
        : []),
    ];
  });
}

/** One thing to check in a change: a run of changed lines, or with no `file` a node's words in its doc. */
export interface Check {
  mark: string;
  done: boolean;
  must?: true;
  /** A node the change removes, by the name it had. */
  gone?: true;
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
      return [d.path, { doc: d, tree, names: namesOf(tree) }];
    })
  );
  const at = (doc: string, id: string) =>
    `${doc}#${trees.get(doc)?.names.get(id) ?? id}`;
  const must = mustReads(r);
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
        nodes: r.links
          .filter((l) => l.file === f.path && l.hunk === i)
          .map((l) => at(l.doc, l.node)),
      };
    })
  );
  // Two nodes of one name that say the same have one mark, as one check
  const words = new Map<string, Check>();
  for (const { doc, tree } of trees.values()) {
    const read = mustRead(tree);
    const byId = new Map(nodes(tree));
    for (const { node, mark } of wordMarks(doc, tree)) {
      const was = words.get(mark);
      words.set(mark, {
        mark,
        done: marks.has(mark),
        ...((read.has(node) || was?.must) && { must: true as const }),
        ...(byId.get(node)!.diff === "-" && { gone: true as const }),
        nodes: [...(was?.nodes ?? []), at(doc.path, node)],
      });
    }
  }
  return [...code, ...words.values()];
}

/** How many files these checks are in, a node's words in its doc's, and how many are reviewed: a file once each check in it is done, as the app counts them. */
export function filesChecked(checks: readonly Check[]) {
  const files = new Map<string, boolean>();
  for (const {
    file,
    nodes: [node = ""],
    done,
  } of checks) {
    const path = file ?? node.slice(0, node.indexOf("#"));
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
      return [...mustRead(tree)].map((id) => `${d.path}#${names.get(id)}`);
    })
  );
  return [
    ...new Set(checksOf(r).flatMap((c) => c.nodes.filter((n) => must.has(n)))),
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

/** When a mark was made (ISO 8601), at what revision of its change (`revOf`), and for a code change its file and the lines it marked. */
export interface Marked {
  rev: string;
  at: string;
  file?: string;
  lines?: string[];
}

/**
 * Your review of one entry, as every app keeps it: what is marked reviewed (see apps/local/app/lib/marks), what each mark remembers
 * (the newest 400), the answers to its flags by flag text, what you said of it, and when you last looked at it.
 */
export interface Reviewed {
  marks: string[];
  marked: Record<string, Marked>;
  answers: Record<string, string>;
  verdict?: Verdict;
  seen?: Seen;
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
 * The revision a change is at: a branch's or a commit's head commits, or a hash of what a worktree changed, its code and its tree docs,
 * new as soon as it changes; its paths from its own repo's top, so a workspace and the repo in it read the same one.
 */
export const revOf = (r: Review) => {
  if (r.target.kind !== "worktree") {
    return r.repos.map((x) => x.head).join(",");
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
      // What a doc attaches follows other docs too: only its own words count
      ...r.docs.flatMap(({ attach: _, ...d }) =>
        d.status === "unchanged" ? [] : [own(d)]
      ),
    ])
  )}`;
};

/**
 * Whether what was said of a change at the revision `was` holds at `now`: at the same one, or with a repo less, as a part merged with
 * its branch gone leaves the other repos' commits the ones it was said of.
 */
export const heldAt = (was: string, now: string) =>
  was === now ||
  (!!now && now.split(",").every((head) => was.split(",").includes(head)));

/** Whose move a change waits on: yours, the agent's, or nobody's once you approved it. */
export type Turn = "yours" | "agent" | "done";

/**
 * A change's state and whose turn it is, from its revision, the notes on it in the session shown, when you last looked and what you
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
  notes: readonly ReviewNote[];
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

/** A line of a hunk compared then and now: the same, gone since, or new since; `base` when it's a line around the change, which moves only with the base (a rebase). */
export interface Since {
  kind: "same" | "gone" | "new";
  line: string;
  base: boolean;
}

/**
 * What changed in a hunk since you reviewed it: its lines then and now, compared line by line, marks included, each line the same,
 * gone or new. A line around the change (' ') that differs came with the base, as a rebase brings it; the rest are the change's own.
 */
export const since = (
  then: readonly string[],
  now: readonly string[]
): Since[] =>
  merge(then, now, (a, b) => a === b).map((s) =>
    s.op === " "
      ? { kind: "same", line: s.b, base: false }
      : s.op === "-"
        ? { kind: "gone", line: s.a, base: s.a[0] === " " }
        : { kind: "new", line: s.b, base: s.b[0] === " " }
  );

/**
 * The lines each hunk reviewed shares with a hunk now, by its mark, then by the hunk's lines: a check elsewhere keeps both, so the
 * pair is diffed once (lastReviewed).
 */
const sharedBy = new WeakMap<object, WeakMap<readonly string[], number>>();

/**
 * The earlier version of a hunk you reviewed, of the hunks reviewed in its file: the one sharing most of its lines after the change,
 * half of them at least, the newest on a tie.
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
    // They share the shorter one's lines at most
    if (
      Math.min(theirs.length, mine.length) * 2 <
      Math.max(theirs.length, mine.length)
    ) {
      continue;
    }
    const known = sharedBy.get(r) ?? new WeakMap<readonly string[], number>();
    sharedBy.set(r, known);
    const shared =
      known.get(now) ??
      merge(theirs, mine, (a, b) => a === b).filter((s) => s.op === " ").length;
    known.set(now, shared);
    if (shared * 2 < Math.max(theirs.length, mine.length) || !shared) {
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

/**
 * The earlier version of a hunk you reviewed, when its lines changed since: of the marks in its file that mark no hunk of the change
 * now (`live`), the one whose lines share most of its own. Undefined when there is none.
 */
export function priorOf(
  live: ReadonlySet<string>,
  marked: Record<string, Marked>,
  file: string,
  lines: string[]
): Marked | undefined {
  const was = Object.entries(marked).flatMap(([k, m]) =>
    m.file === file && m.lines && !live.has(k)
      ? [m as Marked & { lines: string[] }]
      : []
  );
  const last = was.length ? lastReviewed(lines, was) : undefined;
  // The same lines still, as of a file only made executable since: nothing moved in them
  return last && last.lines.join("\n") === lines.join("\n") ? undefined : last;
}
