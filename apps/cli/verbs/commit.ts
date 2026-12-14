import { readFileSync } from "node:fs";

import { review } from "@treefy/core";
import type { Flag } from "@treefy/core";
import { io } from "@treefy/local/shared/io";

import { git, linkedAt, topOf } from "../shared/repo";

/** A flag's place, as its words name it before their first ": ": the file no node explains, else the doc and its node. */
export const placeOf = (f: Flag) =>
  f.kind === "unexplained" ? f.file : f.text.split(": ")[0]!;

/** A commit message's "Flags answered:" paragraph: its lines after that line, up to the first blank one. */
export function answeredIn(message: string) {
  const lines = message.split("\n");
  const at = lines.findIndex((l) => /^Flags answered:\s*$/.test(l.trim()));
  if (at === -1) {
    return [];
  }
  const end = lines.findIndex((l, i) => i > at && !l.trim());
  return lines.slice(at + 1, end === -1 ? undefined : end);
}

/**
 * Whether a line of that paragraph answers a flag: it names the flag's place; a doc's node, by its doc and its label's words before
 * " · " too, so "docs/decisions.md › ADR-079, ADR-083" answers each.
 */
export function answers(lines: readonly string[], f: Flag) {
  const place = placeOf(f);
  const [doc, label] = place.split(" › ");
  const key = label?.split(" · ")[0];
  return lines.some(
    (l) =>
      l.includes(place) ||
      (key !== undefined && l.includes(`${doc} ›`) && l.includes(key))
  );
}

/**
 * The flags of what a commit holds left neither fixed nor answered (the commit-msg hook, `treefy check --commit <message file>`):
 * the uncommitted changes reviewed, their flags on the files staged, each not answered in the message. A merge's commit brings what
 * was reviewed where it was made, and is let through.
 */
export async function commitFlags(dir: string, messageFile: string) {
  const root = topOf(dir);
  let merging = "";
  try {
    merging = git("-C", root, "rev-parse", "-q", "--verify", "MERGE_HEAD");
  } catch {}
  if (merging.trim()) {
    return [];
  }
  const staged = new Set(
    git("-C", root, "diff", "--cached", "--name-only", "-z")
      .split("\0")
      .filter(Boolean)
  );
  if (!staged.size) {
    return [];
  }
  const r = await review(
    io,
    root,
    { kind: "worktree", path: root },
    await linkedAt(root)
  );
  const lines = answeredIn(readFileSync(messageFile, "utf-8"));
  return r.flags.filter(
    (f) => staged.has("file" in f ? f.file : f.doc) && !answers(lines, f)
  );
}
