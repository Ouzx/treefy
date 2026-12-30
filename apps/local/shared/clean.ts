import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";

import { gone, ID, idOf, unheld } from "@treefy/core";
import type { Answer, Review } from "@treefy/core";

import { io } from "./io";
import {
  active,
  answers,
  changeAnswers,
  doubts,
  dropDoubts,
  got,
  IMAGE,
  imagesHeld,
  locked,
  sessionFile,
  writable,
} from "./notes";
import { aloneTask, branchesOf, dropTitles, joined, titled } from "./tasks";

// Keeping the store: what no change here uses any more, which treefy clean lists and deletes, and the app prunes once it's old.
// Never marks, notes, the active session, linked repos, PR links or a file it doesn't know (design/v3-managed.md)

/** Something stale in the store: its path from the store's folder, why, and when it was last written (ms); a doubt by its id, a link or the title you gave a task by its branch, an answer to a flag by the flag's id and its piece of work. */
export interface Stale {
  path: string;
  why: string;
  at: number;
  doubt?: string;
  link?: string;
  title?: string;
  answer?: Pick<Answer, "id" | "of">;
}

/** How long the app leaves what's stale before it prunes it: last written this long ago. */
const OLD = 30 * 86_400_000;
/** How long an image no note holds is left alone: a note being written may hold it, or one just deleted, for undo to bring back. A temp file too: it may be being written. */
const DRAFT = 86_400_000;

const KIND: Record<string, string> = {
  branch: "a branch",
  worktree: "a worktree",
  commit: "a commit",
};

/** A folder's names, none when there's no folder. */
const names = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);

/** What `read` makes of it, or undefined when that throws: a name that won't decode, a file gone or not JSON. */
const maybe = <T>(read: () => T) => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

/** A review's target as its JSON starts with it: words, and one object in it, the bases of its repos. */
const TARGET = (() => {
  const plain = String.raw`"(?:[^"\\]|\\.)*"|[^"{}]`;
  return new RegExp(
    String.raw`^\{"target":(\{(?:${plain}|\{(?:${plain})*\})*\}),`
  );
})();
/**
 * What a copy is a review of, past its first line, which says when it was built and from what (modules/repos/keep.ts#keep): read from
 * its start, as hundreds of megabytes of copies held the server for seconds; whole only where that doesn't say.
 */
const targetIn = (path: string) => {
  const head = Buffer.alloc(16_384);
  const file = openSync(path, "r");
  let start: string;
  try {
    start = head.toString("utf-8", 0, readSync(file, head));
  } finally {
    closeSync(file);
  }
  const found = TARGET.exec(start.slice(start.indexOf("\n") + 1))?.[1];
  if (found) {
    return JSON.parse(found) as Review["target"];
  }
  const all = readFileSync(path, "utf-8");
  return (JSON.parse(all.slice(all.indexOf("\n") + 1)) as Review).target;
};

/**
 * What's stale in a store, whose home's root is `root`, last written before `before` (ms; any time by default): a tour, a
 * pre-review, a message or a line of the merge order whose entry is gone; a doubt no change holds; an answer to a flag of work that's gone; a session with no note that isn't
 * the active one; an image no note holds, a day after it was pasted; a temp file its writer left, a day after; a review's copy whose entry is gone. A title you gave a task none of whose branches is there. A link of a branch that's gone, however new, so a branch of that name starts its
 * own task. What's gone is the core's (`gone`, `unheld`).
 */
