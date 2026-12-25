import {
  answerFlaw,
  answerTo,
  answered,
  flagIds,
  idOf,
  keptAnswers,
  plural,
  review,
  workOf,
} from "@treefy/core";
import type { Flag } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { reviewed } from "@treefy/local/shared/notes";

import {
  changes,
  misused,
  read,
  show,
  verbIn,
  wordsOf,
} from "../shared/command";
import type { Command } from "../shared/command";
import { bodiesOf, changeAt, prsFor, targetIn, topOf } from "../shared/repo";
import { answers, changeAnswers } from "../shared/store";
import { reviewHere } from "./review";

/** A flag as an agent reads it: its id, and its answer with whose it is: kept by an agent, in the PR's body, or the reviewer's own. */
export type Flagged = Flag & {
  id: string;
  answer?: string;
  by?: "agent" | "pr" | "reviewer";
};

/**
 * A change's review, the piece of work it's part of, and the answers kept to its flags: the whole of it from the home's top; commits, as
 * a stacked PR's own, in the repo that has them, which is at `at` there.
 */
async function flagsAt(dir: string, word?: string) {
  const top = topOf(dir);
  if (word && (await targetIn(top, word, dir)).kind === "commit") {
    return reviewHere(dir, word);
  }
  const { root, store, target } = await changeAt(dir, word);
  const r = await review(io, root, target, linkedRepos(store));
  const of = await workOf(io, top, target);
  return {
    top: root,
    store,
    r,
    of,
    at: "",
    kept: keptAnswers(r, answers(store), of),
  };
}

/** A change's flags, each with its id and its answer: one its agent keeps, else one in its PRs' bodies, else the reviewer's. */
export async function flagsOf(dir: string, word?: string): Promise<Flagged[]> {
  const { top, store, r, of, at, kept } = await flagsAt(dir, word);
  const ids = flagIds(r, at);
  const said = {
    agent: kept,
    pr: answered(r, bodiesOf(prsFor(top, r, of))),
    reviewer: reviewed(store, at)[idOf(r.target)]?.answers ?? {},
  };
  return r.flags.map((f) => {
    const by = (["agent", "pr", "reviewer"] as const).find((x) =>
      said[x][f.text]?.trim()
    );
    return {
      id: ids.get(f.text)!,
      ...f,
      ...(by && { answer: said[by][f.text], by }),
    };
  });
}

const BY = {
  agent: "kept for the PR's body",
  pr: "in the PR's body",
  reviewer: "the reviewer's own",
} as const;
const line = (f: Flagged) =>
  `- ${f.id} ${f.text}${f.answer ? ` → ${f.answer} (${BY[f.by!]})` : ""}\n`;

/** Keeps an answer to a flag, by its id, for its change's PR body, or with none takes the kept one back. */
export async function answerFlag(
  dir: string,
  id: string,
  why?: string,
  word?: string
) {
  const { store, r, of, at } = await flagsAt(dir, word);
  const ids = flagIds(r, at);
  const flag = r.flags.find((f) => ids.get(f.text) === id);
  if (!flag) {
    throw new Error(`no flag ${id} in ${of}: treefy flags lists them`);
  }
  const others = answers(store).filter((a) => a.of !== of || a.id !== id);
  if (why === undefined) {
    if (others.length === answers(store).length) {
      throw new Error(`no answer is kept to ${flag.text}`);
    }
    changeAnswers(store, () => others);
    return { id, ...flag } as Flagged;
  }
  // One line, as a PR body answers each on its own
  const words = why.replaceAll(/\s+/g, " ").trim();
  const flaw = answerFlaw(flag, words);
  if (flaw) {
    throw new Error(`${flag.text}: ${flaw}`);
  }
  changeAnswers(store, (all) => [
    ...all.filter((a) => a.of !== of || a.id !== id),
    answerTo(r, flag, of, words, at),
  ]);
  return { id, ...flag, answer: words, by: "agent" } as Flagged;
}

export const flags: Command = {
  name: "flags",
  does: "what doesn't match in a change, each with its id and the answer it has",
  use: ["flags [<change>] [--open] [--json]"],
  more: `--open leaves out the ones answered. Fix what a flag points at; what is right as it is, answer with treefy flag set.
An answer is one an agent kept, one in the PR's body, or the reviewer's own.`,
  async run(words, ctx) {
    const { values, rest } = read(words, { open: { type: "boolean" } });
    const all = await flagsOf(ctx.dir, rest[0]);
    const list = values.open ? all.filter((f) => !f.answer) : all;
    return show(values.json, list, () =>
      list.length
        ? list.map(line).join("")
        : all.length
          ? `No open flag: ${plural(all.length, "flag")} answered.\n`
          : "No flags.\n"
    );
  },
};

export const flag: Command = {
  name: "flag",
  does: "one flag: read it, set the answer the PR's body gives to it, or delete that",
  use: [
    "flag get <id> [--of <change>] [--json]",
    "flag set <id> [<why it's right as it is> | -] [--of <change>]",
    "flag delete <id> [--of <change>]",
  ],
  more: `treefy flags gives the ids. An answer holds while the flag says the same, from the uncommitted change to the branch and its PR; treefy review --body writes it after its flag.
It says why the code needs no node, not that no doc covers it yet. Beside must-read code there is no answer: the code needs its node.`,
  writes: changes,
  async run(words, ctx) {
    const [verb, after] = verbIn(words, ["get", "set", "delete"]);
    const {
      values: v,
      rest: [id, why],
    } = read(after, { of: { type: "string" } }, verb === "set" ? 2 : 1);
    if (!verb || !id) {
      return misused();
    }
    if (verb === "get") {
      const one = (await flagsOf(ctx.dir, v.of)).find((f) => f.id === id);
      if (!one) {
        throw new Error(`no flag ${id} there: treefy flags lists them`);
      }
      return show(v.json, one, () => line(one));
    }
    const done = await answerFlag(
      ctx.dir,
      id,
      verb === "set" ? await wordsOf(ctx, why) : undefined,
      v.of
    );
    return show(v.json, done, () =>
      verb === "set"
        ? `Kept the answer to ${done.text}. treefy review --body writes it.\n`
        : `Took back the answer to ${done.text}.\n`
    );
  },
};
