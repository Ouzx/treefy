import type {
  Catalog,
  Doubt,
  FileChange,
  Marked,
  NoteKind,
  Review,
  Reviewed,
  ReviewNote as Note,
  Seen,
  Session,
  Target,
  TasksSaid,
  Tour,
  Verdict,
} from "@treefy/core";

import type { Span } from "./shared/stretches";

export type { Catalog, Marked, Review, Reviewed, Seen, Target, Verdict };
export {
  newestFirst,
  summary,
  type Anchor,
  type Call,
  type Doubt,
  type Doubted,
  type NoteFrom,
  type NoteKind,
  type ReviewNote as Note,
  type Session,
  type Tour,
  type TourStep,
} from "@treefy/core";
export const KINDS_OF_NOTE: NoteKind[] = ["must-fix", "question", "fyi", "btw"];

/** A commit, as lists show it. */
export interface Commit {
  rev: string;
  short: string;
  subject: string;
  author: string;
  /** ISO 8601. */
  date: string;
}

/** Something to review: a branch, a worktree's uncommitted changes, or one commit. */
export interface Entry {
  /** The target's id, as the core's idOf writes it. */
  id: string;
  target: Target;
  /** `wt/refunds`, `shop-receipts · uncommitted`, `commit 68795d1`. */
  label: string;
  /** The newest commit's subject, author and date: the branch tip's, or the commit's own. */
  subject?: string;
  author?: string;
  date?: string;
  /** A branch checked out in a worktree: that worktree's folder, where its files are edited. */
  worktree?: string;
  /** A worktree's uncommitted changes: the branch checked out there. */
  branch?: string;
  /** A commit already in the integration branch: that branch's name. */
  integrated?: string;
  /**
   * A branch that is no longer anyone's turn, in any repo that has it: all of it in the integration branch already, gone on origin, or
   * no commit in two weeks.
   */
  stale?: "merged" | "gone" | "idle";
  /** Where a branch is (ADR-121): here alone, on origin alone (reviewed as origin has it, never checked out), or both. */
  place?: "local" | "origin" | "both";
  /** Both: the commits this one has that origin's lacks, and the other way; none when there are none. */
  ahead?: number;
  behind?: number;
  /**
   * How many commits origin's branch of this name has that its review lacks, in the repos it's read in, as the one here is what's
   * reviewed (ADR-121): neither what the base has, nor one this branch had itself, as before an amend, nor one here again under another id, as after a rebase.
   */
  missing?: number;
  /** On origin alone, in a workspace: the repos whose origin has it, by their paths from its top, "" its own. */
  repos?: string[];
}

/** A repo as the UI opens it: where HEAD is, its tree docs and variants, and what there is to review. */
export interface Project {
  /** The repo folder's name. */
  name: string;
  /** Its absolute path, where an editor opens its files; and its page on GitHub, when origin is there. */
  root?: string;
  github?: string;
  /** The repos inside it, by their paths from its top, each with its own page on GitHub, or null where its origin is elsewhere. */
  inner?: Record<string, string | null>;
  head: { branch?: string; rev: string; dirty: boolean };
  catalog: Catalog;
  /** The variants first (branches, worktrees with changes), then the newest commits on HEAD. */
  entries: Entry[];
  /** The branches only origin has, in the repo and those inside it, after a fetch, newest first: the change switcher lists them after the ones here (ADR-121). */
  remote?: Entry[];
}

/** A side of a review a file is read from. */
export type Side = "base" | "head";

/** A search of the code by git grep: a fixed string or a POSIX extended regular expression, in any case unless asked, in some paths. */
export interface Grep {
  pattern: string;
  /** Whole words only. */
  word?: boolean;
  regex?: boolean;
  /** Upper and lower case told apart. */
  case?: boolean;
  /** Where the hits may be: `src/`, `*.ts`. */
  paths?: string[];
}

/** A line that holds what was searched for. */
export interface Hit {
  path: string;
  line: number;
  text: string;
}

/** Who last changed each line of a file, as git blame reads it: each line's commit, its line there, and its text. */
export interface Blame {
  lines: { rev: string; from: number; text: string }[];
  /** Each commit once: what it says, who wrote it and when, and the commit and path before it, where the blame before it starts. */
  commits: Record<
    string,
    {
      short: string;
      subject: string;
      author: string;
      date: string;
      previous?: { rev: string; path: string };
    }
  >;
  cut: boolean;
}

/** Where a name is defined: its file, its first and last line, and their text, cut to its first lines when long. */
export interface Def {
  path: string;
  lines: [number, number];
  text: string;
  cut: boolean;
}

