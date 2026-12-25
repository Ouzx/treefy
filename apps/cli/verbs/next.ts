import { doubtsIn, firstLine, kindWord, plural } from "@treefy/core";
import {
  active,
  doubts,
  forAgent,
  notes,
  sessions,
} from "@treefy/local/shared/notes";
import { branchesOf } from "@treefy/local/shared/tasks";

import { read, show } from "../shared/command";
import type { Command } from "../shared/command";
import { notYet } from "../shared/repo";
import { readyOf, waits } from "./ready";

/** One thing to do now: what it is, in a line, and the command that settles it; ready's, in its line, as `treefy ready` words it, and what would make it easier to read, a part. */
export interface Step {
  kind: "note" | "doubt" | "ready" | "part";
  text: string;
  command?: string;
  /** A note its agent replied to and left open: the person's to answer before the command. */
  waits?: true;
  /** What a ready line lists under it; a note's images, to open. */
  items?: string[];
}

/**
 * What to do now in the change where it runs, in one call, a step each with the command that settles it (ADR-115): the open notes on
 * the change, its task's other branches too, in whichever review session, and those on no change in the one the app shows; how many
 * there are on other changes, whose own agents have them; the change's doubts; then what `treefy ready` lists, its notes on the
 * change left out as said.
 */
export async function nextOf(dir: string, word?: string) {
  const { also, entry, left, store, top, unseen, whole } = await readyOf(
    dir,
    word
  );
  const shown = active(store);
  const own = new Set([
    entry,
    ...(entry.startsWith("branch:")
      ? branchesOf(store, entry.slice("branch:".length)).map(
          (b) => `branch:${b}`
        )
      : []),
    ...(word ? [] : [`worktree:${top}`]),
  ]);
  const open = sessions(store)
    .flatMap((s) => notes(store, s.id))
    .filter((n) => !n.resolved);
  const steps: Step[] = open
    .filter((n) => (n.entry ? own.has(n.entry) : n.session === shown))
    .map((n) => ({
      kind: "note",
      ...(waits(n) && { waits: true as const }),
      text: `Note ${n.id}${n.kind ? ` (${kindWord(n.kind)})` : ""}: ${firstLine(n)}`,
      command: `treefy note set ${n.id} --resolve --reply "<what you did>"`,
      items: forAgent(store, n).images?.map((path) => `Image to open: ${path}`),
    }));
  const others = open.filter(
    (n) => n.session === shown && n.entry && !own.has(n.entry)
  );
  if (others.length) {
    steps.push({
      kind: "note",
      text: `${plural(others.length, "open note")} on other changes`,
      command: "treefy notes lists them",
    });
  }
  for (const d of doubtsIn(whole.files, doubts(store))) {
    const [a, b] = d.lines;
    steps.push({
      kind: "doubt",
      text: `Doubt ${d.doubt.id} at ${d.file}:${b > a ? `${a}-${b}` : a}: ${d.doubt.why}`,
      command: `once you settle it, treefy doubt delete ${d.doubt.id}; what only the person can settle stays for them`,
    });
  }
  // Its open notes on the change were said above
  for (const { text, how, items } of left) {
    if (!/ open notes? on it$/.test(text)) {
      steps.push({
        kind: "ready",
        text: how ? `${text}: ${how}` : text,
        items,
      });
    }
  }
  for (const { text, how, items } of also) {
    steps.push({ kind: "part", text: `${text}: ${how}`, items });
  }
  return {
    entry,
    unseen,
    next: steps.map(({ items, ...s }) => (items?.length ? { ...s, items } : s)),
  };
}

/** The steps as `treefy next` prints them: a line each, its command after an arrow, a ready step's items under it. */
export const nextText = (entry: string, next: readonly Step[]) =>
  next.length
    ? `${[
        `Next in ${entry}:`,
        ...next.flatMap((s) => [
          `- ${s.text}${s.command ? ` → ${s.command.startsWith("treefy note set") ? `${s.waits ? "you replied, so wait for the person's word" : "act on it"}, then ${s.command}` : s.command}` : ""}`,
          ...(s.items ?? []).map((x) => `  - ${x}`),
        ]),
      ].join("\n")}\n`
    : `Nothing to do now in ${entry}: no open note, no doubt, nothing left before it's ready.\n`;

export const next: Command = {
  name: "next",
  does: "what to do now: the open notes, the doubts, then what ready lists, each with its command",
  use: ["next [<change>] [--json]"],
  more: "--json: entry (the change), and next, each step's kind (note, doubt, ready, or part: cases that don't say where they are in their function, which hold nothing back), text, command, items, and waits, true on a note you replied to and left open.",
  async run(words, ctx) {
    const { values, rest } = read(words, {});
    const { entry, next: steps, unseen } = await nextOf(ctx.dir, rest[0]);
    return show(
      values.json,
      { entry, next: steps },
      () => nextText(entry, steps) + notYet(unseen, "next")
    );
  },
};
