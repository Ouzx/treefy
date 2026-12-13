import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import { doubtsIn, idOf, review, targetOf } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { doubts, dropDoubt, home, saveDoubt } from "@treefy/local/shared/notes";

import { topOf } from "../shared/repo";

/**
 * The doubts the change here holds, as Markdown; given a place, `<file>:<first>[-<last>]` from this folder, and why, a doubt on
 * those lines saved instead, as the file reads now, and whether the change adds them yet.
 */
export async function doubtOf(dir: string, place?: string, why?: string) {
  const { root, store } = await home(io, dir);
  const target = await targetOf(io, topOf(dir));
  const files = async () => (await review(io, root, target)).files;
  if (place === undefined && why === undefined) {
    const list = doubtsIn(await files(), doubts(store));
    const at = ([a, b]: [number, number]) => (b > a ? `${a}-${b}` : `${a}`);
    return list.length
      ? `${[`Doubts in ${idOf(target)}:`, ...list.map((x) => `- ${x.doubt.id} ${x.file}:${at(x.lines)}: ${x.doubt.why}`)].join("\n")}\n`
      : `No doubts in ${idOf(target)}.\n`;
  }
  const [, path = "", a = "", b = a] =
    /^(.+?):(\d+)(?:-(\d+))?$/.exec(place ?? "") ?? [];
  if (!path || !why?.trim()) {
    throw new Error(
      "say where and why: treefy doubt <file>:<first>[-<last>] <why>"
    );
  }
  const top = topOf(dir);
  const file = relative(top, resolve(top, path)).replaceAll("\\", "/");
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
  const d = {
    id: randomUUID().slice(0, 8),
    file,
    line: first,
    lines: lines.slice(first - 1, last),
    why: why.trim(),
    created: new Date().toISOString(),
  };
  saveDoubt(store, d);
  const shown = doubtsIn(await files(), [d]).length > 0;
  return `Saved the doubt ${d.id}.${shown ? "" : " The change doesn't add those lines, so its review shows it once it does."}\n`;
}

/** Removes a doubt the agent has since settled. */
export async function dropOf(dir: string, id: string) {
  dropDoubt((await home(io, dir)).store, id);
  return `Dropped the doubt ${id}.\n`;
}
