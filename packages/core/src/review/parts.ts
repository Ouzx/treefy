import type { FileChange } from "../git";
import type { Diff } from "../parse";
import { partLines, symbolLines } from "../symbols";
import { touched } from "./links";
import type { Loaded } from "./load";
import { resolve } from "./paths";
import { up } from "./refs";
import type { Ref } from "./refs";
import type { Part } from "./types";

type Doc = Loaded["docs"][number];
/** A place a part's words are in, or why there is none: "" where another flag says so. */
export type Placed =
  | { file: string; first: number; last: number }
  | { why: string };

/**
 * Finds the lines a part's words are in, in a version: in the functions and files its node names, else the nearest node above it that
 * names any. Exactly one place, or why not: a wrong pointer is worse than none.
 */
export async function placed(
  { p, at, files, out }: Loaded,
  { doc, refs }: Pick<Doc, "doc" | "refs">,
  id: string,
  words: string,
  side: Diff
): Promise<Placed> {
  const codeOf = (node: string) =>
    (refs.get(node) ?? []).filter((r) => r.path && r.sides.includes(side));
  const home = [id, ...up(id)].map(codeOf).find((l) => l.length) ?? [];
  const from = side === "-" ? (doc.from ?? doc.path) : doc.path;
  const within = async (r: Ref) => {
    const hit = resolve(files[side], from, r.path!);
    const text =
      hit.length === 1
        ? await at(side === "+" ? p.head : p.base, hit[0]!)
        : undefined;
    const span =
      text === undefined
        ? undefined
        : r.symbol
          ? symbolLines(text, r.symbol)
          : ([1, text.split("\n").length] as const);
    return span
      ? [
          {
            file: hit[0]!,
            name: `${r.symbol ? `${r.symbol} of ` : ""}${out(hit[0]!)}`,
            at: partLines(text!, words, span),
          },
        ]
      : [];
  };
  const places = (await Promise.all(home.map(within))).flat();
  if (!places.length) {
    // The code it's in, gone, is a flag of its own: said once
    return {
      why: home.length ? "" : "no code named here or above it to find it in",
    };
  }
  const found = new Map(
    places.flatMap(({ file, name, at: all }) =>
      all.map(([first, last]) => [
        `${file}:${first}`,
        { file, name, first, last },
      ])
    )
  );
  const [one, ...more] = [...found.values()];
  if (!one) {
    return { why: `not in ${places.map((x) => x.name).join(" or ")}` };
  }
  return more.length
    ? {
        why: `starts ${found.size} places in ${[...new Set([one, ...more].map((x) => x.name))].join(" and ")}, lines ${[
          one,
          ...more,
        ]
          .map((x) => x.first)
          .join(", ")
          .replace(/, (?=[^,]*$)/, " and ")}`,
      }
    : { file: one.file, first: one.first, last: one.last };
}

/** Whether a change adds or removes a line from one line to another of a file, as it is on a side. */
function changedIn(
  f: FileChange | undefined,
  side: Diff,
  first: number,
  last: number
) {
  return !!f?.hunks.some((h) => {
    if (touched(h)[side].some((l) => l >= first && l <= last)) {
      return true;
    }
    // What the other side alone has, by the line it stood before
    let n = side === "+" ? h.new : h.old;
    return h.lines.some((l) => {
      const other = l[0] === (side === "+" ? "-" : "+");
      n += l[0] === " " || l[0] === side ? 1 : 0;
      return other && n > first && n <= last;
    });
  });
}

/** Each node's part, in the docs a review shows: by its words as they are now, a removed node's as they were. */
export async function partsOf(
  c: Loaded,
  docs: readonly Doc[]
): Promise<Part[]> {
  const asked = docs.flatMap((d) =>
    d.all.flatMap(([id, n]) =>
      d.refs.get(id)!.flatMap((r) => {
        const side: Diff = n.diff ?? "+";
        return r.part && r.sides.includes(side) ? [{ d, id, r, side }] : [];
      })
    )
  );
  const found = await Promise.all(
    asked.map(async ({ d, id, r, side }): Promise<Part[]> => {
      const at = await placed(c, d, id, r.part!, side);
      if ("why" in at) {
        return [];
      }
      const { file, first, last } = at;
      const f = c.code.find(
        (x) => (side === "-" ? (x.from ?? x.path) : x.path) === file
      );
      return [
        {
          doc: c.out(d.doc.path),
          node: id,
          ref: r.text,
          file: c.out(file),
          side,
          first,
          last,
          changed: changedIn(f, side, first, last),
        },
      ];
    })
  );
  return found.flat();
}
