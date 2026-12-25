import { join } from "node:path";

import { submodules } from "@treefy/core";

import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import type { Repo, Served } from "../repos/repo";
import { act, Refusal } from "./actions";

/** Whether a path is this repo's own, "", or one of its submodules'. */
const holdsRepo = async ({ top }: Repo, at: string) =>
  !at || (await submodules(io, top)).some(([, p]) => p === `${at}/`);

/**
 * A repo's PRs, a PR's description and where its work stands, each as kept; the repo synced with its remote; a PR acted on.
 */
export async function prsRoutes(
  { req, url, q }: Ask,
  repo: Repo,
  { gh }: Served
): Promise<Response | undefined> {
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/prs": {
      try {
        // Its own, as the graph the PRs page draws; or `inside`, a graph for each repo in it, naming that repo
        return await (q("inside") ? repo.prsInside : repo.prs).answer(q);
      } catch (e) {
        return fail(500, `the PRs weren't read: ${message(e)}`);
      }
    }
    case "GET /api/pr": {
      // A PR's number, and nothing else, since gh takes it
      const n = q("number");
      if (!/^[1-9]\d*$/.test(n)) {
        return fail(400, "number is a PR's number");
      }
      const at = q("repo");
      if (!(await holdsRepo(repo, at))) {
        return fail(400, `no repo ${at} here`);
      }
      try {
        return await repo.prBody(Number(n), at).answer(q);
      } catch (e) {
        return fail(500, `the PR's description wasn't read: ${message(e)}`);
      }
    }
    case "POST /api/sync": {
      return Response.json(await repo.sync(q("again") === "1"));
    }
    case "GET /api/lanes": {
      try {
        return await repo.lanes.answer(q);
      } catch (e) {
        return fail(500, `the branches weren't read: ${message(e)}`);
      }
    }
    case "POST /api/prs/merge":
    case "POST /api/prs/review":
    case "POST /api/prs/viewed":
    case "POST /api/prs/restack":
    case "POST /api/prs/cleanup":
    case "POST /api/prs/checkout": {
      // A refusal says why, gh's in its words
      const body: unknown = await req.json().catch(() => undefined);
      // The repo it's in: this one, or one of its submodules, by its path
      const at = q("repo");
      if (!(await holdsRepo(repo, at))) {
        return fail(400, `no repo ${at} here`);
      }
      const graph = repo.prsIn(at);
      try {
        const action = url.pathname.slice("/api/prs/".length);
        const done = await act(
          io,
          gh,
          join(repo.top, at),
          await graph.value(),
          action,
          body
        );
        // Its PRs read again, as the page's own are by its next ask, which waits for them; a file marked Viewed is nothing they show
        if (at && action !== "viewed") {
          void graph.again().catch(() => {});
        }
        return Response.json(done);
      } catch (e) {
        return e instanceof Refusal
          ? fail(e.status, e.message)
          : fail(500, message(e));
      }
    }
  }
  return undefined;
}
