import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";

import {
  catalog,
  each,
  headBranch,
  idOf,
  integration,
  lookingIn,
  repoIn,
  submodules,
  worktrees as listed,
} from "@treefy/core";
import type { Io, Review } from "@treefy/core";

import { binaryMark, binaryOf, IMAGE_CAP, imageType } from "../app/types";
import type { Commit, Entry, Project, Side } from "../app/types";
import { emojify } from "./emoji";
import { gitBytes, inside } from "./io";
import { mergeAhead, merging } from "./merges";

const SEP = "\u001F";
export const FORMAT = `--format=${["%H", "%h", "%s", "%an", "%aI"].join(SEP)}`;

/** A date git printed in strict ISO form, UTC as Z: newer git prints Z, git 2.43 +00:00, and the same commit reads the same on both. */
export const isoDate = (date: string) => date.replace(/\+00:00$/, "Z");

/** Commits as `git log` prints them in FORMAT, one a line; a subject's :shortcodes: as their emoji. */
export const commits = (out: string): Commit[] =>
  out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [rev = "", short = "", subject = "", author = "", date = ""] =
        line.split(SEP);
      return {
        rev,
        short,
        subject: emojify(subject),
        author,
        date: isoDate(date),
      };
    });

/** A path a request may read: relative, inside the repo, with no `..` part. */
export const safe = (path: string) =>
  !!path &&
  !path.startsWith("/") &&
  !path.includes("\0") &&
  !path.split(/[\\/]/).includes("..");

/** A remote's page on GitHub, from the URL git fetches it by (https, ssh or scp-like), without any user or password in it. */
export function github(url: string): string | undefined {
  const m =
    /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/]+@)github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(
      url.trim()
    );
  return m ? `https://github.com/${m[1]}/${m[2]}` : undefined;
}

/** Each inner repo's page on GitHub, by its folder, asked for once a run: a repo's origin hardly ever moves. */
const pages = new Map<string, string>();
async function pageOf(io: Io, dir: string) {
  const page =
    pages.get(dir) ??
    github(
      await io.git(["-C", dir, "remote", "get-url", "origin"]).catch(() => "")
    );
  if (page) {
    pages.set(dir, page);
  }
  return page ?? null;
}

/** How long a branch goes without a commit, before the repo's newest one, until it is no longer anyone's turn. */
export const IDLE = 14 * 86_400_000;

