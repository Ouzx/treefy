import type { Hunk, Review } from "@treefy/core";

// No Node imports: the web UI imports this too

/** Lines in a `diff` block, fenced with more backticks than any fence inside them, which could close it otherwise. */
export const fenced = (lines: string[]) => {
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

/** A PR body's parts: the flows under `## Flow` (none when the change touches no flow), the flags to answer, and the heading `treefy files` writes under. */
export const body = (r: Review) =>
  `${[...(r.docs.length ? ["## Flow", "", ...flows(r, "###", quiet)] : []), ...flagged(r, quiet), "## Changed files"].join("\n")}\n`;

/** The flags a PR body leaves unanswered: each must be a line of it, `- <flag> → <answer>`, the flag written as the body writes it. */
export const unanswered = (r: Review, body: string) => {
  const lines = body.split("\n");
  return r.flags.filter(
    (f) =>
      !lines.some(
        (l) =>
          l.startsWith(`- ${quiet(f.text)} → `) &&
          l.slice(quiet(f.text).length + 5).trim()
      )
  );
};
