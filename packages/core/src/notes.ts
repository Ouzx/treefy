import { label } from "./doc";
import { blocks } from "./fences";
import type { FileChange, Io } from "./git";
import { plural } from "./marks";
import { labelNamed, nodeIn } from "./nodes";
import { parse } from "./parse";
import type { Tree } from "./parse";
import { idWords } from "./pr-id";
import { review } from "./review";
import { catalog } from "./review/catalog";
import { idOf, targetOf } from "./review/target";
import type { Review, Target } from "./review/types";
import { nodes } from "./view";

// Review sessions and tours as every part reads them: the server and the CLI keep them on disk (apps/local/shared/notes.ts), the mod
// through its own file access; this is what they share, with no file access of its own

/** What a note or a tour step points at: a node of a tree doc (by its label, which survives edits), and/or lines of a file. */
export interface Anchor {
  /** A tree doc's path, as the review names it. */
  doc?: string;
  /** The node's label in that doc, as sections head it. */
  node?: string;
  file?: string;
  /** First and last line, on the side after the change. */
  lines?: [number, number];
  /** Lines the change took out: `quote` has them, and they stood right before `lines`. */
  gone?: true;
  /** A symbol in `file`, as code references name one. */
  symbol?: string;
  /** A PR, pr:<number>, or a branch with none, branch:<name>; in a repo inside a workspace, with that repo's path (pr-id.ts). */
  pr?: string;
  /**
   * Which of a change's texts, when it's on one: a PR's description, or, in a note from before (ADR-166), the review message its agent
   * saved, `pr` then its branch; `node` is a node of a tree in it.
   */
  text?: "description" | "message";
  /** The words picked there, when the place came from a selection. */
  quote?: string;
  /** Where in the app it was added to a note: the app goes back there, the agent reads the place. */
  from?: NoteFrom;
}

/**
 * Where in the app a note, or one of its places, was written: the view and what it showed, or one of the app's tours and its step,
 * with the part in words. Pressing the note goes back there, the same view, change and pick, whatever the place points at.
 */
export interface NoteFrom {
  /** The view, or one of the app's tours. */
  view:
    | "overview"
    | "review"
    | "wizard"
    | "files"
    | "docs"
    | "prs"
    | "diff"
    | "tour";
  /** The change open: a review entry. */
  entry?: string;
  /** Review's mode. */
  mode?: "split" | "map" | "flags" | "pr";
  /** The tree doc shown. */
  doc?: string;
  /** The node picked, by its id in the tree shown, as the app's route names it. */
  node?: string;
  /** The file shown, or the change picked in Review. */
  file?: string;
  /** The change picked: its hunk in that file, -1 for the file itself. */
  hunk?: number;
  /** Files: the side of the change shown. */
  side?: "base" | "head";
  /** Files: the lines shown, from `line` to `to`, or a symbol. */
  line?: number;
  to?: number;
  symbol?: string;
  /** Review: the branch's commits shown. */
  commits?: string;
  /** The Wizard's step, or the tour's, from 0. */
  step?: number;
  /** The PRs' atlas: the PR picked. */
  pr?: string;
  /** The tour, by its name. */
  tour?: string;
  /** The part in words, as the note shows it: "Review › Hold › hold.ts 37–48", "Wizard › step 3". */
  label: string;
}

/**
 * A note the person leaves their agent in a review session: on a node or lines, or on nothing, a question written straight in.
 * The agent reads the open notes of the session the app shows with `treefy notes`, and resolves them.
 */
export interface ReviewNote {
  /** Made by whoever writes it first: unique, URL-safe. */
  id: string;
  /** The review session it belongs to. */
  session: string;
  /** The change it was written on, if any. */
  entry?: string;
  at: Anchor;
  /** More places it points at, after `at`. */
  refs?: Anchor[];
  /** Markdown; none when it's an image alone, or places to keep. */
  text: string;
  /** The images pasted into it: each one's name in the store's images folder, and its whole path as an agent reads the note. */
  images?: string[];
  /** ISO 8601. */
  created: string;
  /** ISO 8601, once resolved. */
  resolved?: string;
  /** The agent's answer when it resolved the note. */
  reply?: string;
  /** What it asks of the agent: a must-fix keeps the change from approval while it's open; a question wants an answer; an FYI, nothing; a BTW is a side question, answered in passing. */
  kind?: NoteKind;
  /** A fix for the lines `at` names: how they read when it was written, and how they should; one press applies it to the worktree. */
  suggest?: { from: string; to: string };
  /** Where in the app it was written. */
  from?: NoteFrom;
  /** The app wrote its words, at a press that asks the agent for something: no one's review of the change, so it's sent to no PR. */
  ask?: true;
  /** ISO 8601: when it was saved again after your agent read its session, so `treefy notes` says it changed since. */
  edited?: string;
}

