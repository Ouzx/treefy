import { join } from "node:path";

import {
  escapeRegExp,
  LIVE,
  patch,
  repoIn,
  submodules,
  symbolLines,
  unquote,
} from "@treefy/core";
import type { Hunk, Io, Review } from "@treefy/core";

import type { Blame, Commit, Def, Grep, Hit, Side } from "../../app/types";
import { commits, file, FORMAT } from "../../shared/data";
import { emojify } from "../../shared/emoji";
import { gitLines, inside } from "../../shared/io";

/** A side of a review, as the routes that read code take it; none is the working tree. */
type At = { review: Review; side: Side } | undefined;

/** Every file the repo tracks, its submodules' too, as `git ls-files` lists them; at most `cap`, and whether there were more. */
export async function files(
  io: Io,
  root: string,
  cap = 50_000
): Promise<{ files: string[]; cut: boolean }> {
  const all = (
    await io.git(["-C", root, "ls-files", "-z", "--recurse-submodules"])
  )
    .split("\0")
    .filter(Boolean);
  return { files: all.slice(0, cap), cut: all.length > cap };
}

/**
 * Where code is read: the working tree's tracked files, its submodules' too; or each repo of a review at the side asked, a
 * worktree's head as its working tree, the files git doesn't track yet included. Each with the prefix of its paths in the repo.
 */
function where(
  root: string,
  at: At
): { dir: string; prefix: string; rev?: string; args: string[] }[] {
  if (!at) {
    return [{ dir: root, prefix: "", args: ["--recurse-submodules"] }];
  }
  const { review, side } = at;
  return review.repos.map((r) => {
    const rev = side === "base" ? r.base : r.head;
    const dir =
      review.target.kind === "worktree"
        ? review.target.path
        : join(root, r.path);
    return {
      dir,
      prefix: r.path ? `${r.path}/` : "",
      rev: rev || undefined,
      args: rev ? [] : ["--untracked"],
    };
  });
}

/**
 * The lines that hold a pattern, by `git grep`: in the files of the paths asked (`src/`, `*.ts`), in any case unless asked, as
 * whole words if asked, as a fixed string or a POSIX extended regular expression. At most `perFile` hits a file and `hits` in all,
 * each line cut at `text` characters; `cut` when there were more.
 */
export async function grep(
  root: string,
  q: Grep,
  at?: At,
  caps: { hits?: number; perFile?: number; text?: number } = {},
  signal?: AbortSignal
): Promise<{ hits: Hit[]; cut: boolean }> {
  const cap = { hits: 1000, perFile: 50, text: 400, ...caps };
  const hits: Hit[] = [];
  let cut = false;
  // A long line is cut around its first match, as JavaScript reads the pattern; the start when it reads it otherwise
  let first: RegExp | undefined;
  try {
    first = new RegExp(
      q.regex ? q.pattern : escapeRegExp(q.pattern),
      q.case ? "u" : "iu"
    );
  } catch {}
  const excerpt = (text: string) => {
    if (text.length <= cap.text) {
      return text;
    }
    const from = Math.max(
      0,
      Math.min((first ? text.search(first) : 0) - 80, text.length - cap.text)
    );
    return `${from ? "…" : ""}${text.slice(from, from + cap.text)}${from + cap.text < text.length ? "…" : ""}`;
  };
  for (const { dir, prefix, rev, args } of where(root, at)) {
    if (cut && hits.length >= cap.hits) {
      break;
    }
    // A submodule's paths are its own: a path asked in it loses its prefix, a pattern of names (`*.ts`) holds anywhere
    const paths = (q.paths ?? []).flatMap((p) =>
      p.startsWith(prefix)
        ? [p.slice(prefix.length) || "."]
        : p.includes("/")
          ? []
          : [p]
    );
    if (q.paths?.length && !paths.length) {
      continue;
    }
    const flags = [
      q.regex ? "-E" : "-F",
      ...(q.word ? ["-w"] : []),
      ...(q.case ? [] : ["-i"]),
    ];
    const per = new Map<string, number>();
    // Read as git prints it, and git ended once there are more hits than shown: a one-letter search of a big repo prints megabytes
    await gitLines(
      [
        "-C",
        dir,
        "grep",
        "-z",
        "-n",
        "-I",
        "--no-color",
        `--max-count=${cap.perFile + 1}`,
        ...flags,
        ...args,
        "-e",
        q.pattern,
        ...(rev ? [rev] : []),
        "--",
        ...paths,
      ],
      (record) => {
        // path NUL line NUL text; a commit's paths come as <rev>:<path>
        const [name = "", line = "", ...rest] = record.split("\0");
        if (!line) {
          return true;
        }
        const path = `${prefix}${rev && name.startsWith(`${rev}:`) ? name.slice(rev.length + 1) : name}`;
        const n = (per.get(path) ?? 0) + 1;
        per.set(path, n);
        if (n > cap.perFile || hits.length >= cap.hits) {
          cut = true;
          return hits.length < cap.hits;
        }
        hits.push({ path, line: Number(line), text: excerpt(rest.join("\0")) });
        return true;
      },
      signal
    );
  }
  return { hits, cut };
}

