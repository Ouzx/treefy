import { GLUE, isTest } from "@treefy/core";

import { respaced } from "./moves";

/** What a step of a walk is: the core of the change, a node changed in its doc alone, wiring (imports, config), or tests. */
export type Weight = "core" | "doc" | "wiring" | "tests";
const RANK: Record<Weight, number> = { core: 0, doc: 1, wiring: 2, tests: 3 };

/** A file that configures, not code: JSON, YAML, TOML, lockfiles and the like. */
const CONFIG =
  /\.(json|ya?ml|toml|lock|ini|cfg|conf)$|(^|\/)(\.gitattributes|\.gitignore|\.editorconfig|Dockerfile|Makefile)$/i;

/**
 * A step's weight, from the changes it covers (each a file's path and a hunk's lines): its kind, and the lines of code it adds and
 * removes, imports, blank lines, lines only re-indented, config and tests aside.
 */
export function weigh(
  changes: { path: string; lines: readonly string[] }[],
  docOnly: boolean
): { kind: Weight; weight: number } {
  if (!changes.length || docOnly) {
    return { kind: "doc", weight: 0 };
  }
  if (changes.every((c) => isTest(c.path))) {
    return { kind: "tests", weight: 0 };
  }
  let weight = 0;
  for (const c of changes) {
    if (isTest(c.path) || CONFIG.test(c.path)) {
      continue;
    }
    // A line only re-indented, and the line it was, weigh nothing
    const same = respaced(c.lines, c.path);
    const quiet = new Set([...same.keys(), ...same.values()]);
    c.lines.forEach((l, k) => {
      if (/^[+-]/.test(l) && !GLUE.test(l.slice(1)) && !quiet.has(k)) {
        weight++;
      }
    });
  }
  return { kind: weight ? "core" : "wiring", weight };
}

/** The order of a walk: the core first, the step that changed most code first among it, then docs alone, wiring and tests; ties keep their order. */
export const byWeight = (
  a: { kind: Weight; weight: number },
  b: { kind: Weight; weight: number }
) => RANK[a.kind] - RANK[b.kind] || b.weight - a.weight;
