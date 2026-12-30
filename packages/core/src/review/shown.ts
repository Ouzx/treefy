import type { FileChange, Io } from "../git";
import { between } from "./target";

/** A run of changed lines: the lines after the change it spans, and how often it takes out each line. */
interface Run {
  start: number;
  end: number;
  out: Map<string, number>;
}

/** A file's runs of changed lines, the lines it has now that are new, and what each of its lines git shows says. */
function runsOf(f: FileChange) {
  const runs: Run[] = [];
  const added = new Set<number>();
  const text = new Map<number, string>();
  for (const h of f.hunks) {
    // One with no line left names the line before it
    let at = h.newLines ? h.new : h.new + 1;
    let run: Run | undefined;
    h.lines.forEach((l, i) => {
      if (l[0] === " ") {
        run = undefined;
        text.set(at++, l.slice(1));
      } else if (l[0] !== "\\") {
        if (!run) {
          runs.push((run = { start: at, end: at, out: new Map() }));
        }
        if (l[0] === "+") {
          added.add(at);
          text.set(at, l.slice(1));
          run.end = ++at;
        } else {
          const line = h.lines[i + 1]?.[0] === "\\" ? `${l}\n` : l;
          run.out.set(line, (run.out.get(line) ?? 0) + 1);
        }
      }
    });
  }
  return { runs, added, text };
}

/**
 * The places git could as well have put lines that are only added, each by how far it is from where it did: as `}` and a blank line
 * are the same before a new function and at its end. Never over another run.
 */
function slides(
  { start, end }: Run,
  { runs, text }: ReturnType<typeof runsOf>
) {
  const ends = new Set(runs.flatMap((r) => [r.start, r.end]));
  const out = [0];
  for (const by of [-1, 1]) {
    // The line it takes in as it moves, and the one it leaves
    const [into, left] = by < 0 ? [start - 1, end - 1] : [end, start];
    for (
      let k = 0;
      text.has(into + k) &&
      text.get(into + k) === text.get(left + k) &&
      (k === 0 || !ends.has((by < 0 ? start : end) + k));
      k += by
    ) {
      out.push(k + by);
    }
  }
  return out;
}

/** Whether `seen`, a file's change from an older commit, shows every line `f` does, its change from a newer one to the same file now. */
function covers(seen: FileChange, f: FileChange, left?: FileChange) {
  if (
    f.binary ||
    seen.binary ||
    (f.retyped && !seen.retyped) ||
    (f.executable !== undefined && f.executable !== seen.executable) ||
    // Moved here from another path: shown as that, or as one file gone and one come
    (f.from !== seen.from && f.from !== undefined && !left)
  ) {
    return false;
  }
  const [was, now] = [runsOf(seen), runsOf(f)];
  const gone = left && runsOf(left).runs[0];
  return now.runs.every((r) => {
    const { start, end, out } = r;
    const read = (by: number) => {
      for (let n = start + by; n < end + by; n++) {
        if (!was.added.has(n)) {
          return false;
        }
      }
      return true;
    };
    if (!(out.size ? read(0) : slides(r, now).some(read))) {
      return false;
    }
    const run = gone ?? was.runs.find((x) => x.start <= start && end <= x.end);
    return [...out].every(([line, n]) => {
      const has = run?.out.get(line) ?? 0;
      run?.out.set(line, has - n);
      // Bytes that aren't UTF-8 all read as one sign, so two such lines may differ
      return has >= n && !line.includes("\uFFFD");
    });
  });
}

/**
 * The first file in which the change from `from` to `head` shows something the one from `base` doesn't, as what came between the two and
 * `head` undoes; none when who read the one from `base` has read it all. Each line is looked for at its place. Fails where git can't say.
 */
export async function unshown(
  io: Io,
  dir: string,
  { base, from, head }: { base: string; from: string; head: string }
): Promise<string | undefined> {
  const [seen, shown, moved] = await Promise.all([
    between(io, dir, base, head),
    between(io, dir, from, head),
    io.git([
      "-C",
      dir,
      "diff",
      "--name-only",
      "--no-renames",
      "--no-ext-diff",
      "--ignore-submodules=none",
      "-z",
      base,
      from,
    ]),
  ]);
  const other = new Set(moved.split("\0"));
  const had = new Map(seen.map((f) => [f.path, f]));
  return shown.find((f) => {
    const s = had.get(f.path);
    if (!s) {
      return true;
    }
    // The file was the same at both, so is its change
    const same =
      s.from === f.from &&
      s.status === f.status &&
      !other.has(f.path) &&
      !(f.from && other.has(f.from));
    const left = f.from && s.status === "added" ? had.get(f.from) : undefined;
    return (
      !same && !covers(s, f, left?.status === "deleted" ? left : undefined)
    );
  })?.path;
}
