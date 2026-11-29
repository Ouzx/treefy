/**
 * The page's made-up repo, `shoebox`: a photo backup app whose agents send batches, retry and resume. Its tree docs are messages
 * (hero_tree, flow_tree, review_tree, parts_tree), written in the treefy format and drawn by treefy's own core; here are its code,
 * which nodes each line belongs to (by the nodes' order in those trees), and its PRs. Nothing here comes from real work.
 */

export interface CodeLine {
  /** Its number in the file after the change; none for a removed line. */
  n?: number;
  /** Its number before the change; none for an added line. */
  was?: number;
  mark?: "+" | "-";
  /** Unchanged lines left out here, as the app's bar between two parts of a change says. */
  more?: number;
  text: string;
  /** The nodes whose code holds it, by their index in the tree. */
  nodes: number[];
}

export interface CodeFile {
  path: string;
  lines: CodeLine[];
}

const file = (path: string, nodes: number[][], text: string): CodeFile => ({
  lines: text
    .trim()
    .split("\n")
    .map((line, i) => ({ n: i + 1, nodes: nodes[i] ?? [], text: line })),
  path,
});

/** The code the flow names: nextBatch is node 1 (and its note, 2), send 3, retry 4, markDone 5; the root explains all. */
export const flowCode: CodeFile[] = [
  file(
    "src/upload.ts",
    [
      [0],
      [0],
      [],
      [0, 1, 2],
      [0, 1, 2],
      [0, 1, 2],
      [0, 1, 2],
      [],
      [0, 3],
      [0, 3],
      [0, 3],
      [],
      [0, 5],
      [0, 5],
      [0, 5],
    ],
    `
import { retry } from "./retry";
import type { Photo } from "./photo";

export function nextBatch(queue: Photo[], size = 20) {
  const newest = queue.toSorted((a, b) => b.takenAt - a.takenAt);
  return newest.slice(0, size);
}

export async function send(batch: Photo[]) {
  return retry(() => upload(batch), { attempts: 5 });
}

export function markDone(batch: Photo[]) {
  for (const photo of batch) photo.backedUp = true;
}
`
  ),
  file(
    "src/retry.ts",
    Array.from({ length: 10 }, () => [0, 4]),
    `
export async function retry(
  run: () => Promise<boolean>,
  { attempts = 3 } = {}
) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (await run()) return true;
    await sleep(1000);
  }
  return false;
}
`
  ),
];

export interface Change {
  id: string;
  path: string;
  /** The lines it covers, as the app names a change: "Lines 1–9". */
  at: string;
  /** The nodes that explain it; none for code no node explains, which is flagged. */
  nodes: number[];
  lines: CodeLine[];
}

const hunk = (
  spec: [
    mark: "" | "+" | "-",
    was: number | undefined,
    n: number | undefined,
    text: string,
  ][]
): CodeLine[] =>
  spec.map(([mark, was, n, text]) => ({
    ...(mark && { mark }),
    ...(n !== undefined && { n }),
    ...(was !== undefined && { was }),
    nodes: [],
    text,
  }));

/** The change's code, each part under the nodes that explain it. */
export const reviewChanges: Change[] = [
  {
    at: "1–10",
    id: "delay",
    lines: [
      ...hunk([
        ["+", undefined, 1, "export const delay = (attempt: number) =>"],
        ["+", undefined, 2, "  Math.min(30_000, 500 * 2 ** attempt);"],
        ["+", undefined, 3, ""],
      ]),
      { more: 5, nodes: [], text: "" },
      ...hunk([
        ["", 6, 9, "    if (await run()) return true;"],
        ["-", 7, undefined, "    await sleep(1000);"],
        ["+", undefined, 10, "    await sleep(delay(attempt));"],
      ]),
    ],
    nodes: [1, 2, 3],
    path: "src/retry.ts",
  },
  {
    at: "1–6",
    id: "online",
    lines: hunk([
      ["+", undefined, 1, "export const online = () =>"],
      ["+", undefined, 2, "  navigator.onLine"],
      ["+", undefined, 3, "    ? Promise.resolve()"],
      ["+", undefined, 4, "    : new Promise((ok) =>"],
      [
        "+",
        undefined,
        5,
        '        addEventListener("online", ok, { once: true })',
      ],
      ["+", undefined, 6, "      );"],
    ]),
    nodes: [4],
    path: "src/net.ts",
  },
  {
    at: "1–2",
    id: "log",
    lines: hunk([
      ["+", undefined, 1, "export const debug = (...parts: unknown[]) =>"],
      [
        "+",
        undefined,
        2,
        '  import.meta.env.DEV && console.debug("[shoebox]", ...parts);',
      ],
    ]),
    nodes: [],
    path: "src/log.ts",
  },
];

/** The PR atlas: main, and each PR on its own colored line, stacks continuing along it. */
export interface Station {
  id: string;
  /** Its number, or none for a branch with no PR. */
  pr?: number;
  /** Its title's message: atlas_pr_<n>, or atlas_branch_<name>. */
  title: string;
  branch: string;
  who: string;
  state: "open" | "draft" | "local" | "merged";
  /** Its line's color, 0 to 6, as the atlas gives each line one. */
  hue: number;
  x: number;
  y: number;
  /** Below its marker rather than above. */
  below?: boolean;
  checks?: "pass" | "fail" | "pending";
  clash?: boolean;
  restack?: boolean;
}

export const stations: Station[] = [
  {
    below: true,
    branch: "wt/states",
    hue: 3,
    id: "s36",
    pr: 36,
    state: "merged",
    title: "atlas_pr_36",
    who: "Noor",
    x: 196,
    y: 262,
  },
  {
    branch: "wt/backoff",
    checks: "pass",
    hue: 0,
    id: "s41",
    pr: 41,
    state: "open",
    title: "atlas_pr_41",
    who: "claude",
    x: 330,
    y: 112,
  },
  {
    branch: "wt/jitter",
    hue: 0,
    id: "s42",
    pr: 42,
    state: "draft",
    title: "atlas_pr_42",
    who: "claude",
    x: 560,
    y: 112,
  },
  {
    below: true,
    branch: "wt/resume",
    checks: "pending",
    clash: true,
    hue: 1,
    id: "s38",
    pr: 38,
    state: "open",
    title: "atlas_pr_38",
    who: "Ada",
    x: 456,
    y: 262,
  },
  {
    below: true,
    branch: "wt/progress",
    checks: "fail",
    hue: 1,
    id: "s43",
    pr: 43,
    restack: true,
    state: "open",
    title: "atlas_pr_43",
    who: "claude",
    x: 700,
    y: 262,
  },
  {
    branch: "wt/thumbs",
    hue: 2,
    id: "thumbs",
    state: "local",
    title: "atlas_branch_thumbs",
    who: "Kemal",
    x: 780,
    y: 40,
  },
];

/** Each line: where it leaves main, its stations in order, and whether it runs on to now or merged back. */
export const lines = [
  { from: 120, hue: 3, ids: ["s36"], merged: 300, y: 262 },
  { from: 250, hue: 0, ids: ["s41", "s42"], y: 112 },
  { from: 380, hue: 1, ids: ["s38", "s43"], y: 262 },
  { from: 700, hue: 2, ids: ["thumbs"], y: 40 },
];