/** The folders two paths share, from the top. */
const shared = (a: string, b: string) => {
  const [x, y] = [a.split("/").slice(0, -1), b.split("/").slice(0, -1)];
  let i = 0;
  while (i < x.length && x[i] === y[i]) {
    i++;
  }
  return i;
};

/**
 * Where a name is defined, the cheap way: the files `git grep -w` turns up whose line defines it as the core's finder reads a
 * line alone, the file asked from first, then by how many folders they share with it; each read whole for its definition, by
 * `symbolLines`, as `[first, last]` and its first `lines` lines. At most `defs` definitions from `reads` files; `cut` when more
 * files held one, or more lines hold the name than were read, as none found may then be one missed.
 */
export async function definitions(
  io: Io,
  root: string,
  name: string,
  from = "",
  at?: At,
  cap = { defs: 10, reads: 20, lines: 120 }
): Promise<{ defs: Def[]; cut: boolean }> {
  // Far past what a peek lists: one defined under a file's fiftieth use of it would read as from a package
  const { hits, cut } = await grep(
    root,
    { pattern: name, word: true, case: true },
    at,
    { hits: 20_000, perFile: 1000, text: 2000 }
  );
  const found = [
    ...new Set(
      hits.filter((h) => symbolLines(h.text, name)).map((h) => h.path)
    ),
  ];
  const near = found
    .map((path, i) => ({
      path,
      i,
      score: path === from ? Infinity : shared(path, from),
    }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const defs: Def[] = [];
  let read = 0;
  for (const { path } of near) {
    if (defs.length >= cap.defs || read >= cap.reads) {
      break;
    }
    read++;
    const text = await file(io, root, path, at);
    const span = text === undefined ? undefined : symbolLines(text, name);
    if (!span) {
      continue;
    }
    const lines = text!.split("\n").slice(span[0] - 1, span[1]);
    defs.push({
      path,
      lines: span,
      text: lines.slice(0, cap.lines).join("\n"),
      cut: lines.length > cap.lines,
    });
  }
  return { defs, cut: cut || read < near.length };
}

/**
 * The repo a path is in: its folder, the prefix of its paths, and the commit to read (none: the working tree). A review's repo at
 * the side asked, a worktree's head as its working tree; else the initialized submodule that holds the path, else the top repo.
 */
async function repoOf(
  io: Io,
  root: string,
  path: string,
  at?: At
): Promise<{ dir: string; prefix: string; rev?: string }> {
  if (at) {
    const { review, side } = at;
    const its = repoIn(
      review.repos.map((x) => x.path),
      path
    );
    const r = review.repos.find((x) => x.path === its);
    if (!r) {
      throw new Error(`no repo of this review holds ${path}`);
    }
    const rev = side === "base" ? r.base : r.head;
    return {
      dir:
        review.target.kind === "worktree"
          ? review.target.path
          : join(root, r.path),
      prefix: r.path ? `${r.path}/` : "",
      rev: rev || undefined,
    };
  }
  // The deepest that holds it, as one inside another has the longer path
  const [dir, prefix] = (await submodules(io, root).catch(() => []))
    .filter(([, p]) => path.startsWith(p))
    .sort(([, a], [, b]) => b.length - a.length)[0] ?? [root, ""];
  return { dir, prefix };
}

/**
 * Who last changed each line of a file, by `git blame -w -M -C`: whitespace, moves and copies aside, and the commits the repo's
 * `.git-blame-ignore-revs` names skipped. In the working tree, on a side of a review, or at a commit: the blame before a change
 * is the file at the commit before it, as its `previous` names it. The file as it is, never as a program your git config names for
 * its kind would convert it. Each line's commit, its line there and its text; at most `cap`.
 */
export async function blame(
  io: Io,
  root: string,
  path: string,
  at?: At | { rev: string },
  cap = 20_000
): Promise<Blame> {
  const { dir, prefix, rev } =
    at && "rev" in at
      ? { ...(await repoOf(io, root, path)), rev: at.rev }
      : await repoOf(io, root, path, at);
  // A file in the repo alone: git would follow a link the repo holds out of it, one to a device (/dev/zero) without end
  const skip = await inside(dir, ".git-blame-ignore-revs");
  const out = await io.git([
    "-C",
    dir,
    "-c",
    "core.quotePath=false",
    "blame",
    "--porcelain",
    "--no-textconv",
    "-w",
    "-M",
    "-C",
    ...(skip ? ["--ignore-revs-file", skip] : []),
    ...(rev ? [rev] : []),
    "--",
    path.slice(prefix.length),
  ]);
  const b: Blame = { lines: [], commits: {}, cut: false };
  let now: { rev: string; from: number } | undefined;
  for (const l of out.split("\n")) {
    const head = /^([0-9a-f]{40,64}) (\d+) \d+/.exec(l);
    if (head) {
      now = { rev: head[1]!, from: Number(head[2]) };
      b.commits[now.rev] ??= {
        short: now.rev.slice(0, 7),
        subject: "",
        author: "",
        date: "",
      };
    } else if (l.startsWith("\t") && now) {
      if (b.lines.length >= cap) {
        b.cut = true;
      } else {
        b.lines.push({ ...now, text: l.slice(1) });
      }
    } else if (now) {
      // A commit's details, the first time it shows: its author and time, its summary, and the commit and path before it
      const c = b.commits[now.rev]!;
      const at = l.indexOf(" ");
      const [key, value] = [l.slice(0, at), l.slice(at + 1)];
      if (key === "author") {
        c.author = value;
      } else if (key === "author-time") {
        c.date = new Date(Number(value) * 1000).toISOString();
      } else if (key === "summary") {
        c.subject = /^0+$/.test(now.rev) ? "Not committed yet" : emojify(value);
      } else if (key === "previous") {
        c.previous = {
          rev: value.slice(0, value.indexOf(" ")),
          path: `${prefix}${unquote(value.slice(value.indexOf(" ") + 1))}`,
        };
      }
    }
  }
  return b;
}

/**
 * Some lines of a file as it is now, by their numbers before a change, its hunks with no lines around them: a changed line is the ones
 * it took the place of. Undefined when they are all new.
 */
function linesBefore(
  hunks: Hunk[],
  [first, last]: [number, number]
): [number, number] | undefined {
  const before = (line: number, end: boolean) => {
    let moved = 0;
    for (const h of hunks) {
      // git numbers a side with no lines by the line above it
      const to = h.new + (h.newLines ? 0 : 1);
      if (line < to) {
        break;
      }
      if (line < to + h.newLines) {
        const from = h.old + (h.oldLines ? 0 : 1);
        return end ? from + h.oldLines - 1 : from;
      }
      moved += h.oldLines - h.newLines;
    }
    return line + moved;
  };
  const lines: [number, number] = [before(first, false), before(last, true)];
  return lines[0] <= lines[1] ? lines : undefined;
}

/**
 * The commits that changed some lines of a file, newest first, by `git log -L`, which follows the lines as they move: the lines
 * given, or a symbol's as the core finds it in the file where the log starts, a side of a review or else HEAD; undefined when the
 * file there has no such symbol. Lines of a working tree are found in HEAD past its uncommitted changes; new ones have no commit yet.
 * At most `cap`; `cut` when there were more.
 */
export async function history(
  io: Io,
  root: string,
  path: string,
  what: { lines: [number, number] } | { symbol: string },
  at?: At,
  cap = 50
): Promise<
  { commits: Commit[]; lines: [number, number]; cut: boolean } | undefined
> {
  const { dir, prefix, rev: side } = await repoOf(io, root, path, at);
  const rev = side ?? "HEAD";
  const inner = path.slice(prefix.length);
  let lines: [number, number] | undefined;
  if ("symbol" in what) {
    lines = symbolLines(
      (await io.git(["-C", dir, "show", `${rev}:${inner}`]).catch(() => "")) ??
        "",
      what.symbol
    );
  } else if (side) {
    lines = what.lines;
  } else {
    const diff = ["-C", dir, ...LIVE, "--unified=0", "--inter-hunk-context=0"];
    const [change] = patch(await io.git([...diff, "HEAD", "--", inner]));
    lines = linesBefore(change?.hunks ?? [], what.lines);
    if (!lines) {
      return { commits: [], lines: what.lines, cut: false };
    }
  }
  if (!lines) {
    return undefined;
  }
  const all = commits(
    await io.git([
      "-C",
      dir,
      "log",
      `-L${lines[0]},${lines[1]}:${inner}`,
      "--no-patch",
      FORMAT,
      `-n${cap + 1}`,
      rev,
    ])
  );
  return { commits: all.slice(0, cap), lines, cut: all.length > cap };
}

/** Words as git's extended regular expressions read them literally. */
const literal = escapeRegExp;

/**
 * History search, as Sublime Merge's: the commits whose added or removed lines hold some words (`git log -G`), whose message holds
 * some (`--grep`, in any case), or both, in the paths asked; the words as written. Newest first, at most `cap`; `cut` when more.
 * It reads all history: `signal` ends its git, as a newer search does.
 */
export async function commitsWith(
  root: string,
  q: { contents?: string; message?: string; paths?: string[] },
  cap = 50,
  signal?: AbortSignal
): Promise<{ commits: Commit[]; cut: boolean }> {
  const by = [
    ...(q.contents ? [`-G${literal(q.contents)}`] : []),
    ...(q.message ? ["-E", "-i", `--grep=${literal(q.message)}`] : []),
  ];
  const lines: string[] = [];
  await gitLines(
    [
      "-C",
      root,
      "log",
      // The words as the files have them, whatever program a git config has convert them for a diff
      "--no-textconv",
      ...by,
      FORMAT,
      `-n${cap + 1}`,
      "HEAD",
      "--",
      ...(q.paths ?? []),
    ],
    (l) => (lines.push(l), true),
    signal
  );
  const all = commits(lines.join("\n"));
  return { commits: all.slice(0, cap), cut: all.length > cap };
}