export type NoteKind = "must-fix" | "question" | "fyi" | "btw";

/** A review session as lists show it: when it began, its first note's first line, how many notes it has and how many are open. */
export interface Session {
  id: string;
  /** The name you gave it, a double-click on it in the app; none, and lists name it by its first note. */
  name?: string;
  /** ISO 8601: its first note's; none before the first. */
  started?: string;
  title: string;
  notes: number;
  open: number;
}

/** A note in a line: its first words, or that it's an image. */
export const firstLine = (n: Pick<ReviewNote, "text" | "images">) =>
  n.text.split("\n")[0]!.trim() ||
  (n.images?.length ? plural(n.images.length, "image") : "");

/** A session's summary from its notes, oldest first; and sessions newest first, one with no note yet before them. */
export const summary = (
  id: string,
  list: ReviewNote[],
  name?: string
): Session => ({
  id,
  ...(name && { name }),
  ...(list[0] && { started: list[0].created }),
  title: list[0] ? firstLine(list[0]).slice(0, 80) : "",
  notes: list.length,
  open: list.filter((n) => !n.resolved).length,
});
export const newestFirst = (a: Session, b: Session) =>
  (b.started ? Date.parse(b.started) : Infinity) -
  (a.started ? Date.parse(a.started) : Infinity);

/** What a pre-review says of a place: fine to skim, worth a look, or wrong. */
export type Call = "✓" | "?" | "✗";

/** One stop of a tour: what to look at, and the agent's words on it; in a pre-review, its call on that place. */
export interface TourStep {
  title: string;
  at: Anchor;
  /** Markdown. */
  text: string;
  call?: Call;
}

/**
 * A walk through a review entry that an agent wrote for its reviewer (`treefy tour --write`), in the order to read it. A pre-review
 * (`treefy prereview --write`) is one too, written by a fresh agent, each step a call on its place.
 */
export interface Tour {
  entry: string;
  title: string;
  intro?: string;
  steps: TourStep[];
  /** ISO 8601. */
  written: string;
}

/**
 * Where an agent was unsure as it worked, recorded for its reviewer (`treefy doubt`): a file's lines as they read then, and why.
 * Kept by their words, not their place, so a doubt follows its lines from the uncommitted changes to the branch and its PR; `among`
 * says which it was where others read the same (ADR-168).
 */
export interface Doubt {
  /** Made when it's written: unique, URL-safe. */
  id: string;
  /** The file's path from its repo's top: a submodule's or a worktree's own. */
  file: string;
  /** Its first line, when it was written. */
  line: number;
  lines: string[];
  /** Left out in one from before this. */
  among?: Among;
  /** The branch it was said on, whose agent hears of it once its lines are gone. */
  branch?: string;
  why: string;
  /** ISO 8601. */
  created: string;
}

/** What tells a doubt's place from the others that read the same, as they were when it was said. */
export interface Among {
  /** The three lines before it and after it, as its hunk showed them, but blank ones and signs alone: a brace says nothing. */
  between: [string[], string[]];
  /** How many of those the one most like it had around it too; -1 with no other. */
  like: number;
  /** Where one had them all: which of them it was in the change, from 0, by file and line, and how many there were. */
  nth?: [number, number];
}

/** A doubt in a change: the file and hunk whose new side holds its lines, and where they are after the change. */
export interface Doubted {
  doubt: Doubt;
  file: string;
  hunk: number;
  lines: [number, number];
}

/** A place in a change that reads as a doubt's lines do, and up to three lines the hunk shows on each side of it. */
type Reads = Omit<Doubted, "doubt"> & Pick<Among, "between">;

/**
 * Every place in a change that reads as a doubt's lines, one of them added, in the order of their files and lines: in a file whose path
 * is the doubt's own or ends with it, in a hunk whose new side holds them in order. Indents and blank lines don't count.
 */
