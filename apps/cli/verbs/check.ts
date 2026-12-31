import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { quiet, unanswered, wordsOf } from "@treefy/core";
import type { Flag } from "@treefy/core";

import { misused } from "../shared/command";
import type { Command } from "../shared/command";
import { commitFlags } from "./commit";
import { tooLong } from "./pr.write";
import { reviewHere } from "./review";

/** The unanswered flags treefy check lists, at most: past that, it's mostly files no node explains in a folder git should ignore. */
const SHOWN = 40;
const listed = (open: readonly Flag[], more = "") =>
  `${open
    .slice(0, SHOWN)
    .map((f) => `- ${quiet(f.text)}`)
    .join(
      "\n"
    )}${open.length > SHOWN ? `\n- …and ${open.length - SHOWN} more${more}` : ""}`;

/** The flags a PR's body leaves unanswered; of one still empty, the ones no answer is kept to, as treefy review --body would write it. */
export async function openIn(dir: string, body: string, word?: string) {
  const { r, kept } = await reviewHere(dir, word);
  return unanswered(r, body).filter((f) => body.trim() || !kept[f.text]);
}

export const check: Command = {
  name: "check",
  does: "whether a PR's body, or a commit's message, answers every flag; exit 1 when it doesn't",
  use: ["check (<body.md> | -) [<change>]", "check --commit <message file>"],
  more: `Exits 0 when it does, with nothing said but that words of yours are too many to read; the flags left, and exit 1, when it doesn't. A body answers a flag on its line, "- <flag> → <answer>", as treefy review --body writes it. A stacked PR's is checked for commit:<its base>..<its head>.
--commit is the commit-msg hook's: the flags of what's staged, each fixed, or answered in the message under a line "Flags answered:", a line each naming its place (a file, or a doc › node), then ": " and why.`,
  async run(words, ctx) {
    const [file, word, extra] = words;
    if (!file || extra !== undefined) {
      return misused();
    }
    if (file === "--commit") {
      const open = word
        ? await commitFlags(ctx.dir, resolve(ctx.dir, word))
        : misused();
      if (open.length) {
        throw new Error(
          `This commit leaves these flags neither fixed nor answered. Fix each, or answer it in the message: a "Flags answered:" paragraph, a line each naming its place (a file, or a doc › node), then ": " and why:\n${listed(open)}`
        );
      }
      return "";
    }
    const body =
      file === "-"
        ? await ctx.stdin()
        : readFileSync(resolve(ctx.dir, file), "utf-8");
    const open = await openIn(ctx.dir, body, word);
    if (open.length) {
      throw new Error(
        `${file} leaves these flags unanswered; answer each as "- <flag> → <answer>":\n${listed(
          open,
          "; many files no node explains often means a folder .gitignore should leave out"
        )}`
      );
    }
    const its = wordsOf(body);
    return its.sure ? tooLong(its.words) : "";
  },
};
