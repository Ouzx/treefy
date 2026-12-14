import { doubtsIn, kindWord, review } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { active, doubts, notes } from "@treefy/local/shared/notes";

import { changeAt } from "../shared/repo";
import { readyOf } from "./ready";

/** One thing to do now: what it is, in a line, and the command that settles it; ready's, the line as `treefy ready` words it. */
export interface Step {
  kind: "note" | "doubt" | "ready";
  text: string;
  command?: string;
  /** What a ready line lists under it. */
  items?: string[];
}

/**
 * What to do now in the change where it runs, in one call, a step each with the command that settles it (ADR-115): the open notes of
 * the review session the app shows, the change's doubts, then what `treefy ready` lists, its notes on the change left out as said.
 */
export async function nextOf(dir: string, word?: string) {
  const { entry, left } = await readyOf(dir, word);
  const { root, store, target } = await changeAt(dir, word);
  const id = active(store);
  const steps: Step[] = (id ? notes(store, id) : [])
    .filter((n) => !n.resolved)
    .map((n) => ({
      kind: "note",
      text: `Note ${n.id}${n.kind ? ` (${kindWord(n.kind)})` : ""}: ${n.text.split("\n")[0]!.trim()}`,
      command: `treefy notes --resolve ${n.id} --reply "<what you did>"`,
    }));
  const files = (await review(io, root, target, linkedRepos(store))).files;
  for (const d of doubtsIn(files, doubts(store))) {
    const [a, b] = d.lines;
    steps.push({
      kind: "doubt",
      text: `Doubt ${d.doubt.id} at ${d.file}:${b > a ? `${a}-${b}` : a}: ${d.doubt.why}`,
      command: `settle it, then treefy doubt --drop ${d.doubt.id}`,
    });
  }
  // Ready's lines: each "- " a step, the "  - " under it its items; its open notes on the change were said above
  for (const line of left) {
    if (line.startsWith("  - ")) {
      steps.at(-1)?.items?.push(line.slice(4));
    } else {
      steps.push({ kind: "ready", text: line.slice(2), items: [] });
    }
  }
  return {
    entry,
    next: steps
      .filter(
        (s) => !(s.kind === "ready" && / open notes? on it: /.test(s.text))
      )
      .map(({ items, ...s }) => (items?.length ? { ...s, items } : s)),
  };
}

/** The steps as `treefy next` prints them: a line each, its command after an arrow, a ready step's items under it. */
export const nextText = (entry: string, next: readonly Step[]) =>
  next.length
    ? `${[
        `Next in ${entry}:`,
        ...next.flatMap((s) => [
          `- ${s.text}${s.command ? ` → ${s.command.startsWith("treefy ") ? `act on it, then ${s.command}` : s.command}` : ""}`,
          ...(s.items ?? []).map((x) => `  - ${x}`),
        ]),
      ].join("\n")}\n`
    : `Nothing to do now in ${entry}: no open note, no doubt, nothing left before it's ready.\n`;
