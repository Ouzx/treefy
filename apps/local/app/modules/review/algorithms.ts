import type { Node, Span } from "@treefy/core";

import type { DocView } from "../../shared/derive";
import type { Joined } from "./one";

/** A function a node names, as its reference writes it. */
export interface Fn {
  path: string;
  symbol: string;
}
/** An algorithm as a doc has it (ADR-164): the function its first node names, and its cases, the nodes under that, each as deep as it is. */
export interface Algo {
  fns: readonly Fn[];
  cases: readonly { id: string; depth: number }[];
}

/** The code a node names on its line and in its notes, and whether it leads elsewhere, to another doc or node: a cross-link, after `←`, only says where more is. */
function names({ spans, notes }: Node) {
  const code: { path: string; symbol?: string }[] = [];
  let away = false;
  const read = (list: readonly Span[], see = false) => {
    for (const s of list) {
      if ("spans" in s) {
        read(s.spans, see || s.kind === "xref");
      } else if (s.kind === "wikilink") {
        away ||= !see;
      } else if ((s.kind === "code" || s.kind === "coderef") && s.path) {
        code.push({ path: s.path, symbol: s.symbol });
      }
    }
  };
  read(spans);
  notes.forEach((n) => read(n.spans));
  return { code, away };
}

/** The most cases read as one: past that no one reads it whole, and each is a node by itself. */
const MOST = 60;
const algosBy = new WeakMap<DocView, ReadonlyMap<string, Algo>>();
/**
 * The algorithms of a doc, each by the id of the node that names its function: one with as much under it that names no code of its own,
 * or the same function, as names other code, or more: where most name other code, those are a flow's steps; or with a case that names its
 * part. A case under a case is one too; a node that names other code is a node by itself, with what's under it. A symbol of a line or two
 * is no algorithm.
 */
export function algosOf(
  v: DocView,
  roots: readonly Joined[]
): ReadonlyMap<string, Algo> {
  const had = algosBy.get(v);
  if (had) {
    return had;
  }
  const out = new Map<string, Algo>();
  const fnsOf = (x: Joined): Fn[] =>
    names(x.n).code.flatMap(({ path, symbol }) => {
      const at = v.links
        .get(x.id)
        ?.find(
          (l) => l.by === "symbol" && l.ref === `${path}#${symbol}`
        )?.lines;
      return symbol && !(at && at.last - at.first < 2)
        ? [{ path, symbol }]
        : [];
    });
  const isCase = (x: Joined, fns: readonly Fn[]) => {
    const { code, away } = names(x.n);
    return (
      !away &&
      code.every((c) =>
        fns.some((f) => f.path === c.path && f.symbol === c.symbol)
      )
    );
  };
  const walk = (list: readonly Joined[]) => {
    for (const x of list) {
      const fns = x.kids.length ? fnsOf(x) : [];
      const own = x.kids.filter((k) => fns.length > 0 && isCase(k, fns));
      if (
        (own.length > 0 && own.length * 2 >= x.kids.length) ||
        own.some((k) => v.parts.has(k.id))
      ) {
        const cases: { id: string; depth: number }[] = [];
        const others: Joined[] = [];
        const gather = (kids: readonly Joined[], depth: number) => {
          for (const k of kids) {
            if (isCase(k, fns)) {
              cases.push({ id: k.id, depth });
              gather(k.kids, depth + 1);
            } else {
              others.push(k);
            }
          }
        };
        gather(x.kids, 0);
        if (cases.length <= MOST) {
          out.set(x.id, { fns, cases });
        }
        walk(cases.length <= MOST ? others : x.kids);
      } else {
        walk(x.kids);
      }
    }
  };
  walk(roots);
  algosBy.set(v, out);
  return out;
}
