import { label, nodes, parse } from "../../../packages/core/src";
import type { Doubted, Hunk, Naming, Review } from "../../../packages/core/src";

// No Node imports and the core by its path: the web UI imports this too, and the mod, which Claude Code loads with no packages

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

/**
 * A review as Markdown: each flow's tree diff and changed sections, the flags, the repos its links lead into that aren't linked
 * (`toLink`, each by its name with the docs those links are in) with the command that links each, and the code changes with the
 * nodes that explain them.
 */
export function reviewMarkdown(
  r: Review,
  since: string,
  toLink: ReadonlyMap<string, readonly string[]> = new Map()
) {
  const t = r.target;
  const what =
    t.kind === "branch"
      ? `the branch ${t.name}`
      : t.kind === "worktree"
        ? `the uncommitted changes in ${t.path}`
        : `the commit ${t.rev}`;
  const out = [
    `Review of ${what}, since ${since}`,
    "",
    ...flows(r, "##"),
    ...flagged(r),
    ...(toLink.size
      ? [
          "## Repos to link",
          "",
          "These tree docs link into repos not linked to this project, so those links name nothing here. Link each to its folder on this machine, found beside this repo or among its workspace's submodules, never a guessed path; then review again:",
          "",
          ...[...toLink].map(
            ([repo, docs]) =>
              `- ${repo}, from ${docs.join(", ")}: treefy link ${repo} <its folder>`
          ),
          "",
        ]
      : []),
    "## Code",
    "",
  ];
  const names = new Map(
    r.docs.map((d) => [
      d.path,
      new Map(nodes(parse(d.tree)).map(([id, n]) => [id, label(n)])),
    ])
  );
  for (const f of r.files) {
    out.push(`- ${f.path} (${f.status}${f.from ? ` from ${f.from}` : ""})`);
    const units = f.hunks.length
      ? f.hunks.map((h, i) => [i, header(h)] as const)
      : ([
          [
            -1,
            f.unread
              ? `not read: ${f.unread}`
              : f.binary
                ? "binary"
                : "no lines",
          ],
        ] as const);
    for (const [i, head] of units) {
      const links = r.links
        .filter((l) => l.file === f.path && l.hunk === i)
        .map(
          (l) =>
            `${l.doc} › ${names.get(l.doc)?.get(l.node) ?? l.node} (${l.ref})`
        );
      out.push(`  - ${head}${links.length ? ` → ${links.join("; ")}` : ""}`);
    }
  }
  return `${out.join("\n")}\n`;
}

/** Tree docs as an agent reads them: each with its title, then the nodes that name the files asked about and the references that do. */
export const docsMarkdown = (found: Naming[]) =>
  found
    .flatMap((d) => [
      `${d.path}: ${d.title}`,
      ...d.nodes.map(
        (n) =>
          `- ${n.label} (${n.refs.join(", ")})${n.must ? ", must read" : ""}`
      ),
    ])
    .map((l) => `${l}\n`)
    .join("");
