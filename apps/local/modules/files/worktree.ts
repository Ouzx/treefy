import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { targetOf } from "@treefy/core";
import type { Hunk } from "@treefy/core";

import { worktrees } from "../../shared/data";
import { io } from "../../shared/io";
import { home } from "../../shared/notes";

/** A hunk as a request carries it, checked whole: its numbers, what git wrote after its second @@, and its lines, each led by its mark, none breaking into a line of its own, as a second file's section would: only \n starts one for git apply, so a CRLF file's \r stays. */
export const isHunk = (v: unknown): v is Hunk => {
  const h = v as Record<string, unknown>;
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.keys(h).sort().join(",") ===
      "context,lines,new,newLines,old,oldLines" &&
    ["old", "oldLines", "new", "newLines"].every(
      (k) => Number.isInteger(h[k]) && (h[k] as number) >= 0
    ) &&
    typeof h.context === "string" &&
    Array.isArray(h.lines) &&
    h.lines.length <= 50_000 &&
    !h.context.includes("\n") &&
    h.lines.every(
      (l) => typeof l === "string" && /^[-+ \\]/.test(l) && !l.includes("\n")
    )
  );
};
export const sameHunk = (a: Hunk, b: Hunk) =>
  JSON.stringify([a.old, a.oldLines, a.new, a.newLines, a.context, a.lines]) ===
  JSON.stringify([b.old, b.oldLines, b.new, b.newLines, b.context, b.lines]);

/**
 * Applies one hunk to a file of a worktree, or undoes it: git apply, which checks its lines are where they should be. Throws when they
 * aren't: --numstat says what it applied, and says nothing when it can't.
 */
export async function applyHunk(
  dir: string,
  path: string,
  h: Hunk,
  reverse: boolean
) {
  const temp = join(
    tmpdir(),
    `treefy-${process.pid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2)}.patch`
  );
  writeFileSync(
    temp,
    `--- a/${path}\n+++ b/${path}\n@@ -${h.old},${h.oldLines} +${h.new},${h.newLines} @@${h.context ? ` ${h.context}` : ""}\n${h.lines.join("\n")}\n`,
    // Your file's lines, in a folder every account can read
    { mode: 0o600 }
  );
  try {
    const out = await io.git([
      "-C",
      dir,
      "apply",
      "--numstat",
      "--apply",
      "--whitespace=nowarn",
      ...(reverse ? ["-R"] : []),
      temp,
    ]);
    if (!out.trim()) {
      throw new Error(`${path} no longer holds those lines as they were`);
    }
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Whether a folder is in the workspace a repo is served from, so a write never leaves it: its outermost repo is the repo's, as the notes' store is found. */
export async function inside(top: string, dir: string) {
  try {
    return (await home(io, dir)).root === (await home(io, top)).root;
  } catch {
    return false;
  }
}

/**
 * The worktree a change's file is edited in, and the file's path there: a worktree's own folder; for a branch, the worktree that has it
 * out, in the repo (the top one or a submodule, by `repos`, the review's) that holds the file. A commit has none.
 */
export async function worktreeFile(
  top: string,
  entry: string,
  file: string,
  repos: string[]
): Promise<{ dir: string; path: string }> {
  const target = await targetOf(io, top, entry);
  if (target.kind === "commit") {
    throw new Error("a commit's suggestion is the agent's to apply");
  }
  const repo = repos
    .filter((p) => !p || file.startsWith(`${p}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (repo === undefined) {
    throw new Error(`${file} is in no repo of ${entry}`);
  }
  const path = repo ? file.slice(repo.length + 1) : file;
  if (target.kind === "worktree") {
    if (!(await inside(top, target.path))) {
      throw new Error(`${target.path} is no worktree here`);
    }
    return { dir: target.path, path };
  }
  const at = (await worktrees(io, repo ? join(top, repo) : top)).get(
    target.name
  );
  if (!at) {
    throw new Error(
      `no worktree has ${target.name} out: apply it there by hand`
    );
  }
  return { dir: at, path };
}
