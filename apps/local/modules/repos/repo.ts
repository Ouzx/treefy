import { join, relative } from "node:path";

import { each, review, submodules, targetOf } from "@treefy/core";
import type { Review } from "@treefy/core";

import { SYNC_EVERY } from "../../app/types";
import type { Far, Pr, PrGraph, Synced } from "../../app/types";
import { project as projectOf } from "../../shared/data";
import { hashOf, message } from "../../shared/http";
import { io } from "../../shared/io";
import { linkedRepos } from "../../shared/links";
import { home } from "../../shared/notes";
import { watchRepo, watchReview, watchStore } from "../live/watch";
import { lanes as lanesOf } from "../prs/lanes";
import { baseIn, basesOf, prGraph } from "../prs/prs";
import type { Gh } from "../prs/prs";
import { tasksOf } from "../tasks/tasks";
import { keep } from "./keep";
import type { Kept } from "./keep";

/** A repo it serves, by its top folder and the name it's served under, with its own store, project, reviews and PRs, each kept. */
export const repoAt = (
  top: string,
  name: string,
  {
    gh,
    fetch,
    cacheOf,
    tell,
    prsAt,
  }: {
    gh: Gh;
    /** Fetches the repo's remote, false when it has none (sync.ts#fetchRemote). */
    fetch: (top: string) => Promise<boolean>;
    cacheOf: (store: string) => Promise<string>;
    tell: (project: string, marks?: boolean) => void;
    /** The PRs of the repo at a top folder, when the server serves it too. */
    prsAt: (top: string) => Kept<PrGraph> | undefined;
  }
) => {
  // The notes and tours, in the store of the outermost repo around it, where the CLI keeps them too
  let homed: ReturnType<typeof home> | undefined;
  const store = () => (homed ??= home(io, top)).then((h) => h.store);
  // Its path from that repo's root, "" for its own: what the review file names it by, for every app
  const path = () =>
    (homed ??= home(io, top)).then((h) => relative(h.root, top));
  // The copies kept on disk: in the store, under this version of the code and this repo; other versions' go
  const disk = (key: string) => async () =>
    join(await cacheOf(await store()), hashOf(top), `${key}.json`);
  const project = keep(
    async () => ({ ...(await projectOf(io, top)), name }),
    0,
    disk("project")
  );
  // The PRs, read again behind the graph kept once it is a minute old
  const prs = keep(() => prGraph(io, top, gh), 60_000, disk("prs"));
  // The PRs of each repo in it, by its path: a workspace's tasks have a PR in each; the ones kept where that repo is served too
  const inside = new Map<string, Kept<PrGraph>>();
  const prsIn = (at: string): Kept<PrGraph> => {
    const there = join(top, at);
    const known = at ? (prsAt(there) ?? inside.get(at)) : prs;
    if (known) {
      return known;
    }
    const graph = keep(
      () => prGraph(io, there, gh),
      60_000,
      async () => join(await cacheOf(await store()), hashOf(there), "prs.json")
    );
    inside.set(at, graph);
    return graph;
  };
  // The PRs of all of those, each with the repo it's in: the copies the tasks and a sync keep, however old, so a page that asks for
  // them every few seconds asks GitHub for none
  const prsInside = keep(
    async () =>
      (
        await each(await submodules(io, top), 4, async ([, prefix]) => {
          const at = prefix.slice(0, -1);
          const g = await prsIn(at)
            .value()
            .catch(() => undefined);
          return (g?.prs ?? [])
            .filter((p) => p.number)
            .map((p): Pr => ({ ...p, repo: at }));
        })
      ).flat(),
    0,
    disk("prs-inside")
  );
  // Each PR's description as its author wrote it, in the repo it's in, read by gh and kept as the graph is: a minute, then read again
  // behind the copy (ADR-118)
  const bodies = new Map<string, ReturnType<typeof keep<{ body: string }>>>();
  const prBody = (n: number, at = "") => {
    const id = at ? `${hashOf(at)}-${n}` : String(n);
    let b = bodies.get(id);
    if (!b) {
      b = keep(
        async () => ({
          body:
            (
              JSON.parse(
                await gh(
                  ["pr", "view", String(n), "--json", "body"],
                  join(top, at)
                )
              ) as { body?: string | null }
            ).body ?? "",
        }),
        60_000,
        disk(`pr-${id}`)
      );
      bodies.set(id, b);
    }
    return b;
  };
  // Synced with its remote, as the app asks (ADR-117): fetched, then the PRs read again, however young the graph kept, so a branch's
  // new PR shows as one; one at a time, an ask while one runs getting that one. A failed fetch says why, the PRs read all the same.
  // Whether it moved any of the remote's branches here is told, so a page reads the project again only then; and a sync under
  // SYNC_EVERY old is answered again, moving nothing, unless asked `again`: each tab keeps its own clock, and they share one fetch
  let syncing: Promise<Synced> | undefined;
  let last: Synced | undefined;
  const branches = () =>
    io.git(["-C", top, "for-each-ref", "refs/remotes"]).catch(() => "");
  const sync = (again = false) =>
    !again && !syncing && last && Date.now() - Date.parse(last.at) < SYNC_EVERY
      ? Promise.resolve({ ...last, moved: false })
      : (syncing ??= (async (): Promise<Synced> => {
          let error: string | undefined;
          const before = await branches();
          const remote = await fetch(top).catch(
            (e: unknown) => ((error = message(e)), true)
          );
          const moved = (await branches()) !== before;
          await Promise.all(
            [prs, ...inside.values()].map((g) => g.again().catch(() => {}))
          );
          return (last = {
            at: new Date().toISOString(),
            remote,
            moved,
            ...(error && { error }),
          });
        })().finally(() => (syncing = undefined)));
  // Where the work stands: each branch against the base, read again behind the copy kept, as a project is
  const lanes = keep(() => lanesOf(io, top), 0, disk("lanes"));
  // Each entry's review, a commit's too, as each reads the tree docs around it as their working trees hold them; files read the
  // one kept. Each reads the links into the repos linked to the project there (links.ts), and its copy on disk is kept by them
  // too. The newest 100 asked for are held, the one asked for longest ago dropped first: asked again, it starts from its copy on disk
  const reviews = new Map<string, ReturnType<typeof keep<Review>>>();
  const reviewOf = (id: string) => {
    let r = reviews.get(id);
    reviews.delete(id);
    if (!r) {
      // A branch's part in each repo starts where its open PR there merges into, as GitHub compares it; its copy is kept by them too
      const bases = async () =>
        id.startsWith("branch:")
          ? basesOf(io, top, id.slice("branch:".length), gh)
          : {};
      reviews.set(
        id,
        (r = keep(
          async () => {
            const target = await targetOf(io, top, id);
            return review(
              io,
              top,
              target.kind === "branch"
                ? { ...target, bases: await bases() }
                : target,
              linkedRepos(await store())
            );
          },
          0,
          async () =>
            disk(
              `review-${hashOf(`${id}\0${JSON.stringify(linkedRepos(await store()))}\0${JSON.stringify(await bases())}`)}`
            )()
        ))
      );
    }
    reviews.set(id, r);
    for (const old of reviews.keys()) {
      if (reviews.size <= 100) {
        break;
      }
      reviews.delete(old);
    }
    return r;
  };
  // The work here as tasks, across its repos (ADR-133): read again behind the copy kept, as a project is
  let far: Far = {};
  const tasks = keep(
    () =>
      tasksOf(
        io,
        {
          top,
          store,
          path,
          project,
          reviewOf,
          prsIn,
          baseIn: (at, branch) => baseIn(join(top, at), branch, gh),
        },
        (now) => (far = now)
      ).finally(() => (far = {})),
    0,
    disk("tasks")
  );
  // Read ahead: the project, then each review it lists, one at a time, in its order; and the PRs
  const ahead = () => {
    void project
      .value()
      .then(async (p) => {
        for (const e of p.entries) {
          await reviewOf(e.id)
            .value()
            .catch(() => {});
        }
      })
      .catch(() => {});
    void prs.value().catch(() => {});
    void lanes.value().catch(() => {});
  };
  // Watched while a page listens: a change on disk or in git is told to every page, which asks again for what it shows; a change
  // to the review file, its own or another app's, is told apart, as the review alone is read again for it. A repo whose home is
  // another, a submodule served on its own, has the home's store outside its git folder, so the store is watched for it too.
  // Gives what is kept once all watch
  let watched: { ready: Promise<unknown>; stop: () => void } | undefined;
  const watching = (on: boolean) => {
    if (on && !watched) {
      const repo = watchRepo(io, top, () => tell(name));
      const marks = watchReview(store(), () => tell(name, true));
      const kept = watchStore(
        path().then((p) => (p ? store() : undefined)),
        () => tell(name)
      );
      watched = {
        ready: Promise.all([repo.ready, marks.ready, kept.ready]),
        stop: () => (repo.stop(), marks.stop(), kept.stop()),
      };
    } else if (!on) {
      (watched?.stop(), (watched = undefined));
    }
    return watched?.ready;
  };
  return {
    top,
    store,
    path,
    project,
    prs,
    prsIn,
    prsInside,
    tasks,
    far: () => far,
    prBody,
    sync,
    lanes,
    reviewOf,
    /** Drops the reviews held, so each is read again: the repos linked to the project changed. */
    forget: () => reviews.clear(),
    ahead,
    watching,
  };
};

/** A repo served, as the routes reach it. */
export type Repo = ReturnType<typeof repoAt>;

/** What serve() hands every route: the repos it serves, and the run's own state and ways out (server.ts#serve). */
export interface Served {
  repos: Map<string, Repo>;
  started: string | undefined;
  add: (top: string) => string;
  list: string;
  listed: () => string[];
  listeners: Set<(project: string, marks: boolean) => void>;
  drawn: Map<string, string>;
  cloning: Map<string, Promise<void>>;
  searching: Map<string, AbortController>;
  gh: Gh;
  pick: () => Promise<string | undefined>;
  launch: (path: string) => void;
  version: string;
  open: (project?: string, route?: string) => void;
  end: () => void;
}
