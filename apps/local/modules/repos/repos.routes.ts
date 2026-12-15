import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import { superOf } from "../../shared/data";
import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import { got, put } from "../../shared/notes";
import { orderFile, orderOf } from "./order";
import type { Served } from "./repo";

/** The repos served: listed, connected by a folder or a GitHub link, a folder picked in the OS's dialog, disconnected. */
export async function reposRoutes(
  { req, url, q }: Ask,
  { repos, started, add, list, listed, cloning, gh, pick }: Served
): Promise<Response | undefined> {
  // Your order of them, each a submodule under its superproject when that's served too
  const yours = (): string[] => got(orderFile(list)) ?? [];
  const ordered = async () =>
    Response.json(
      orderOf(
        await Promise.all(
          [...repos].map(async ([name, r]) => ({
            name,
            top: r.top,
            sup: await superOf(io, r.top),
          }))
        ),
        yours()
      )
    );
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/projects": {
      return Response.json([...repos.keys()]);
    }
    case "GET /api/projects/order": {
      return ordered();
    }
    case "PUT /api/projects/order": {
      // Names it serves, each once: they go first, kept as their folders, and the rest after in the order they had
      const body: unknown = await req.json().catch(() => undefined);
      const names =
        typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        Object.keys(body).join(",") === "names"
          ? (body as { names: unknown }).names
          : undefined;
      if (
        !Array.isArray(names) ||
        names.some((n) => typeof n !== "string" || !repos.has(n)) ||
        new Set(names).size !== names.length
      ) {
        return fail(
          400,
          `send {"names": [the names of repos it serves, each once]}`
        );
      }
      const tops = (names as string[]).map((n) => repos.get(n)!.top);
      put(orderFile(list), [
        ...tops,
        ...yours().filter((t) => !tops.includes(t)),
      ]);
      return ordered();
    }
    case "POST /api/projects": {
      const body: unknown = await req.json().catch(() => undefined);
      const folder =
        typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        Object.keys(body).join(",") === "path"
          ? (body as { path: unknown }).path
          : undefined;
      if (typeof folder !== "string") {
        return fail(
          400,
          `send {"path": "<a folder's absolute path, or a GitHub link>"}`
        );
      }
      // A GitHub link: its repo cloned once by gh into treefy's own folder, outside any repo, then connected as a folder is
      const hub =
        /^(?:https:\/\/)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(
          folder.trim()
        );
      const slug =
        hub && !/^\.+$/.test(hub[1]!) && !/^\.+$/.test(hub[2]!)
          ? `${hub[1]}/${hub[2]}`
          : undefined;
      const at = slug
        ? join(
            process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
            "treefy",
            "repos",
            slug
          )
        : folder;
      if (!isAbsolute(at)) {
        return fail(400, `${folder} is not an absolute path or a GitHub link`);
      }
      // A big repo takes minutes: this request waits for it, and a second ask for it while it clones waits for that clone
      let clone = slug ? cloning.get(at) : undefined;
      if (slug && !clone && !existsSync(join(at, ".git"))) {
        const fresh = !existsSync(at);
        mkdirSync(dirname(at), { recursive: true });
        clone = gh(["repo", "clone", slug, at], dirname(at))
          .then(
            () => {},
            (e: unknown) => {
              if (fresh) {
                rmSync(at, { recursive: true, force: true });
              }
              throw e;
            }
          )
          .finally(() => cloning.delete(at));
        cloning.set(at, clone);
      }
      try {
        await clone;
      } catch (e) {
        return fail(400, `${slug} couldn't be cloned: ${message(e)}`);
      }
      // The repo whose top folder holds it: a submodule is a repo of its own, with its own branches and PRs
      const top = (
        await io.git(["-C", at, "rev-parse", "--show-toplevel"]).catch(() => "")
      ).trim();
      if (!top) {
        return fail(400, `${folder} is not a folder in a git repo`);
      }
      const name = add(top);
      const kept = listed();
      if (name !== started && !kept.includes(top)) {
        put(list, [...kept, top]);
      }
      // Its submodules checked out inside it and not served yet, which the app offers to connect as repos of their own
      const served = [...repos.values()].map((r) => r.top);
      const submodules = (
        await io
          .git([
            "-C",
            top,
            "config",
            "-z",
            "--file",
            ".gitmodules",
            "--get-regexp",
            String.raw`\.path$`,
          ])
          .catch(() => "")
      )
        .split("\0")
        .map((kv) => {
          const folder = resolve(top, kv.slice(kv.indexOf("\n") + 1));
          return { path: relative(top, folder), folder };
        })
        .filter(
          ({ path, folder }) =>
            !!path &&
            !path.startsWith("..") &&
            !isAbsolute(path) &&
            !served.some((s) => relative(s, folder) === "") &&
            existsSync(join(folder, ".git"))
        );
      return Response.json({ name, submodules });
    }
    case "POST /api/pick": {
      // The dialog stays open as long as you take
      const picked = await pick().catch(() => null);
      return picked === null
        ? fail(
            501,
            "no folder dialog here: run treefy app in the repo's folder, which connects it"
          )
        : Response.json({ path: picked ?? null });
    }
    case "DELETE /api/projects": {
      const gone = repos.get(q("name"));
      if (!gone) {
        return fail(404, `no project ${q("name")}`);
      }
      if (q("name") === started) {
        return fail(400, `${started} is the repo treefy app started with`);
      }
      // Its watches stop too, else connecting it again would tell each change twice
      gone.watching(false);
      repos.delete(q("name"));
      put(
        list,
        listed().filter((top) => top !== gone.top)
      );
      return new Response(null, { status: 204 });
    }
  }
  return undefined;
}
