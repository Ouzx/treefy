import { execFileSync } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";

import { docsNaming, idOf, review, targetOf } from "@treefy/core";
import { io } from "@treefy/local/io";
import {
  active,
  home,
  listing,
  named,
  resolveNote,
  saveTour,
  sessions,
  tour,
  tourFor,
  tourText,
} from "@treefy/local/notes";

import { docsMarkdown, reviewMarkdown } from "./body";
import { TOOLS } from "./tools";
import type { ToolInput } from "./tools";

// The verbs every surface runs on a repo through Node: the CLI's commands, treefy mcp's tools, VS Code's tools

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8", maxBuffer: Infinity });

/** The repo's top folder around a folder. */
export const topOf = (dir: string) =>
  git("-C", dir, "rev-parse", "--show-toplevel").trim();

/** The tree docs in a repo, each with its title; given files (from its top), only the docs whose nodes name one, each with those nodes and the references that name them. */
export async function docs(top: string, paths: string[]) {
  return docsMarkdown(await docsNaming(io, top, paths));
}

/** A word for what to review: a path to a worktree starts with . or /; any other word is a name. */
export const folder = (word?: string, from = ".") =>
  word && /^[./]/.test(word) ? resolve(from, word) : word;

/** A word for notes and tours: a path to a worktree (it starts with . or /), any submodule's included, else a name. */
export const entryWord = (word: string, from = ".") =>
  /^[./]/.test(word) ? `worktree:${resolve(from, word)}` : word;

/** A review of what a word names in the repo around a folder, as Markdown. */
export async function reviewText(dir: string, word?: string) {
  const root = topOf(dir);
  const r = await review(io, root, await targetOf(io, root, folder(word, dir)));
  return reviewMarkdown(
    r,
    git("-C", root, "rev-parse", "--short", r.repos[0]!.base).trim()
  );
}

/** The open notes of the session the app shows, or the one named, or every one's, as Markdown; `how` says how to resolve one. */
export async function notesText(
  dir: string,
  o: { session?: string; all?: boolean },
  how?: string
) {
  const { store } = await home(io, dir);
  const id = o.session ?? active(store);
  const list = sessions(store).filter((x) => o.all || x.id === id);
  return list.length
    ? listing(store, list, how)
    : "No review session yet: leave notes in the treefy app.\n";
}

/** The tour a word's change has, as Markdown; given Markdown, that tour checked and saved instead. */
export async function tourOf(dir: string, word?: string, md?: string) {
  const { root, store } = await home(io, dir);
  const target = word
    ? await named(io, root, entryWord(word, dir))
    : await targetOf(io, topOf(dir));
  if (md !== undefined) {
    saveTour(store, await tourFor(io, root, target, md));
    return `Saved the tour for ${idOf(target)}.`;
  }
  const saved = tour(store, idOf(target));
  if (!saved) {
    throw new Error(
      `no tour for ${idOf(target)}: write one with treefy tour --write <tour.md>`
    );
  }
  return tourText(saved);
}

/** A tool's answer, as treefy mcp gives it: each verb on the repo it names. */
export async function tool(
  name: string,
  a: Partial<ToolInput>
): Promise<string> {
  if (!TOOLS.some((t) => t.name === name)) {
    throw new Error(`no tool ${name}`);
  }
  if (typeof a.repo !== "string" || !isAbsolute(a.repo)) {
    throw new Error("repo: the absolute path of a folder in a repo");
  }
  const dir = a.repo;
  if (name === "notes") {
    return notesText(
      dir,
      a,
      "treefy's resolve tool, with the note's id and what you did"
    );
  }
  if (name === "resolve") {
    resolveNote((await home(io, dir)).store, a.id ?? "", a.reply);
    return `Resolved ${a.id}.`;
  }
  if (name === "tour") {
    return tourOf(dir, a.target, a.markdown);
  }
  if (name === "review") {
    return reviewText(dir, a.target);
  }
  const top = topOf(dir);
  return docs(
    top,
    (a.paths ?? []).map((p) => relative(top, resolve(top, p)))
  );
}
