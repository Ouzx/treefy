import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import {
  answered,
  catalog,
  doubtsIn,
  flagIds,
  keptAnswers,
  mustNodes,
  parts,
  review,
  workOf,
} from "@treefy/core";
import type { Review } from "@treefy/core";
import { whereTo } from "@treefy/local/app/modules/settings/linked";
import { io } from "@treefy/local/shared/io";
import { dismissedRepos, linkedRepos } from "@treefy/local/shared/links";
import { answers, doubts, home } from "@treefy/local/shared/notes";

import { reviewMarkdown } from "../shared/body";
import { has, misused, read } from "../shared/command";
import type { Command } from "../shared/command";
import {
  bodiesOf,
  elsewhereOf,
  git,
  notRead,
  notYet,
  pathIn,
  prsFor,
  targetIn,
  topOf,
} from "../shared/repo";

/**
 * The repos a review's links lead into that aren't linked to the project, each with the docs those links are in: a link that names
 * nothing (a stale flag naming no tree doc) whose first folder is no folder at the top of the doc's own repo, no repo linked, nor a name the repo goes by; never one
 * dismissed in the app, as a repo you don't have.
 */
function unlinkedOf(
  r: Review,
  root: string,
  repos: Record<string, string>,
  dismissed: readonly string[]
) {
  const main = git("-C", root, "worktree", "list", "--porcelain")
    .split("\n")[0]!
    .replace(/^worktree /, "");
  const out = new Map<string, string[]>();
  for (const f of r.flags) {
    // Only a link to no tree doc at all; one to a doc here that lacks the node is no repo to link
    if (f.kind !== "stale" || !/\]\]: no tree doc /.test(f.text)) {
      continue;
    }
    const link = /^\[\[([^#|\]]+)/.exec(f.ref)?.[1];
    if (!link) {
      continue;
    }
    // Folders are those at the top of the doc's own repo: the submodule's in a workspace
    const at = r.repos
      .map((x) => x.path)
      .filter((x) => !x || f.doc.startsWith(`${x}/`))
      .sort((x, y) => y.length - x.length)[0];
    const top = join(root, at ?? "");
    const folders = readdirSync(top, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== ".git")
      .map((e) => e.name);
    const to = whereTo(link.trim(), [], { repos, folders }, [
      basename(top),
      basename(main),
    ]);
    if (to?.kind === "unlinked" && !dismissed.includes(to.repo)) {
      out.set(to.repo, [...new Set([...(out.get(to.repo) ?? []), f.doc])]);
    }
  }
  return out;
}

/** A review of what a word names in the repo around a folder, as Markdown; the repos its links lead into that aren't linked, named. */
export async function reviewText(dir: string, word?: string) {
  const root = topOf(dir);
  const { store } = await home(io, root);
  const linked = linkedRepos(store);
  const target = await targetIn(root, word, dir);
  const [r, left] = await Promise.all([
    review(io, root, target, linked),
    notRead(root, target, word),
  ]);
  return (
    reviewMarkdown(
      r,
      git("-C", root, "rev-parse", "--short", r.repos[0]!.base).trim(),
      unlinkedOf(r, root, linked, dismissedRepos(store))
    ) + notYet(left, "review")
  );
}

/** What a word names in the repo around a folder, reviewed there, and the answers its agent keeps to its flags, by their words. */
export async function reviewHere(dir: string, word?: string) {
  const top = topOf(dir);
  const { root, store } = await home(io, top);
  const target = await targetIn(top, word, dir);
  const [r, of, at] = await Promise.all([
    review(io, top, target, linkedRepos(store)),
    workOf(io, top, target),
    pathIn(root, top),
  ]);
  return {
    top,
    store,
    r,
    of,
    at,
    kept: keptAnswers(r, answers(store), of, at),
  };
}

/**
 * The PR body and the comments its flows continue in, for what a word names in the repo around a folder (ADR-128): its doubts, each
 * flag's answer, one its agent keeps or one an open PR of it gives already, and on a branch across a workspace, each other repo with a
 * PR of its own for it left to that PR, as treefy ready reads them.
 */
export async function prPartsOf(dir: string, word?: string) {
  const { top, store, r, of, kept } = await reviewHere(dir, word);
  const prs = await prsFor(top, r, of);
  return parts(
    r,
    doubtsIn(r.files, doubts(store)),
    r.target.kind === "branch" ? elsewhereOf(prs) : {},
    { ...answered(r, bodiesOf(prs)), ...kept }
  );
}

export const reviewCommand: Command = {
  name: "review",
  does: "a change by its flows: the docs it touches, its flags, and each changed line's nodes",
  use: [
    "review [<change>] [--json]",
    "review [<change>] --body",
    "review [<change>] --comments <folder>",
  ],
  more: `--body prints a PR's body: ## Flow, ## Flags, each with the answer kept to it (treefy flag set) or given in the PR's body already, ## Doubts where there are any, and ## Changed files, empty till treefy files fills it once the PR has its url.
--comments writes what goes past a body's room into the folder, a file for each comment, and prints their paths; none when the body holds it all.
--json: target, repos, docs (their trees and sections as diffs), files (their hunks), links (the node behind each hunk, by its id in the doc's diff tree), flags, each with its id and answer, must (the must-read nodes touched, by name), and the repo's catalog, variants and flows.
A PR stacked on another branch is commit:<that branch>..HEAD.`,
  writes: (words) => has(words, "--comments"),
  async run(words, ctx) {
    const { values: v, rest } = read(words, {
      body: { type: "boolean" },
      comments: { type: "string" },
    });
    const [word] = rest;
    if (v.comments !== undefined) {
      if (!v.comments) {
        return misused();
      }
      const { comments } = await prPartsOf(ctx.dir, word);
      const folder = resolve(ctx.dir, v.comments);
      mkdirSync(folder, { recursive: true });
      return comments
        .map((text, i) => {
          const name = `flow-${i + 1}.md`;
          writeFileSync(join(folder, name), text);
          return `${join(v.comments!, name)}\n`;
        })
        .join("");
    }
    if (v.body) {
      return (await prPartsOf(ctx.dir, word)).body;
    }
    if (!v.json) {
      return reviewText(ctx.dir, word);
    }
    const { top, r, at, kept } = await reviewHere(ctx.dir, word);
    const ids = flagIds(r, at);
    return `${JSON.stringify(
      {
        ...r,
        flags: r.flags.map((f) => ({
          id: ids.get(f.text),
          ...f,
          ...(kept[f.text] && { answer: kept[f.text] }),
        })),
        must: mustNodes(r),
        ...(await catalog(io, top)),
      },
      null,
      2
    )}\n`;
  },
};
