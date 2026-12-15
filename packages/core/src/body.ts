import type { Hunk } from "./git";
import type { Doubted } from "./notes";
import type { Review } from "./review/types";

// A PR body, pure text: the CLI writes it and checks it, the app shows it and reads its answers back

/** Lines in a `diff` block, fenced with more backticks than any fence inside them, which could close it otherwise. */
const fenced = (lines: string[]) => {
  const ticks = "`".repeat(
    Math.max(2, ...lines.map((l) => /^. {0,3}(`+)/.exec(l)?.[1]?.length ?? 0)) +
      1
  );
  return [`${ticks}diff`, ...lines, ticks];
};

/** A hunk's header as git writes it: a count of 1 left out. */
export const header = (h: Hunk) =>
  `@@ -${h.old}${h.oldLines === 1 ? "" : `,${h.oldLines}`} +${h.new}${h.newLines === 1 ? "" : `,${h.newLines}`} @@`;

export const WORD = { "+": "added", "-": "removed", "~": "changed" } as const;

/** Text a PR body shows outside code: an @ split from its name by a comment, so a title or a label in a doc mentions no one on GitHub (it decodes &#64; first). Code spans stay as written. */
export const quiet = (text: string) =>
  text.replaceAll(/(`[^`]*`)|@/g, (_, code?: string) => code ?? "@<!-- -->");

/** Each tree doc a review shows, under a heading of `level`: its tree diff, then each section that changed. `q` writes the words outside code. */
export const flows = (r: Review, level: string, q = (x: string) => x) =>
  r.docs.flatMap((d) => [
    `${level} ${q(`${d.path}: ${d.title}`)} (${d.status}${d.from ? ` from ${q(d.from)}` : ""})`,
    "",
    d.tree.trimEnd(),
    "",
    ...d.sections.flatMap((s) =>
      s.change
        ? [
            `#### ${q(s.heading) || "(under the tree)"} (${WORD[s.change]})`,
            "",
            ...fenced(s.lines),
            "",
          ]
        : []
    ),
  ]);

/** The flags, one a line: a PR body answers each after an arrow. */
export const flagged = (r: Review, q = (x: string) => x) => [
  "## Flags",
  "",
  ...(r.flags.length ? r.flags.map((f) => `- ${q(f.text)}`) : ["None."]),
  "",
];

/** Where the agent was unsure, one a line: its place and why. */
const doubted = (list: Doubted[]) =>
  list.length
    ? [
        "## Doubts",
        "",
        ...list.map(
          ({ file, lines: [a, b], doubt }) =>
            `- \`${file}:${b > a ? `${a}-${b}` : a}\`: ${quiet(doubt.why)}`
        ),
        "",
      ]
    : [];

/**
 * A PR body's parts: the flows under `## Flow` (none when the change touches no flow), the flags to answer, the doubts it holds,
 * and the heading `treefy files` writes under.
 */
export const body = (r: Review, doubts: Doubted[] = []) =>
  `${[...(r.docs.length ? ["## Flow", "", ...flows(r, "###", quiet)] : []), ...flagged(r, quiet), ...doubted(doubts), "## Changed files"].join("\n")}\n`;

/** Each flag's answer a PR body gives, by the flag's text: a line of it, `- <flag> → <answer>`, the flag written as the body writes it. */
export const answered = (r: Review, body: string) => {
  const lines = body.split("\n");
  return Object.fromEntries(
    r.flags.flatMap((f) => {
      const head = `- ${quiet(f.text)} → `;
      const said = lines
        .find((l) => l.startsWith(head) && l.slice(head.length).trim())
        ?.slice(head.length)
        .trim();
      return said ? [[f.text, said]] : [];
    })
  );
};

/** The flags a PR body leaves unanswered (`answered`). */
export const unanswered = (r: Review, body: string) => {
  const said = answered(r, body);
  return r.flags.filter((f) => !said[f.text]);
};