/** A PR, or a branch here with none, as the PR atlas draws it. */
export interface Pr {
  /** `pr:<number>`, or `branch:<name>` for a branch with no PR; in a repo inside a workspace, that repo's path in it (pr-id.ts#idIn). */
  id: string;
  number?: number;
  title: string;
  state: "open" | "draft" | "merged" | "closed" | "local";
  base: string;
  head: string;
  /** The PR or branch it's stacked on: the one whose head is its base. */
  parent?: string;
  author?: string;
  /** ISO 8601: opened, or the branch's first commit. */
  created: string;
  /** ISO 8601: merged or closed. */
  closed?: string;
  url?: string;
  additions: number;
  deletions: number;
  /** The commits an open one brings, where they're here to count. */
  commits?: number;
  files: string[];
  /** Its labels on GitHub. */
  labels?: string[];
  /** The PRs its title or body names (#n). */
  mentions: string[];
  /** The lines of an open one's body that answer a flag (`- <flag> → <answer>`). */
  said?: string;
  /** Its review entry, when its branch is here. */
  entry?: string;
  /** An open one whose branch isn't here, but origin's copy is, after a fetch: reviewed as that has it, never checked out (ADR-121). */
  origin?: true;
  /** The repo it's in, by its path from the workspace's top; none for the workspace's own. */
  repo?: string;
  /** From another repo's branch: whatever its name, none of this one's. */
  fork?: true;
  /** The commit its branch here points at. */
  tip?: string;
  /** GitHub's: the commit its head points at. */
  sha?: string;
  /** ISO 8601: when anything last changed on GitHub, else its branch's newest commit. */
  updated?: string;
  /** Its checks on GitHub, rolled up. */
  checks?: Checks;
  /** What its reviews on GitHub decided: approved, changes asked for, or a review still required. */
  review?: "approved" | "changes" | "required";
  /** What GitHub says of merging it: it conflicts with its base, its branch is behind the base, something else blocks it, or it's ready. */
  merge?: "conflicts" | "behind" | "blocked" | "ready";
  /** What its branch here conflicts with, as git's merge-tree finds before any PR: the base, or another branch here, and the files. */
  conflicts?: { with: string; files: string[] }[];
  /** Auto-merge is on: GitHub merges it this way once its checks and reviews allow. */
  auto?: Method;
  /** The worktree its branch is checked out in, but for the repo's own folder: from that folder when inside it. */
  worktree?: string;
  /** Stacked on a branch here that moved on since: a restack would rebase it onto that branch's new commits. */
  restack?: true;
}

/**
 * What the recorder keeps of how you use treefy (ADR-138), an event each: what was done, never on what. The app tells `change` and `id`
 * by their names; each leaves the page as an id that is the same every day, and says nothing (modules/record/names.ts#idOf).
 */
export type Used =
  | { t: "start"; version?: string }
  /** Time on the page, and on the change open there, idle time left out, since the last one said. */
  | { t: "time"; ms: number; change?: string }
  | { t: "page" }
  /** A control pressed, by its name in the app's own code. */
  | { t: "press"; what: string; by: "mouse" | "key" }
  /** A key's action (shared/keys.ts#KEYS). */
  | { t: "key"; what: string }
  /** What was gone to, in which change: a node or a file by its id, a step by its place in its walk. */
  | {
      t: "open";
      kind: "change" | "node" | "file" | "step";
      change?: string;
      id?: string;
      n?: number;
    }
  /** How big a change opened is, once it's read: its files, the lines it adds and removes, its flows, its flags no one answered. */
  | {
      t: "size";
      change: string;
      files: number;
      lines: number;
      flows: number;
      flags: number;
    }
  /** Marked reviewed, or not: how many marks turned, by a node's check, a change's, a file's or one over several files. */
  | {
      t: "check";
      change: string;
      on: boolean;
      by: "node" | "change" | "file" | "all";
      n: number;
    }
  /** A verdict given, or taken back. */
  | { t: "verdict"; change: string; to: Verdict["kind"] | "none" }
  /** A note written: what it asks, the kind of place it's on, how many images it has. */
  | {
      t: "note";
      change?: string;
      kind?: NoteKind;
      on: NotedOn;
      images: number;
    }
  | { t: "history"; way: "back" | "forward" }
  /** A menu closed: whether anything in it was picked, and how long it was open. */
  | { t: "menu"; what: string; picked: boolean; ms: number }
  /** A search ended: where, how long it was, how much it found, and which of those was picked. */
  | {
      t: "search";
      where: string;
      chars: number;
      found: number;
      picked: boolean;
      rank?: number;
    }
  /** A failure of the page: the error's name, and its place in the built page. */
  | { t: "error"; name: string; place?: string };
