import { join } from "node:path";

import { submodules } from "@treefy/core";

import type { PrLink } from "../../app/types";
import { fail, message, PR } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import { deleteLink, links, saveLink } from "../../shared/notes";
import type { Repo, Served } from "../repos/repo";
import { act, Refusal } from "./actions";

/** Whether a path is this repo's own, "", or one of its submodules'. */
const holdsRepo = async ({ top }: Repo, at: string) =>
  !at || (await submodules(io, top)).some(([, p]) => p === `${at}/`);

/**
 * A repo's PRs, a PR's description and where its work stands, each as kept; the repo synced with its remote; a PR acted on; the
 * links drawn between PRs.
 */
export async function prsRoutes(
  { req, url, q }: Ask,
  repo: Repo,
  { gh }: Served
): Promise<Response | undefined> {
  const { store } = repo;
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/prs": {
      try {
        // Its own, as the graph the PRs page draws; or `inside`, a graph for each repo in it, naming that repo
        return await (q("inside") ? repo.prsInside : repo.prs).answer(
          q("after"),
          q("again") === "1"
        );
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
        return await repo.prBody(Number(n), at).answer(q("after"));
      } catch (e) {
        return fail(500, `the PR's description wasn't read: ${message(e)}`);
      }
    }
    case "POST /api/sync": {
      return Response.json(await repo.sync(q("again") === "1"));
    }
    case "GET /api/lanes": {
      try {
        return await repo.lanes.answer(q("after"));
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
    case "GET /api/links": {
      return Response.json(links(await store()));
    }
    case "POST /api/links": {
      const body: unknown = await req.json().catch(() => undefined);
      const end = (v: unknown) => typeof v === "string" && PR.test(v);
      const l = body as PrLink;
      const ok =
        typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        Object.keys(body).every((k) => ["from", "to", "note"].includes(k)) &&
        end(l.from) &&
        end(l.to) &&
        l.from !== l.to &&
        (l.note === undefined ||
          (typeof l.note === "string" && l.note.length <= 500));
      if (!ok) {
        return fail(
          400,
          'a link is {"from", "to", "note"?}: two different PRs (pr:<n>) or branches (branch:<name>), or pr:<path>:<n> in a repo inside, a note of at most 500 characters'
        );
      }
      saveLink(await store(), l);
      return Response.json(l);
    }
    case "DELETE /api/links": {
      return deleteLink(await store(), q("from"), q("to"))
        ? new Response(null, { status: 204 })
        : fail(404, `no link from ${q("from")} to ${q("to")}`);
    }
  }
  return undefined;
}
