import type { Io } from "../git";
import { isTest } from "./needless";
import { z } from "./repo";
import type { Repo } from "./types";

// What came into a change after a tour or a pre-review of it was written, and whether that leaves what it says as it was (ADR-175)

/** A commit of a change made after a time, and, where nothing it does is anything to read again, why. */
export interface Later {
  rev: string;
  title: string;
  why?: "tests" | "comments" | "merge";
}

/** How a line that is only a comment starts, by its file's kind: the languages that write them so. */
const COMMENTS: readonly [RegExp, RegExp][] = [
  [
    /\.([cm]?[jt]sx?|java|kt|scala|swift|go|rs|cs|php|c|cc|cpp|h|hpp|scss|less|dart)$/i,
    /^(\/\/|\/\*|\*\/|\* |\*$)/,
  ],
  [/\.css$/i, /^(\/\*|\*\/|\* |\*$)/],
  [/\.(py|rb|sh|bash|zsh|ya?ml|toml|pl|r)$/i, /^#(?!!)/],
  [/\.(sql|lua|hs)$/i, /^--/],
];
/** A comment a tool acts on: turning a check off is a change to read. */
const ACTS =
  /@ts-|@__|[a-z]+-(disable|enable|ignore)|\bnoqa\b|\bnolint\b|\bNOSONAR\b|\bprettier-|\bistanbul\b|\bv8 ignore\b|\bpragma\b|\bgo:|\+build|\btype:\s*ignore|sourceMappingURL|#(region|if|include|define)/i;

/** Whether each line a patch adds or takes out is blank or a comment no tool acts on. */
export function onlyComments(patch: string) {
  let says: RegExp | undefined;
  let any = false;
  let inHunk = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      says = undefined;
    } else if (!inHunk && line.startsWith("+++ ")) {
      const path = line
        .slice(4)
        .replace(/^"?b\//, "")
        .replace(/"$/, "");
      says = COMMENTS.find(([of]) => of.test(path))?.[1];
      if (!says) {
        return false;
      }
    } else if (line.startsWith("@@ ")) {
      inHunk = true;
    } else if (inHunk && /^[-+]/.test(line)) {
      const words = line.slice(1).trim();
      any = true;
      if (words && (!says?.test(words) || ACTS.test(words))) {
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
 * alone, or comments alone, or it's a merge of what the change goes into that git makes the same by itself. A merge settled by hand, or
 * of anything else, is a change.
 */
export async function laterIn(
  io: Io,
  dir: string,
  { base, head }: Pick<Repo, "base" | "head">,
  since: number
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
      ...(await whyOf(git, rev, parents.split(" "), base)),
    });
  }
  return out;
}

async function whyOf(
  git: (...args: string[]) => Promise<string>,
  rev: string,
  parents: string[],
  base: string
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
    if (files.length && files.every(isTest)) {
      return { why: "tests" };
    }
    return files.length &&
      onlyComments(await diff("-p", "--no-ext-diff", "--no-textconv", "-U0"))
      ? { why: "comments" }
      : {};
  } catch {
    // One git can't read is one to read again
    return {};
  }
}
