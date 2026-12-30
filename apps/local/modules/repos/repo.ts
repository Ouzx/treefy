import { basename, join } from "node:path";

import { each, review, submodules, targetOf } from "@treefy/core";
import type { Review } from "@treefy/core";

import { SYNC_EVERY } from "../../app/types";
import type { PrGraph, Synced } from "../../app/types";
import { project as projectOf } from "../../shared/data";
import { hashOf, message } from "../../shared/http";
import { fromRoot, io } from "../../shared/io";
import { linkedRepos } from "../../shared/links";
import { home } from "../../shared/notes";
import { watchRepo, watchReview, watchStore } from "../live/watch";
import { lanesHere } from "../prs/lanes";
import {
  baseOf,
  basesKept,
  basesOf,
  basesRead,
  graphIn,
  prGraph,
} from "../prs/prs";
import type { Gh } from "../prs/prs";
import { keep } from "./keep";
import type { Kept } from "./keep";
import {
  holding,
  lanesStamp,
  placesStamp,
  projectStamp,
  reviewStamp,
  sceneOf,
} from "./scene";
import type { Scene } from "./scene";

/** Each repo's branches here as its PRs were last read with, and when. */
const readWith = new Map<string, { heads: string; at: number }>();
const headsOf = (top: string) =>
  io.git(["-C", top, "for-each-ref", "refs/heads"]).catch(() => "");
/** The repos GitHub didn't answer for the last time their PRs were read, though it had before. */
const unread = new Set<string>();
/**
 * A repo's PRs read (prs.ts#prGraph), the branches it read them with remembered. Where GitHub answered before and doesn't now, the
 * ones read then stay: a moment without it is no repo without PRs.
 */
