import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll } from "vitest";

/** The CLI's entry, which the tests start in Bun. */
export const CLI = `${import.meta.dirname}/../treefy.ts`;

export const samples = `${import.meta.dirname}/../../../packages/core/test/samples`;

/** Runs the CLI in a folder; gives back what it prints, errors included. */
export const treefy = (args: string[], cwd?: string) => {
  const run = spawnSync("bun", [`${CLI}`, ...args], {
    cwd,
    encoding: "utf-8",
  });
  return run.stdout.toString() + run.stderr.toString();
};

/** Writes files into a folder; null deletes one. */
export const write = (dir: string, files: Record<string, string | null>) => {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) {
      rmSync(join(dir, name));
    } else {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
  }
  return dir;
};

const made: string[] = [];

afterAll(() => {
  for (const dir of made) {
    rmSync(dir, { recursive: true, force: true });
  }
});
export const scratch = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "treefy-"));
  made.push(dir);
  return write(dir, files);
};

/** A Git repo: main commits `base`, and the checked-out feature branch commits `head` on top. */
export const repo = (
  base: Record<string, string>,
  head: Record<string, string | null>
) => {
  const dir = scratch(base);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd: dir }
    );
  git("init", "-qb", "main");
  git("add", "-A");
  git("commit", "-qm", "base");
  git("checkout", "-qb", "feature");
  write(dir, head);
  git("add", "-A");
  git("commit", "-qm", "head");
  return dir;
};
