import { readdirSync } from "node:fs";

import { branchOf, targetOf } from "@treefy/core";

import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import {
  autoLink,
  dismissedRepos,
  dismissRepo,
  linkedRepos,
  linkRepo,
  nameFlaw,
  nearRepos,
  unlinkRepo,
} from "../../shared/links";
import type { Repo, Served } from "../repos/repo";

/** The repos linked to a project: listed, linked, unlinked, dismissed, linked with no press, and where they likely are. */
export async function linkedRoutes(
  { req, url, q }: Ask,
  repo: Repo,
  { repos }: Served
): Promise<Response | undefined> {
  const { store } = repo;
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/linked":
    case "POST /api/linked":
    case "DELETE /api/linked":
    case "POST /api/linked/dismiss": {
      // The repos linked to the project, and the folders at its top: a link whose first folder is neither opens nothing (links.ts);
      // and the ones dismissed, which its docs link into and you don't have
      const linked = async () =>
        Response.json({
          repos: linkedRepos(await store()),
          folders: readdirSync(repo.top, { withFileTypes: true })
            .filter((e) => e.isDirectory() && e.name !== ".git")
            .map((e) => e.name)
            .sort(),
          dismissed: dismissedRepos(await store()),
        });
      if (req.method === "GET") {
        return linked();
      }
      if (req.method === "DELETE") {
        if (!unlinkRepo(await store(), q("name"))) {
          return fail(404, `no repo linked as ${q("name")}`);
        }
        repo.forget();
        return new Response(null, { status: 204 });
      }
      const body: unknown = await req.json().catch(() => undefined);
      const b = body as { name: unknown; path: unknown; dismissed: unknown };
      const keys =
        typeof body === "object" && body !== null && !Array.isArray(body)
          ? Object.keys(body).sort().join(",")
          : "";
      // A repo you don't have, dismissed by its name or brought back: its links ask no more
      if (url.pathname === "/api/linked/dismiss") {
        if (
          keys !== "dismissed,name" ||
          typeof b.dismissed !== "boolean" ||
          nameFlaw(b.name)
        ) {
          return fail(
            400,
            `send {"name": "<the first folder of the links into it>", "dismissed": true or false}: ${nameFlaw(b?.name) ?? "dismissed a boolean"}`
          );
        }
        dismissRepo(await store(), b.name as string, b.dismissed);
        return linked();
      }
      if (
        keys !== "name,path" ||
        typeof b.path !== "string" ||
        nameFlaw(b.name)
      ) {
        return fail(
          400,
          `send {"name": "<the first folder of the links into it>", "path": "<the repo's absolute path>"}: ${nameFlaw(b?.name) ?? "a path as a string"}`
        );
      }
      try {
        await linkRepo(await store(), b.name as string, b.path);
      } catch (e) {
        return fail(400, message(e));
      }
      // Each review is read again, a commit's kept one too; the watch tells the pages
      repo.forget();
      return linked();
    }
    case "POST /api/linked/auto": {
      // The repos by these names that sit beside the project on the branch of the review open, linked with no press
      const body: unknown = await req.json().catch(() => undefined);
      const b = body as { names: unknown; entry: unknown };
      if (
        !Array.isArray(b?.names) ||
        b.names.length > 100 ||
        b.names.some((n) => nameFlaw(n)) ||
        typeof b.entry !== "string"
      ) {
        return fail(
          400,
          'send {"names": [<repo names>], "entry": "<the review\'s entry>"}'
        );
      }
      let branch: string | undefined;
      try {
        branch = await branchOf(io, await targetOf(io, repo.top, b.entry));
      } catch (e) {
        return fail(404, message(e));
      }
      const done = await autoLink(
        await store(),
        repo.top,
        b.names as string[],
        branch,
        [...repos.values()].map((x) => x.top)
      );
      if (done.length) {
        repo.forget();
      }
      return Response.json(done);
    }
    case "GET /api/linked/near": {
      // Where the repos by these names likely are, to link with one press: beside the project, or served here (links.ts#nearRepos)
      return Response.json(
        await nearRepos(
          repo.top,
          url.searchParams.getAll("name"),
          [...repos.values()].map((r) => r.top)
        )
      );
    }
  }
  return undefined;
}
