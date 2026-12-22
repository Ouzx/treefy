import { blocks } from "./fences";
import type { Review } from "./review/types";

// The task card: what the person reviewing reads first, the same questions in the same place whichever agent wrote it; the runs behind
// its lines; and what a change costs its reviewer

/** One line of "Does it work": proven, or openly not, and what. */
export interface Works {
  proven: boolean;
  text: string;
}

/**
 * What an agent says of a finished task (`treefy card --write`): what it does, whether it works, what it needs from the person, what
 * merges before it, and for a deep one what its two reviews found.
 */
export interface TaskCard {
  entry: string;
  title: string;
  /** A line or two. */
  does: string;
  works: Works[];
  needs: { question: string; default: string }[];
  /** The branches to merge before it; none, any order. */
  order: { after: string; why?: string }[];
  reviews: { by: string; found: number; fixed: number; text?: string }[];
  /** The Claude session that wrote it: its notes' agent. */
  session?: string;
  /** ISO 8601. */
  written: string;
}

const DOES = 300;

/** The card's format, as `treefy card` shows it to an agent that has none. */
export const CARD = `# <the task in a few words>

## What it does

<a line or two, in the words of someone who uses it>

## Does it work

- proven: <what you saw work>: \`<the command treefy proof ran, last on the line>\`
- not proven: <what you could not try, and why>

## Needs you

- <a real question> → <what you do if they say nothing>
(or: Nothing.)

## Merge order

- after <branch>: <why>
(or: Any order.)

## Reviews

- <which review>: <n> found, <n> fixed
(a deep task only: must-read code, or a lot of it)`;

const HEADS = ["What it does", "Does it work", "Needs you", "Merge order"];

