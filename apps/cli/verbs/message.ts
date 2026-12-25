import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { idOf } from "@treefy/core";
import {
  dropFile,
  message as messageIn,
  saveMessage,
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
import { changeAt } from "../shared/repo";

/** The review message a word's change has, refused when it has none. */
async function savedAt(dir: string, word?: string) {
  const { store, target } = await changeAt(dir, word);
  const entry = idOf(target);
  const saved = messageIn(store, entry);
  if (!saved) {
    throw new Error(
      `no review message for ${entry}: write one with treefy message set, the message on stdin`
    );
  }
  return { store, entry, saved };
}

/**
 * The review message a word's change has, as Markdown; given Markdown, that one saved instead (round 17): what the agent tells the
 * person reviewing in treefy, shown in Review's PR view in place of the PR's own description.
 */
export async function messageOf(dir: string, word?: string, md?: string) {
  if (md === undefined) {
    return `${(await savedAt(dir, word)).saved.text}\n`;
  }
  const { store, target } = await changeAt(dir, word);
  const entry = idOf(target);
  const text = md.trim();
  if (!text) {
    throw new Error(
      "the review message is empty: write what the reviewer should know, as Markdown"
    );
  }
  saveMessage(store, { entry, text, written: new Date().toISOString() });
  return `Saved the review message for ${entry}.`;
}

export const message: Command = {
  name: "message",
  does: "what you tell the reviewer first, shown in the app in place of the PR's description",
  use: [
    "message [<change>] [--json]",
    "message get [--of <change>] [--json]",
    "message set [<message> | -] [--of <change>]",
    "message delete [--of <change>]",
    "message [<change>] --write (<file> | -)",
  ],
  more: "Markdown, a few short paragraphs: where to start, what is risky, what you weren't sure of. It never goes to GitHub.\n--json: entry, text, written.",
  writes: (words) => changes(words) || has(words, "--write"),
  async run(words, ctx) {
    const [verb, after] = verbIn(words, ["get", "set", "delete"]);
    const {
      values: v,
      rest: [given],
    } = read(after, { of: { type: "string" }, write: { type: "string" } });
    if (verb === "set") {
      const said = await messageOf(ctx.dir, v.of, await wordsOf(ctx, given));
      const { saved } = await savedAt(ctx.dir, v.of);
      return show(v.json, saved, () => `${said}\n`);
    }
    if (verb === "delete") {
      if (given) {
        return misused();
      }
      const { store, entry, saved } = await savedAt(ctx.dir, v.of);
      dropFile(store, entry, "messages");
      return show(
        v.json,
        saved,
        () => `Deleted the review message for ${entry}.\n`
      );
    }
    if (verb && (given || v.write !== undefined)) {
      return misused();
    }
    if (v.write !== undefined) {
      // One written prints nothing, as a tour does
      await messageOf(
        ctx.dir,
        given,
        v.write === "-"
          ? await ctx.stdin()
          : readFileSync(resolve(ctx.dir, v.write), "utf-8")
      );
      return "";
    }
    const { saved } = await savedAt(ctx.dir, given ?? v.of);
    return show(v.json, saved, () => `${saved.text}\n`);
  },
};
