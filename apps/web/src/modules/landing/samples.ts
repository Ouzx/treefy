/**
 * The page's made-up repo, `shoebox`: a photo backup app whose agents send batches, retry and resume. Its trees are messages
 * (flow_tree, review_tree, parts_tree, claude_tree, short_*_tree), written in the treefy format and drawn by treefy's own core;
 * here are its code, which nodes each line belongs to (by the nodes' order in those trees), the parts of one change, and its PRs.
 * Nothing here comes from real work.
 */

import type { Call } from "@/shared/tree/tree.ts";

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
  /** The nodes that explain it; none for code no node explains, which is flagged, or for tests, which need none. */
  nodes: number[];
  lines: CodeLine[];
  tests?: true;
  /** Its lines added and removed, when `lines` shows only some of them. */
  counts?: { add: number; del: number };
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

/** Why a call says what it says: its words' message, review_why_<why>. */
export type Why = "cap" | "online" | "log";

/**
 * A fresh agent's pre-review of the change, as the review demo marks it beside your checks: its calls by place, the flow's nodes (by
 * their order in review_tree) and the changes (by id). "Try again" has none, so the Wizard's section walks it by weight.
 */
export const preReview: {
  nodes: Record<number, { call: Call; why: Why }>;
  changes: Record<string, { call: Call; why: Why }>;
} = {
  changes: {
    delay: { call: "?", why: "cap" },
    log: { call: "✗", why: "log" },
    online: { call: "✓", why: "online" },
  },
  nodes: {
    2: { call: "?", why: "cap" },
    4: { call: "✓", why: "online" },
  },
};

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
    x: 168,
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
    x: 292,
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
    x: 500,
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
    x: 400,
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
    x: 616,
    y: 262,
  },
  {
    branch: "wt/thumbs",
    hue: 2,
    id: "thumbs",
    state: "local",
    title: "atlas_branch_thumbs",
    who: "Kemal",
    x: 680,
    y: 40,
  },
];

/** Each line: where it leaves main, its stations in order, and whether it runs on to now or merged back. */
export const lines = [
  { from: 96, hue: 3, ids: ["s36"], merged: 268, y: 262 },
  { from: 220, hue: 0, ids: ["s41", "s42"], y: 112 },
  { from: 330, hue: 1, ids: ["s38", "s43"], y: 262 },
  { from: 606, hue: 2, ids: ["thumbs"], y: 40 },
];

/**
 * What each line of the shorter section's trees stands for: by the node's place in its tree (and `flag`, the PR's flag), the parts
 * of the agent's wall of text it says (the messages short_*_wall, cut at each |). A part no line names is what the tree left out.
 */
export const shortened: Record<
  "reply" | "doc" | "pr",
  Record<string, number[]>
> = {
  doc: { 0: [0], 1: [1], 2: [1], 3: [2], 4: [3], 5: [4] },
  pr: { 0: [0], 1: [1], 2: [1], 4: [2], flag: [3] },
  reply: { 0: [0], 1: [1, 2], 2: [3], 3: [4], 4: [5] },
};

/** One part of the change the demos review (#41), as the core-idea section lays it out three ways. */
export interface Part {
  id: string;
  path: string;
  /** The lines it covers. */
  at: string;
  add: number;
  del: number;
  /** The line it is known by, as the diff shows it. */
  peek: string;
  /** Its place A to Z, under the flow and on the agent's tour; none, it isn't in that layout (the doc's change is the flow). */
  az: number;
  flow?: number;
  tour?: number;
  /** How deep it sits under the flow: one deeper than its node. */
  depth?: number;
  /** The nodes of the flow (review_tree) that explain it; none, no node does: tests, or code that is flagged. */
  nodes?: number[];
  /** The number of the line it is known by. */
  n?: number;
  tests?: true;
}

/** The change's seven parts, in six files. Places are shared with the headers below: a layout shows both in one order. */
export const parts: Part[] = [
  {
    add: 2,
    at: "1–7",
    az: 1,
    del: 1,
    id: "doc",
    n: 4,
    path: "docs/retry.md",
    peek: "+├── 1. wait twice as long each time, 30 s at most",
    tour: 1,
  },
  {
    add: 2,
    at: "1–2",
    az: 2,
    del: 0,
    depth: 2,
    flow: 13,
    id: "log",
    n: 1,
    nodes: [],
    path: "src/log.ts",
    peek: "+export const debug = (...parts: unknown[]) =>",
    tour: 13,
  },
  {
    add: 6,
    at: "1–6",
    az: 3,
    del: 0,
    depth: 3,
    flow: 7,
    id: "net",
    n: 1,
    nodes: [4],
    path: "src/net.ts",
    peek: "+export const online = () =>",
    tour: 7,
  },
  {
    add: 14,
    at: "1–14",
    az: 4,
    del: 0,
    depth: 2,
    flow: 11,
    id: "test",
    n: 1,
    nodes: [],
    path: "src/retry.test.ts",
    peek: '+it("doubles the wait, 30 s at most", () => {',
    tests: true,
    tour: 11,
  },
  {
    add: 3,
    at: "1–3",
    az: 5,
    del: 0,
    depth: 2,
    flow: 3,
    id: "delay",
    n: 1,
    nodes: [2],
    path: "src/retry.ts",
    peek: "+export const delay = (attempt: number) =>",
    tour: 3,
  },
  {
    add: 1,
    at: "9–10",
    az: 6,
    del: 1,
    depth: 2,
    flow: 5,
    id: "sleep",
    n: 10,
    nodes: [3],
    path: "src/retry.ts",
    peek: "+    await sleep(delay(attempt));",
    tour: 5,
  },
  {
    add: 1,
    at: "12",
    az: 7,
    del: 0,
    depth: 3,
    flow: 8,
    id: "upload",
    n: 12,
    nodes: [4],
    path: "src/upload.ts",
    peek: "+  await online();",
    tour: 9,
  },
];

/** Where each line of the retry flow (review_tree, by its place) sits when the change is laid out by flow. */
export const flowPlaces = [0, 1, 2, 4, 6, 9];
/** The tour's steps: each step's place, and the parts it shows after it. */
export const tourPlaces = [0, 2, 4, 6, 8, 10, 12];

/** The change's parts by flow, as the app's review lists them: each a change, its one known line, under the nodes that explain it. */
export const flowChanges: Change[] = parts
  .filter((part) => part.flow !== undefined)
  .toSorted((a, b) => (a.flow ?? 0) - (b.flow ?? 0))
  .map((part) => ({
    at: part.at,
    counts: { add: part.add, del: part.del },
    id: part.id,
    lines: hunk([["+", undefined, part.n, part.peek.slice(1)]]),
    nodes: part.nodes ?? [],
    path: part.path,
    tests: part.tests,
  }));