/** The kind of place a note is on, its first when it has several. */
export type NotedOn =
  | "node"
  | "lines"
  | "file"
  | "doc"
  | "pr"
  | "description"
  | "message"
  | "words"
  | "none";
/** An event as written: when, in which page load, a random id, and on which page. */
export type UsedLine = Used & { at: string; s: string; page: string };
/** Whether treefy records how you use it, the file it writes to, and that file's size; while it does, the secret its ids are made with. */
export interface Recorded {
  on: boolean;
  path: string;
  bytes: number;
  secret?: string;
}

/** How GitHub merges a PR: a merge commit, one squashed commit, or its commits rebased. */
export type Method = "merge" | "squash" | "rebase";

/** A step of a restack: `branch`'s commits past `from`, where it met `on`, rebased onto `on`'s new tip, in its worktree, else in one made for it, carrying `moves` with it. */
export interface RestackStep {
  branch: string;
  on: string;
  from: string;
  worktree?: string;
  moves: string[];
}
/** What a restack does, a step at a time from the bottom up; the worktrees with uncommitted changes, which refuse it. */
export interface RestackPlan {
  onto: string;
  steps: RestackStep[];
  dirty: string[];
}
/** What it did: the branches moved; or where it stopped, the rebase aborted, with the files that conflict or what git said. */
export interface Restacked {
  done: string[];
  stopped?: { branch: string; on: string; files: string[]; error?: string };
}

/**
 * What a clean up does: each branch it deletes, with its worktree, and what goes with that one that git ignores and nothing makes again
 * (`loses`); each it keeps, with why.
 */
export interface CleanPlan {
  remove: { branch: string; pr: number; worktree?: string; loses?: string[] }[];
  kept: { branch: string; pr: number; why: string }[];
}

/** Where a PR whose branch isn't here is checked out: its branch, its worktree's folder from the repo's, and whether git needs telling to ignore worktrees/. */
export interface CheckoutPlan {
  number: number;
  branch: string;
  path: string;
  ignore: boolean;
}

/** A PR's checks on GitHub: failing when one fails, else pending while one runs, else passing; how many of each; the failing ones with their runs. */
export interface Checks {
  state: "pass" | "fail" | "pending";
  pass: number;
  fail: number;
  pending: number;
  failing: { name: string; url?: string }[];
}

/** The PRs of a repo, from GitHub when `gh` can reach it, else its branches alone, with the PRs of half an answer; and the branch they merge into. */
export interface PrGraph {
  /** The repo they're in, by its path from the workspace's top; none for the workspace's own. */
  repo?: string;
  base: string;
  /** The branch the repo's own checkout is on. */
  on?: string;
  source: "github" | "local";
  prs: Pr[];
  /** How the repo merges a PR, as GitHub's own button picks it. */
  method?: Method;
}

/**
 * How long a sync stands (ADR-117): the app syncs again once it is this old, and till then the server answers it again, so many
 * tabs' clocks cost one fetch.
 */
export const SYNC_EVERY = 5 * 60_000;
/** The most files told Viewed in one ask, as GitHub ends one that takes it ten seconds. */
export const VIEWED_AT_ONCE = 50;

/**
 * A repo synced with its remote (ADR-117), and each repo inside it with its own (ADR-142): when, whether any has a remote to fetch,
 * whether it moved any of the remotes' branches here, or an open PR has another base (never when answered again), and why a fetch failed, when one did; `failed`, the
 * repos whose fetch did while others' didn't.
 */
export interface Synced {
  at: string;
  remote: boolean;
  moved?: boolean;
  /** The commits it brought here, of every repo. */
  commits?: number;
  error?: string;
  failed?: string[];
}

/** A connection you draw between two PRs (or branches), with a word on why. */
export interface PrLink {
  from: string;
  to: string;
  note?: string;
}

/** Where the work stands, as git's graph draws it: the base's newest commits, and each branch here against it. */
export interface Lanes {
  /** The branch PRs merge into, as the PRs read it. */
  base: string;
  /** The base's newest commits along its first parents, newest first. */
  commits: Commit[];
  /** Each branch but the base, the newest commit first, a few dozen at most; `more` says how many were left out. */
  lanes: Lane[];
  more: number;
  /** In a workspace, the same of each repo inside it, by its path from the top (ADR-171). */
  inside?: (Lanes & { repo: string })[];
}