export function placesOf(
  files: readonly FileChange[],
  { file, lines }: Pick<Doubt, "file" | "lines">
): Reads[] {
  const want = lines.flatMap((l) => l.trim() || []);
  return want.length
    ? files
        .filter((f) => f.path === file || f.path.endsWith(`/${file}`))
        .toSorted((a, b) => (a.path < b.path ? -1 : 1))
        .flatMap((f) =>
          f.hunks.flatMap((h, hunk) => {
            const side = h.lines
              .filter((l) => l[0] === "+" || l[0] === " ")
              .map((l, i) => ({
                text: l.slice(1).trim(),
                added: l[0] === "+",
                n: h.new + i,
                i,
              }));
            const kept = side.filter((x) => x.text);
            const near = (from: number, to: number) =>
              side.slice(Math.max(from, 0), to).map((x) => x.text);
            return kept.flatMap((_, k): Reads[] => {
              const run = kept.slice(k, k + want.length);
              const [a, b] = [run[0]!, run.at(-1)!];
              return run.length === want.length &&
                run.every((x, i) => x.text === want[i]) &&
                run.some((x) => x.added)
                ? [
                    {
                      file: f.path,
                      hunk,
                      lines: [a.n, b.n],
                      between: [near(a.i - 3, a.i), near(b.i + 1, b.i + 4)],
                    },
                  ]
                : [];
            });
          })
        )
    : [];
}
/** How many of the lines around a doubt a place has around it, on the same side. */
const shared = (around: Among["between"], p: Reads) =>
  around.flatMap((side, k) => side.filter((l) => p.between[k]!.includes(l)))
    .length;

/** What tells a doubt's place from its likes, as it's said: those in the change here, and in its file's own lines, as it reads now. */
export function amongIts(
  d: Pick<Doubt, "file" | "line" | "lines">,
  files: readonly FileChange[],
  text: readonly string[]
): Among {
  const first = d.line + d.lines.findIndex((l) => l.trim());
  const its = (p: Reads) => p.file === d.file && p.lines[0] === first;
  // The file as one hunk: its likes the change left alone count too, as a later one may touch them
  const whole: FileChange = {
    path: d.file,
    status: "added",
    hunks: [
      {
        old: 0,
        oldLines: 0,
        new: 1,
        newLines: text.length,
        context: "",
        lines: text.map((l) => `+${l}`),
      },
    ],
  };
  const all = placesOf([whole], d);
  const places = placesOf(files, d);
  const between = ((places.find(its) ?? all.find(its))?.between.map((side) =>
    side.filter((l) => /[\p{L}\p{N}]/u.test(l))
  ) ?? [[], []]) as Among["between"];
  const like = Math.max(
    -1,
    ...all.flatMap((p) => (its(p) ? [] : shared(between, p)))
  );
  return {
    between,
    like,
    ...(like >= between.flat().length && {
      nth: [places.findIndex(its), places.length],
    }),
  };
}

/**
 * A doubt's own place among the ones that read as its lines: the one with most of what stood around it, half at least and more than any
 * other had when it was said, wherever it moved; where others had it all, the same one of as many. None where that doesn't tell, as its
 * line was edited, or most around it: its reviewer would read harmless code, and past the doubt. One from before this has its line alone,
 * the nearest to that.
 */
function ownPlace(places: readonly Reads[], { among, line }: Doubt) {
  if (!among) {
    const far = (p: Reads) => Math.abs(p.lines[0] - line) || 0;
    return places.toSorted((a, b) => far(a) - far(b))[0];
  }
  const { between, like, nth } = among;
  if (nth) {
    return places.length === nth[1] ? places[nth[0]] : undefined;
  }
  const has = places.map((p) => shared(between, p));
  const most = Math.max(...has);
  return most > like &&
    most * 2 >= between.flat().length &&
    has.indexOf(most) === has.lastIndexOf(most)
    ? places[has.indexOf(most)]
    : undefined;
}

/** Each doubt in a change, at its own place. One whose lines the change left alone, or no longer holds, is in none. */
export const doubtsIn = (
  files: readonly FileChange[],
  doubts: readonly Doubt[]
): Doubted[] =>
  doubts.flatMap((doubt) => {
    const p = ownPlace(placesOf(files, doubt), doubt);
    return p ? [{ doubt, file: p.file, hunk: p.hunk, lines: p.lines }] : [];
  });

/** The target a word names in the home, as `treefy review` takes one; a commit, and a range's `from`, by its whole hash, as the app names its entries. */
export async function named(
  io: Io,
  root: string,
  word: string
): Promise<Target> {
  const t = await targetOf(io, root, word);
  if (t.kind !== "commit") {
    return t;
  }
  const full = async (rev: string) =>
    (
      await io.git(["-C", root, "rev-parse", "--verify", `${rev}^{commit}`])
    ).trim();
  return {
    kind: "commit",
    rev: await full(t.rev),
    ...(t.from && { from: await full(t.from) }),
  };
}