/** A card's Markdown in its parts: its title, and each `## ` section's lines, a fenced block one line. */
function sections(md: string) {
  let title: string | undefined;
  const by = new Map<string, string[]>();
  let into: string[] | undefined;
  for (const b of blocks(md)) {
    for (const line of b.code === undefined
      ? b.source.split("\n")
      : [b.source]) {
      const h =
        b.code === undefined ? /^(##?)[ \t]+(.+?)[ \t]*$/.exec(line) : null;
      if (h?.[1] === "#" && title === undefined && !into) {
        title = h[2];
      } else if (h?.[1] === "##") {
        into = [];
        by.set(h[2]!.toLowerCase(), into);
      } else if (line.trim()) {
        into?.push(line.trimEnd());
      }
    }
  }
  return { title, of: (head: string) => by.get(head.toLowerCase()) };
}

const item = (line: string) => line.replace(/^\s*[-*]\s+/, "").trim();

/** A card from the Markdown an agent wrote; one that leaves something out is refused, every problem at once, the format after them. */
export function cardFor(
  md: string,
  at: Pick<TaskCard, "entry" | "written" | "session">
): TaskCard {
  const { title, of } = sections(md);
  const wrong: string[] = [];
  if (!title) {
    wrong.push('no title: start with "# <the task in a few words>"');
  }
  /** A section's lines, each read by `read`; missing or empty is a problem, and `none`, the word for nothing, no lines. */
  const list = <T>(
    head: string,
    read: (line: string) => T | undefined,
    none?: RegExp
  ): T[] => {
    const lines = of(head);
    if (!lines?.length) {
      wrong.push(lines ? `${head} says nothing` : `no "## ${head}"`);
      return [];
    }
    return none && lines.length === 1 && none.test(item(lines[0]!))
      ? []
      : lines.flatMap((l) => read(item(l)) ?? []);
  };
  const does = list(HEADS[0]!, (l) => l).join("\n");
  if (does.length > DOES) {
    wrong.push(
      `What it does is ${does.length} characters: say it in ${DOES}, a line or two`
    );
  }
  const works = list(HEADS[1]!, (l): Works | undefined => {
    const m = /^(not )?proven:\s*(.+)$/i.exec(l);
    if (!m) {
      wrong.push(
        `Does it work: "${l}" is neither "- proven: …" nor "- not proven: …"`
      );
    }
    return m ? { proven: !m[1], text: m[2]! } : undefined;
  });
  const needs = list(
    HEADS[2]!,
    (l) => {
      const m = /^(.+?)\s+(?:→|->)\s+(.+)$/.exec(l);
      if (!m) {
        wrong.push(
          `Needs you: "${l}" has no default: "- <question> → <what you do if they say nothing>", or "Nothing."`
        );
      }
      return m ? { question: m[1]!, default: m[2]! } : undefined;
    },
    /^(nothing|none)\.?$/i
  );
  const order = list(
    HEADS[3]!,
    (l) => {
      const m = /^after\s+`?([^\s`:]+)`?\s*(?::\s*(.+))?$/i.exec(l);
      if (!m) {
        wrong.push(
          `Merge order: "${l}" is not "- after <branch>: <why>", or "Any order."`
        );
      }
      return m ? { after: m[1]!, ...(m[2] && { why: m[2] }) } : undefined;
    },
    /^any order\.?$/i
  );
  const reviews = of("Reviews")
    ? list(
        "Reviews",
        (l) => {
          const m = /^(.+?):\s*(\d+) found, (\d+) fixed\s*(?::\s*(.+))?$/i.exec(
            l
          );
          if (!m) {
            wrong.push(`Reviews: "${l}" is not "<who>: <n> found, <n> fixed"`);
            return undefined;
          }
          const [found, fixed] = [Number(m[2]), Number(m[3])];
          if (fixed < found && !m[4]) {
            wrong.push(
              `Reviews: "${l}" leaves ${found - fixed} open: say why after a ":"`
            );
          }
          return { by: m[1]!, found, fixed, ...(m[4] && { text: m[4] }) };
        },
        /^none\.?$/i
      )
    : [];
  if (wrong.length) {
    throw new Error(
      [
        "the card is not complete:",
        ...wrong.map((x) => `- ${x}`),
        "",
        "The format:",
        "",
        CARD,
      ].join("\n")
    );
  }
  return {
    entry: at.entry,
    title: title!,
    does,
    works,
    needs,
    order,
    reviews,
    ...(at.session && { session: at.session }),
    written: at.written,
  };
}

/** A card as Markdown, as `cardFor` reads it. */
export const cardText = (c: TaskCard) =>
  `${[
    `# ${c.title}`,
    `## ${HEADS[0]}`,
    c.does,
    `## ${HEADS[1]}`,
    c.works
      .map((w) => `- ${w.proven ? "proven" : "not proven"}: ${w.text}`)
      .join("\n"),
    `## ${HEADS[2]}`,
    c.needs.map((n) => `- ${n.question} → ${n.default}`).join("\n") ||
      "Nothing.",
    `## ${HEADS[3]}`,
    c.order
      .map((o) => `- after ${o.after}${o.why ? `: ${o.why}` : ""}`)
      .join("\n") || "Any order.",
    ...(c.reviews.length
      ? [
          "## Reviews",
          c.reviews
            .map(
              (r) =>
                `- ${r.by}: ${r.found} found, ${r.fixed} fixed${r.text ? `: ${r.text}` : ""}`
            )
            .join("\n"),
        ]
      : []),
  ].join("\n\n")}\n`;

/** A command treefy ran for a task (`treefy proof -- <command>`), and the code it ran on. */
export interface Proof {
  /** The repo it ran in, by its folder's name, and the folder in it, by its path from the repo's top; none, its top. */
  repo: string;
  dir?: string;
  command: string;
  /** Its exit code. */
  code: number;
  /** The tree of the files it ran on, uncommitted ones too: committed as they were, still the same tree; "" when no tree holds them. */
  tree: string;
  ms: number;
  /** ISO 8601. */
  at: string;
  /** The end of what it printed. */
  tail: string;
}

/** Where a run was: its repo, and its folder there. */
export const placeOfRun = (p: Proof) => (p.dir ? `${p.repo}/${p.dir}` : p.repo);

/**
 * How good a card's line is: its command `ran` on this code and passed, ran on code that has changed since (`old`), `failed`, is only
 * `said` by the agent (it names no command, or none treefy ran), or is openly `not` proven.
 */
export type ProofState = "ran" | "old" | "failed" | "said" | "not";
const WORST: ProofState[] = ["failed", "said", "old", "ran"];

/** The backticks a line ends with: one, or several with a comma or "and" between them. */
const LAST = /(?:`[^`]+`(?:\s*(?:,|&|and|then))*\s*)+[.)]?$/;
const ticked = (text: string) =>
  [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.trim());

/** The commands a line names: the backticks it ends with, and any of the `runs` kept; code its words name in passing is none. */
export const commandsIn = (text: string, runs: readonly Proof[]) => {
  const last = ticked(LAST.exec(text.trim())?.[0] ?? "");
  return ticked(text).filter(
    (x) => last.includes(x) || runs.some((p) => p.command === x)
  );
};

/**
 * A line's state by the runs kept, `now` saying whether a run's code is the change's as it stands: of each command the last run in
 * each folder it ran in, and of them all, the worst.
 */
export function provenBy(
  line: Works,
  runs: readonly Proof[],
  now: (p: Proof) => boolean
): { state: ProofState; run?: Proof } {
  if (!line.proven) {
    return { state: "not" };
  }
  return (
    commandsIn(line.text, runs)
      .flatMap((command): { state: ProofState; run?: Proof }[] => {
        const last = new Map(
          runs
            .filter((p) => p.command === command)
            .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
            .map((p) => [placeOfRun(p), p])
        );
        return last.size
          ? [...last.values()].map((run) => ({
              state: run.code ? "failed" : now(run) ? "ran" : "old",
              run,
            }))
          : [{ state: "said" }];
      })
      .sort((a, b) => WORST.indexOf(a.state) - WORST.indexOf(b.state))[0] ?? {
      state: "said",
    }
  );
}

/** A change in numbers: the lines of code a person has to read, in how many files and in a file as a rule, and every line. */
export interface Size {
  code: number;
  files: number;
  lines: number;
  median: number;
}

/**
 * A change's size: what needs no node, by rule, is not code to read (review/needless.ts). Of several, a task's branches, each by its
 * own review, a file they share counted once.
 */
export function sizeOf(
  ...all: readonly Pick<Review, "files" | "needless">[]
): Size {
  let lines = 0;
  const code = new Map<string, number>();
  for (const r of all) {
    const spare = new Set(
      (r.needless ?? []).flatMap((n) => n.hunks.map((i) => `${n.file}\0${i}`))
    );
    for (const f of r.files) {
      for (const [i, h] of f.hunks.entries()) {
        const n = h.lines.filter((l) => l[0] === "+" || l[0] === "-").length;
        lines += n;
        if (n && !spare.has(`${f.path}\0${i}`)) {
          code.set(f.path, (code.get(f.path) ?? 0) + n);
        }
      }
    }
  }
  const each = [...code.values()].sort((a, b) => a - b);
  return {
    code: each.reduce((a, b) => a + b, 0),
    files: each.length,
    lines,
    median: each[Math.floor(each.length / 2)] ?? 0,
  };
}

/** What a task asks of its reviewer: read the card, answer and look at a few places, check one rule on a few files, or read it. */
export type Lane = "quick" | "look" | "sample" | "deep";
const QUICK = 60;
const DEEP = 400;
const MANY = 20;
/** The most lines a file has as a rule in a change to sample, and on average: a few big files among many small ones are the change. */
const EACH = 30;
const MEAN = 25;

/** What's found in a change: must-read code, ✗ calls, and things to look at (?, doubts, questions). */
export interface Found {
  must: boolean;
  wrong: number;
  looks: number;
}

/** Whether a change is one rule over many files, as a rename or a rollout is, with nothing marked in it: a few of them say what the rest do. */
const sampled = (s: Size, { must, wrong, looks }: Found) =>
  !must &&
  !wrong &&
  !looks &&
  s.files >= MANY &&
  s.median <= EACH &&
  s.code <= s.files * MEAN;

/** Whether a change wants both reviews before the person's: must-read code in it, or a lot of code that isn't one rule repeated. */
export const deep = (s: Size, found: Found) =>
  found.must || (s.code > DEEP && !sampled(s, found));

/** The lane of a change, by its size and what's found in it; quick only with a `card` to go by, which is all it asks you to read. */
export const laneOf = (s: Size, found: Found & { card: boolean }): Lane =>
  found.wrong || deep(s, found)
    ? "deep"
    : sampled(s, found)
      ? "sample"
      : s.code <= QUICK && !found.looks && found.card
        ? "quick"
        : "look";

/**
 * One thing left to do before a change is its reviewer's: what, how its agent settles it, and what it's about. One about its `card`
 * alone, missing or with no run behind it, is asked for by treefy ready and holds nothing back in the app; the open `notes` on it
 * its agent has already.
 */
export interface Left {
  text: string;
  how?: string;
  items?: string[];
  card?: true;
  notes?: true;
}

/** What's left as an agent reads it (`treefy ready`, and the queue's asks): a line a thing, with how to settle it, and what it's about under it. */
export const leftLines = (left: readonly Left[]) =>
  left.flatMap((l) => [
    `- ${l.text}${l.how ? `: ${l.how}` : ""}`,
    ...(l.items ?? []).map((x) => `  - ${x}`),
  ]);
