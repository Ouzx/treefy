import { basename, join } from "node:path";

import {
  lineOf,
  plural,
  saysOf,
  submodules,
  titleIn,
  titleOfTask,
  waitsOf,
} from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { changeTaskLine, dropFile } from "@treefy/local/shared/notes";
import {
  aloneTask,
  branchesOf,
  joinTask,
  tasksSaid,
} from "@treefy/local/shared/tasks";

import { has, misused, read, show, verbIn } from "../shared/command";
import type { Command } from "../shared/command";
import { branchAt, changeAt, sessionHere } from "../shared/repo";

/** What `treefy task` changes of a branch's task. */
export interface TaskSays {
  /** One sentence on what it does. */
  says?: string;
  /** The feature's name, in two or three words. */
  title?: string;
  /** The branches to merge before it; "none", none. */
  after?: string[];
  /** The repos its PRs merge in, the first to merge first. */
  repos?: string[];
  /** The branch whose task it's part of. */
  other?: string;
  /** A task of its own again. */
  alone?: boolean;
}

/**
 * The task a branch is of (ADR-133): its branches and the repos each is in, the same name in every repo one already, and its place in
 * the merge order (ADR-139): what its agent says it does, and what merges before it. Given any of those, that one is changed first,
 * the others kept; `drop` deletes what was said of it.
 */
async function taskHere(
  dir: string,
  word?: string,
  { says, title, after, repos: first, other, alone }: TaskSays = {},
  drop = false
) {
  const { root, store, target } = await changeAt(dir, word);
  const repos = ["", ...(await submodules(io, root)).map(([, path]) => path)];
  const nameOf = (path: string) => basename(join(root, path));
  /** The repos a branch is in, by their folders' names. */
  const holding = async (branch: string, at = "refs/heads") => {
    const has = await Promise.all(
      repos.map((path) =>
        io
          .git([
            "-C",
            join(root, path),
            "rev-parse",
            "-q",
            "--verify",
            `${at}/${branch}`,
          ])
          .catch(() => "")
      )
    );
    return repos.filter((_, i) => has[i]!.trim()).map(nameOf);
  };
  /** The branch, refused when no repo here has it, `refs` the places it may be. */
  const here = async (branch: string, refs = ["refs/heads"]) => {
    for (const at of refs) {
      if ((await holding(branch, at)).length) {
        return branch;
      }
    }
    throw new Error(`no branch ${branch} in the repos here`);
  };
  const name =
    target.kind === "branch"
      ? target.name
      : target.kind === "worktree"
        ? await branchAt(target.path)
        : undefined;
  if (!name) {
    throw new Error(
      `${word ?? "this"} is no branch, and a task is of branches`
    );
  }
  await here(name);
  if (drop && !dropFile(store, `branch:${name}`, "lines")) {
    throw new Error(`nothing is said of ${name}`);
  }
  if (alone) {
    aloneTask(store, name);
  } else if (other) {
    joinTask(store, name, await here(other));
  }
  if (says !== undefined || title !== undefined || after || first) {
    const before = after?.filter((b) => b !== "none");
    // One to wait for may be another machine's, which only origin has here: its PR is in the merge order all the same
    const refs = ["refs/heads", "refs/remotes/origin"];
    for (const b of before ?? []) {
      if (branchesOf(store, name).includes(await here(b, refs))) {
        throw new Error(`${name} can't come after itself (${b})`);
      }
    }
    const unknown = first?.find((r) => !repos.some((p) => nameOf(p) === r));
    if (unknown !== undefined) {
      throw new Error(
        `no repo ${unknown} here: the repos are ${repos.map(nameOf).join(", ")}`
      );
    }
    const called = title === undefined ? undefined : titleIn(title);
    const session = sessionHere();
    const entry = `branch:${name}`;
    // What isn't given is kept as the line has it now, once all of that is checked: an agent may make two of these calls at once
    changeTaskLine(store, entry, (own) => {
      if (says === undefined && !own) {
        throw new Error(
          `${name} has no sentence yet: give it one with --says "<what it does>"`
        );
      }
      const its = called ?? own?.title;
      return {
        entry,
        ...(its && { title: its }),
        says: says === undefined ? own!.says : saysOf(says),
        after: before ?? own?.after ?? [],
        repos: first ?? own?.repos ?? [],
        ...(session && { session }),
        written: new Date().toISOString(),
      };
    });
  }
  const all = tasksSaid(store);
  const line = lineOf(all, name);
  const called = titleOfTask(all, name);
  return {
    branch: name,
    branches: await Promise.all(
      branchesOf(store, name).map(async (branch) => ({
        branch,
        repos: await holding(branch),
      }))
    ),
    ...(called && { title: called }),
    ...(line && { says: line.says }),
    after: waitsOf(all, name),
    repos: line?.repos ?? [],
  };
}

