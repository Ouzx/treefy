import { symbolLines } from "@treefy/core";

/** A place a name is at: lines of a file, and the text of the first. */
export interface Found {
  path: string;
  lines: [number, number];
  text: string;
}

/** Prose about code, which names it and uses none of it. */
const DOC = /\.(?:md|mdx|markdown|rst|txt|adoc)$/i;
const COMMENT = /^\s*(?:\/\/|\/\*|\*|#(?!\[)|--|<!--|"""|''')/;
const IMPORT =
  /^\s*(?:import\b|export\b[^=]*\bfrom\b|from\s+\S+\s+import\b|use\s+[\w:]+|#include\b|(?:const|let|var)\b[^=]*=\s*(?:await\s+import|require)\()/;

/** How much a line says of how a name is used: 0 it's used there, 1 it's only brought in, 2 it's spoken of. */
function rank({ path, text }: Found, name: string) {
  if (DOC.test(path) || COMMENT.test(text)) {
    return 2;
  }
  // Alone on its line, as in a list of what an import or an export names
  const t = text.trim();
  const alone = t.endsWith(",") || t === name ? t.replace(/,$/, "") : "";
  return IMPORT.test(text) || alone.replace(/^type\s+/, "") === name ? 1 : 0;
}

/**
 * A name's uses, of every line that holds it: where it's used first, then where it's brought in, then the comments and the docs; what
 * defines it left out, the line asked from too when it does (ADR-171).
 */
export function usesOf(
  hits: readonly Found[],
  defs: readonly Found[],
  name: string,
  from?: { path: string; line?: number }
): Found[] {
  const own = (h: Found) =>
    (from?.path === h.path && from.line === h.lines[0]) ||
    (symbolLines(h.text, name) !== undefined &&
      defs.some(
        (d) =>
          d.path === h.path &&
          d.lines[0] <= h.lines[0] &&
          h.lines[0] <= d.lines[1]
      ));
  return hits
    .filter((h) => !own(h))
    .map((h, i) => ({ h, i, r: rank(h, name) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ h }) => h);
}
