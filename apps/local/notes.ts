import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import {
  blocks,
  catalog,
  idOf,
  label,
  nodes,
  parse,
  review,
  targetOf,
} from "@treefy/core";
import type { Io, Review, Target } from "@treefy/core";

import { newestFirst, summary } from "./app/types";
import type {
  Anchor,
  Note,
  PrLink,
  Reviewed,
  Session,
  Tour,
  TourStep,
} from "./app/types";

// Node and the core only: the CLI loads this with none of the UI's packages installed

// The store's home is the core's, so the mod finds it too
export { home } from "@treefy/core";

/** Writes a file whole or not at all: a temp file in the same folder, renamed over the old one. */
export function putText(path: string, text: string) {
  const temp = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(temp, text);
  renameSync(temp, path);
}
export const put = (path: string, data: unknown) =>
  putText(path, `${JSON.stringify(data, null, 2)}\n`);

export const got = (path: string) =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf-8")) : undefined;

// Review sessions: the notes a person leaves their agent while they review, in the order they write them, each session a file of
// its own; `active` names the one the app shows, which `treefy notes` reads, so the agent never needs to be told which
/** A session's id, as a note's: a file name that can't lead out of the folder. */
export const ID = /^[A-Za-z0-9_-]{1,64}$/;
const folder = (store: string) => join(store, "sessions");
const fileOf = (store: string, id: string) => {
  if (!ID.test(id)) {
    throw new Error("a session id is 1 to 64 letters, digits, _ or -");
  }
  return join(folder(store), `${id}.json`);
};
const byDate = (a: Note, b: Note) =>
  Date.parse(a.created) - Date.parse(b.created);

/** Notes kept before sessions, all in one notes.json, become the session "earlier". */
function migrate(store: string) {
  const old = join(store, "notes.json");
  if (!existsSync(old)) {
    return;
  }
  put(fileOf(store, "earlier"), [
    ...((got(fileOf(store, "earlier")) ?? []) as Note[]),
    ...(got(old) as Note[]),
  ]);
  rmSync(old);
}

/** A session's notes, oldest first. */
export function notes(store: string, session: string): Note[] {
  migrate(store);
  return ((got(fileOf(store, session)) ?? []) as Note[])
    .map((n) => ({ ...n, session }))
    .sort(byDate);
}

/** Every session that has a file. */
const ids = (store: string) =>
  existsSync(folder(store))
    ? readdirSync(folder(store)).flatMap((f) =>
        f.endsWith(".json") && ID.test(f.slice(0, -5)) ? [f.slice(0, -5)] : []
      )
    : [];

/** Creates a note in its session, or replaces the one with its id. */
export function saveNote(store: string, note: Note) {
  put(fileOf(store, note.session), [
    ...notes(store, note.session).filter((n) => n.id !== note.id),
    note,
  ]);
  return note;
}

/** Removes a note from whichever session holds it: false when none does. */
export function deleteNote(store: string, id: string) {
  migrate(store);
  for (const s of ids(store)) {
    const all = notes(store, s);
    const kept = all.filter((n) => n.id !== id);
    if (kept.length < all.length) {
      return (put(fileOf(store, s), kept), true);
    }
  }
  return false;
}

/** A note by its id, in whichever session holds it. */
export function noteById(store: string, id: string) {
  migrate(store);
  return ids(store)
    .flatMap((s) => notes(store, s))
    .find((n) => n.id === id);
}

/** Marks a note resolved now, in whichever session holds it, with the agent's reply. */
export function resolveNote(store: string, id: string, reply?: string) {
  const note = noteById(store, id);
  if (!note) {
    throw new Error(`no note ${id}`);
  }
  return saveNote(store, {
    ...note,
    resolved: new Date().toISOString(),
    ...(reply !== undefined && { reply }),
  });
}

/** Sessions with files, newest first: when each began, its first note's first line, how many notes, how many still open. */
function kept(store: string): Session[] {
  migrate(store);
  return ids(store)
    .map((id) => summary(id, notes(store, id)))
    .sort(newestFirst);
}

/** The session the app shows and `treefy notes` reads: the one set last, else the newest; none before the first. */
export function active(store: string): string | undefined {
  const pointer = join(folder(store), "active");
  const set = existsSync(pointer) ? readFileSync(pointer, "utf-8").trim() : "";
  return ID.test(set) ? set : kept(store)[0]?.id;
}