async function readPrs(top: string, gh: Gh, was?: PrGraph) {
  readWith.set(top, { heads: await headsOf(top), at: Date.now() });
  const g = await prGraph(io, top, gh);
  const lost = g.source === "local" && was?.source === "github";
  unread[lost ? "add" : "delete"](top);
  return lost ? was : g;
}
/** Whether a branch moved, came or went in a repo since its PRs were read, over a minute ago: an agent's commits there show without a sync. */
async function moved(top: string) {
  const was = readWith.get(top);
  return (
    !!was && Date.now() - was.at > 60_000 && was.heads !== (await headsOf(top))
  );
}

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
    /** Fetches a repo's remote, its own or one inside it, false when it has none (sync.ts#fetchRemote). */
    fetch: (top: string) => Promise<boolean>;
    cacheOf: (store: string) => Promise<string>;
    tell: (project: string, marks?: boolean) => void;
    /** The PRs of the repo at a top folder, when the server serves it too. */
    prsAt: (top: string) => Kept<PrGraph> | undefined;
  }
) => {
  // The notes and tours, in the store of the outermost repo around it, where the CLI keeps them too
  let homed: ReturnType<typeof home> | undefined;
  const homeOf = () =>
    (homed ??= home(io, top).catch((e: unknown) => {
      // Asked again: its folder may be back
      homed = undefined;
      throw e;
    }));
  const store = () => homeOf().then((h) => h.store);
  // Its path from that repo's root, "" for its own: what the review file names it by, for every app
  const path = () => homeOf().then((h) => fromRoot(h.root, top));
  // The copies kept on disk: in the store, under this version of the code and this repo; other versions' go
  const disk = (key: string) => async () =>
    join(await cacheOf(await store()), hashOf(top), `${key}.json`);
  // What the answers below stand on (scene.ts), read once for all that ask until the watcher hears of a change; a repo linked, which no
  // one watches, read again every few seconds, and as the links change, which the store alone tells. None while no page listens, or a folder isn't watched, or git can't say: then each is built
  let scene:
    | {
        at: number;
        when: number;
        links: string;
        read: Promise<Scene | undefined>;
      }
    | undefined;
  const now = async () => {
    const at = watched?.seen();
    if (at === undefined) {
      return undefined;
    }
    const linked = linkedRepos(await store());
    const links = JSON.stringify(linked);
    const most = Object.keys(linked).length ? 2000 : 60_000;
    if (
      scene?.at !== at ||
      scene.links !== links ||
      Date.now() - scene.when > most
    ) {
      scene = {
        at,
        when: Date.now(),
        links,
        read: sceneOf(io, top, linked).catch(() => undefined),
      };
    }
    return scene.read;
  };
  const project = keep(
    async () => ({ ...(await projectOf(io, top)), name }),
    0,
    disk("project"),
    async () => {
      const s = await now();
      // Its name too, which another run may serve it by
      return s && `${name} ${projectStamp(s)}`;
    }
  );
  // The PRs, read again behind the graph kept once it is a minute old
  const prs = keep<PrGraph>(
    (was) => readPrs(top, gh, was),
    60_000,
    disk("prs")
  );
  // The PRs of each repo in it, by its path; the ones kept where that repo is served too
  const inside = new Map<string, Kept<PrGraph>>();
  const prsIn = (at: string): Kept<PrGraph> => {
    const there = join(top, at);
    const known = at ? (prsAt(there) ?? inside.get(at)) : prs;
    if (known) {
      return known;
    }
    const graph = keep<PrGraph>(
      (was) => readPrs(there, gh, was),
      60_000,
      async () => join(await cacheOf(await store()), hashOf(there), "prs.json")
    );
    inside.set(at, graph);
    return graph;
  };
  // The PRs of all of those, a graph each (graphIn). The copies a sync keeps, however
  // old, so a page that asks every few seconds asks GitHub for none: but one whose branches moved here since is read again, once a
  // minute at most, and one being read, as after an action on it, is waited for
  const prsInside = keep(async () =>
    (
      await each(await submodules(io, top), 6, async ([there, prefix]) => {
        const repo = prefix.slice(0, -1);
        const kept = prsIn(repo);
        const g = await (
          (await moved(there)) ? kept.again() : kept.settled()
        ).catch(() => undefined);
        return g ? [graphIn(repo, g)] : [];
      })
    ).flat()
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
  // Synced with its remote, as the app asks (ADR-117), and each repo inside it with its own (ADR-142), six at a time: fetched, then its
  // PRs read again, however young the graph kept, so a branch's new PR shows as one; one at a time, an ask while one runs getting that
  // one. A fetch that fails says why and in which repo, the others' going on and its PRs read all the same. Whether it moved any of
  // the remotes' branches here is told, so a page reads the project again only then; and a sync under SYNC_EVERY old is answered
  // again, moving nothing, unless asked `again`: each tab keeps its own clock, and they share one fetch
  let syncing: Promise<Synced> | undefined;
  let last: Synced | undefined;
  const syncOne = async (at: string) => {
    const there = join(top, at);
    const branches = () =>
      io.git(["-C", there, "for-each-ref", "refs/remotes"]).catch(() => "");
    /** The commits on the remote's branches now that none of them had before, nor any branch here. */
    const since = async (was: string) => {
      const old = was
        .split("\n")
        .flatMap((l) => l.split(" ", 1).filter(Boolean));
      const n = await io
        .git([
          "-C",
          there,
          "rev-list",
          "--count",
          "--remotes",
          "--not",
          "--branches",
          ...new Set(old),
        ])
        .catch(() => "0");
      return Number(n) || 0;
    };
    let error: string | undefined;
    const [before, into] = [await branches(), await basesRead(there)];
    const remote = await fetch(there).catch(
      (e: unknown) => ((error = message(e)), true)
    );
    const changed = (await branches()) !== before;
    const commits = changed ? await since(before) : 0;
    await prsIn(at)
      .again()
      .catch(() => {});
    // A PR moved to another base is another change to review, though no branch moved; so is one first read now, on another than main
    const now = await basesRead(there);
    const main = await baseOf(io, there, []);
    const rebased = [...(now ?? [])].some(
      ([head, base]) => (into?.get(head) ?? main) !== base
    );
    if (unread.has(there)) {
      error ??= "GitHub didn't answer for its PRs: the ones read before stay";
    }
    return {
      name: basename(there),
      remote,
      changed: changed || rebased,
      commits,
      error,
    };
  };
  const syncAll = async (): Promise<Synced> => {
    const inner = await submodules(io, top).catch(() => []);
    const all = await each(
      ["", ...inner.map(([, prefix]) => prefix.slice(0, -1))],
      6,
      syncOne
    );
    const failed = all.filter((r) => r.error !== undefined);
    const commits = all.reduce((n, r) => n + r.commits, 0);
    return (last = {
      at: new Date().toISOString(),
      remote: all.some((r) => r.remote),
      moved: all.some((r) => r.changed),
      ...(commits && { commits }),
      ...(failed.length && {
        error: failed
          .map((r) => (inner.length ? `${r.name}: ${r.error}` : r.error!))
          .join("\n"),
        ...(failed.length < all.length && {
          failed: failed.map((r) => r.name),
        }),
      }),
    });
  };
  const sync = (again = false) =>
    !again && !syncing && last && Date.now() - Date.parse(last.at) < SYNC_EVERY
      ? Promise.resolve({ ...last, moved: false, commits: undefined })
      : (syncing ??= syncAll().finally(() => (syncing = undefined)));
  // Where the work stands: each branch against the base, read again behind the copy kept, as a project is
  const lanes = keep(
    () => lanesHere(io, top),
    0,
    disk("lanes"),
    async () => {
      const s = await now();
      return s && lanesStamp(s);
    }
  );
  // Each entry's review, a commit's too, as each reads the tree docs around it as their working trees hold them; files read the
  // one kept. Each reads the links into the repos linked to the project there (links.ts), and its copy on disk is kept by them
  // too. The newest 100 asked for are held, the one asked for longest ago dropped first: asked again, it starts from its copy on disk
  // First what a server before this one read of the PRs, once
  let prsKept: Promise<unknown> | undefined;
  const reviews = new Map<string, ReturnType<typeof keep<Review>>>();
  const reviewOf = (id: string) => {
    let r = reviews.get(id);
    reviews.delete(id);
    if (!r) {
      // A branch's part in each repo starts where its open PR there merges into, as GitHub compares it; its copy is kept by them too
      const bases = async () => {
        if (!id.startsWith("branch:")) {
          return {};
        }
        const [branch, s] = [id.slice("branch:".length), await now()];
        await (prsKept ??= submodules(io, top)
          .catch(() => [])
          .then((inner) =>
            Promise.all(
              ["", ...inner.map(([, prefix]) => prefix.slice(0, -1))].map(
                (at) => basesKept(join(top, at), prsIn(at).known)
              )
            )
          ));
        return basesOf(io, top, branch, gh, undefined, s && holding(s, branch));
      };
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
            )(),
          async () => {
            const s = await now();
            return s && reviewStamp(s, id, await bases());
          }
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
  // Watched while a page listens, and while it reads ahead: a change on disk or in git is told to every page, which asks again for
  // what it shows; a change to the review file, its own or another app's, is told apart, as the review alone is read again for it.
  // A repo whose home is another, a submodule served on its own, has the home's store outside its git folder, so the store is
  // watched for it too. Gives what is kept once all watch
  let watched:
    | {
        ready: Promise<unknown>;
        seen: () => number | undefined;
        stop: () => void;
      }
    | undefined;
  let [listened, reading] = [false, false];
  const watch = () => {
    const on = listened || reading;
    if (on && !watched) {
      // It counts from none again: what was read by the last watch's count stands no more
      scene = undefined;
      const repo = watchRepo(io, top, () => tell(name));
      const marks = watchReview(store(), () => tell(name, true));
      const kept = watchStore(
        path().then((p) => (p ? store() : undefined)),
        () => tell(name)
      );
      watched = {
        ready: Promise.all([repo.ready, marks.ready, kept.ready]),
        seen: repo.seen,
        stop: () => (repo.stop(), marks.stop(), kept.stop()),
      };
    } else if (!on) {
      (watched?.stop(), (watched = undefined));
    }
    return watched?.ready;
  };
  const watching = (on: boolean) => ((listened = on), watch());
  // Read ahead, where no copy on disk holds it: the project, its PRs and lanes, then each review it lists that is still someone's turn,
  // one at a time, in its order; one of a branch that's done or a commit that's in is built as it's opened. Watched meanwhile, so each
  // has the stamp of what it was built from, and the page that opens next has none of them built again
  const ahead = async () => {
    reading = true;
    try {
      await watch();
      const p = await project.value();
      await Promise.all(
        [prs, lanes].map((k) => k.ahead().catch(() => undefined))
      );
      for (const e of p.entries) {
        if (reading && !e.stale && !e.integrated) {
          await reviewOf(e.id)
            .ahead()
            .catch(() => {});
        }
      }
    } finally {
      reading = false;
      void watch();
    }
  };
  /** Ends its watches, and what it reads ahead. */
  const close = () => {
    reading = false;
    void watching(false);
  };
  return {
    top,
    store,
    path,
    project,
    prs,
    prsIn,
    prsInside,
    prBody,
    sync,
    lanes,
    reviewOf,
    /** Drops the reviews held, so each is read again: the repos linked to the project changed. */
    forget: () => reviews.clear(),
    ahead,
    watching,
    close,
    /** Something here was written by an ask: what is asked next is read anew, before the watcher hears of it. */
    wrote: () => void (scene = undefined),
    /** The stamp of where the workspace's branches and worktrees stand, for an answer read from those. */
    places: async () => {
      const s = await now();
      return s && placesStamp(s);
    },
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
  visit: (url: string) => Promise<boolean>;
  version: string;
  open: (project?: string, route?: string) => void;
  /** A page says whether it is the window in front. */
  front: (page: string, on: boolean) => void;
  /** The first page listens for changes, or none does any more. */
  heard: (on: boolean) => void;
  end: () => void;
}