/** A doc anchor as a reader writes it: `doc › node`, or the doc. */
const docAt = (at: Anchor) => `${at.doc}${at.node ? ` › ${at.node}` : ""}`;
/** A code anchor as code references write it: `file:a-b` (`file:a` for one line), `file#symbol`, or the file. */
/** A kind as a reader says it: the acronyms in capitals. */
export const kindWord = (k: NoteKind) =>
  k === "fyi" ? "FYI" : k === "btw" ? "BTW" : k;

const codeAt = (at: Anchor) =>
  `${at.gone ? "lines taken out before " : ""}${at.file}${at.lines ? `:${at.lines[0]}${at.lines[1] > at.lines[0] ? `-${at.lines[1]}` : ""}` : at.symbol ? `#${at.symbol}` : ""}`;

/** A change's text as a reader names it: `the description of PR app #7`, a node of a tree in it after it. */
const textAt = (a: Anchor) => {
  const pr = a.pr?.startsWith("pr:")
    ? ` of PR ${idWords(a.pr)}`
    : a.pr
      ? ` of ${a.pr}`
      : "";
  return `the ${a.text === "message" ? "review message" : "description"}${pr}${a.node ? ` › ${a.node}` : ""}`;
};

/** Where an anchor points, as a reader writes it: `doc › node`, `file:a-b` or `file#symbol`, a PR, or a text of a change; each it names, by commas. */
export const placeText = (a: Anchor) =>
  a.text
    ? textAt(a)
    : [
        ...(a.doc ? [docAt(a)] : []),
        ...(a.file ? [codeAt(a)] : []),
        ...(a.pr ? [a.pr] : []),
      ].join(", ");

/**
 * A note as an agent reads it: its id and what it asks (a must-fix, a question, an FYI, a BTW), its change and places, the words quoted
 * there, its own indented under it, each image's path to open, a suggestion as a diff, and the reply it has, resolved or not yet.
 */
export const noteText = (n: ReviewNote) => {
  const places = [n.at, ...(n.refs ?? [])];
  const where = (on: boolean) =>
    places.flatMap((a) => (!!a.text === on && placeText(a)) || []).join(", ");
  const [at, on] = [where(false), where(true)];
  const quotes = places.flatMap((a) =>
    a.quote ? a.quote.split("\n").map((l) => `  > ${l}`.trimEnd()) : []
  );
  const kind = `${n.kind ? ` (${kindWord(n.kind)})` : ""}${n.edited ? " (edited since you read it)" : ""}`;
  const fix = n.suggest
    ? [
        `  Suggested for ${codeAt(n.at)}:`,
        "  ```diff",
        ...n.suggest.from.split("\n").map((l) => `  -${l}`),
        ...n.suggest.to.split("\n").map((l) => `  +${l}`),
        "  ```",
      ]
    : [];
  const said = n.resolved
    ? `Resolved ${n.resolved}${n.reply ? `: ${n.reply}` : ""}`
    : n.reply
      ? `Replied, still open: ${n.reply}`
      : "";
  return [
    `- ${n.id}${kind}${n.entry ? ` on ${n.entry}` : ""}${at ? `, at ${at}` : ""}${on ? `, on ${on}` : ""}`,
    ...quotes,
    ...(n.text
      ? n.text.split("\n").map((l) => (l.trim() ? `  ${l}` : ""))
      : []),
    ...(n.images ?? []).map((path) => `  Image to open: ${path}`),
    ...fix,
    ...(said ? said.split("\n").map((l) => `  ${l}`.trimEnd()) : []),
  ]
    .join("\n")
    .trimEnd();
};

/** A session's id, as a note's: a file name that can't lead out of the folder. */
export const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Sessions' open notes as Markdown an agent reads: each session, whether it's the one open in the app, its counts and file; its open
 * notes; then how to resolve one, in the words of the surface that lists them.
 */
export function listing(
  list: { session: Session; file: string; notes: ReviewNote[] }[],
  active: string | undefined,
  how = 'treefy note set <id> --resolve --reply "<what you did>"'
) {
  const parts = list.map(({ session: s, file, notes }) => {
    const open = notes.filter((n) => !n.resolved);
    return [
      `Review session ${s.id}${s.name ? ` “${s.name}”` : ""}${s.id === active ? ", open in the app" : ""}: ${s.open} open of ${s.notes} (${file})`,
      "",
      ...(open.length ? [open.map(noteText).join("\n\n")] : ["No open notes."]),
    ].join("\n");
  });
  const any = list.some((x) => x.session.open);
  return `${parts.join("\n\n")}\n${any ? `\nResolve each once it's done: ${how}\n` : ""}`;
}