/** Points the app and `treefy notes` at a session, a new one before its first note too. */
export function activate(store: string, id: string) {
  fileOf(store, id);
  putText(join(folder(store), "active"), `${id}\n`);
}

/** Every session, newest first, the active one first while it has no note yet. */
export function sessions(store: string): Session[] {
  const list = kept(store);
  const on = active(store);
  return on && !list.some((x) => x.id === on)
    ? [{ id: on, title: "", notes: 0, open: 0 }, ...list]
    : list;
}

/** The connections drawn between PRs, oldest first. */
export const links = (store: string): PrLink[] =>
  (got(join(store, "links.json")) ?? []) as PrLink[];

/** Draws a connection: one a pair, a new word replacing the last. */
export const saveLink = (store: string, l: PrLink) =>
  put(join(store, "links.json"), [
    ...links(store).filter((x) => x.from !== l.from || x.to !== l.to),
    l,
  ]);

/** Removes a pair's connection: false when there's none. */
export function deleteLink(store: string, from: string, to: string) {
  const all = links(store);
  const kept = all.filter((x) => x.from !== from || x.to !== to);
  if (kept.length < all.length) {
    put(join(store, "links.json"), kept);
  }
  return kept.length < all.length;
}

/**
 * Your review of each entry, every app's (`review.json`): by repo, its path from the home's root ("" for the home's own), then by
 * entry. Read whole each time, so what another app wrote shows; a version it doesn't know, or no JSON, is an error, never written over.
 */
function reviewFile(store: string): {
  version: 1;
  projects: Record<string, { entries: Record<string, Reviewed> }>;
} {
  const path = join(store, "review.json");
  const f = got(path) ?? { version: 1, projects: {} };
  if (f.version !== 1) {
    throw new Error(
      `${path} is version ${f.version}: this treefy reads version 1`
    );
  }
  return f;
}
export const reviewed = (store: string, repo: string) =>
  reviewFile(store).projects[repo]?.entries ?? {};

/** Changes a repo's entries' review, the file read and written whole for each change, so another app's changes in between stay; gives them after. */
export function saveReviewed(
  store: string,
  repo: string,
  change: (entries: Record<string, Reviewed>) => Record<string, Reviewed>
) {
  const f = reviewFile(store);
  const entries = change(f.projects[repo]?.entries ?? {});
  put(join(store, "review.json"), {
    ...f,
    projects: { ...f.projects, [repo]: { entries } },
  });
  return entries;
}

/** A tour's file: its entry encoded, so no entry leads out of the folder. */
const tourFile = (store: string, entry: string) =>
  join(store, "tours", `${encodeURIComponent(entry)}.json`);

/** The tour an agent wrote for an entry, if any. */
export const tour = (store: string, entry: string): Tour | undefined =>
  got(tourFile(store, entry));

export const saveTour = (store: string, t: Tour) =>
  put(tourFile(store, t.entry), t);

/** The target a word names in the home, as `treefy review` takes one; a commit by its whole hash, as the app names its entries. */
export async function named(
  io: Io,
  root: string,
  word: string
): Promise<Target> {
  const t = await targetOf(io, root, word);
  return t.kind === "commit"
    ? {
        kind: "commit",
        rev: (
          await io.git([
            "-C",
            root,
            "rev-parse",
            "--verify",
            `${t.rev}^{commit}`,
          ])
        ).trim(),
      }
    : t;
}

/** A doc anchor as a reader writes it: `doc › node`, or the doc. */
const docAt = (at: Anchor) => `${at.doc}${at.node ? ` › ${at.node}` : ""}`;
/** A code anchor as code references write it: `file:a-b` (`file:a` for one line), `file#symbol`, or the file. */
const codeAt = (at: Anchor) =>
  `${at.file}${at.lines ? `:${at.lines[0]}${at.lines[1] > at.lines[0] ? `-${at.lines[1]}` : ""}` : at.symbol ? `#${at.symbol}` : ""}`;