/** A branch as the lanes draw it: where it left the base, how far ahead and behind it is, what it was built on, where it's checked out. */
export interface Lane {
  name: string;
  tip: Commit;
  /** The newest commit it shares with the base, and its place in the base's commits; -1 when further back, or off its first parents. */
  fork: string;
  at: number;
  /** Its commits the base doesn't have, and the base's it doesn't. */
  ahead: number;
  behind: number;
  /** The branch whose tip is the nearest commit under its own, along its first parents, and how many of its commits are above it. */
  on?: string;
  own?: number;
  /** The worktree it's checked out in. */
  worktree?: string;
}

/** A repo the server serves, in your order, and the served repo it's a submodule of (ADR-119). */
export interface Placed {
  name: string;
  parent?: string;
}

/** A change you read, and for how long, in ms (ADR-162): its project and that one's folder, the change, its name, and its PRs. */
export interface Timed {
  project: string;
  top: string;
  entry: string;
  name: string;
  prs: { number: number; title: string; repo?: string }[];
  /** What its task is called now, in a project still served. */
  title?: string;
  ms: number;
}
/** A day's reading, 2026-12-25: all of it, and each change's, the most first. */
export interface TimedDay {
  day: string;
  ms: number;
  changes: Timed[];
}

/** PRs as GitHub counts them, the drafts among the open. */
export interface PrCount {
  open: number;
  merged: number;
  closed: number;
}

/** What one repo of a workspace has of what Overview counts, by its path from the workspace's top; its PRs only when gh could read them. */
export interface RepoCount {
  repo: string;
  commits: number;
  branches: number;
  worktrees: number;
  prs?: PrCount;
  /** Its PRs are a repo's before it, the same one on GitHub, and counted there. */
  elsewhere?: true;
  /** Its base's commits on each of the days of the workspace's wave. */
  days: number[];
}

/**
 * What Overview tells of a repo beyond its tree docs (ADR-119): its base's commits, its branches, worktrees and PRs counted, the
 * repos around it, and who writes it.
 */
export interface About {
  /** The branch PRs merge into, as the PRs read it. */
  base: string;
  /** How many commits it holds; its branches here; its worktrees but its own folder. A workspace's: those of every repo in it. */
  commits: number;
  branches: number;
  worktrees: number;
  /** Its PRs, and those of the repos inside it, each GitHub repo once; none when gh can't read any. */
  prs?: PrCount;
  /** A workspace's repos, its own first: what each has of the above, and of the days of `pulse`. */
  repos?: RepoCount[];
  /** The repos linked to it: each one's name, folder, the branch it has out, and its name here when it's served. */
  related: { name: string; path: string; branch?: string; project?: string }[];
  /** The repo it's a submodule of, by its folder and its name here when served; the URL its upstream remote fetches, no password in it. */
  parent?: { of?: { path: string; project?: string }; upstream?: string };
  /** Who made the most commits on the base, or on every repo's, in the 90 days to the newest, by name, the five first: names and counts, no emails. */
  contributors: { name: string; commits: number }[];
  /** How many commits each of those days saw, the oldest first, up to its newest commit's; none on a base with no commit. */
  pulse?: { to: string; days: number[] };
}

/** A change to an entry's review: marks made, each with what it remembers and its sum, or taken back; answers set, an empty one removing it; the verdict set, or cleared by null; when you looked. */
export interface ReviewChange {
  entry: string;
  mark?: Record<string, Marked>;
  /** What those marks are of, whole, as SHA-256 (packages/core/src/marks.ts#sumsIn). */
  sums?: Record<string, string>;
  unmark?: string[];
  answers?: Record<string, string>;
  verdict?: Verdict | null;
  seen?: Seen;
}

/** A review as kept: each mark once, what the newest 400 marks remember, the sum of each that has one, no empty answer, no verdict or look left undefined. */
export function tidy(r: {
  marks: string[];
  marked: Record<string, Marked>;
  answers: Record<string, string>;
  sums?: Record<string, string> | undefined;
  verdict?: Verdict | undefined;
  seen?: Seen | undefined;
}): Reviewed {
  const all = Object.entries(r.marked);
  const marks = new Set(r.marks);
  const sums = Object.entries(r.sums ?? {}).filter(([k]) => marks.has(k));
  return {
    marks: [...marks],
    marked:
      all.length > 400
        ? Object.fromEntries(
            all
              .sort(([, a], [, b]) => Date.parse(a.at) - Date.parse(b.at))
              .slice(-400)
          )
        : r.marked,
    answers: Object.fromEntries(
      Object.entries(r.answers).filter(([, a]) => a !== "")
    ),
    ...(sums.length && { sums: Object.fromEntries(sums) }),
    ...(r.verdict && { verdict: r.verdict }),
    ...(r.seen && { seen: r.seen }),
  };
}