export async function stale(
  store: string,
  root: string,
  before = Infinity
): Promise<Stale[]> {
  const at = (path: string) =>
    maybe(() => statSync(join(store, path)).mtimeMs) ?? Number.NaN;
  // Each file of a change last written before then: its path, what it is and its entry
  const files: { path: string; what: string; entry: string }[] = [];
  for (const [folder, what] of [
    ["tours", "the tour of"],
    ["prereviews", "the pre-review of"],
    // Written before a change had its PR's message alone (ADR-166)
    ["messages", "the review message of"],
    ["lines", "the place in the merge order of"],
  ] as const) {
    for (const name of names(join(store, folder))) {
      const entry =
        name.endsWith(".json") &&
        maybe(() => decodeURIComponent(name.slice(0, -5)));
      if (entry && at(`${folder}/${name}`) < before) {
        files.push({ path: `${folder}/${name}`, what, entry });
      }
    }
  }
  const copies: typeof files = [];
  for (const version of names(join(store, "cache"))) {
    for (const repo of names(join(store, "cache", version))) {
      for (const name of names(join(store, "cache", version, repo))) {
        const path = `cache/${version}/${repo}/${name}`;
        const target =
          /^review-.*\.json$/.test(name) &&
          at(path) < before &&
          maybe(() => targetIn(join(store, path)));
        if (target) {
          copies.push({
            path,
            what: "a copy of the review of",
            entry: idOf(target),
          });
        }
      }
    }
  }
  const links = joined(store);
  const said = answers(store).filter((a) => Date.parse(a.written) < before);
  const lost = await gone(io, root, [
    ...[...files, ...copies].map((f) => f.entry),
    ...said.map((a) => a.of),
    ...Object.entries(links)
      .flat()
      .map((b) => `branch:${b}`),
    ...Object.keys(titled(store)).map((b) => `branch:${b}`),
  ]);
  const of = (list: typeof files) =>
    list.flatMap((f) =>
      lost.has(f.entry)
        ? [
            {
              path: f.path,
              why: `${f.what} ${f.entry}, ${KIND[f.entry.slice(0, f.entry.indexOf(":"))]} that's gone`,
              at: at(f.path),
            },
          ]
        : []
    );
  const old = doubts(store).filter((d) => Date.parse(d.created) < before);
  const loose = await unheld(io, root, old);
  const on = active(store);
  // None known while a session doesn't read, as it may hold any
  const held = maybe(() => imagesHeld(store));
  return [
    ...of(files),
    ...old.flatMap((d) =>
      loose.has(d.id)
        ? [
            {
              path: "doubts.json",
              doubt: d.id,
              why: `doubt ${d.id} on ${d.file}:${d.line}, which no change here holds`,
              at: Date.parse(d.created),
            },
          ]
        : []
    ),
    ...said.flatMap(({ id, of: work, flag, written }) =>
      lost.has(work)
        ? [
            {
              path: "answers.json",
              answer: { id, of: work },
              why: `the answer to "${flag}" on ${work}, ${work.endsWith("..") ? "a commit no checkout is at any more" : `${KIND[work.slice(0, work.indexOf(":"))]} that's gone`}`,
              at: Date.parse(written),
            },
          ]
        : []
    ),
    ...Object.entries(links).flatMap(([link, task]) =>
      lost.has(`branch:${link}`)
        ? [
            {
              path: "tasks.json",
              link,
              why: `the link of ${link} to ${task}'s task, a branch that's gone`,
              at: at("tasks.json"),
            },
          ]
        : []
    ),
    // Kept as long as a tour is once its branches are gone: the timesheet names what you read by it
    ...Object.entries(titled(store)).flatMap(([title, words]) =>
      at("titles.json") < before &&
      branchesOf(store, title).every((b) => lost.has(`branch:${b}`))
        ? [
            {
              path: "titles.json",
              title,
              why: `the title "${words}" of ${title}'s task, a branch that's gone`,
              at: at("titles.json"),
            },
          ]
        : []
    ),
    ...names(join(store, "sessions")).flatMap((name) => {
      const path = `sessions/${name}`;
      return name.endsWith(".json") &&
        ID.test(name.slice(0, -5)) &&
        name.slice(0, -5) !== on &&
        at(path) < before &&
        empty(join(store, path))
        ? [
            {
              path,
              why: "a session with no note, not the active one",
              at: at(path),
            },
          ]
        : [];
    }),
    ...names(join(store, "images")).flatMap((name) => {
      const path = `images/${name}`;
      return IMAGE.test(name) &&
        at(path) < Math.min(before, Date.now() - DRAFT) &&
        held?.has(name) === false
        ? [{ path, why: "an image no note holds", at: at(path) }]
        : [];
    }),
    ...(maybe(() => readdirSync(store, { recursive: true })) ?? []).flatMap(
      (name) => {
        const path = String(name);
        return /\.\d+\.tmp$/.test(path) &&
          at(path) < Math.min(before, Date.now() - DRAFT)
          ? [{ path, why: "a temp file whose writer died", at: at(path) }]
          : [];
      }
    ),
    ...of(copies),
  ];
}

/** A session's file that holds no note, of either version. */
const empty = (path: string) =>
  maybe(() => sessionFile(got(path)).notes)?.length === 0;

/**
 * Deletes what `stale` listed, and gives what it deleted: an image only while no note holds it still; a session only while it's still
 * empty and not the active one, read again under its lock; doubts dropped from doubts.json, answers from answers.json, titles from titles.json and links from tasks.json under theirs, the others kept. A store a newer treefy
 * wrote is never touched.
 */
export function prune(store: string, list: Stale[]): Stale[] {
  writable(store);
  const dropped = new Set(list.flatMap((s) => s.doubt ?? []));
  if (dropped.size) {
    dropDoubts(store, dropped);
  }
  const loose = list.flatMap((s) => s.answer ?? []);
  if (loose.length) {
    changeAnswers(store, (all) =>
      all.filter((a) => !loose.some((x) => x.id === a.id && x.of === a.of))
    );
  }
  const untitled = new Set(list.flatMap((s) => s.title ?? []));
  if (untitled.size) {
    dropTitles(store, untitled);
  }
  const held = maybe(() => imagesHeld(store));
  return list.filter((s) => {
    if (s.doubt || s.answer || s.title) {
      return true;
    }
    if (s.link) {
      aloneTask(store, s.link);
      return true;
    }
    const path = join(store, s.path);
    if (
      s.path.startsWith("images/") &&
      held?.has(s.path.slice("images/".length)) !== false
    ) {
      return false;
    }
    if (s.path.startsWith("sessions/") && s.path.endsWith(".json")) {
      return locked(path, () => {
        const still =
          empty(path) &&
          active(store) !== s.path.slice("sessions/".length, -".json".length);
        if (still) {
          rmSync(path);
        }
        return still;
      });
    }
    rmSync(path, { force: true });
    return true;
  });
}

/** The app's prune: what's stale and was last written over 30 days ago, deleted. */
export const pruneOld = async (store: string, root: string) =>
  prune(store, await stale(store, root, Date.now() - OLD));
