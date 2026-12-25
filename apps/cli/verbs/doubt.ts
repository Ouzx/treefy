import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import {
  amongIts,
  changeHere,
  doubtsIn,
  idOf,
  review,
  targetOf,
} from "@treefy/core";
import type { Doubt, Doubted } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import {
  changeDoubt,
  doubts as doubtsOf,
  dropDoubt,
  home,
  saveDoubt,
} from "@treefy/local/shared/notes";

import {
  changes,
  has,
  misused,
  read,
  show,
  verbIn,
  wordsOf,
} from "../shared/command";
import type { Command } from "../shared/command";
import { branchAt, fromTop, pathAt, targetIn, topOf } from "../shared/repo";

/** The doubts a word's change holds, each with where its lines are now. */
async function doubtsAt(dir: string, word?: string) {
  const { root, store } = await home(io, dir);
  const target = await targetIn(topOf(dir), word, dir);
  const { files } = await review(io, root, target);
  return { entry: idOf(target), list: doubtsIn(files, doubtsOf(store)) };
}
/** A doubt as an agent reads it: its lines the first and the last, where it was said, or in a change (`at`) where they are now. */
const asRead = (
  { id, file, line: first, lines, why, created }: Doubt,
  at?: Doubted
) => ({
  id,
  file: at?.file ?? file,
  lines: at?.lines ?? [first, first + lines.length - 1],
  why,
  created,
});
const line = ({
  id,
  file,
  lines: [a = 0, b = a],
  why,
}: ReturnType<typeof asRead>) =>
  `- ${id} ${file}:${b > a ? `${a}-${b}` : a}: ${why}`;

/**
 * A place, `<file>:<first>[-<last>]` from the repo's top, as a doubt keeps it: its lines as the file reads now, what tells them from
 * others that read the same, and the branch here where its change adds them, committed yet or not (ADR-168).
 */
async function placeAt(dir: string, place = "") {
  const [, path = "", a = "", b = a] =
    /^(.+?):(\d+)(?:-(\d+))?$/.exec(place) ?? [];
  if (!path) {
    throw new Error(
      "say where and why: treefy doubt add <file>:<first>[-<last>] <why>"
    );
  }
  const top = topOf(dir);
  const file = fromTop(top, await pathAt(top, path));
  if (file.startsWith("../") || isAbsolute(file)) {
    throw new Error(`${path} is outside the repo`);
  }
  let text: string;
  try {
    text = readFileSync(join(top, file), "utf-8");
  } catch {
    throw new Error(`no file ${path}`);
  }
  const lines = text.split("\n");
  if (lines.at(-1) === "") {
    lines.pop();
  }
  const [first, last] = [Number(a), Number(b)];
  if (!(first >= 1 && last >= first && last <= lines.length)) {
    throw new Error(
      `${path} has ${lines.length} lines: lines run first-last from 1, not ${first}-${last}`
    );
  }
  const its = { file, line: first, lines: lines.slice(first - 1, last) };
  // Kept with less where git can't tell, as in a clone with too little history
  const here = await changeHere(io, top).catch(() => []);
  const said = { ...its, among: amongIts(its, here, lines) };
  const held = doubtsIn(here, [{ ...said, id: "", why: "", created: "" }]);
  return { ...said, branch: held.length ? await branchAt(top) : undefined };
}

/** Keeps a doubt on a place's lines, as the file reads now, and why; and whether the change here adds them yet, where it can be read. */
async function addDoubt(dir: string, place?: string, why?: string) {
  if (!why?.trim()) {
    throw new Error(
      "say where and why: treefy doubt add <file>:<first>[-<last>] <why>"
    );
  }
  const { root, store } = await home(io, dir);
  const d: Doubt = {
    id: randomUUID().slice(0, 8),
    ...(await placeAt(dir, place)),
    why: why.trim(),
    created: new Date().toISOString(),
  };
  saveDoubt(store, d);
  // Kept by now, whatever stops the review, as a clone with too little history: said as a failure, it would be added again
  const shown = await targetOf(io, topOf(dir))
    .then((t) => review(io, root, t))
    .then(
      ({ files }) => doubtsIn(files, [d]).length > 0,
      () => undefined
    );
  return { doubt: d, shown };
}

/**
 * The doubts the change here holds, as Markdown; given a place, `<file>:<first>[-<last>]` from the repo's top, and why, a doubt
 * on those lines saved instead, as the file reads now, and whether the change adds them yet.
 */