/** An entry's review after a change to it. */
export function applied(r: Reviewed | undefined, c: ReviewChange): Reviewed {
  const off = new Set(c.unmark);
  return tidy({
    marks: [...(r?.marks ?? []), ...Object.keys(c.mark ?? {})].filter(
      (k) => !off.has(k)
    ),
    marked: Object.fromEntries(
      Object.entries({ ...r?.marked, ...c.mark }).filter(([k]) => !off.has(k))
    ),
    answers: { ...r?.answers, ...c.answers },
    sums: { ...r?.sums, ...c.sums },
    verdict: c.verdict === undefined ? r?.verdict : (c.verdict ?? undefined),
    seen: c.seen ?? r?.seen,
  });
}

/** The newer of two things said, the first on a tie; either when the other is none. */
export const newer = <T extends { at: string }>(x?: T, y?: T) =>
  !x || (y && Date.parse(y.at) > Date.parse(x.at)) ? y : x;

/** The newer of what a mark remembers in two copies; of the same check, the one you know is gone. */
export const newerMark = (x: Marked | undefined, y: Marked) =>
  x?.at === y.at && y.gone ? y : newer(x, y)!;

/** Two copies of an entry's review as one: every mark of either; what a mark remembers, the verdict and when you looked, the newer; each answer the first's, else the second's. */
export function merged(a: Reviewed | undefined, b: Reviewed): Reviewed {
  const marked = { ...a?.marked };
  for (const [k, m] of Object.entries(b.marked)) {
    marked[k] = newerMark(marked[k], m);
  }
  return tidy({
    marks: [...(a?.marks ?? []), ...b.marks],
    marked,
    answers: { ...b.answers, ...a?.answers },
    sums: { ...b.sums, ...a?.sums },
    verdict: newer(a?.verdict, b.verdict),
    seen: newer(a?.seen, b.seen),
  });
}

/** The app's own reply to a note whose suggestion you applied there, until an agent answers it. */
export const APPLIED = "Applied in the worktree from the treefy app.";

/**
 * A note resolved, as the app's Mark resolved does it and a suggestion applied, or open again, as their undo: only whether it's
 * resolved changes, and the app's own `reply`, given where the note has none and taken back while it's still there. A reply the
 * agent wrote stays, and so does the time it resolved the note.
 */
export function resolvedAs(note: Note, on: boolean, reply?: string): Note {
  const { resolved, reply: was, ...rest } = note;
  const kept = on ? (was ?? reply) : was === reply ? undefined : was;
  return {
    ...rest,
    ...(on && { resolved: resolved ?? new Date().toISOString() }),
    ...(kept !== undefined && { reply: kept }),
  };
}

/** A note that says whose turn its change is, its words left out: a must-fix still open, or an answer. */
export type Asked = Pick<Note, "session" | "kind" | "resolved"> & {
  entry: string;
};
/** Those of a list of notes. */
export const askedIn = (list: readonly Note[]): Asked[] =>
  list.flatMap(({ session, entry, kind, resolved }) =>
    entry && (resolved || kind === "must-fix")
      ? [{ session, entry, kind, resolved }]
      : []
  );

/** Where the UI reads its data: the local server, or a snapshot embedded in the page. */
/**
 * The repos linked to a project, each one's top folder by the first folder of the links into it, and the folders at its own top;
 * the names of the repos its docs link into that you dismissed, as ones you don't have.
 */
export interface Linked {
  repos: Record<string, string>;
  folders: string[];
  dismissed?: string[];
}

