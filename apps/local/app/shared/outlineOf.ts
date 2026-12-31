import { symbols } from "@treefy/core";
import type { Definition } from "@treefy/core";

// The core only, with none of the UI's packages

/**
 * A file's outline, as the box's `@` and the outline beside a file list it: a Markdown file's headings, each running to the next
 * one of its level or above, none inside a fence; any other file's definitions, as the core finds them.
 */
export function outlineOf(path: string, text: string): Definition[] {
  if (!/\.(md|markdown|mdx)$/i.test(path)) {
    return symbols(text);
  }
  const lines = text.split("\n");
  const heads: (Definition & { level: number })[] = [];
  let fence = false;
  lines.forEach((l, i) => {
    if (/^\s{0,3}(```|~~~)/.test(l)) {
      fence = !fence;
    }
    const m = fence ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
    if (m) {
      heads.push({
        name: m[2]!,
        path: m[2]!,
        kind: "heading",
        line: i + 1,
        end: lines.length,
        depth: m[1]!.length - 1,
        level: m[1]!.length,
      });
    }
  });
  return heads.map(({ level, ...h }, i) => ({
    ...h,
    end:
      (heads.slice(i + 1).find((x) => x.level <= level)?.line ??
        lines.length + 1) - 1,
  }));
}

/** Each symbol's place among those beside it in the outline, and how many they are: what a screen reader says of a tree's row. */
export function placesOf(outline: readonly Definition[]) {
  const places: { at: number; of: number }[] = [];
  // The symbols beside the one being passed, a level each; none at a level the file skips, as a readme that starts at ## does
  const open: ({ at: number; of: number }[] | undefined)[] = [];
  const close = (depth: number) => {
    for (const beside of open.splice(depth)) {
      for (const p of beside ?? []) {
        p.of = beside!.length;
      }
    }
  };
  for (const { depth } of outline) {
    close(depth + 1);
    const beside = (open[depth] ??= []);
    const place = { at: beside.length + 1, of: 0 };
    beside.push(place);
    places.push(place);
  }
  close(0);
  return places;
}