/** A tour's Markdown in its parts: the `# title`, the intro, then each step's `## title`, the `at:` and `code:` lines right under it, and its words. */
function cut(md: string) {
  let title: string | undefined;
  const intro: string[] = [];
  const steps: { title: string; meta: string[]; text: string[] }[] = [];
  for (const b of blocks(md)) {
    // A fenced block is words, whatever its lines say
    for (const line of b.code === undefined
      ? b.source.split("\n")
      : [b.source]) {
      const step = steps.at(-1);
      const heading =
        b.code === undefined ? /^(##?)[ \t]+(.+?)[ \t]*$/.exec(line) : null;
      if (
        heading?.[1] === "#" &&
        title === undefined &&
        !step &&
        !intro.join("").trim()
      ) {
        title = heading[2];
      } else if (heading?.[1] === "##") {
        steps.push({ title: heading[2]!, meta: [], text: [] });
      } else if (
        // A blank line after its heading, as Markdown is mostly written, is none of its words
        step?.text.every((l) => !l.trim()) &&
        /^(at|code):/.test(line)
      ) {
        step.meta.push(line);
      } else {
        (step?.text ?? intro).push(line);
      }
    }
  }
  return { title, intro, steps };
}

/** Lines as one text, without the blank lines at either end. */
const trim = (lines: string[]) =>
  lines
    .join("\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();

/** The path a written one names among these: itself, else the only one that ends with /<path>; else every one that does, maybe none. */
function pick(paths: Iterable<string>, path: string): string | string[] {
  const all = [...paths];
  if (all.includes(path)) {
    return path;
  }
  const ends = all.filter((p) => p.endsWith(`/${path}`)).sort();
  return ends.length === 1 ? ends[0]! : ends;
}

/** The files at a review's head, by their paths from the root: each repo's head commit, or the worktree's folder as it is. */
async function heads(io: Io, root: string, r: Review): Promise<string[]> {
  const each = await Promise.all(
    r.repos.map(async ({ path, head }) => {
      const dir =
        !head && r.target.kind === "worktree"
          ? r.target.path
          : path
            ? `${root}/${path}`
            : root;
      const out = await io.git([
        "-C",
        dir,
        ...(head
          ? ["ls-tree", "-r", "-z", "--name-only", head]
          : ["ls-files", "-z", "-co", "--exclude-standard"]),
      ]);
      return out
        .split("\0")
        .filter(Boolean)
        .map((f) => (path ? `${path}/${f}` : f));
    })
  );
  return each.flat();
}

/**
 * A tour from its Markdown, for a target in the home at `root`. Each anchor is checked against the target's review and the home's
 * catalog, and its paths resolved there: a path from a submodule's top is the one that ends with it. Throws with every problem.
 * A pre-review's (`pre`) steps each head their title with a call, ✓, ? or ✗, and name the place it's on.
 */
export async function tourFor(
  io: Io,
  root: string,
  target: Target,
  md: string,
  pre = false
): Promise<Tour> {
  const draft = cut(md);
  const problems: string[] = [];
  if (draft.title === undefined) {
    problems.push('it starts with no "# <title>" line');
  }
  if (!draft.steps.length) {
    problems.push('it has no steps: each starts with a "## <title>" line');
  }
  const [r, cat] = await Promise.all([
    review(io, root, target),
    catalog(io, root),
  ]);
  // Each tree doc's trees: the review's diff tree holds the removed nodes too
  const trees = new Map<string, Tree[]>();
  for (const d of [...r.docs, ...cat.flows]) {
    trees.set(d.path, [...(trees.get(d.path) ?? []), parse(d.tree)]);
  }
  /** The label of the node a name means in a doc, or what's wrong with it. */
  const nodeAt = (doc: string, name: string) => {
    const all = trees.get(doc)!;
    if (all.some((t) => nodes(t).some(([, n]) => label(n) === name))) {
      return { node: name };
    }
    let why = `no node "${name}" in ${doc}`;
    for (const t of all) {
      try {
        const node = labelNamed(t, name);
        if (node) {
          return { node };
        }
      } catch (e) {
        why = (e as Error).message;
      }
    }
    return { why };
  };
  const files = new Set([
    ...r.files.map((f) => f.path),
    ...(await heads(io, root, r)),
  ]);
  const steps = draft.steps.map((s, i): TourStep => {
    // A pre-review's step heads its title with its call
    const [, call, title = s.title] = pre
      ? (/^([✓?✗])[ \t]+(.+)$/.exec(s.title) ?? [])
      : [];
    const fault = (what: string) =>
      problems.push(`step ${i + 1} (${title}): ${what}`);
    if (pre && !call) {
      fault("no ✓, ? or ✗ before its title");
    }
    if (pre && !s.meta.length) {
      fault("no at: or code: line for the place it judges");
    }
    const at: Anchor = {};
    const seen = new Set<string>();
    for (const line of s.meta) {
      const [, key = "", value = ""] = /^(at|code):[ \t]*(.*?)[ \t]*$/.exec(
        line
      )!;
      if (seen.has(key)) {
        fault(`two ${key}: lines`);
        continue;
      }
      seen.add(key);
      if (key === "at") {
        const { doc: path, node } = nodeIn(value);
        const doc = pick(trees.keys(), path);
        if (typeof doc === "string") {
          const { why, ...found } = node ? nodeAt(doc, node) : {};
          if (why) {
            fault(`at: ${why}`);
          } else {
            Object.assign(at, { doc, ...found });
          }
        } else {
          fault(
            doc.length
              ? `at: ${path} could be ${doc.join(" or ")}`
              : `at: no tree doc ${path} in the review or the catalog`
          );
        }
      } else {
        const [, path = "", a, b, symbol] =
          /^(.*?)(?::(\d+)(?:-(\d+))?|#(.+))?$/.exec(value)!;
        const lines: [number, number] | undefined = a
          ? [Number(a), Number(b ?? a)]
          : undefined;
        const file = pick(files, path);
        if (typeof file !== "string") {
          fault(
            file.length
              ? `code: ${path} could be ${file.join(" or ")}`
              : `code: no file ${path} in the review or at its head`
          );
        } else if (lines && !(lines[0] >= 1 && lines[1] >= lines[0])) {
          fault(`code: lines run first-last from 1, not ${lines.join("-")}`);
        } else {
          Object.assign(at, {
            file,
            ...(lines && { lines }),
            ...(symbol && { symbol }),
          });
        }
      }
    }
    return {
      title,
      ...(call && { call: call as Call }),
      at,
      text: trim(s.text),
    };
  });
  if (problems.length) {
    throw new Error(
      `the ${pre ? "pre-review" : "tour"} has problems, so it isn't saved:\n${problems.map((p) => `- ${p}`).join("\n")}`
    );
  }
  const intro = trim(draft.intro);
  return {
    entry: idOf(target),
    title: draft.title!,
    ...(intro && { intro }),
    steps,
    written: new Date().toISOString(),
  };
}

/** A step as the Markdown `tourFor` reads. */
export const stepText = (s: TourStep) =>
  [
    `## ${s.call ? `${s.call} ` : ""}${s.title}`,
    ...(s.at.doc ? [`at: ${s.at.doc}${s.at.node ? `#${s.at.node}` : ""}`] : []),
    ...(s.at.file ? [`code: ${codeAt(s.at)}`] : []),
    ...(s.text ? ["", s.text] : []),
  ].join("\n");

/** A tour as the Markdown `tourFor` reads, each path from the home's root: to edit and write again. */
export const tourText = (t: Tour) =>
  `${[`# ${t.title}`, ...(t.intro ? [t.intro] : []), ...t.steps.map(stepText)].join("\n\n")}\n`;

/** A step's place in a tour, from 0, by its title, or its number from 1; none, or several, is refused, saying what there is. */
export function stepIn(t: Pick<Tour, "steps">, word: string): number {
  const want = word.replace(/^[✓?✗]\s+/, "").trim();
  const hits = t.steps.flatMap((s, i) => (s.title === want ? [i] : []));
  const at = hits.length ? hits : /^\d+$/.test(want) ? [Number(want) - 1] : [];
  if (at.length === 1 && t.steps[at[0]!]) {
    return at[0]!;
  }
  const list = t.steps.map((s, i) => `${i + 1}. ${s.title}`).join(", ");
  throw new Error(
    hits.length
      ? `${hits.length} steps are titled "${want}", so give its number: ${list}`
      : `no step "${want}": they are ${list}`
  );
}