export interface Source {
  /** Whether this is a snapshot: a page that holds its data and can't read more. */
  readonly snapshot: boolean;
  /** The repos' names; the server's first is the one it started with. */
  projects(): Promise<string[]>;
  /** The version of treefy it is: the server's, or the one a snapshot page was made with. */
  version?(): Promise<string | undefined>;
  /** The repo treefy app started with, which can't be disconnected; none when it started outside a repo, or for a snapshot. */
  started?(): Promise<string | undefined>;
  /**
   * The server only: connects the git repo whose top folder holds a folder, by its absolute path or a GitHub link, and gives the
   * name it's served under, with its submodules checked out and not served yet, to offer as repos of their own.
   */
  connect?(
    path: string
  ): Promise<{ name: string; submodules: { path: string; folder: string }[] }>;
  /** The server only: opens the OS's folder dialog, and gives the folder picked, or null when it was closed. */
  pick?(): Promise<string | null>;
  /** The server only: keeps a text that holds a tree for its run, to draw on a page of its own, and gives its id. */
  draw?(text: string): Promise<string>;
  /** The server only: a text kept to draw, by its id; undefined once the server holds it no longer. */
  drawn?(id: string): Promise<string | undefined>;
  /**
   * The server only: opens a file of the repo, or of a worktree's review, in the OS's default app, as for a binary file the page
   * can't show.
   */
  launch?(name: string, path: string, entry?: string): Promise<void>;
  /** The server only: opens a web page in the system's default browser, which the app window's own tabs aren't in; refused where it didn't. */
  visit?(url: string): Promise<void>;
  /** The server only: disconnects a repo, never the one it started with. */
  disconnect?(name: string): Promise<void>;
  /** The server only: the repos it serves in your order, each with the served repo it's a submodule of. */
  order?(): Promise<Placed[]>;
  /** The server only: keeps your order of the repos it serves, by their names, the ones left out after; gives them as order does. */
  reorder?(names: readonly string[]): Promise<Placed[]>;
  /** The server only: the repos linked to a project, which its docs' links open by their first folder, and the folders at its top. */
  linked?(name: string): Promise<Linked>;
  /** The server only: links the repo at an absolute path to a project under a name, or moves the name to it. */
  link?(name: string, repo: string, path: string): Promise<Linked>;
  /** The server only: unlinks a name from a project. */
  unlink?(name: string, repo: string): Promise<void>;
  /** The server only: dismisses a repo a project's docs link into, as one you don't have, or brings it back. */
  dismiss?(name: string, repo: string, on: boolean): Promise<Linked>;
  /** The server only: links the repos by these names found beside the project on the branch of the review `entry`; gives those linked. */
  autoLink?(
    name: string,
    repos: readonly string[],
    entry: string
  ): Promise<string[]>;
  /** The server only: where the repos by these names likely are on this machine, by name; a name with none left out. */
  near?(
    name: string,
    repos: readonly string[]
  ): Promise<Record<string, string>>;
  /**
   * A project, and a review: the server answers from what it built last, at once, and gives `fresh` the new one when it differs;
   * `again`, as after a change, gives `fresh` whatever is newer than the copy the page holds.
   */
  project(
    name: string,
    fresh?: (p: Project) => void,
    again?: boolean
  ): Promise<Project>;
  /** `again`: a new read, never the copy kept. */
  review(
    name: string,
    entry: string,
    fresh?: (r: Review) => void,
    again?: boolean,
    /** Told why the newer one, behind a copy given at once, couldn't be read. */
    failed?: (why: unknown) => void
  ): Promise<Review>;
  /** The server only: calls `on` with a repo's name each time git or a tracked file changes in it, with `marks` when its review file did; with none when any may have, unheard. */
  listen?(on: (project?: string, marks?: boolean) => void): void;
  /** A file's text on one side of a review, or as the working tree holds it when `at` is left out; undefined when there is none. */
  file(
    name: string,
    path: string,
    at?: { entry: string; side: Side }
  ): Promise<string | undefined>;
  /**
   * The server only: the address of an image's bytes on one side of a review, or in the working tree, for an <img> to load: the
   * run's key goes in it, as an <img> sends no header.
   */
  image?(
    name: string,
    path: string,
    at?: { entry: string; side: Side }
  ): string;
  /** The commits that changed a path, newest first. */
  log(name: string, path: string): Promise<Commit[]>;
  /** The server only: every file the repo tracks, at most 50,000, and whether there were more. */
  files?(name: string): Promise<{ files: string[]; cut: boolean }>;
  /** The server only: the lines that hold a pattern, in the working tree or on a side of a review, and whether there were more; `signal` drops it. */
  grep?(
    name: string,
    q: Grep,
    at?: { entry: string; side: Side },
    signal?: AbortSignal
  ): Promise<{ hits: Hit[]; cut: boolean }>;
  /** The server only: where a name of code is defined, the file it's asked from and its neighbors first. */
  definitions?(
    name: string,
    symbol: string,
    from?: string,
    at?: { entry: string; side: Side }
  ): Promise<{ defs: Def[]; cut: boolean }>;
  /** The server only: who last changed each line of a file, in the working tree, on a side of a review, or at a commit. */
  blame?(
    name: string,
    path: string,
    at?: { entry: string; side: Side } | { rev: string }
  ): Promise<Blame>;
  /** The server only: history search, the commits whose added or removed lines, or message, hold some words, in some paths. */
  commits?(
    name: string,
    q: { contents?: string; message?: string; paths?: string[] }
  ): Promise<{ commits: Commit[]; cut: boolean }>;
  /** The server only: the commits that changed some lines of a file, or a symbol's, newest first; undefined when there's no such symbol. */
  history?(
    name: string,
    path: string,
    what: { lines: [number, number] } | { symbol: string },
    at?: { entry: string; side: Side }
  ): Promise<
    { commits: Commit[]; lines: [number, number]; cut: boolean } | undefined
  >;
  /**
   * Every review session, and the active one: what the app shows and `treefy notes` reads; and, from the server, the folder notes'
   * images are in, for a copied note to name their paths; and what each session asks of each change (`asked`). A snapshot keeps them in this browser.
   */
  sessions(name: string): Promise<{
    active: string | null;
    sessions: Session[];
    images?: string;
    asked: Asked[];
  }>;
  /** Makes a session the active one, a new one before its first note too. */
  activate(name: string, id: string): Promise<void>;
  /** Names a review session, or with no words takes its name away. */
  renameSession(name: string, id: string, to: string): Promise<void>;
  /** A session's notes, open and resolved, oldest first. */
  notes(name: string, session: string): Promise<Note[]>;
  /** Creates or replaces a note, by its id. */
  saveNote(name: string, note: Note): Promise<Note>;
  /** Resolves a note, or opens it again, as the file holds it then (types.ts#resolvedAs): a reply written since stays. */
  resolve(name: string, id: string, on: boolean, reply?: string): Promise<Note>;
  deleteNote(name: string, id: string): Promise<void>;
  /** The server only: keeps an image for a note, and gives the name the note holds it by (`images`). */
  addImage?(name: string, image: File): Promise<string>;
  /** The server only: the address of a note's image. */
  noteImage?(name: string, image: string): string;
  /** The tour an agent wrote for an entry, if any. */
  tour(name: string, entry: string): Promise<Tour | undefined>;
  /** The pre-review a fresh agent wrote for an entry, if any: a tour whose every step is a call, ✓, ? or ✗, on its place. */
  prereview(name: string, entry: string): Promise<Tour | undefined>;
  /** Where the agents were unsure, every doubt the home holds: each review finds its own (doubtsIn). */
  doubts(name: string): Promise<Doubt[]>;
  /**
   * Your review of each entry, by entry: the server's file, which every app shares, its first read sending what this browser kept
   * before; a snapshot keeps it in this browser.
   */
  reviewed(name: string): Promise<Record<string, Reviewed>>;
  /** Changes an entry's review; gives it after, by its entry. */
  saveReview(
    name: string,
    change: ReviewChange
  ): Promise<Record<string, Reviewed>>;
  /** The PRs, and the branches with none; read from GitHub again when `again`, else kept, as a project is. */
  prs(
    name: string,
    again?: boolean,
    fresh?: (g: PrGraph) => void
  ): Promise<PrGraph>;
  /** The server only: the PRs of each repo inside it, and its branches with none; kept, as the PRs are; `again`, once an action's read is done. */
  prsInside?(
    name: string,
    again?: boolean,
    fresh?: (graphs: PrGraph[]) => void
  ): Promise<PrGraph[]>;
  /**
   * The server only: a PR's description as its author wrote it, read from GitHub; kept as the PRs are, the one read behind the copy
   * going to `fresh` when it differs (ADR-118).
   */
  prBody?(
    name: string,
    pr: Pick<Pr, "number" | "repo">,
    fresh?: (body: string) => void
  ): Promise<string>;
  /**
   * The server only: syncs a repo with its remote, its branches fetched and its PRs read again, one sync at a time; one under
   * SYNC_EVERY old answered again, unless `again` (ADR-117).
   */
  sync?(name: string, again?: boolean): Promise<Synced>;
  /** Says whether this window is the one in front (shared/front.ts). */
  front?(on: boolean): Promise<void>;
  /** The server only: where the work stands, each branch against the base; kept, as a project is. */
  lanes?(name: string, fresh?: (l: Lanes) => void): Promise<Lanes>;
  /** The server only: what Overview tells of a repo beyond its tree docs; kept, as a project is. */
  about?(name: string, fresh?: (a: About) => void): Promise<About>;
  /** What the agents say of their work, and the branches that are one task. */
  tasks?(name: string): Promise<TasksSaid>;
  /** A snapshot only: whether a note came with the page, to read and never to change. */
  given?(name: string, id: string): boolean;
  /** The server only: names a branch's task as you do, over its agent's title, or with no words leaves it to that again. */
  nameTask?(name: string, branch: string, title: string): Promise<TasksSaid>;
  /** The server only: whether it records how you use treefy, and where. */
  recorded?(): Promise<Recorded>;
  /** The server only: the picture you put behind the app, none till you did; and one kept in its place. */
  picture?(): Promise<Blob | undefined>;
  keepPicture?(image: Blob): Promise<void>;
  /** The server only: how long a change was read in all, in ms; and stretches just read, told, giving what that makes it. */
  time?(name: string, entry: string): Promise<number>;
  addTime?(
    name: string,
    change: Pick<Timed, "entry" | "name" | "prs">,
    spans: readonly Span[]
  ): Promise<number>;
  /** The server only: the days between two, both in, that saw any reading, every project's. */
  timesheet?(from: string, to: string): Promise<TimedDay[]>;
  /** The server only: records from now on, or no longer. */
  setRecorded?(on: boolean): Promise<Recorded>;
  /** The server only: writes events down; refused while it doesn't record. */
  record?(events: UsedLine[]): Promise<void>;
  /** The server only: deletes what was recorded. */
  dropRecorded?(): Promise<void>;
  /** The server only: an action on the PRs, its input as JSON, in one of the workspace's repos by its path, or its own; what it did, else it rejects with why it was refused. */
  act?(
    name: string,
    action: "merge" | "restack" | "cleanup" | "checkout" | "review" | "viewed",
    input: object,
    repo?: string
  ): Promise<unknown>;
  /** The server only: a branch's own commits since its base, oldest first, and its base, to pick from. */
  picks?(
    name: string,
    entry: string
  ): Promise<{ base: string; commits: Commit[] }>;
  /** The server only: what changed in a branch's files between two of its heads, and by file the lines that came with its base, by their place among its lines. */
  interdiff?(
    name: string,
    entry: string,
    from: string,
    to: string
  ): Promise<{ files: FileChange[]; base: Record<string, number[]> }>;
  /** The server only: applies a note's suggestion to its worktree's file, or undoes it, while those lines read as it expects. */
  suggestion?(name: string, id: string, undo?: boolean): Promise<void>;
}

