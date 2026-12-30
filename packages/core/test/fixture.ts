import { execFile, execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { lstat, readFile, readlink, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { Io } from "../src";

/** Files to write, by path; null deletes one. */
export type Files = Record<string, string | null>;

const made: string[] = [];
/** Removes every folder the tests made; test/clean.ts, each package's Vitest setup, runs it after each test file. */
export const clean = () => {
  for (const dir of made.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** A new empty folder, removed after the tests. */
export const scratch = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "treefy-")));
  made.push(dir);
  return dir;
};

/** Runs git in a folder, as a test author with no hooks or signing. */
export const git = (dir: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      "-C",
      dir,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "protocol.file.allow=always",
      ...args,
    ],
    {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

export const write = (dir: string, files: Files) => {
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

/** Writes files and commits them all. */
export const commit = (dir: string, files: Files, message = "change") => {
  write(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", message);
  return git(dir, "rev-parse", "HEAD").trim();
};

/** A repo whose `main` commits `files`. */
export const repo = (files: Files, dir = scratch()) => {
  git(dir, "init", "-qb", "main");
  commit(dir, files, "base");
  return dir;
};

/** A branch cut from main that commits `files`; main stays checked out. */
export const branch = (dir: string, name: string, files: Files) => {
  git(dir, "checkout", "-qb", name, "main");
  commit(dir, files, name);
  git(dir, "checkout", "-q", "main");
};

/** Signs HEAD, over again with a signature nobody can check, in a repo whose config has git log say what each signature is. */
export const signed = (dir: string) => {
  const text = git(dir, "cat-file", "commit", "HEAD").replace(
    "\n\n",
    "\ngpgsig -----BEGIN SSH SIGNATURE-----\n -----END SSH SIGNATURE-----\n\n"
  );
  const rev = execFileSync(
    "git",
    ["-C", dir, "hash-object", "-t", "commit", "-w", "--stdin"],
    { encoding: "utf-8", input: text }
  ).trim();
  git(dir, "reset", "-q", "--hard", rev);
  git(dir, "config", "log.showSignature", "true");
  return rev;
};

/** Joins lines, so a file reads top to bottom in a test. */
export const t = (...lines: string[]) => lines.join("\n");

/** Git and the files on disk for the core's tests, as the local app's Io reaches them (apps/local/shared/io.ts), which the core can't import. */
export const io: Io = {
  git: (args) =>
    new Promise((resolve, reject) =>
      execFile(
        "git",
        args,
        { encoding: "utf-8", maxBuffer: Infinity },
        (err, out, text) =>
          err && err.code !== 1
            ? reject(new Error(text.trim() || err.message))
            : resolve(out)
      )
    ),
  read: async (root, path) =>
    (await stat(`${root}/${path}`).catch(() => undefined))?.isFile()
      ? readFile(`${root}/${path}`, "utf-8").catch(() => undefined)
      : undefined,
  size: async (root, path) => {
    const s = await stat(`${root}/${path}`).catch(() => undefined);
    return s?.isFile() ? s.size : undefined;
  },
  link: (root, path) => readlink(`${root}/${path}`).catch(() => undefined),
  program: async (root, path) => {
    const s = await lstat(`${root}/${path}`).catch(() => undefined);
    return !!s?.isFile() && (s.mode & 0o100) !== 0;
  },
};

/** How many times longer a test waits on a CI runner for what comes when it comes, as a watcher's word: it's slower, and shares its cores with every package's tests at once. */
export const slow = process.env.CI ? 5 : 1;

/** The time this thread worked while `run` ran, in ms: no part of it is another process's turn, or a wait. */
const worked = async (run: () => unknown) => {
  const from = process.threadCpuUsage();
  await run();
  const { user, system } = process.threadCpuUsage(from);
  return (user + system) / 1000;
};
/** Some work that is always the same, words cut, joined and counted, and what it takes the main machine. */
const yard = () => {
  const seen = new Map<string, number>();
  for (let i = 0; i < 200_000; i++) {
    const words = `step ${i % 5000} of it`.split(" ").join("-");
    seen.set(words, (seen.get(words) ?? 0) + 1);
  }
  return seen.size;
};
const YARD = 60;
/**
 * What some work costs, in the main machine's ms, on any other: how long this thread worked on it, by how long the same thread takes for
 * `yard` right before and after. A slow or a busy machine costs both alike, so a limit on it is one only the code can pass: a test that
 * holds what it does to a time holds its cost, never the clock.
 */
export async function cost(run: () => unknown): Promise<number> {
  await worked(yard);
  const before = await worked(yard);
  const took = await worked(run);
  return (took * YARD) / Math.max(YARD, before, await worked(yard));
}
