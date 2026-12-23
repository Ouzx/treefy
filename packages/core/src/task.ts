// A task: one piece of work across a workspace's repos, a branch name in each. What its agent says of it for the merge order, and that
// order; and what's left of a change before it's ready

/** What a branch's agent says of its work, for the person's list of what to merge (`treefy task --says`): one sentence, and its place. */
export interface TaskLine {
  entry: string;
  /** One sentence, in the words of someone who uses it. */
  says: string;
  /** The branches to merge before it, past the ones its PRs are stacked on. */
  after: string[];
  /** The repos its PRs merge in, by their folders' names, the first to merge first; one left out comes after them. */
  repos: string[];
  /** The Claude session that wrote it: its notes' agent. */
  session?: string;
  /** ISO 8601. */
  written: string;
}

/** The most a sentence has, in characters: two lines of the list. */
export const SAYS = 140;

/** A line from the sentence an agent gave, one that isn't a sentence refused. */
export function saysOf(text: string) {
  const says = text.trim();
  if (!says) {
    throw new Error("--says is empty: one sentence on what the work does");
  }
  if (/\n/.test(says) || says.length > SAYS) {
    throw new Error(
      `--says is ${says.length} characters${/\n/.test(says) ? " over several lines" : ""}: say what the work does in one sentence, ${SAYS} at most`
    );
  }
  return says;
}

/** A piece of work as the merge order places it. */
export interface Placed {
  id: string;
  /** The ones here that merge before it. */
  after: readonly string[];
  /** None of its PRs can merge yet: each is a draft. */
  draft?: boolean;
  /** The lines it changes. */
  size: number;
}

/**
 * The order to merge in: each after the ones it waits for, and of those free to go, a draft last, the smallest first. Ones that wait
 * for each other come as if they didn't.
 */
export function mergeOrder<T extends Placed>(works: readonly T[]): T[] {
  const left = [...works].sort(
    (a, b) =>
      Number(!!a.draft) - Number(!!b.draft) ||
      a.size - b.size ||
      (a.id < b.id ? -1 : 1)
  );
  const out: T[] = [];
  while (left.length) {
    const free = left.findIndex(
      (t) => !t.after.some((id) => left.some((x) => x !== t && x.id === id))
    );
    out.push(...left.splice(Math.max(0, free), 1));
  }
  return out;
}

/** One thing left to do before a change is its reviewer's: what, how its agent settles it, and what it's about. */
export interface Left {
  text: string;
  how?: string;
  items?: string[];
}

/** What's left as an agent reads it (`treefy ready`): a line a thing, with how to settle it, and what it's about under it. */
export const leftLines = (left: readonly Left[]) =>
  left.flatMap((l) => [
    `- ${l.text}${l.how ? `: ${l.how}` : ""}`,
    ...(l.items ?? []).map((x) => `  - ${x}`),
  ]);