/** The key a snapshot stores a file's text under. */
export const fileKey = (path: string, at?: { entry: string; side: Side }) =>
  at ? `${at.entry}|${at.side}|${path}` : `||${path}`;

/** A page's embedded data, by project name: the project, the reviews, the files and the logs it read. */
export interface Snapshot {
  /** The version of treefy that made the page; none in the tour's sample. */
  version?: string;
  projects: Record<
    string,
    {
      project: Project;
      reviews: Record<string, Review>;
      files: Record<string, string>;
      logs: Record<string, Commit[]>;
      tours?: Record<string, Tour>;
      prereviews?: Record<string, Tour>;
      doubts?: Doubt[];
      prs?: PrGraph;
      /** The PRs of each repo inside it that has some, as its workspace names them. */
      inside?: PrGraph[];
      /** What its agents say of the branches it holds, and the order they arranged. */
      tasks?: TasksSaid;
      /** Its review sessions' notes on the changes it holds, only where the page was made with them: read there, never changed. */
      notes?: Note[];
    }
  >;
}

/** What a binary file (an image, a PDF, a spreadsheet…) reads as instead of its bytes: this mark, then its size in bytes. */
const BINARY = "\u0000treefy:binary:";
export const binaryMark = (size: number) => `${BINARY}${size}`;

/**
 * Whether a file read is binary, and its size when told: the mark the server and snapshots write, else a NUL in its first 8,000
 * characters, as git tells binary, or bytes no text holds in a tenth of them (a PDF's body).
 */
export function binaryOf(text: string): { size?: number } | undefined {
  if (text.startsWith(BINARY)) {
    return { size: Number(text.slice(BINARY.length)) };
  }
  const head = text.slice(0, 8000);
  return head.includes("\u0000") ||
    head.split("�").length - 1 > head.length / 10
    ? {}
    : undefined;
}

/** The images Files draws, by extension, each with the type the server sends it as (an SVG only ever as an image). */
const IMAGES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
};

/** An image's type, by its last extension; undefined for any other file, one named as an object's own key (`constructor`) too. */
export function imageType(path: string): string | undefined {
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
  return Object.hasOwn(IMAGES, ext) ? IMAGES[ext] : undefined;
}

/** What an action on a PR says when gh never answered: the page then never says it wasn't done. */
export const MAYBE = "it may have gone through all the same";

/** The largest image the server sends and Files draws: 10 MB; a larger one reads as its size. */
export const IMAGE_CAP = 10 * 1024 * 1024;
