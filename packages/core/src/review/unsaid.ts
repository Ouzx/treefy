import type { FileChange } from "../git";
import { namesOf } from "../nodes";
import type { Tour } from "../notes";
import { parse } from "../parse";
import { isTest } from "./needless";
import type { Review } from "./types";

/**
 * The changed code files a pre-review says nothing of (ADR-177), in the change's order: neither named by a step, nor explained by a node one
 * is on, or by one under it. A clean pre-review reads as if all of the change had been read, and it's of the places it names. What needs no
 * node, tests and the like, is left out, as are the docs, which their nodes are read by.
 */
export function unsaid(
  r: Pick<Review, "docs" | "files" | "links" | "needless">,
  pre: Pick<Tour, "steps">
): FileChange[] {
  const ids = new Map(
    r.docs.map((d) => [
      d.path,
      new Map([...namesOf(parse(d.tree))].map(([id, name]) => [name, id])),
    ])
  );
  const at = pre.steps.flatMap(({ at: { doc, node } }) =>
    doc === undefined
      ? []
      : [{ doc, id: node === undefined ? "" : ids.get(doc)?.get(node) }]
  );
  const said = new Set(
    r.links.flatMap((l) =>
      at.some(
        ({ doc, id }) =>
          doc === l.doc &&
          (id === "" ||
            (id !== undefined &&
              (l.node === id || l.node.startsWith(`${id}.`))))
      )
        ? [l.file]
        : []
    )
  );
  const paths = r.files.map((f) => f.path);
  // By its whole path, else by the end of one, as a repo inside a workspace names its own
  const named = new Set(
    pre.steps.flatMap(({ at: { file } }) =>
      file === undefined || paths.includes(file)
        ? (file ?? [])
        : paths.filter((p) => p.endsWith(`/${file}`))
    )
  );
  const free = new Map(r.needless?.map((n) => [n.file, n.hunks.length]));
  return r.files.filter(
    (f) =>
      !/\.md$/i.test(f.path) &&
      !isTest(f.path) &&
      !said.has(f.path) &&
      !named.has(f.path) &&
      (free.get(f.path) ?? 0) < Math.max(1, f.hunks.length)
  );
}
