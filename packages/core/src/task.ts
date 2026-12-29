// A task: one piece of work across a workspace's repos, a branch name in each. What its agent says of it for the merge order, and that
// order; and what's left of a change before it's ready

/** What a branch's agent says of its work, for the person's list of what to merge (`treefy task set --says`): one sentence, and its place. */
export interface TaskLine {
  entry: string;
  /** One sentence, in the words of someone who uses it. */
  says: string;
  /** The feature's name, in two or three words, the person's own where they gave them (ADR-171). */
  title?: string;
  /** The branches to merge before it, past the ones its PRs are stacked on. */
  after: string[];
  /** The repos its PRs merge in, by their folders' names, the first to merge first; one left out comes after them. */
  repos: string[];
  /** The Claude session that wrote it: its notes' agent. */
  session?: string;
  /** ISO 8601. */
  written: string;
}

/** What the agents say of their work, the branches linked into one task, each to that task's name, and the order they arranged. */
export interface TasksSaid {
  lines: readonly TaskLine[];
  links: Readonly<Record<string, string>>;
  /** The tasks by name, the first to merge first, as an agent last arranged them (`treefy order`); none, before one has. */
  order?: readonly string[];
  /** The titles the person gave tasks in the app, by a branch of each: they win over an agent's (ADR-171). */
  titles?: Readonly<Record<string, string>>;
}

/** The task a branch is of: the one it was linked to, else its own name's. */
export const taskOf = (links: TasksSaid["links"], branch: string) =>
  links[branch] ?? branch;

/** Every line said of a branch's task: the one under the task's own name first, then the others' by theirs. */
export function linesOf({ lines, links }: TasksSaid, branch: string) {
  const task = taskOf(links, branch);
  const nameOf = (l: TaskLine) => l.entry.slice("branch:".length);
  return lines
    .filter((l) => taskOf(links, nameOf(l)) === task)
    .sort(
      (a, b) =>
        Number(nameOf(b) === task) - Number(nameOf(a) === task) ||
        (a.entry < b.entry ? -1 : 1)
    );
}

/** What a branch's agent says of it: its own line, else the first of its task's. */
export function lineOf(said: TasksSaid, branch: string): TaskLine | undefined {
  const all = linesOf(said, branch);
  return all.find((l) => l.entry === `branch:${branch}`) ?? all[0];
}

/** The branches a branch's task waits for, as any of its lines says. */
export const waitsOf = (said: TasksSaid, branch: string) => [
  ...new Set(linesOf(said, branch).flatMap((l) => l.after)),
];

/** What a branch's task is called: as the person named it, else as an agent did, its task's own first; none, before one has. */
export function titleOfTask(said: TasksSaid, branch: string) {
  const task = taskOf(said.links, branch);
  const own = [
    task,
    ...Object.keys(said.links)
      .filter((b) => said.links[b] === task)
      .sort(),
  ].find((b) => said.titles?.[b]);
  return own === undefined
    ? linesOf(said, branch).find((l) => l.title)?.title
    : said.titles![own]!;
}

/** The most a title has, in characters: a few words on one line. */
export const TITLE = 40;

/** A title as it's kept, one that isn't a few words on a line refused. */
export function titleIn(text: string) {
  const title = text.trim();
  if (!title || /\n/.test(title) || title.length > TITLE) {
    throw new Error(
      title
        ? `the title is ${title.length} characters${/\n/.test(title) ? " over several lines" : ""}: name the feature in two or three words, ${TITLE} characters at most`
        : "the title is empty: name the feature in two or three words"
    );
  }
  return title;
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
  /** Its place as an agent arranged it; none, not placed yet. */
  place?: number;
  /** None of its PRs can merge yet: each is a draft. */
  draft?: boolean;
  /** The lines it changes. */
  size: number;
}

/** Whether a piece of work waits for another, through what others wait for too. */
export function waitsFor(
  works: readonly Pick<Placed, "id" | "after">[],
  from: string,
  to: string
) {
  const seen = new Set<string>();
  const left = [from];
  while (left.length) {
    const next = left.pop();
    const at = works.find((w) => w.id === next);
    for (const id of at?.after ?? []) {
      if (id === to) {
        return true;
      }
      if (!seen.has(id)) {
        seen.add(id);
        left.push(id);
      }
    }
  }
  return false;
}

/**
 * The order to merge in: each after the ones it waits for, and of those free to go, as the agents arranged them; then the ones not
 * placed yet, a draft last, the smallest first. Ones that wait for each other, through others too, come as if they didn't, and what
 * waits for one of them after it.
 */
export function mergeOrder<T extends Placed>(works: readonly T[]): T[] {
  const left = [...works].sort(
    (a, b) =>
      (a.place ?? works.length) - (b.place ?? works.length) ||
      Number(!!a.draft) - Number(!!b.draft) ||
      a.size - b.size ||
      (a.id < b.id ? -1 : 1)
  );
  // What each comes after: none that waits for it too, so one is always free
  const after = new Map(
    works.map((t) => [
      t,
      t.after.filter((id) => id !== t.id && !waitsFor(works, id, t.id)),
    ])
  );
  const out: T[] = [];
  while (left.length) {
    const free = left.findIndex(
      (t) => !after.get(t)!.some((id) => left.some((x) => x.id === id))
    );
    out.push(...left.splice(free, 1));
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
