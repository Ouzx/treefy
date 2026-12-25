import { basename, join } from "node:path";

import { each, submodules } from "@treefy/core";
import type { Pr } from "@treefy/local/app/types";
import { gh, graphIn, prGraph } from "@treefy/local/modules/prs/prs";
import type { Gh } from "@treefy/local/modules/prs/prs";
import { io } from "@treefy/local/shared/io";
import { home } from "@treefy/local/shared/notes";

/** A PR as it's named where it's said: its repo's folder and its number, `app#12`; a branch with none, by its name. */
export const nameOf = (p: Pr, root: string) =>
  p.number ? `${basename(p.repo ?? root)}#${p.number}` : p.head;

/** The PRs of every repo in the workspace around a folder, and the branches with none, as the app draws them; `silent`, the repos GitHub didn't answer for. */
export async function prsHere(dir: string, run: Gh = gh) {
  const { root, store } = await home(io, dir);
  const inner = (await submodules(io, root)).map(([, prefix]) =>
    prefix.slice(0, -1)
  );
  const graphs = await each(["", ...inner], 6, async (repo) => {
    const g = await prGraph(io, join(root, repo), run);
    return repo ? graphIn(repo, g) : g;
  });
  const silent = graphs
    .filter((g) => g.source === "local")
    .map((g) => basename(g.repo ?? root));
  return {
    root,
    store,
    prs: graphs.flatMap((g) => g.prs),
    silent,
    /** GitHub answered for none of them. */
    none: silent.length === graphs.length,
  };
}