/** That task in words. */
export const taskText = async (...of: Parameters<typeof taskHere>) =>
  inWords(await taskHere(...of));
const inWords = (t: Awaited<ReturnType<typeof taskHere>>) =>
  `${[
    `${t.branches[0]!.branch} is a task of ${t.branches.length > 1 ? plural(t.branches.length, "branch", "branches") : "one branch"}:`,
    ...t.branches.map(
      (b) =>
        `- ${b.branch}: ${b.repos.join(", ") || "in no repo here any more"}`
    ),
    ...(t.title ? [`Its title: ${t.title}`] : []),
    t.says === undefined
      ? 'It says nothing yet: treefy task set --says "<one sentence: what it does>"'
      : `It says: ${t.says}`,
    ...(t.after.length ? [`After: ${t.after.join(", ")}`] : []),
    ...(t.repos.length ? [`Its PRs in: ${t.repos.join(", ")}`] : []),
  ].join("\n")}\n`;

const WORDS = ["--title", "--says", "--after", "--repos"];
const OPTIONS = [...WORDS, "--with", "--alone"];
export const task: Command = {
  name: "task",
  does: "a branch's line in the merge order: what it does, what merges before it, its other branches",
  use: [
    "task [<branch>] [--json]",
    'task set [<branch>] [--title "<two or three words>"] [--says "<one sentence>"] [--after <branch>]... [--repos <first>,<next>]',
    "task set [<branch>] (--with <branch> | --alone)",
    "task delete [<branch>]",
  ],
  more: `--title names the feature in two or three words, 40 characters at most: the person's own words for it where they gave them. The one they write in the app wins over it. --says is 140 characters at most, in the words of someone who uses it. --after names a branch that merges before it, past what its PRs are stacked on; "none" clears them. --repos, with PRs in several repos, puts the one that merges first, first. What isn't given stays.
A task is one branch name in every repo: --with makes this branch part of that one's task, --alone a task of its own again. set can be left out.
--json: branch, branches (each with its repos), title, says, after, repos.`,
  writes: (words) =>
    ["set", "delete"].includes(words[0] ?? "") || has(words, ...OPTIONS),
  async run(words, ctx) {
    const [verb, after] = verbIn(words, ["get", "set", "delete"]);
    const { values: v, rest } = read(
      after,
      {
        title: { type: "string" },
        says: { type: "string" },
        after: { type: "string", multiple: true },
        repos: { type: "string" },
        with: { type: "string" },
        alone: { type: "boolean" },
      },
      Infinity
    );
    const given = has(after, ...OPTIONS);
    if (
      rest.length > 1 ||
      (v.with && v.alone) ||
      // A link and the words are two calls, as the help has them: one refused would leave the other done
      ((v.with || v.alone) && has(after, ...WORDS)) ||
      (verb === "set" ? !given : verb && given)
    ) {
      return misused();
    }
    const list = (x?: string) => x?.split(",").filter(Boolean);
    const t = await taskHere(
      ctx.dir,
      rest[0],
      {
        title: v.title,
        says: v.says,
        after: v.after?.flatMap((x) => list(x)!),
        repos: list(v.repos),
        other: v.with,
        alone: v.alone,
      },
      verb === "delete"
    );
    return show(v.json, t, () => inWords(t));
  },
};
