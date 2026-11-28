import { branch, repo, scratch } from "./fixture";
import type { Files } from "./fixture";

const range = (n: number) => [...Array(n).keys()];

/** A module of five functions that send batches, about sixty lines; `v` 1 is how the big branch leaves it. */
const mod = (a: number, m: number, v = 0) =>
  [
    "import { log } from '../util'",
    "",
    ...range(5).flatMap((k) => [
      `/** Sends the batches of area ${a}, module ${m}, the ${k}th way. */`,
      `export function send${k}(batch: string[], limit = ${k + 8}) {`,
      "  const out: string[] = []",
      "  for (const item of batch) {",
      v
        ? "    if (item.trim().length > limit) out.push(item.trim().slice(0, limit))"
        : "    if (item.length > limit) out.push(item.slice(0, limit))",
      "    else out.push(item)",
      "  }",
      v
        ? `  log('area${a}.mod${m}.send${k}', out.length, batch.length)`
        : `  log('area${a}.mod${m}.send${k}', out.length)`,
      "  return out",
      "}",
      "",
    ]),
  ].join("\n");

/** A 2,000-line file: a hundred blocks of an interface, a function and three consts; `v` 1 renames a field in each block. */
const table = (v = 0) =>
  range(100)
    .flatMap((i) => [
      `/** Row ${i}: what the table keeps for it. */`,
      `export interface Row${i} {`,
      "  id: number",
      v ? "  label: string" : "  name: string",
      "  tags?: string[]",
      "}",
      "",
      `export function row${i}(id: number, name = \`row-${i}\`): Row${i} {`,
      "  const tags = name.split(/[-_]/).filter(Boolean)",
      `  if (id < 0) throw new Error('row ${i}: a negative id')`,
      "  // Keep the first three tags only",
      v
        ? "  return { id, label: name, tags: tags.slice(0, 3) }"
        : "  return { id, name, tags: tags.slice(0, 3) }",
      "}",
      "",
      `export const total${i} = (rows: Row${i}[]) => rows.reduce((sum, r) => sum + r.id, 0)`,
      v
        ? `export const names${i} = (rows: Row${i}[]) => rows.map((r) => r.label).join(', ')`
        : `export const names${i} = (rows: Row${i}[]) => rows.map((r) => r.name).join(', ')`,
      `export const empty${i}: Row${i}[] = []`,
      `export const first${i} = (rows: Row${i}[]) => rows[0]`,
      `export const last${i} = (rows: Row${i}[]) => rows.at(-1)`,
      "",
    ])
    .join("\n");

/** A tree doc: its title, then its tree. */
const doc = (title: string, ...tree: string[]) =>
  [`# ${title}`, "", "```text", ...tree, "```", ""].join("\n");

/**
 * A made-up huge repo: 400 modules in 20 folders and a 2,000-line file, a root tree doc and six docs naming them, and a branch,
 * wt/huge, that changes thousands of lines: two in each function of 300 modules, and one in each block of the big file.
 */
export function huge(dir = scratch()) {
  const files: Files = {
    "src/util.ts": "export const log = (...what: unknown[]) => void what\n",
    "src/big/table.ts": table(),
  };
  for (const a of range(20)) {
    for (const m of range(20)) {
      files[`src/area${a}/mod${m}.ts`] = mod(a, m);
    }
  }
  const areas = range(5).map((a) =>
    doc(
      `Area ${a}`,
      `Area ${a}: how its modules send batches (src/area${a})`,
      ...range(20).map(
        (m) =>
          `${m < 19 ? "├" : "└"}── module ${m} → src/area${a}/mod${m}.ts#send0, src/area${a}/mod${m}.ts#send3`
      )
    )
  );
  range(5).forEach((a) => (files[`docs/area${a}.md`] = areas[a]!));
  files["docs/table.md"] = doc(
    "The table",
    "The table: rows and what they add up to (src/big/table.ts)",
    ...range(10).map(
      (i) =>
        `${i < 9 ? "├" : "└"}── row ${i * 10} → src/big/table.ts#row${i * 10}`
    )
  );
  files["docs/index.md"] = doc(
    "Huge",
    "Huge: a made-up repo of many modules",
    ...range(5).map((a) => `├── area ${a} → [[docs/area${a}]]`),
    "└── the table → [[docs/table]]"
  );
  repo(files, dir);
  const changed: Files = { "src/big/table.ts": table(1) };
  for (const a of range(15)) {
    for (const m of range(20)) {
      changed[`src/area${a}/mod${m}.ts`] = mod(a, m, 1);
    }
  }
  branch(dir, "wt/huge", changed);
  return dir;
}
