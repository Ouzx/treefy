import type { Hunk } from "../git";
import type { Diff } from "../parse";
import { symbolLines } from "../symbols";
import type { Loaded } from "./load";
import { resolve } from "./paths";
import type { Ref } from "./refs";
import type { DocChange, Link } from "./types";

/** The line numbers a hunk adds ('+', in the file after) and removes ('-', in the file before). */
export function touched(h: Hunk): Record<Diff, number[]> {
  const out: Record<Diff, number[]> = { "+": [], "-": [] };
  let [o, n] = [h.old, h.new];
  for (const l of h.lines) {
    if (l[0] === "+") {
      out["+"].push(n++);
    } else if (l[0] === "-") {
      out["-"].push(o++);
    } else if (l[0] === " ") {
      (o++, n++);
    }
  }
  return out;
}

/** Each hunk to the nodes whose symbol it changes, else to the nodes that name its whole file or a line in it. */
export async function linksOf({
  p,
  at,
  files,
  docs,
  code,
  out,
}: Loaded): Promise<Link[]> {
  const links: Link[] = [];
  // A reference's file, found once per version and path: a short path is checked against every file
  const found = new Map<string, string[]>();
  const named = (side: Diff, doc: string, path: string) => {
    const key = `${side}${doc}\0${path}`;
    if (!found.has(key)) {
      found.set(key, resolve(files[side], doc, path));
    }
    return found.get(key)!;
  };
  const symbols = new Map<string, Promise<[number, number] | undefined>>();
  const range = (side: Diff, path: string, symbol: string) => {
    const key = `${side}${path}#${symbol}`;
    if (!symbols.has(key)) {
      symbols.set(
        key,
        at(side === "+" ? p.head : p.base, path).then((text) =>
          text === undefined ? undefined : symbolLines(text, symbol)
        )
      );
    }
    return symbols.get(key)!;
  };
  // Each reference that names one file, found once, by its side and that file, in the order the docs give them (`n`): a file's
  // hunks walk only the references that name it
  const byFile = new Map<
    string,
    { n: number; doc: DocChange; id: string; r: Ref; side: Diff }[]
  >();
  let n = 0;
  for (const { doc, all, refs } of docs) {
    for (const [id] of all) {
      for (const r of refs.get(id)!) {
        if (!r.path) {
          continue;
        }
        for (const side of r.sides) {
          // Before the change, a renamed doc's references are read from its old folder
          const hit = named(
            side,
            side === "-" ? (doc.from ?? doc.path) : doc.path,
            r.path
          );
          if (hit.length === 1) {
            const key = `${side}${hit[0]}`;
            byFile.set(key, byFile.get(key) ?? []);
            byFile.get(key)!.push({ n: n++, doc, id, r, side });
          }
        }
      }
    }
  }
  const pathsOf = (
    f: (typeof code)[number]
  ): Record<Diff, string | undefined> => ({
    "+": f.status === "deleted" ? undefined : f.path,
    "-": f.status === "added" ? undefined : (f.from ?? f.path),
  });
  // The symbols the hunks below are held against, asked for together, so their files are read by one git
  for (const f of code.filter((x) => x.hunks.length)) {
    for (const [side, path] of Object.entries(pathsOf(f)) as [
      Diff,
      string | undefined,
    ][]) {
      for (const { r } of path ? (byFile.get(`${side}${path}`) ?? []) : []) {
        if (r.symbol) {
          // Waited for below, which says why one failed
          range(side, path!, r.symbol).catch(() => {});
        }
      }
    }
  }
  for (const f of code) {
    const paths = pathsOf(f);
    const units = f.hunks.length
      ? f.hunks.map((h, i) => [i, touched(h)] as const)
      : ([[-1, undefined]] as const);
    const mine = (["+", "-"] as const)
      .flatMap((side) =>
        paths[side] ? (byFile.get(`${side}${paths[side]}`) ?? []) : []
      )
      .sort((a, b) => a.n - b.n);
    for (const [hunk, lines] of units) {
      const bySymbol: Link[] = [];
      const byPath: Link[] = [];
      for (const { doc, id, r, side } of mine) {
        const link: Link = {
          file: out(f.path),
          hunk,
          doc: out(doc.path),
          node: id,
          ref: r.text,
          by: "path",
        };
        if (!r.symbol || !lines) {
          byPath.push(link);
        } else {
          const span = await range(side, paths[side]!, r.symbol);
          if (span && lines[side].some((l) => l >= span[0] && l <= span[1])) {
            bySymbol.push({
              ...link,
              by: "symbol",
              lines: { side, first: span[0], last: span[1] },
            });
          }
        }
      }
      const seen = new Set<string>();
      for (const l of bySymbol.length ? bySymbol : byPath) {
        const key = `${l.doc}#${l.node}`;
        if (!seen.has(key)) {
          (seen.add(key), links.push(l));
        }
      }
    }
  }
  return links;
}
