import type { Verdict } from "@treefy/core";

import type { Note } from "../../types";

/** The setting "Send my verdict to GitHub": ask each time (the default), always, or never. */
export type SendVerdict = "ask" | "always" | "never";

/**
 * What a verdict given here does on GitHub, for a PR's change: asked first (the default), sent at once, or nothing; always still asks
 * when Request changes has no words to send, as GitHub needs them; a verdict taken back sends nothing, a review once sent staying.
 */
export const onGitHub = (
  setting: SendVerdict,
  kind: Verdict["kind"] | undefined,
  words: string
): "ask" | "send" | "none" =>
  !kind || setting === "never"
    ? "none"
    : setting === "ask" || (kind === "changes" && !words.trim())
      ? "ask"
      : "send";

/**
 * Request changes' words: the session's open notes on the change, must-fixes first, each a line of its own, its lines kept; not the
 * app's own asks to your agent (a pre-review, a tour, a setup, a PR body, code to explain), each of which names the treefy skill.
 */
export const wordsOf = (notes: readonly Note[], entry: string) =>
  notes
    .filter(
      (n) =>
        n.entry === entry &&
        !n.resolved &&
        n.text.trim() &&
        !n.text.includes("the treefy skill")
    )
    .sort(
      (a, b) =>
        Number(b.kind === "must-fix") - Number(a.kind === "must-fix") ||
        a.created.localeCompare(b.created)
    )
    .map((n) => `- ${n.text.trim().split("\n").join("\n  ")}`)
    .join("\n");

/** The files that turned Viewed since `before` (every change of each checked), and those that turned back. */
export const viewedTurns = (
  before: ReadonlySet<string>,
  after: ReadonlySet<string>
) => [
  ...[...after]
    .filter((p) => !before.has(p))
    .map((path) => ({ path, viewed: true })),
  ...[...before]
    .filter((p) => !after.has(p))
    .map((path) => ({ path, viewed: false })),
];