export async function doubtOf(dir: string, place?: string, why?: string) {
  if (place === undefined && why === undefined) {
    const { entry, list } = await doubtsAt(dir);
    return inWords(entry, list);
  }
  return saved(await addDoubt(dir, place, why));
}
const inWords = (entry: string, list: readonly Doubted[]) =>
  list.length
    ? `${[`Doubts in ${entry}:`, ...list.map((d) => line(asRead(d.doubt, d)))].join("\n")}\n`
    : `No doubts in ${entry}.\n`;
const saved = ({ doubt, shown }: { doubt: Doubt; shown?: boolean }) =>
  `Saved the doubt ${doubt.id}.${shown === false ? " The change doesn't add those lines, so its review shows it once it does." : ""}\n`;

/** Removes a doubt the agent has since settled. */
export async function dropOf(dir: string, id: string) {
  dropDoubt((await home(io, dir)).store, id);
  return `Dropped the doubt ${id}.\n`;
}

export const doubts: Command = {
  name: "doubts",
  does: "where you were unsure in a change, each with its id",
  use: ["doubts [<change>] [--json]"],
  more: "--json: id, file and lines (first and last, as the change has them now), why, created.",
  async run(words, ctx) {
    const { values, rest } = read(words, {});
    const { entry, list } = await doubtsAt(ctx.dir, rest[0]);
    return show(
      values.json,
      list.map((d) => asRead(d.doubt, d)),
      () => inWords(entry, list)
    );
  },
};

export const doubt: Command = {
  name: "doubt",
  does: "one place you were unsure of, shown to the reviewer on its lines: add, change or delete it",
  use: [
    "doubt add <file>:<first>[-<last>] [<why> | -]",
    "doubt get <id> [--json]",
    "doubt set <id> [<why> | -] [--at <file>:<first>[-<last>]]",
    "doubt delete <id>",
  ],
  more: `A guess, an assumption, a case you didn't try. The file is from the repo's top; the lines are kept as they read, and what stands around them, so the doubt follows them into the branch and its PR, and never to others that read the same. Edited, they are lost to it: treefy next and treefy ready say so.
--json: as treefy doubts gives one, its lines where they were said.
Also: treefy doubt <place> <why> adds one, treefy doubt --drop <id> deletes one, and with no words it lists the change's.`,
  writes: (words) =>
    changes(words) ||
    has(words.slice(0, 1), "--drop") ||
    (words.length > 0 && words[0] !== "get" && words[0] !== "--json"),
  async run(words, ctx) {
    const [verb, after] = verbIn(words, ["get", "add", "set", "delete"]);
    if (!verb) {
      if (words[0] === "--json") {
        return doubts.run(words, ctx);
      }
      // Only a leading --drop is an option: the words after the place are why, quoted or not, whatever they look like
      const drop =
        words[0] === "--drop"
          ? words[1]
          : /^--drop=(.*)$/.exec(words[0] ?? "")?.[1];
      const [place, ...why] = drop === undefined ? words : [];
      return drop
        ? dropOf(ctx.dir, drop)
        : doubtOf(ctx.dir, place, place && why.join(" "));
    }
    const {
      values: v,
      rest: [id, why],
    } = read(
      after,
      { at: { type: "string" } },
      verb === "add" || verb === "set" ? 2 : 1
    );
    if (!id || (v.at !== undefined && verb !== "set")) {
      return misused();
    }
    if (verb === "add") {
      const done = await addDoubt(ctx.dir, id, await wordsOf(ctx, why));
      return show(v.json, asRead(done.doubt), () => saved(done));
    }
    const { store } = await home(io, ctx.dir);
    const was = doubtsOf(store).find((d) => d.id === id);
    if (!was) {
      throw new Error(`no doubt ${id}: treefy doubts lists the change's`);
    }
    if (verb === "get") {
      return show(v.json, asRead(was), () => `${line(asRead(was))}\n`);
    }
    if (verb === "delete") {
      const said = await dropOf(ctx.dir, id);
      return show(v.json, asRead(was), () => said);
    }
    const words_ =
      why === undefined && v.at !== undefined
        ? was.why
        : (await wordsOf(ctx, why)).trim();
    if (!words_) {
      throw new Error("a doubt says why: treefy doubt delete takes it away");
    }
    const now: Doubt = {
      ...was,
      ...(v.at !== undefined && (await placeAt(ctx.dir, v.at))),
      why: words_,
    };
    changeDoubt(store, id, () => now);
    return show(v.json, asRead(now), () => `Changed the doubt ${id}.\n`);
  },
};
