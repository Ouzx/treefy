import { broken, catalog, factsOf, plural } from "@treefy/core";
import { io } from "@treefy/local/shared/io";

import { read, show } from "../shared/command";
import type { Command } from "../shared/command";
import { linkedAt, topOf } from "../shared/repo";

/** How the repo's tree docs stand, whatever changed: what the app's Overview says of them, and every reference and section that names nothing. */
async function healthOf(dir: string) {
  const top = topOf(dir);
  const cat = await catalog(io, top);
  const { byFile: _, loose, overlaps, ...facts } = factsOf(cat);
  return {
    docs: cat.flows.length,
    ...facts,
    roots: cat.roots ?? [],
    unreachable: loose.map((f) => f.path),
    overlaps: overlaps.map((f) => ({ doc: f.path, changes: f.variants })),
    broken: await broken(io, top, await linkedAt(top)),
  };
}
type Health = Awaited<ReturnType<typeof healthOf>>;

const inWords = (h: Health) =>
  [
    `${plural(h.docs, "tree doc")}, ${plural(h.nodes, "node")}, ${plural(h.refs, "code reference")} in ${plural(h.files, "file")}.`,
    h.rooted
      ? `${h.roots.join(", ")} ${h.roots.length > 1 ? "reach" : "reaches"} ${h.reached} of them.`
      : "No root tree, so nothing checks what can be reached: write docs/index.md, a node linking each doc, with treefy doc add.",
    ...(h.unreachable.length
      ? [
          "The root can't reach these: link each from a node, with treefy node set:",
          ...h.unreachable.map((d) => `- ${d}`),
        ]
      : []),
    ...(h.broken.length
      ? [
          "These name nothing: point each at what is there now, or take it out:",
          ...h.broken.map((f) => `- ${f.text}`),
        ]
      : []),
    ...(h.overlaps.length
      ? [
          "More than one change here writes these:",
          ...h.overlaps.map((o) => `- ${o.doc}: ${o.changes.join(", ")}`),
        ]
      : []),
    ...(h.rooted && !h.unreachable.length && !h.broken.length
      ? ["Every doc can be reached, and every reference holds."]
      : []),
    "",
  ].join("\n");

export const health: Command = {
  name: "health",
  does: "how all the docs stand: what the root can't reach, what names nothing, what two changes write",
  use: ["health [--json]"],
  async run(words, ctx) {
    const { values } = read(words, {}, 0);
    const h = await healthOf(ctx.dir);
    return show(values.json, h, () => inWords(h));
  },
};
