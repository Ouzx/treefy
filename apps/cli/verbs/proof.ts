import { spawn } from "node:child_process";
import { constants } from "node:os";
import { stripVTControlCharacters } from "node:util";

import { idOf, placeOfRun, review } from "@treefy/core";
import type { Proof } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { saveProof } from "@treefy/local/shared/notes";
import {
  branchAt,
  repoName,
  runsOf,
  treeHere,
} from "@treefy/local/shared/ready";

import { changeAt, git, topOf } from "../shared/repo";

/** How much of what a command prints is kept: its end. */
const TAIL = 4000;

/** A command as a shell takes it back: a word with anything odd in it quoted. */
const shown = (words: readonly string[]) =>
  words.length === 1
    ? words[0]!
    : words
        .map((w) =>
          /^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replaceAll("'", "'\\''")}'`
        )
        .join(" ");

/** The change a run is of: the one a word names, else the branch checked out here, before its first commit too. */
async function runEntry(dir: string, word?: string) {
  const { store, target } = await changeAt(dir, word);
  const branch = word ? undefined : await branchAt(io, topOf(dir));
  return { store, entry: branch ? `branch:${branch}` : idOf(target) };
}

/**
 * Runs a command here, what it prints and its exit code passed through, and keeps it with the code it ran on (ADR-132): one word with
 * spaces is a shell's line, several are the program and its arguments. Its exit code.
 */
export async function proofOf(
  dir: string,
  words: readonly string[],
  word?: string
) {
  const { store, entry } = await runEntry(dir, word);
  const top = topOf(dir);
  const repo = await repoName(io, top);
  const inside = git("-C", dir, "rev-parse", "--show-prefix")
    .trim()
    .replace(/\/$/, "");
  const { tree, apart } = treeHere(top);
  const command = shown(words);
  const start = performance.now();
  let tail = "";
  const code = await new Promise<number>((done, fail) => {
    const child =
      words.length === 1
        ? spawn(command, {
            cwd: dir,
            shell: true,
            stdio: ["inherit", "pipe", "pipe"],
          })
        : spawn(words[0]!, words.slice(1), {
            cwd: dir,
            stdio: ["inherit", "pipe", "pipe"],
          });
    for (const [from, to] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ] as const) {
      from.setEncoding("utf-8").on("data", (x: string) => {
        to.write(x);
        tail = (tail + x).slice(-4 * TAIL);
      });
    }
    child.on("error", fail);
    child.on("close", (c, signal) =>
      done(c ?? 128 + (signal ? constants.signals[signal] : 0))
    );
  });
  const run: Proof = {
    repo,
    ...(inside && { dir: inside }),
    command,
    code,
    tree,
    ms: Math.round(performance.now() - start),
    at: new Date().toISOString(),
    tail: stripVTControlCharacters(tail).trim().slice(-TAIL),
  };
  saveProof(store, entry, run);
  const kept = `treefy: kept for ${entry}: ${command}, ${code ? `exit ${code}` : "passed"}, ${(run.ms / 1000).toFixed(1)} s`;
  return {
    code,
    said: apart.length
      ? `${kept}, but it proves nothing: ${apart.join(", ")} ${apart.length > 1 ? "have" : "has"} code this repo's commits don't hold. Run it there.`
      : `${kept}. End its line of the task card with it, in backticks.`,
  };
}

/** The runs kept for a word's change, a line each: whether it passed, and on the change's code as it stands. */
export async function proofsText(dir: string, word?: string) {
  const { root, store, target } = await changeAt(dir, word);
  const whole = await review(io, root, target);
  const { runs, now } = await runsOf(io, store, root, whole);
  return runs.length
    ? `${runs
        .map(
          (p) =>
            `- ${p.code ? `failed, exit ${p.code}` : now(p) ? "passed on this code" : "passed, but not on this code"}: ${p.command} (${placeOfRun(p)}, ${p.at})`
        )
        .join("\n")}\n`
    : `No run kept for ${idOf(target)}: treefy proof -- <command> runs one and keeps it.\n`;
}