/** A note as an agent reads it: its id and what it asks (a must-fix, a question, an FYI), its change and place, its words indented under it, and a suggestion as a diff. */
const one = (n: Note) => {
  const places = [n.at, ...(n.refs ?? [])];
  const at = places
    .flatMap((a) => [
      ...(a.doc ? [docAt(a)] : []),
      ...(a.file ? [codeAt(a)] : []),
      ...(a.pr ? [a.pr] : []),
    ])
    .join(", ");
  const quotes = places.flatMap((a) =>
    a.quote ? a.quote.split("\n").map((l) => `  > ${l}`.trimEnd()) : []
  );
  const kind = n.kind ? ` (${n.kind === "fyi" ? "FYI" : n.kind})` : "";
  const fix = n.suggest
    ? [
        `  Suggested for ${codeAt(n.at)}:`,
        "  ```diff",
        ...n.suggest.from.split("\n").map((l) => `  -${l}`),
        ...n.suggest.to.split("\n").map((l) => `  +${l}`),
        "  ```",
      ]
    : [];
  return [
    `- ${n.id}${kind}${n.entry ? ` on ${n.entry}` : ""}${at ? `, at ${at}` : ""}`,
    ...quotes,
    ...n.text.split("\n").map((l) => (l.trim() ? `  ${l}` : "")),
    ...fix,
  ]
    .join("\n")
    .trimEnd();
};

/** Sessions' open notes as Markdown an agent reads: each session, whether it's the one open in the app, its counts and file; its notes; then how to resolve one. */
export function listing(store: string, list: Session[]) {
  const on = active(store);
  const head = (s: Session) =>
    `Review session ${s.id}${s.id === on ? ", open in treefy web" : ""}: ${s.open} open of ${s.notes} (${fileOf(store, s.id)})`;
  const parts = list.map((s) => {
    const open = notes(store, s.id).filter((n) => !n.resolved);
    return [
      head(s),
      "",
      ...(open.length ? [open.map(one).join("\n\n")] : ["No open notes."]),
    ].join("\n");
  });
  const any = list.some((s) => s.open);
  return `${parts.join("\n\n")}\n${any ? `\nResolve each once it's done: treefy notes --resolve <id> --reply "<what you did>"\n` : ""}`;
}

/** The sessions as a list: each one's id, whether it's open in the app, its counts and its first words. */
export const sessionList = (store: string) => {
  const on = active(store);
  return sessions(store)
    .map(
      (s) =>
        `- ${s.id}${s.id === on ? ", open in treefy web" : ""}: ${s.open} open of ${s.notes}.${s.title ? ` ${s.title}` : ""}`
    )
    .join("\n")
    .concat("\n");
};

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
      } else if (step && !step.text.length && /^(at|code):/.test(line)) {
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
          : join(root, path);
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
 */
export async function tourFor(
  io: Io,
  root: string,
  target: Target,
  md: string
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
  // Each tree doc's node labels: the review's diff trees hold the removed nodes too
  const labels = new Map<string, Set<string>>();
  for (const d of [...r.docs, ...cat.flows]) {
    labels.set(
      d.path,
      new Set([
        ...(labels.get(d.path) ?? []),
        ...nodes(parse(d.tree)).map(([, n]) => label(n)),
      ])
    );
  }
  const files = new Set([
    ...r.files.map((f) => f.path),
    ...(await heads(io, root, r)),
  ]);
  const steps = draft.steps.map((s, i): TourStep => {
    const fault = (what: string) =>
      problems.push(`step ${i + 1} (${s.title}): ${what}`);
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
        const split = value.indexOf(" › ");
        const [path, node] =
          split === -1
            ? [value, ""]
            : [
                value.slice(0, split),
                value
                  .slice(split + 3)
                  .replaceAll(/\s+/g, " ")
                  .trim(),
              ];
        const doc = pick(labels.keys(), path);
        if (typeof doc !== "string") {
          fault(
            doc.length
              ? `at: ${path} could be ${doc.join(" or ")}`
              : `at: no tree doc ${path} in the review or the catalog`
          );
        } else if (node && !labels.get(doc)!.has(node)) {
          fault(`at: no node "${node}" in ${doc}`);
        } else {
          Object.assign(at, { doc, ...(node && { node }) });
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
    return { title: s.title, at, text: trim(s.text) };
  });
  if (problems.length) {
    throw new Error(
      `the tour has problems, so it isn't saved:\n${problems.map((p) => `- ${p}`).join("\n")}`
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

/** A tour as the Markdown `tourFor` reads, each path from the home's root: to edit and write again. */
export function tourText(t: Tour) {
  const step = (s: TourStep) =>
    [
      `## ${s.title}`,
      ...(s.at.doc ? [`at: ${docAt(s.at)}`] : []),
      ...(s.at.file ? [`code: ${codeAt(s.at)}`] : []),
      ...(s.text ? ["", s.text] : []),
    ].join("\n");
  return `${[`# ${t.title}`, ...(t.intro ? [t.intro] : []), ...t.steps.map(step)].join("\n\n")}\n`;
}
