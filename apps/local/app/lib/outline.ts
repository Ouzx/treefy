import { symbols } from "@treefy/core";
import type { Definition } from "@treefy/core";

// The core only: the server and the CLI load this, with none of the UI's packages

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
