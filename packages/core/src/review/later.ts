import type { Io } from "../git";
import { z } from "./repo";
import type { Repo } from "./types";

// What came into a change after a tour or a pre-review of it was written, and whether that leaves what it says as it was (ADR-175)

/** A commit of a change made after a time, and, where nothing it does is anything to read again, why. */
export interface Later {
  rev: string;
  title: string;
  why?: "tests" | "comments" | "merge" | "repos";
}

/**
 * The languages whose comments start with `//`, or are blocks as this one is; CSS has the blocks alone. Only those where a line that reads as
 * a comment is one: in others it may stand in a string of many lines, a heredoc or a block of YAML, and change what runs.
 */
const SLASHED = /\.([cm]?[jt]sx?|go|scss|less)$/i;
/** A test by its own name, or in a folder that holds nothing else: `spec/` and `test/` may hold what a program reads. */
const TEST =
  /(^|\/)(__tests__|__snapshots__)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]*\.py$/i;
/** More lines than a file has, so a patch has each file whole. */
const WHOLE = 1_000_000;
/** A comment a tool acts on: turning a check off is a change to read. */
const ACTS =
  /@ts-|@__|[a-z]+-(disable|enable|ignore)|\bnoqa\b|\bnolint\b|\bNOSONAR\b|#nosec\b|\bprettier-|\bistanbul\b|\bv8 ignore\b|\bpragma\b|\bgo:|\+build|\btype:\s*ignore|sourceMappingURL|#(region|if|include|define)/i;

/** Reads one side of a file line by line: whether each is a comment alone, `lines` those with `//`, and whether it ends inside one. */
function reader(lines: boolean) {
  let inside = false;
  return (line: string) => {
    let rest = line.trim();
    const from = inside;
    let alone = true;
    while (rest && alone) {
      if (inside || rest.startsWith("/*")) {
        const end = rest.indexOf("*/", inside ? 0 : 2);
        inside = end === -1;
        rest = inside ? "" : rest.slice(end + 2).trim();
      } else if (lines && rest.startsWith("//")) {
        rest = "";
      } else {
        alone = false;
      }
    }
    return { alone, from };
  };
}

/**
 * Whether each line a patch adds or takes out is blank or a comment no tool acts on. The patch has its files whole, not the lines around a
 * change alone: `/*` and its end, each a comment alone, may put the code between them out of use.
 */
export function onlyComments(patch: string) {
  let sides: ReturnType<typeof reader>[] | undefined;
  let any = false;
  let inHunk = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      sides = undefined;
    } else if (!inHunk && line.startsWith("+++ ")) {
      const path = line
        .slice(4)
        .replace(/^"?b\//, "")
        .replace(/"$/, "");
      const slashed = SLASHED.test(path);
      sides =
        slashed || /\.css$/i.test(path)
          ? [reader(slashed), reader(slashed)]
          : undefined;
      if (!sides) {
        return false;
      }
    } else if (line.startsWith("@@ ")) {
      inHunk = true;
    } else if (inHunk && /^[-+]/.test(line)) {
      const words = line.slice(1).trim();
      any = true;
      const { alone } = sides![line[0] === "-" ? 0 : 1]!(words);
      if (words && (!alone || ACTS.test(words))) {
        return false;
      }
    } else if (inHunk && line.startsWith(" ") && sides) {
      const [was, now] = sides.map((read) => read(line.slice(1)));
      // A template string of many lines opens here or ends: what reads as a comment may be its words
      const open = !now!.alone && (line.match(/`/g)?.length ?? 0) % 2 === 1;
      if (was!.from !== now!.from || open) {
        return false;
      }
    } else if (
      !inHunk &&
      /^(new file|deleted file|rename|copy|old mode|new mode|Binary)/.test(line)
    ) {
      return false;
    }
  }
  return any;
}

/**
 * The commits a repo's part of a change took after `since` (ms), the first first, each with why it's nothing to read again: it changes tests
 * alone, or comments alone, or it records the commits of repos inside that are read there, or it's a merge of what the change goes into that git makes the same by itself. A merge settled by hand, or
 * of anything else, is a change.
 */
export async function laterIn(
  io: Io,
  dir: string,
  { base, head }: Pick<Repo, "base" | "head">,
  since: number,
  /** The repos inside this one that the change is in too, by their paths here, each at the commit it's read at: their own commits are asked of there. */
  inner: Readonly<Record<string, string>> = {}
): Promise<Later[]> {
  if (!head) {
    return [];
  }
  const git = (...args: string[]) => io.git(["-C", dir, ...args]);
  const log = await git(
    "log",
    "--first-parent",
    "--reverse",
    "--no-show-signature",
    "--format=%H%x00%ct%x00%P%x00%s%x00",
    base ? `${base}..${head}` : head
  );
  const out: Later[] = [];
  for (const row of log.split("\0\n")) {
    const [rev, time, parents = "", title = ""] = row.split("\0");
    if (!rev || Number(time) * 1000 <= since) {
      continue;
    }
    out.push({
      rev,
      title,
      ...(await whyOf(git, rev, parents.split(" "), base, inner)),
    });
  }
  return out;
}

async function whyOf(
  git: (...args: string[]) => Promise<string>,
  rev: string,
  parents: string[],
  base: string,
  inner: Readonly<Record<string, string>>
): Promise<Pick<Later, "why">> {
  try {
    if (parents.length > 1) {
      const [ours, theirs, ...more] = parents as [string, string];
      // What it brings is in what the change is compared with, and git alone makes the same of the two
      const into =
        more.length === 0 &&
        base &&
        (await git("merge-base", theirs, base)).trim() === theirs;
      const [made, is] = into
        ? await Promise.all([
            git("merge-tree", "--write-tree", ours, theirs),
            git("rev-parse", `${rev}^{tree}`),
          ])
        : [];
      return made && made.trim() === is?.trim() ? { why: "merge" } : {};
    }
    const diff = (...how: string[]) =>
      git("diff-tree", "--root", "-r", "--no-commit-id", ...how, rev);
    const files = z(await diff("--name-only", "-z"));
    if (files.length && files.every((f) => TEST.test(f))) {
      return { why: "tests" };
    }
    // It records commits of repos inside that are part of what is read there
    if (files.length && files.every((f) => inner[f])) {
      const held = await Promise.all(
        files.map(async (f) => {
          const at = (await git("rev-parse", `${rev}:${f}`)).trim();
          return (
            at === inner[f] ||
            (await git("-C", f, "merge-base", at, inner[f]!)).trim() === at
          );
        })
      );
      return held.every(Boolean) ? { why: "repos" } : {};
    }
    return files.length &&
      onlyComments(
        await diff("-p", "--no-ext-diff", "--no-textconv", `-U${WHOLE}`)
      )
      ? { why: "comments" }
      : {};
  } catch {
    // One git can't read is one to read again
    return {};
  }
}
