import { placeText, plural, repoIn } from "@treefy/core";
import type { Verdict } from "@treefy/core";

import type { Anchor, Note } from "../../types";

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

/** The app's own asks from before they said so themselves (`ask`), still in a session's file: by their words. */
const OLD_ASK =
  /as the treefy skill(?:'s| says)|^Arrange the merge order\. `treefy order`/;

/** The repo a place is in, by its file, doc or PR; none for one that names none. */
const placeRepo = (a: Anchor, repos: readonly string[]) => {
  const path = a.file ?? a.doc;
  return path === undefined
    ? a.pr?.split(":").slice(1, -1).join(":")
    : (repoIn(repos, path) ?? "");
};

/** A text no fence in it ends early. */
const fenced = (text: string) => {
  const most = Math.max(2, ...(text.match(/`+/g) ?? []).map((t) => t.length));
  const fence = "`".repeat(most + 1);
  return `${fence}\n${text}\n${fence}`;
};

/**
 * What Request changes says on the PR of one of a change's repos (`repo`, of all the project's `repos`): the session's open notes on the
 * change, must-fixes first, each with its places as that repo names them, its words, and how the lines should read where it suggests
 * that. A note on another repo alone is that one's, never told here; one on none is every PR's. An FYI and a BTW are asides to your
 * agent, and so is what the app itself asked it: no one's changes to request. An image can't go along, so it's said there is one.
 */
export const wordsOf = (
  notes: readonly Note[],
  entry: string,
  repo = "",
  repos: readonly string[] = [""]
) =>
  notes
    .filter(
      (n) =>
        n.entry === entry &&
        !n.resolved &&
        !n.ask &&
        !OLD_ASK.test(n.text) &&
        n.kind !== "fyi" &&
        n.kind !== "btw" &&
        (n.text.trim() || n.suggest || n.images?.length)
    )
    .sort(
      (a, b) =>
        Number(b.kind === "must-fix") - Number(a.kind === "must-fix") ||
        a.created.localeCompare(b.created)
    )
    .flatMap((n) => {
      const all = [n.at, ...(n.refs ?? [])];
      const of = all.map((a) => placeRepo(a, repos));
      if (of.some((r) => r !== undefined) && !of.includes(repo)) {
        return [];
      }
      const own = (path?: string) =>
        repo && path ? path.slice(repo.length + 1) : path;
      const at = all.flatMap((a, i) => {
        const { pr: _, ...rest } = a;
        const said =
          of[i] === repo
            ? placeText({ ...rest, doc: own(a.doc), file: own(a.file) })
            : "";
        // A place in the PR's description is no code, and names no file to run into the words
        return said ? [a.text ? said : `\`${said.replaceAll("`", "'")}\``] : [];
      });
      const images = n.images?.length;
      const fix = of[0] === repo && n.suggest;
      const text = [
        `${at.length ? `${at.join(", ")}: ` : ""}${n.text.trim()}`.trim(),
        ...(fix ? [`Suggested instead:\n${fenced(fix.to)}`] : []),
        ...(images ? [`(${plural(images, "image")} not sent along)`] : []),
      ].join("\n\n");
      return [`- ${text.replaceAll(/\n(?!\n|$)/g, "\n  ")}`];
    })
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
