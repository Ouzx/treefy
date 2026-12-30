import {
  flagged,
  flows,
  header,
  label,
  modeSaid,
  mustRead,
  nodes,
  parse,
} from "@treefy/core";
import type { Naming, Review } from "@treefy/core";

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
  const must = new Map(
    r.docs.map((d) => [d.path, mustRead(parse(d.tree), d.pairs)])
  );
  const by = Map.groupBy(r.links, (l) => `${l.file}\0${l.hunk}`);
  for (const f of r.files) {
    out.push(
      `- ${f.path} (${[`${f.status}${f.from ? ` from ${f.from}` : ""}`, modeSaid(f)].filter(Boolean).join(", ")})`
    );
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
      const links = (by.get(`${f.path}\0${i}`) ?? []).map(
        (l) =>
          `${l.doc} › ${names.get(l.doc)?.get(l.node) ?? l.node} (${l.ref})${must.get(l.doc)?.has(l.node) ? ", must read" : ""}`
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
