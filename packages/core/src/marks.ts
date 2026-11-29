import type { FileChange, Hunk } from "./git";
import type { ReviewNote } from "./notes";
import type { Review } from "./review";

// Your review of each entry as every part reads it: the server and the app write it (apps/local/notes.ts), the mod and the extension
// read it; this is what they share, with no file access of its own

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

/** A code change's mark: its file and what its lines say, so a new commit that leaves it alone keeps it reviewed, and one that changes it doesn't. */
export const changeMark = (f: FileChange, i: number) =>
  `c:${f.path}:${i < 0 ? f.status : hash(f.hunks[i]!.lines.join("\n"))}`;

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

/** The file review.json in the store: by repo (its path from the home's root, "" for the home's own), then by entry. */
export interface ReviewFile {
  version: 1;
  projects: Record<string, { entries: Record<string, Reviewed> }>;
}

/** The review file as read from disk (undefined: none yet). A version it doesn't know, or no JSON, is an error: never written over. */
export function reviewFile(text: string | undefined, path: string): ReviewFile {
  const f =
    text === undefined ? { version: 1, projects: {} } : JSON.parse(text);
  if (f.version !== 1) {
    throw new Error(
      `${path} is version ${f.version}: this treefy reads version 1`
    );
  }
  return f;
}

/** A repo's entries' review, from the review file's text. */
export const reviewedIn = (
  text: string | undefined,
  path: string,
  repo: string
) => reviewFile(text, path).projects[repo]?.entries ?? {};

/** The revision a change is at: a branch's or a commit's head commits, or a hash of what a worktree changed, new as soon as it changes. */
export const revOf = (r: Review) =>
  r.target.kind === "worktree"
    ? `w:${hash(JSON.stringify(r.files))}`
    : r.repos.map((x) => x.head).join(",");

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
      : verdict?.kind === "approved" && verdict.rev === rev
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
  if (seen.rev !== rev) {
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

/** How many lines two lists share in order: the usual table, from the end. */
function table(a: readonly string[], b: readonly string[]) {
  const len = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      len[i]![j] =
        a[i] === b[j]
          ? len[i + 1]![j + 1]! + 1
          : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
    }
  }
  return len;
}

/**
 * What changed in a hunk since you reviewed it: its lines then and now, compared line by line, marks included, each line the same,
 * gone or new. A line around the change (' ') that differs came with the base, as a rebase brings it; the rest are the change's own.
 */
export function since(
  then: readonly string[],
  now: readonly string[]
): Since[] {
  const len = table(then, now);
  const out: Since[] = [];
  let [i, j] = [0, 0];
  while (i < then.length || j < now.length) {
    if (i < then.length && j < now.length && then[i] === now[j]) {
      out.push({ kind: "same", line: now[j++]!, base: (i++, false) });
    } else if (
      j >= now.length ||
      (i < then.length && len[i + 1]![j]! >= len[i]![j + 1]!)
    ) {
      out.push({ kind: "gone", line: then[i]!, base: then[i++]![0] === " " });
    } else {
      out.push({ kind: "new", line: now[j]!, base: now[j++]![0] === " " });
    }
  }
  return out;
}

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
    const shared = table(theirs, mine)[0]![0]!;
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
 * The earlier version of a hunk you reviewed, when the hunk changed since: of the marks in its file that mark no hunk of the change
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
  return was.length ? lastReviewed(lines, was) : undefined;
}

/** What your review says of a code change: marked reviewed (and when), or changed since you marked it (what it was then). */
export type HunkMark =
  | { state: "reviewed"; at?: string }
  | { state: "since"; was: Marked };

/** What your review says of each code change of a review, by `<path>:<hunk>`: the ones marked, and the ones that changed since you marked an earlier version; the rest have none. */
export function hunkMarks(
  files: readonly FileChange[],
  mine: Reviewed | undefined
): Map<string, HunkMark> {
  const out = new Map<string, HunkMark>();
  if (!mine) {
    return out;
  }
  const marks = new Set(mine.marks);
  const live = new Set(
    files.flatMap((f) => f.hunks.map((_, i) => changeMark(f, i)))
  );
  for (const f of files) {
    f.hunks.forEach((h, i) => {
      const k = changeMark(f, i);
      const was = marks.has(k)
        ? undefined
        : priorOf(live, mine.marked, f.path, h.lines);
      if (marks.has(k)) {
        out.set(`${f.path}:${i}`, {
          state: "reviewed",
          ...(mine.marked[k] && { at: mine.marked[k].at }),
        });
      } else if (was) {
        out.set(`${f.path}:${i}`, { state: "since", was });
      }
    });
  }
  return out;
}
