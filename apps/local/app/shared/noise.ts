import { isTest } from "@treefy/core";
import type { FileChange, Hunk } from "@treefy/core";

import { spaceOnly } from "./moves";

/** What a review can hide as noise: the changes you reviewed, tests, files a tool made, deleted files, and changes of whitespace alone. */
export type Noise = "reviewed" | "tests" | "generated" | "deleted" | "space";
export const NOISE: { kind: Noise; label: string }[] = [
  { kind: "reviewed", label: "Reviewed" },
  { kind: "tests", label: "Tests" },
  { kind: "generated", label: "Generated" },
  { kind: "deleted", label: "Deleted" },
  { kind: "space", label: "Whitespace only" },
];

/** How many of a list are each kind of noise: each file, or a hunk of it, and whether it's all reviewed. */
export function tally(
  list: [FileChange, boolean, number?][],
  gen: (path: string) => boolean
): Record<Noise, number> {
  const out: Record<Noise, number> = {
    reviewed: 0,
    tests: 0,
    generated: 0,
    deleted: 0,
    space: 0,
  };
  for (const [f, done, hunk] of list) {
    for (const k of [
      ...(done ? (["reviewed"] as const) : []),
      ...noiseOf(f, gen, hunk),
    ]) {
      out[k]++;
    }
  }
  return out;
}

/** Whether a hunk only moves whitespace, worked out once a hunk: the panels ask on every render. */
const spaced = new WeakMap<Hunk, boolean>();
const space = (f: FileChange, h: Hunk) =>
  spaced.get(h) ?? (spaced.set(h, spaceOnly(h.lines, f.path)), spaced.get(h)!);
/** Whether a file's lines are all that changed of it: a new name or mode is no space, nor are bytes that read alike (its blob). */
const linesOnly = (f: FileChange) =>
  f.status === "modified" &&
  !f.retyped &&
  !f.blob &&
  f.executable === undefined;

/** The noise a changed file, or a hunk of it, is apart from being reviewed: a test, generated, deleted, whitespace alone. */
export const noiseOf = (
  f: FileChange,
  gen: (path: string) => boolean,
  hunk?: number
): Noise[] => [
  ...(isTest(f.path) ? (["tests"] as const) : []),
  ...(gen(f.path) ? (["generated"] as const) : []),
  ...(f.status === "deleted" ? (["deleted"] as const) : []),
  ...(linesOnly(f) &&
  (hunk === undefined
    ? f.hunks.length > 0 && f.hunks.every((h) => space(f, h))
    : hunk >= 0 && space(f, f.hunks[hunk]!))
    ? (["space"] as const)
    : []),
];
