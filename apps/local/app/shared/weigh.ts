import { isTest } from "@treefy/core";

import { respaced } from "./moves";
import { plural } from "./util";

/** What a step of a walk is: the core of the change, a node changed in its doc alone, wiring (imports, config), or tests. */
export type Weight = "core" | "doc" | "wiring" | "tests";
const RANK: Record<Weight, number> = { core: 0, doc: 1, wiring: 2, tests: 3 };

/** A line that only wires code together: blank, an import, an export from elsewhere, a require, an include or a use. */
const GLUE =
  /^\s*$|^\s*(import\b|export\s+(type\s+)?(\*|\{[^}]*\})\s+from\b|from\s+\S+\s+import\b|(const|let|var)\s+.+=\s*require\(|#include\b|use\s+[\w:{}, ]+;?\s*$)/;
/** A file that configures, not code: JSON, YAML, TOML, lockfiles and the like. */
const CONFIG =
  /\.(json|ya?ml|toml|lock|ini|cfg|conf)$|(^|\/)(\.gitattributes|\.gitignore|\.editorconfig|Dockerfile|Makefile)$/i;

/**
 * A step's weight, from the changes it covers (each a file's path and a hunk's lines): its kind, the lines of code it adds and removes,
 * imports, blank lines, lines only re-indented, config and tests aside, and a line that says why it sits where it does.
 */
export function weigh(
  changes: { path: string; lines: readonly string[] }[],
  docOnly: boolean
): { kind: Weight; weight: number; why: string } {
  if (!changes.length || docOnly) {
    return {
      kind: "doc",
      weight: 0,
      why: "Its doc changed with no code behind it, so it comes after the code it frames.",
    };
  }
  if (changes.every((c) => isTest(c.path))) {
    return {
      kind: "tests",
      weight: 0,
      why: "Tests: they check the steps before them, so they come last.",
    };
  }
  let [add, del, space] = [0, 0, 0];
  for (const c of changes) {
    if (isTest(c.path) || CONFIG.test(c.path)) {
      continue;
    }
    // A line only re-indented, and the line it was, weigh nothing
    const same = respaced(c.lines);
    const quiet = new Set([...same.keys(), ...same.values()]);
    c.lines.forEach((l, k) => {
      if ((l[0] !== "+" && l[0] !== "-") || GLUE.test(l.slice(1))) {
        return;
      }
      if (quiet.has(k)) {
        space++;
      } else if (l[0] === "+") {
        add++;
      } else {
        del++;
      }
    });
  }
  if (!add && !del) {
    return {
      kind: "wiring",
      weight: 0,
      why: space
        ? "Whitespace alone, so it comes late."
        : "Wiring: imports, exports and config alone, so it comes late.",
    };
  }
  return {
    kind: "core",
    weight: add + del,
    why: `Core: +${add} −${del} in ${plural(changes.length, "change")}.`,
  };
}

/** The order of a walk: the core first, the step that changed most code first among it, then docs alone, wiring and tests; ties keep their order. */
export const byWeight = (
  a: { kind: Weight; weight: number },
  b: { kind: Weight; weight: number }
) => RANK[a.kind] - RANK[b.kind] || b.weight - a.weight;
