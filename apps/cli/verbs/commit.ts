import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { review } from "@treefy/core";
import type { Flag } from "@treefy/core";
import { io } from "@treefy/local/shared/io";

import { git, linkedAt, topOf } from "../shared/repo";

/** A flag's place, as its words name it before their first ": ": the file no node explains, else the doc and its node. */
export const placeOf = (f: Flag) =>
  f.kind === "unexplained" ? f.file : f.text.split(": ")[0]!;

/** A commit message's "Flags answered:" paragraph: its lines from the first after that line, up to the next blank one. */
export function answeredIn(message: string) {
  const lines = message.split("\n");
  const at = lines.findIndex((l) => /^Flags answered:\s*$/.test(l.trim()));
  const start = lines.findIndex((l, i) => at !== -1 && i > at && l.trim());
  if (start === -1) {
    return [];
  }
  const end = lines.findIndex((l, i) => i > start && !l.trim());
  return lines.slice(start, end === -1 ? undefined : end);
}

/**
 * Whether a text names a place as a token: not inside a longer path or word, nor a doc followed by " ›" (one of its nodes); with
 * `words`, a node's label not followed by more of a longer one's words.
 */
function token(text: string, place: string, words: boolean) {
  const path = /[\p{L}\p{N}_./-]/u;
  const more = words
    ? /^(?:[\p{L}\p{N}_./-]| [\p{L}\p{N}])/u
    : /^(?:[\p{L}\p{N}_./-]| ›)/u;
  for (let i = text.indexOf(place); i !== -1; i = text.indexOf(place, i + 1)) {
    if (
      !path.test(text[i - 1] ?? "") &&
      !more.test(text.slice(i + place.length))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a line of that paragraph answers a flag: it names the flag's place before its first ": ", as a token; a doc's node, by
 * its doc and its label's words before " · " or ": " too, so "docs/decisions.md › ADR-079, ADR-083" answers each, and
 * "docs/notes.md › Doubts" a node whose label goes on after a colon, which would end the place here.
 */
export function answers(lines: readonly string[], f: Flag) {
  const place = placeOf(f);
  const [doc, label] = place.split(" › ");
  const key = label?.split(/ · |: /)[0];
  return lines.some((l) => {
    const head = l.split(": ")[0]!;
    const [at, labels] = head.split(" › ");
    return (
      token(head, place, key !== undefined) ||
      (key !== undefined &&
        labels !== undefined &&
        token(at!, doc!, false) &&
        token(labels, key, true))
    );
  });
}

/** A commit message as git keeps it: cut at the scissors line (git commit -v), its comment lines stripped (the editor's template). */
const kept = (root: string, message: string) =>
  execFileSync("git", ["-C", root, "stripspace", "--strip-comments"], {
    encoding: "utf-8",
    input: message.split(/^\S+ -{24} >8 -{24}$/m)[0],
  });

/**
 * The flags of what a commit holds left neither fixed nor answered (the commit-msg hook, `treefy check --commit <message file>`):
 * what's staged, reviewed as the commit it makes on HEAD, every flag of it, each not answered in the message. A merge's commit
 * brings what was reviewed where it was made, and is let through.
 */
export async function commitFlags(dir: string, messageFile: string) {
  const root = topOf(dir);
  let merging = "";
  try {
    merging = git("-C", root, "rev-parse", "-q", "--verify", "MERGE_HEAD");
  } catch {}
  if (merging.trim() || !git("-C", root, "diff", "--cached", "--name-only")) {
    return [];
  }
  let parent: string[] = [];
  try {
    parent = [
      "-p",
      git("-C", root, "rev-parse", "-q", "--verify", "HEAD").trim(),
    ];
  } catch {}
  // What's staged as a commit on HEAD (none on a first commit), from the index git's hook environment names (git commit -a's, a
  // partial commit's); never signed, no hook run
  const rev = git(
    "-C",
    root,
    "-c",
    "user.name=treefy",
    "-c",
    "user.email=treefy@localhost",
    "commit-tree",
    "--no-gpg-sign",
    ...parent,
    "-m",
    "staged",
    git("-C", root, "write-tree").trim()
  ).trim();
  // The review reads every repo as it is: git's hook environment names this checkout's git folder and index, which another
  // worktree's git status would read as its own
  for (const k of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE"]) {
    delete process.env[k];
  }
  const r = await review(
    io,
    root,
    { kind: "commit", rev },
    await linkedAt(root)
  );
  const lines = answeredIn(kept(root, readFileSync(messageFile, "utf-8")));
  // This checkout's own uncommitted changes are what the commit holds
  return r.flags.filter(
    (f) => !(f.kind === "overlap" && f.worktree === root) && !answers(lines, f)
  );
}
