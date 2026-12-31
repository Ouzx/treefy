import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { mergeDocs } from "@treefy/core";
import { hold } from "@treefy/local/shared/notes";

import { fromTop, git, pathAt, topOf } from "../shared/repo";

/** What came of a doc in conflict: merged and staged, or left as git has it, with why. */
interface Met {
  path: string;
  /** What both sides changed, each its own way; empty when `why` says something else. */
  both: string[];
  why?: string;
}

/**
 * The tree docs in conflict in a merge, a rebase or a cherry-pick, each merged by its nodes and not by its lines, written and staged
 * (ADR-179). One where both sides changed one thing is left as git has it, that thing named, as is one someone has begun to settle by hand.
 * What git merged itself is git's.
 */
export async function mergeHere(dir: string, one?: string) {
  const top = topOf(dir);
  const only = one && fromTop(top, await pathAt(dir, one));
  // <mode> <blob> <stage>\t<path>: 1 the base's, 2 the side merged into, 3 the one merged
  const stages = new Map<string, string[]>();
  for (const l of git("-C", top, "ls-files", "-u", "-z").split("\0")) {
    const [, blob, stage, path] = /^\S+ (\S+) (\d)\t(.+)$/s.exec(l) ?? [];
    if (path && /\.md$/i.test(path) && (!only || path === only)) {
      const its = stages.get(path) ?? [];
      its[Number(stage)] = git("-C", top, "cat-file", "blob", blob!);
      stages.set(path, its);
    }
  }
  if (only && !stages.size) {
    throw new Error(`${only} is in no conflict`);
  }
  const out: Met[] = [];
  for (const [path, [, base, ours, theirs]] of stages) {
    const left = (why: string) => out.push({ both: [], path, why });
    if (ours === undefined || theirs === undefined) {
      left("one side deleted it");
      continue;
    }
    if (base === undefined) {
      left("both sides added it, so nothing says which of their words is new");
      continue;
    }
    const file = join(top, path);
    if (!existsSync(file)) {
      left("it isn't in the folder");
      continue;
    }
    // The turn that treefy's other verbs take to write docs here
    const free = hold(
      join(
        git("-C", top, "rev-parse", "--absolute-git-dir").trim(),
        "treefy-docs"
      )
    );
    try {
      const text = readFileSync(file, "utf-8");
      if (!/^<{7} /m.test(text)) {
        left(
          "it holds no conflict marker, so someone has settled it: git add it"
        );
        continue;
      }
      if (!asGitLeft(text, [base, ours, theirs])) {
        left(
          "someone has begun to settle it, and what they wrote would be lost"
        );
        continue;
      }
      const m = mergeDocs(base, ours, theirs);
      if (!m) {
        left("it isn't a tree doc on both sides");
      } else if (m.text === undefined) {
        out.push({ both: m.both, path });
      } else {
        writeFileSync(file, m.text);
        git("-C", top, "--literal-pathspecs", "add", "--", path);
        out.push({ both: [], path });
      }
    } finally {
      free();
    }
  }
  return out;
}

/** A marker's line, with no name of its side after it: a merge, a rebase and the command below each call the sides otherwise. */
const plainly = (text: string) =>
  text.replaceAll(/^([<|=>])\1{6}(?: .*)?$/gm, (_, m: string) => m.repeat(7));

/**
 * Whether a file in conflict is byte for byte what git makes of its three sides, but for the sides' names, in one of the ways it writes a
 * conflict: a word of someone's in it since, and it isn't.
 */
function asGitLeft(text: string, sides: readonly string[]) {
  const folder = mkdtempSync(join(tmpdir(), "treefy-merge-"));
  try {
    const [base, ours, theirs] = sides.map((s, i) => {
      const at = join(folder, String(i));
      writeFileSync(at, s);
      return at;
    }) as [string, string, string];
    const is = plainly(text);
    return [
      ["--diff-algorithm=histogram"],
      ["--diff-algorithm=myers"],
      // A git from before that option
      [],
    ].some((algorithm) =>
      [[], ["--diff3"], ["--zdiff3"]].some((style) => {
        // Its status is how many conflicts it left
        const { stdout } = spawnSync(
          "git",
          [
            "merge-file",
            "-p",
            "-q",
            ...algorithm,
            ...style,
            ours,
            base,
            theirs,
          ],
          { encoding: "utf-8", maxBuffer: Infinity }
        );
        return plainly(stdout) === is;
      })
    );
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

/** What came of them, a line each: what's left to settle first. */
export const metSaid = (all: readonly Met[]) =>
  all.length
    ? all
        .toSorted(
          (a, b) =>
            Number(!!(b.why ?? b.both[0])) - Number(!!(a.why ?? a.both[0]))
        )
        .map((m) =>
          m.why
            ? `${m.path}: left as it is, ${m.why}\n`
            : m.both.length
              ? `${m.path}: both sides changed ${m.both.join(", ")}. Settle it by hand, then git add it\n`
              : `${m.path}: merged and staged\n`
        )
        .join("")
    : "No tree doc is in conflict.\n";
