import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";

import { catalog, idOf } from "@treefy/core";
import type { Io, Review } from "@treefy/core";

import { binaryMark, binaryOf, IMAGE_CAP, imageType } from "./app/types";
import type { Commit, Entry, Project, Side } from "./app/types";
import { emojify } from "./emoji";
import { gitBytes, inside } from "./io";

const SEP = "\u001F";
export const FORMAT = `--format=${["%H", "%h", "%s", "%an", "%aI"].join(SEP)}`;

/** Commits as `git log` prints them in FORMAT, one a line; a subject's :shortcodes: as their emoji. */
export const commits = (out: string): Commit[] =>
  out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [rev = "", short = "", subject = "", author = "", date = ""] =
        line.split(SEP);
      return { rev, short, subject: emojify(subject), author, date };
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

/** The repo at `root`: where HEAD is, its catalog, and what there is to review (variants, its own uncommitted changes, the newest commits). */
export async function project(
  io: Io,
  root: string,
  recent = 20
): Promise<Project> {
  const run = (...args: string[]) => io.git(["-C", root, ...args]);
  const [branch, rev, status, cat, log, origin, trees] = await Promise.all([
    run("symbolic-ref", "-q", "--short", "HEAD").then(
      (s) => s.trim() || undefined
    ),
    run("rev-parse", "HEAD").then((s) => s.trim()),
    // Read without writing the index, which would take git's lock from an agent's add or commit there
    run(
      "--no-optional-locks",
      "status",
      "--porcelain",
      "--untracked-files=normal"
    ),
    catalog(io, root),
    run("log", `-n${recent}`, FORMAT, "HEAD"),
    run("remote", "get-url", "origin").catch(() => ""),
    run("worktree", "list", "--porcelain").catch(() => ""),
  ]);
  // Each branch checked out in a worktree, and that worktree's folder: where its files are edited
  const checkedOut = new Map(
    trees.split("\n\n").flatMap((w) => {
      const [, path] = /^worktree (.+)$/m.exec(w) ?? [];
      const [, name] = /^branch refs\/heads\/(.+)$/m.exec(w) ?? [];
      return path && name ? [[name, path] as const] : [];
    })
  );
  const entries: Entry[] = [];
  for (const v of cat.variants) {
    // A branch's tip, read in the first repo that has it: a workspace's task branch may live only in its submodules
    const where = join(root, v.repos[0] ?? "");
    const tip =
      v.target.kind === "branch"
        ? commits(
            await io
              .git([
                "-C",
                where,
                "log",
                "-n1",
                FORMAT,
                `refs/heads/${v.target.name}`,
              ])
              .catch(() => "")
          )[0]
        : undefined;
    const worktree =
      v.target.kind === "branch" ? checkedOut.get(v.target.name) : undefined;
    entries.push({
      id: v.id,
      target: v.target,
      label: v.label,
      subject: tip?.subject,
      author: tip?.author,
      date: tip?.date,
      ...(worktree && { worktree }),
    });
  }
  const here = idOf({ kind: "worktree", path: root });
  if (status.trim() && !entries.some((e) => e.id === here)) {
    entries.push({
      id: here,
      target: { kind: "worktree", path: root },
      label: `${basename(root)} · uncommitted`,
    });
  }
  for (const c of commits(log)) {
    entries.push({
      id: idOf({ kind: "commit", rev: c.rev }),
      target: { kind: "commit", rev: c.rev },
      label: `commit ${c.short}`,
      subject: c.subject,
      author: c.author,
      date: c.date,
    });
  }
  return {
    name: basename(root),
    root,
    ...(github(origin) && { github: github(origin) }),
    head: { branch, rev, dirty: !!status.trim() },
    catalog: cat,
    entries,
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
  const repo = [...at.review.repos]
    .sort((a, b) => b.path.length - a.path.length)
    .find((r) => r.path === "" || path.startsWith(`${r.path}/`));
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
  const { dir, inner, rev } = place;
  if (!rev) {
    // On disk: a regular file inside the folder, links resolved, as io reads one
    const real = await inside(dir, inner);
    if (!real) {
      return undefined;
    }
    const { size } = await stat(real);
    return size > IMAGE_CAP ? { size } : { type, bytes: await readFile(real) };
  }
  const blob = `${rev}:${inner}`;
  const size = Number(
    (await io.git(["-C", dir, "cat-file", "-s", blob]).catch(() => "")) || NaN
  );
  return Number.isNaN(size)
    ? undefined
    : size > IMAGE_CAP
      ? { size }
      : { type, bytes: await gitBytes(["-C", dir, "cat-file", "blob", blob]) };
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

/** The commits that changed a path in the top repo, newest first, following renames. */
export async function log(
  io: Io,
  root: string,
  path: string,
  n = 30
): Promise<Commit[]> {
  if (!safe(path)) {
    return [];
  }
  return commits(
    await io
      .git(["-C", root, "log", `-n${n}`, FORMAT, "--follow", "--", path])
      .catch(() => "")
  );
}