/** The integration branch's name, from its refs: main, master or origin's default. */
const nameOf = (ref: string) =>
  ref.replace(/^refs\/(heads|remotes\/origin)\//, "");

/** A branch as one list of the refs gives it: its newest commit, when it was made (Unix seconds) and its tree. */
interface Branch {
  when: number;
  tip: string;
  tree: string;
  commit: Commit;
}

/**
 * A repo's integration branch, as its refs and its tips (its local copy and origin's, once each when they agree) with their trees;
 * each branch with its upstream and its track, and each of origin's branches, all in one pass; and when its newest commit here or on
 * origin was made. Another remote, as a template a product was derived from, isn't its work: its commits make nothing idle.
 */
async function pulseOf(io: Io, dir: string) {
  const [refs, list] = await Promise.all([
    integration(io, dir).catch(() => [] as string[]),
    io
      .git([
        "-C",
        dir,
        "for-each-ref",
        `--format=${["%(refname)", "%(upstream:track)", "%(committerdate:unix)", "%(upstream)", "%(tree)", "%(objectname)", "%(objectname:short)", "%(subject)", "%(authorname)", "%(authordate:iso-strict)"].join("%00")}`,
        "refs/heads",
        "refs/remotes/origin",
      ])
      .catch(() => ""),
  ]);
  const tips = new Map<string, string>();
  const branches = new Map<
    string,
    Branch & { track: string; upstream: string }
  >();
  const origin = new Map<string, Branch>();
  let newest = 0;
  for (const line of list.split("\n").filter(Boolean)) {
    const [ref = "", track = "", date = "", upstream = "", tree = "", ...of] =
      line.split("\0");
    const [tip = "", short = "", subject = "", author = "", at = ""] = of;
    const when = Number(date) || 0;
    newest = Math.max(newest, when);
    const branch = {
      when,
      tip,
      tree,
      commit: {
        rev: tip,
        short,
        subject: emojify(subject),
        author,
        date: isoDate(at),
      },
    };
    if (ref.startsWith("refs/heads/")) {
      branches.set(ref.slice("refs/heads/".length), {
        ...branch,
        track,
        upstream,
      });
    } else if (ref !== "refs/remotes/origin/HEAD") {
      origin.set(ref.slice("refs/remotes/origin/".length), branch);
    }
  }
  for (const ref of refs) {
    const at = (ref.startsWith("refs/heads/") ? branches : origin).get(
      nameOf(ref)
    );
    if (at) {
      tips.set(at.tip, at.tree);
    }
  }
  return { refs, tips, branches, origin, newest };
}

/** Whether merging a commit into the integration branch would change nothing: merged, squashed or rebased in, by each of its tips. */
async function mergedIn(
  io: Io,
  dir: string,
  commit: string,
  tips: Map<string, string>
) {
  const merged = await Promise.all(
    [...tips].map(async ([tip, tree]) => {
      const m = await merging(io, dir, tip, commit);
      return m?.tree === tree && !m.files.length;
    })
  );
  return merged.includes(true);
}

/**
 * Where a branch here is (ADR-121): on origin too when it tracks an origin branch that isn't gone, or origin has one of its name,
 * with how many commits it has that origin's lacks and the other way: as its track says, else, tracking none there, counted against
 * origin's branch of its name; else here alone.
 */
async function whereOf(
  io: Io,
  dir: string,
  name: string,
  {
    branches,
    origin,
  }: Pick<Awaited<ReturnType<typeof pulseOf>>, "branches" | "origin">
): Promise<Pick<Entry, "place" | "ahead" | "behind">> {
  const b = branches.get(name);
  const tracks =
    b?.upstream.startsWith("refs/remotes/origin/") && b.track !== "[gone]";
  if (!tracks && !origin.has(name)) {
    return { place: "local" };
  }
  const [ahead = 0, behind = 0] = tracks
    ? [/ahead (\d+)/, /behind (\d+)/].map((r) =>
        Number(r.exec(b?.track ?? "")?.[1] ?? 0)
      )
    : (
        await io
          .git([
            "-C",
            dir,
            "rev-list",
            "--left-right",
            "--count",
            `refs/heads/${name}...refs/remotes/origin/${name}`,
          ])
          .catch(() => "")
      )
        .split(/\s+/)
        .map(Number);
  return {
    place: "both",
    ...(ahead && { ahead }),
    ...(behind && { behind }),
  };
}

/** How many commits origin's branch of a name has that the one here lacks and never had, in one repo (`Entry.missing`): one pushed, then amended or squashed here, is here in other words. Nothing is asked where they agree. */
async function missingIn(
  io: Io,
  dir: string,
  name: string,
  { refs, branches, origin }: Awaited<ReturnType<typeof pulseOf>>
) {
  const [here, there] = [branches.get(name)?.tip, origin.get(name)?.tip];
  if (!here || !there || here === there) {
    return 0;
  }
  const list = (...args: string[]) =>
    io
      .git(["-C", dir, ...args])
      .then((out) => out.split("\n").filter(Boolean))
      .catch(() => [] as string[]);
  const not = refs.map((r) => `^${r}`);
  const had = await list(
    "reflog",
    "show",
    "--format=%H",
    "-n",
    "200",
    `refs/heads/${name}`
  );
  // By patch, against what is here now; and by commit, against all it ever was: asked apart, as leaving out what it had leaves git
  // nothing here to hold a patch against
  const [others, never] = await Promise.all([
    list(
      "rev-list",
      "--cherry-pick",
      "--right-only",
      `${here}...${there}`,
      ...not
    ),
    list(
      "rev-list",
      "--ignore-missing",
      there,
      ...not,
      ...[...new Set(had)].map((c) => `^${c}`)
    ),
  ]);
  const theirs = new Set(never);
  return others.filter((c) => theirs.has(c)).length;
}

/** How many of the branches only origin has the change switcher lists of each repo, the newest first (ADR-121). */
const REMOTE = 30;

/**
 * Each repo's check of the branches only origin has, by name and tip: its entry, none when merged or with nothing of its own; kept
 * while the integration branch's tips stay, each checked again only when origin moves it (originOnly).
 */
const checked = new Map<
  string,
  { tips: string; by: Map<string, Entry | undefined> }
>();

/**
 * The branches only origin has, after a fetch, as the change switcher lists them (ADR-121): no branch here of their name or tracking
 * them, nor the integration branch; none idle; each with commits the integration branch lacks, and that merging would bring; the
 * newest REMOTE of those, checked newest first until there are as many. Each reviewed as origin has it, nothing checked out
 * (packages/core/src/review/target.ts#parts).
 */
async function originOnly(
  io: Io,
  dir: string,
  { refs, tips, branches, origin, newest }: Awaited<ReturnType<typeof pulseOf>>
): Promise<Entry[]> {
  const tracked = new Set([...branches.values()].map((b) => b.upstream));
  const names = [...origin]
    .filter(
      ([name, { when }]) =>
        !branches.has(name) &&
        !tracked.has(`refs/remotes/origin/${name}`) &&
        (newest - when) * 1000 <= IDLE
    )
    .sort((a, b) => b[1].when - a[1].when);
  const key = [...tips.keys()].join(" ");
  const was = checked.get(dir);
  const by = new Map<string, Entry | undefined>();
  const check = async ([name, { tip: at }]: (typeof names)[number]) => {
    const id = `${name}\0${at}`;
    if (was?.tips === key && was.by.has(id)) {
      by.set(id, was.by.get(id));
      return by.get(id);
    }
    const ref = `refs/remotes/origin/${name}`;
    const own = Number(
      await io
        .git(["-C", dir, "rev-list", "--count", ref, "--not", ...refs])
        .catch(() => "0")
    );
    let entry: Entry | undefined;
    if (own && !(await mergedIn(io, dir, at, tips))) {
      const tip = origin.get(name)?.commit;
      const target = { kind: "branch", name } as const;
      entry = {
        id: idOf(target),
        target,
        label: name,
        subject: tip?.subject,
        author: tip?.author,
        date: tip?.date,
        place: "origin",
      };
    }
    by.set(id, entry);
    return entry;
  };
  const out: Entry[] = [];
  for (let i = 0; i < names.length && out.length < REMOTE; i += 8) {
    for (const e of await Promise.all(names.slice(i, i + 8).map(check))) {
      if (e) {
        out.push(e);
      }
    }
  }
  checked.set(dir, { tips: key, by });
  return out.slice(0, REMOTE);
}

/**
 * The branches only origin has, in the repo and in each inside it (`prefixes`, each path with its slash, "" its own), newest first,
 * listed apart, so nothing but the change switcher counts them (ADR-121): one here in any of the repos is that one's change, and one
 * of the same name in several is one, as its newest there, with the repos it's in, in the workspace's order as a branch here has
 * them, when there are others inside (ADR-142).
 */
async function remoteOf(
  io: Io,
  root: string,
  prefixes: string[],
  pulse: (dir: string) => ReturnType<typeof pulseOf>
): Promise<Entry[]> {
  const pulses = await Promise.all(
    prefixes.map((p) => pulse(join(root, p.slice(0, -1))))
  );
  const lists = await Promise.all(
    prefixes.map(async (p, i) =>
      (await originOnly(io, join(root, p), pulses[i]!)).map((entry) => ({
        entry,
        repo: p.slice(0, -1),
      }))
    )
  );
  const at = (e: Entry) => Date.parse(e.date ?? "") || 0;
  const all = lists
    .flat()
    .filter(({ entry }) => !pulses.some((x) => x.branches.has(entry.label)))
    .sort((a, b) => at(b.entry) - at(a.entry));
  return [...Map.groupBy(all, (x) => x.entry.id).values()].map((its) => ({
    ...its[0]!.entry,
    ...(prefixes.length > 1 && {
      repos: prefixes
        .map((p) => p.slice(0, -1))
        .filter((repo) => its.some((x) => x.repo === repo)),
    }),
  }));
}

/** Whether a branch's newest commit is more than IDLE older than its repo's. */
const idle = ({ newest }: { newest: number }, { when }: { when: number }) =>
  when > 0 && (newest - when) * 1000 > IDLE;

/**
 * Why a branch is no longer anyone's turn, if it isn't: it tracked an origin branch that is gone; its newest commit is more than
 * IDLE older than the repo's, so a repo no one touched while you were away still waits on you, and a snapshot reads the same
 * whenever it is opened; or merging it into the integration branch would change nothing (merged, squashed or rebased in), the
 * merges with each of main's tips side by side.
 */
async function staleOf(
  io: Io,
  dir: string,
  name: string,
  { tips, branches, newest }: Awaited<ReturnType<typeof pulseOf>>
): Promise<Entry["stale"]> {
  const b = branches.get(name);
  if (b?.track === "[gone]") {
    return "gone";
  }
  if (b && idle({ newest }, b)) {
    return "idle";
  }
  return b && (await mergedIn(io, dir, b.tip, tips)) ? "merged" : undefined;
}

/**
 * Each worktree's folder, by the branch checked out in it, as the core lists them: a repo's own checkout first, an absorbed
 * submodule's by its checkout, not its git folder; one whose folder was deleted by hand (prunable) is none.
 */
export const worktrees = async (io: Io, root: string) =>
  new Map(
    (await listed(io, root)).flatMap((w) =>
      w.branch ? [[w.branch, w.path] as const] : []
    )
  );

/** The top folder of the repo `root` is a submodule of; "" for none. */
export const superOf = (io: Io, root: string) =>
  io.git(["-C", root, "rev-parse", "--show-superproject-working-tree"]).then(
    (s) => s.trim(),
    () => ""
  );

/**
 * The repo at `root`: where HEAD is, its catalog, and what there is to review (variants, its own uncommitted changes, the newest
 * commits); a branch that is no longer anyone's turn, and a commit already in the integration branch, say so.
 */
export async function project(
  io: Io,
  root: string,
  recent = 20
): Promise<Project> {
  const run = (...args: string[]) => io.git(["-C", root, ...args]);
  const [branch, rev, status, cat, log, origin, refs, inner] =
    await Promise.all([
      headBranch(io, root),
      run("rev-parse", "-q", "--verify", "HEAD").then((s) => s.trim()),
      // Read without writing the index, which would take git's lock from an agent's add or commit there
      lookingIn((...more) =>
        run(
          "--no-optional-locks",
          "status",
          "--porcelain",
          "--untracked-files=normal",
          ...more
        )
      ),
      catalog(io, root),
      // Neither has a HEAD in a repo with no commit yet
      run("log", `-n${recent}`, FORMAT, "HEAD").catch(() => ""),
      run("remote", "get-url", "origin").catch(() => ""),
      integration(io, root),
      submodules(io, root).catch(() => []),
    ]);
  // Each repo's branches checked out in a worktree, and that worktree's folder: where its files are edited
  const trees = new Map<string, Promise<Map<string, string>>>();
  const checkedOut = (dir: string) => {
    if (!trees.has(dir)) {
      trees.set(
        dir,
        worktrees(io, dir).catch(() => new Map<string, string>())
      );
    }
    return trees.get(dir)!;
  };
  const entries: Entry[] = [];
  // Each repo's integration tips and branches, read once: a workspace's branches live in its submodules too; each branch read in the
  // first repo that has it, and stale only when each repo with it is done with it, eight at a time
  const pulses = new Map<string, ReturnType<typeof pulseOf>>();
  const stale = new Map<string, Entry["stale"]>();
  const named = cat.variants.flatMap((v) =>
    v.target.kind === "branch"
      ? [{ id: v.id, name: v.target.name, repos: v.repos }]
      : []
  );
  const pulse = (where: string) => {
    if (!pulses.has(where)) {
      pulses.set(
        where,
        pulseOf(io, where).then(async (p) => {
          // The merges that tell whether each is merged, for the ones no more is known of
          const tips = [...p.tips.keys()];
          await mergeAhead(
            where,
            [...p.branches.values()]
              .filter((b) => b.track !== "[gone]" && !idle(p, b))
              .flatMap((b) => tips.map((tip) => [tip, b.tip] as const))
          );
          return p;
        })
      );
    }
    return pulses.get(where)!;
  };
  for (let i = 0; i < named.length; i += 8) {
    await Promise.all(
      named.slice(i, i + 8).map(async ({ id, name, repos }) => {
        const said = await Promise.all(
          repos.map(async (repo) => {
            const where = join(root, repo);
            return staleOf(io, where, name, await pulse(where));
          })
        );
        // Merged only when it's merged in them all
        stale.set(
          id,
          said.every(Boolean)
            ? (["gone", "idle", "merged"] as const).find((s) =>
                said.includes(s)
              )
            : undefined
        );
      })
    );
  }
  // Where each branch is, eight at a time: one that tracks nothing is counted against origin's of its name
  const places = await each(cat.variants, 8, async (v) => {
    const where = join(root, v.repos[0] ?? "");
    if (v.target.kind !== "branch") {
      return {};
    }
    const { name } = v.target;
    const lacks = await Promise.all(
      v.repos.map(async (repo) => {
        const dir = join(root, repo);
        return missingIn(io, dir, name, await pulse(dir));
      })
    );
    const missing = lacks.reduce((a, b) => a + b, 0);
    return {
      ...(await whereOf(io, where, name, await pulse(where))),
      ...(missing && { missing }),
    };
  });
  for (const [i, v] of cat.variants.entries()) {
    // A branch's tip, read in the first repo that has it: a workspace's task branch may live only in its submodules
    const where = join(root, v.repos[0] ?? "");
    const tip =
      v.target.kind === "branch"
        ? (await pulse(where)).branches.get(v.target.name)?.commit
        : undefined;
    // A branch's worktree, in the repo it's read in; a worktree's branch
    const out = await checkedOut(where);
    const worktree =
      v.target.kind === "branch" ? out.get(v.target.name) : undefined;
    const path = v.target.kind === "worktree" ? v.target.path : undefined;
    const on = [...out].find(([, at]) => at === path)?.[0];
    entries.push({
      id: v.id,
      target: v.target,
      label: v.label,
      subject: tip?.subject,
      author: tip?.author,
      date: tip?.date,
      ...(worktree && { worktree }),
      ...(on && { branch: on }),
      ...(stale.get(v.id) && { stale: stale.get(v.id) }),
      ...places[i],
    });
  }
  const remote = await remoteOf(
    io,
    root,
    ["", ...inner.map(([, p]) => p)],
    pulse
  );
  const within = await Promise.all(
    inner.map(async ([dir, p]) => [p.slice(0, -1), await pageOf(io, dir)])
  );
  const here = idOf({ kind: "worktree", path: root });
  if (status.trim() && !entries.some((e) => e.id === here)) {
    entries.push({
      id: here,
      target: { kind: "worktree", path: root },
      label: `${basename(root)} · uncommitted`,
    });
  }
  // HEAD's commits not in the integration branch, all of them, so none is missed whatever order dates put them in: the rest are in
  // it already, reviewed or not, and no one's turn
  const own = new Set(
    refs.length
      ? (
          await run("rev-list", "HEAD", ...refs.map((r) => `^${r}`)).catch(
            () => ""
          )
        ).split("\n")
      : []
  );
  for (const c of commits(log)) {
    entries.push({
      id: idOf({ kind: "commit", rev: c.rev }),
      target: { kind: "commit", rev: c.rev },
      label: `commit ${c.short}`,
      subject: c.subject,
      author: c.author,
      date: c.date,
      ...(refs.length && !own.has(c.rev) && { integrated: nameOf(refs[0]!) }),
    });
  }
  return {
    name: basename(root),
    root,
    ...(github(origin) && { github: github(origin) }),
    ...(within.length && { inner: Object.fromEntries(within) }),
    head: { branch, rev, dirty: !!status.trim() },
    catalog: cat,
    entries,
    ...(remote.length && { remote }),
  };
}

/**
 * A file's text: on one side of a review (its repo's base or head commit; a head of '' is the working tree), or as the working tree
 * holds it. Undefined when the path is unsafe or that side has no such file.
 */
export async function file(
  io: Io,
  root: string,
  path: string,
  at?: { review: Review; side: Side }
): Promise<string | undefined> {
  // An image is never read for its size: its size alone, but for an SVG under the cap, whose source is text
  const type = imageType(path);
  if (type) {
    const place = placeOf(root, path, at);
    const found = place && (await sizeAt(io, place));
    if (!found) {
      return undefined;
    }
    if (type !== "image/svg+xml" || found.size > IMAGE_CAP) {
      return binaryMark(found.size);
    }
  }
  const read = await readSide(io, root, path, at);
  // A binary's bytes never go out, only its size: on disk the file's, in git the blob's
  if (read && binaryOf(read.text)) {
    const size =
      "rev" in read
        ? Number(
            await io
              .git([
                "-C",
                read.dir,
                "cat-file",
                "-s",
                `${read.rev}:${read.inner}`,
              ])
              .catch(() => "")
          )
        : await stat(join(read.dir, read.inner)).then(
            (s) => s.size,
            () => Number.NaN
          );
    return Number.isNaN(size) ? binaryMark(0) : binaryMark(size);
  }
  return read?.text;
}

/** A file's text on one side of a review, or in the working tree, with where it was read: a folder, and a commit when git's. */
async function readSide(
  io: Io,
  root: string,
  path: string,
  at?: { review: Review; side: Side }
): Promise<
  | { text: string; dir: string; inner: string }
  | { text: string; dir: string; inner: string; rev: string }
  | undefined
> {
  const place = placeOf(root, path, at);
  if (!place) {
    return undefined;
  }
  const { dir, inner, rev } = place;
  if (!rev) {
    const text = await io.read(dir, inner);
    return text === undefined ? undefined : { text, dir, inner };
  }
  const text = await io
    .git(["-C", dir, "show", `${rev}:${inner}`])
    .catch(() => undefined);
  return text === undefined ? undefined : { text, dir, inner, rev };
}

/** Where a file is read: a folder and the path in it, and the commit when git's; undefined for a path that isn't safe, or no side. */
function placeOf(
  root: string,
  path: string,
  at?: { review: Review; side: Side }
): { dir: string; inner: string; rev?: string } | undefined {
  if (!safe(path)) {
    return undefined;
  }
  if (!at) {
    return { dir: root, inner: path };
  }
  // The repo the path is in: the longest folder that holds it, the top repo ('') last
  const its = repoIn(
    at.review.repos.map((r) => r.path),
    path
  );
  const repo = at.review.repos.find((r) => r.path === its);
  if (!repo) {
    return undefined;
  }
  const dir = repo.path ? join(root, repo.path) : root;
  const inner = repo.path ? path.slice(repo.path.length + 1) : path;
  const rev = at.side === "base" ? repo.base : repo.head;
  // No head is a worktree's working tree: the folder the review read, maybe another worktree than root's
  if (!rev) {
    return at.review.target.kind === "worktree"
      ? { dir: at.review.target.path, inner }
      : undefined;
  }
  return { dir, inner, rev };
}

/** A file's size where it is read, never reading it: on disk a regular file inside its folder, links resolved, as io reads one; in git its blob's. */
async function sizeAt(
  io: Io,
  { dir, inner, rev }: { dir: string; inner: string; rev?: string }
): Promise<{ size: number; real?: string } | undefined> {
  if (!rev) {
    const real = await inside(dir, inner);
    return real ? { size: (await stat(real)).size, real } : undefined;
  }
  const size = Number(
    (await io
      .git(["-C", dir, "cat-file", "-s", `${rev}:${inner}`])
      .catch(() => "")) || Number.NaN
  );
  return Number.isNaN(size) ? undefined : { size };
}

/**
 * An image's bytes and type, as Files draws it: on one side of a review or in the working tree, as a file is read. Only an image
 * by its extension; a larger one than IMAGE_CAP reads as its size alone, never read whole. Undefined when there is none.
 */
export async function image(
  io: Io,
  root: string,
  path: string,
  at?: { review: Review; side: Side }
): Promise<{ type: string; bytes: Buffer } | { size: number } | undefined> {
  const type = imageType(path);
  const place = type && placeOf(root, path, at);
  if (!place) {
    return undefined;
  }
  const found = await sizeAt(io, place);
  if (!found) {
    return undefined;
  }
  if (found.size > IMAGE_CAP) {
    return { size: found.size };
  }
  const { dir, inner, rev } = place;
  return {
    type,
    bytes: found.real
      ? await readFile(found.real)
      : await gitBytes(["-C", dir, "cat-file", "blob", `${rev}:${inner}`]),
  };
}

/** A branch's own commits from its base to its head, oldest first, along its first parents: each one's parent is the one before. */
export async function commitsOf(
  io: Io,
  root: string,
  base: string,
  head: string
): Promise<Commit[]> {
  return commits(
    await io.git([
      "-C",
      root,
      "log",
      "--first-parent",
      "--reverse",
      FORMAT,
      `${base}..${head}`,
    ])
  );
}

/** The commits that changed a path, in the submodule that holds it, else in the top repo, newest first, following renames. */
export async function log(
  io: Io,
  root: string,
  path: string,
  n = 30
): Promise<Commit[]> {
  if (!safe(path)) {
    return [];
  }
  const [dir, prefix] = (await submodules(io, root).catch(() => []))
    .filter(([, p]) => path.startsWith(p))
    .sort((a, b) => b[1].length - a[1].length)[0] ?? [root, ""];
  const inner = path.slice(prefix.length);
  return commits(
    await io
      .git(["-C", dir, "log", `-n${n}`, FORMAT, "--follow", "--", inner])
      .catch(() => "")
  );
}
