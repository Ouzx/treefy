import { namesOf } from "@treefy/core";
import type { Link, Review } from "@treefy/core";

import { docView } from "../../shared/derive";
import type { Peeked } from "../../shared/named";

const long = ({ lines }: Link) =>
  lines ? lines.last - lines.first : Number.MAX_SAFE_INTEGER;

/**
 * The node that explains a line of a change, for the peek to show beside it: of those the review ties to the change, the one that names
 * the least around the line, a symbol that holds it before a whole file; none where no node explains it. A node the change took away is
 * read in its doc as it was.
 */
export function whyOf(
  review: Review,
  entry: string,
  { file, hunk }: { file?: string; hunk?: number },
  line?: number,
  gone = false
): Extract<Peeked, { doc: string }> | undefined {
  const side = gone ? "-" : "+";
  const its = review.links.filter((l) => l.file === file && l.hunk === hunk);
  const holds = ({ lines }: Link) =>
    line !== undefined &&
    lines?.side === side &&
    lines.first <= line &&
    line <= lines.last;
  // Around the line, the nearest; else the file's own node, before one of a symbol that is elsewhere in the change
  const [link] = [
    ...its.filter(holds).sort((a, b) => long(a) - long(b)),
    ...its.filter((l) => l.by === "path"),
    ...its,
  ];
  const doc = review.docs.find((d) => d.path === link?.doc);
  if (!link || !doc) {
    return undefined;
  }
  const { m } = docView(review, doc);
  return {
    doc: doc.path,
    node: namesOf(m.tree).get(link.node),
    at: { entry, side: m.byId.get(link.node)?.diff === "-" ? "base" : "head" },
  };
}
