import { readdirSync } from "node:fs";
import { basename, join } from "node:path";

import { review } from "@treefy/core";
import type { Review } from "@treefy/core";
import { whereTo } from "@treefy/local/app/modules/settings/linked";
import { io } from "@treefy/local/shared/io";
import { dismissedRepos, linkedRepos } from "@treefy/local/shared/links";
import { home } from "@treefy/local/shared/notes";

import { reviewMarkdown } from "../shared/body";
import { git, targetIn, topOf } from "../shared/repo";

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
  const r = await review(io, root, await targetIn(root, word, dir), linked);
  return reviewMarkdown(
    r,
    git("-C", root, "rev-parse", "--short", r.repos[0]!.base).trim(),
    unlinkedOf(r, root, linked, dismissedRepos(store))
  );
}
