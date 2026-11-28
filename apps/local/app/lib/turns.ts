import type { Review } from "@treefy/core";

import type { Note } from "../types";
import { hash } from "./marks";
import { plural } from "./util";

/** Whose move a change waits on: yours, the agent's, or nobody's once you approved it. */
export type Turn = "yours" | "agent" | "done";
/** What you said of a change, at the revision you said it: approved, or changes requested. */
export interface Verdict {
  kind: "approved" | "changes";
  rev: string;
  at: string;
}
/** When you last looked at a change, and at what revision. */
export interface Seen {
  rev: string;
  at: string;
}

/** The revision a change is at: a branch's or a commit's head commits, or a hash of what a worktree changed, new as soon as it changes. */
export const revOf = (r: Review) =>
  r.target.kind === "worktree"
    ? `w:${hash(JSON.stringify(r.files))}`
    : r.repos.map((x) => x.head).join(",");

/**
 * A change's state and whose turn it is, from its revision, the notes on it in the session shown, when you last looked and what you
 * said of it. Changes requested while a must-fix is open or you asked for them, approved at the revision you approved. Your turn when
 * it changed or the agent answered since you looked, or nothing waits on the agent; the agent's while a must-fix is open.
 */
export function turnOf({
  rev,
  notes,
  seen,
  verdict,
}: {
  rev: string;
  notes: readonly Note[];
  seen?: Seen;
  verdict?: Verdict;
}): { state?: "approved" | "changes"; turn: Turn; why: string } {
  const must = notes.filter((n) => n.kind === "must-fix" && !n.resolved).length;
  const state: "approved" | "changes" | undefined =
    must || verdict?.kind === "changes"
      ? "changes"
      : verdict?.kind === "approved" && verdict.rev === rev
        ? "approved"
        : undefined;
  const out = (turn: Turn, why: string) => ({
    ...(state && { state }),
    turn,
    why,
  });
  if (!seen) {
    return out("yours", "not reviewed yet");
  }
  if (seen.rev !== rev) {
    return out("yours", "new changes since you looked");
  }
  const answers = notes.filter(
    (n) => n.resolved && Date.parse(n.resolved) > Date.parse(seen.at)
  ).length;
  if (answers) {
    return out("yours", `${plural(answers, "answer")} since you looked`);
  }
  if (must) {
    return out("agent", `${plural(must, "must-fix", "must-fixes")} open`);
  }
  if (state === "changes") {
    return out("agent", "changes requested");
  }
  if (state === "approved") {
    return out("done", "approved");
  }
  return out("yours", "waiting on your review");
}
