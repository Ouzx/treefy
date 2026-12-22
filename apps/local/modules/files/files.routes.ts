import {
  existsSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative } from "node:path";

import { branchOf, linkedDir, LIVE, patch, targetOf } from "@treefy/core";
import type { Hunk, Review } from "@treefy/core";

import { opens } from "../../app/shared/files";
import { IMAGE_CAP, imageType } from "../../app/types";
import type { Side } from "../../app/types";
import { file, image, log, safe } from "../../shared/data";
import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import { autoLink, linkedRepos, nameFlaw } from "../../shared/links";
import { noteById } from "../../shared/notes";
import type { Repo, Served } from "../repos/repo";
import { applyHunk, inside, isHunk, sameHunk, worktreeFile } from "./worktree";

/**
 * An image, as Files draws it: its bytes under its own type, never sniffed as another, and a policy that runs nothing, so an SVG's
 * script never runs, even opened on its own; a larger one than the cap says its size, any other file isn't one.
 */
const imageOf = async (path: string, got: Awaited<ReturnType<typeof image>>) =>
  imageType(path) === undefined
    ? fail(415, `not an image: ${path}`)
    : got === undefined
      ? fail(404, `no image ${path}`)
      : "size" in got
        ? fail(
            413,
            `${path} is ${got.size} bytes, over the ${IMAGE_CAP} bytes drawn`
          )
        : new Response(new Uint8Array(got.bytes), {
            headers: {
              "content-type": got.type,
              "x-content-type-options": "nosniff",
              "content-security-policy":
                "default-src 'none'; style-src 'unsafe-inline'; sandbox",
              "cache-control": "no-store",
            },
          });

/** A repo's files: one read, an image, a path's history; a worktree's hunk undone or applied back, a file opened in the OS's app, a note's suggestion applied. */
export async function filesRoutes(
  { req, url, q }: Ask,
  repo: Repo,
  { repos, launch }: Served
): Promise<Response | undefined> {
  const { store } = repo;
  const path = q("path");
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/file":
    case "GET /api/image": {
      const [entry, side] = [q("entry"), q("side")];
      if (entry && side !== "base" && side !== "head") {
        return fail(400, "side is base or head");
      }
      let r: Review | undefined;
      try {
        r = entry ? await repo.reviewOf(entry).value() : undefined;
      } catch (e) {
        return fail(404, message(e));
      }
      const at = r && { review: r, side: side as Side };
      if (url.pathname === "/api/image") {
        return await imageOf(path, await image(io, repo.top, path, at));
      }
      // A path whose first folder isn't one here but a linked repo's name, as a tour's step in another repo names one, is read
      // there, in its worktree on the review's branch (core review.ts#linkedDir); a repo by that name beside the project on that
      // branch is linked first, with no press (links.ts#autoLink)
      const first = path.slice(0, Math.max(path.indexOf("/"), 0));
      const far = async () => {
        if (!first || nameFlaw(first) || existsSync(join(repo.top, first))) {
          return undefined;
        }
        const branch = r ? await branchOf(io, r.target) : undefined;
        const served = [...repos.values()].map((x) => x.top);
        if (
          (await autoLink(await store(), repo.top, [first], branch, served))
            .length
        ) {
          repo.forget();
        }
        const l = linkedRepos(await store());
        const folder = Object.hasOwn(l, first) ? l[first] : undefined;
        return folder
          ? file(
              io,
              await linkedDir(io, folder, branch),
              path.slice(first.length + 1)
            )
          : undefined;
      };
      const text = (await file(io, repo.top, path, at)) ?? (await far());
      if (text === undefined && q("maybe")) {
        return new Response(null, { status: 204 });
      }
      return text === undefined
        ? fail(404, `no file ${path}`)
        : new Response(text, {
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
    }
    case "GET /api/log": {
      return Response.json(await log(io, repo.top, path));
    }
    case "POST /api/hunk": {
      // A worktree's hunk undone, or applied again: only while its file reads as the review read it
      const body: unknown = await req.json().catch(() => undefined);
      const b = body as {
        entry: unknown;
        file: unknown;
        hunks: unknown;
        hunk: unknown;
        reverse: unknown;
      };
      const ok =
        typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        Object.keys(body).sort().join(",") ===
          "entry,file,hunk,hunks,reverse" &&
        typeof b.entry === "string" &&
        typeof b.file === "string" &&
        safe(b.file) &&
        typeof b.reverse === "boolean" &&
        isHunk(b.hunk) &&
        Array.isArray(b.hunks) &&
        b.hunks.length <= 5000 &&
        b.hunks.every(isHunk);
      if (!ok) {
        return fail(
          400,
          'send {"entry", "file", "hunks", "hunk", "reverse"}: a worktree, a path in it, its hunks as the review read them, the hunk, and whether to undo it'
        );
      }
      const ask = body as {
        entry: string;
        file: string;
        hunks: Hunk[];
        hunk: Hunk;
        reverse: boolean;
      };
      let target;
      try {
        target = await targetOf(io, repo.top, ask.entry);
      } catch (e) {
        return fail(400, message(e));
      }
      if (target.kind !== "worktree") {
        return fail(
          400,
          "only a worktree's uncommitted changes are undone here"
        );
      }
      if (!(await inside(repo.top, target.path))) {
        return fail(400, `${target.path} is no worktree here`);
      }
      // Its path in the worktree: a submodule's worktree reviews under the submodule's folder, which the review kept says
      let prefix: string;
      try {
        const at = (await repo.reviewOf(ask.entry).value()).repos[0]?.path;
        prefix = at ? `${at}/` : "";
      } catch (e) {
        return fail(400, message(e));
      }
      if (!ask.file.startsWith(prefix)) {
        return fail(400, `${ask.file} is not in ${ask.entry}`);
      }
      const [dir, file] = [target.path, ask.file.slice(prefix.length)];
      // That file's diff alone, as the review reads it, not a whole review again
      const now = async () =>
        patch(await io.git(["-C", dir, ...LIVE, "HEAD", "--", file]))[0];
      // A file the worktree modified; or, to apply a hunk back, one it no longer changes at all
      const f = await now();
      if (f ? f.status !== "modified" || f.binary : ask.reverse) {
        return fail(400, `${ask.file} is no text file the worktree modified`);
      }
      const hunks = f?.hunks ?? [];
      if (
        hunks.length !== ask.hunks.length ||
        hunks.some((h, i) => !sameHunk(h, ask.hunks[i]!))
      ) {
        return fail(
          409,
          `${ask.file} changed since the review was read: read it again`
        );
      }
      if (ask.reverse && !hunks.some((h) => sameHunk(h, ask.hunk))) {
        return fail(400, `${ask.file} holds no such hunk`);
      }
      try {
        await applyHunk(dir, file, ask.hunk, ask.reverse);
      } catch (e) {
        return fail(409, message(e));
      }
      return Response.json({ hunks: (await now())?.hunks ?? [] });
    }
    case "POST /api/launch": {
      // A file of this repo, or of a worktree's review, opened in the OS's default app: one an image, a PDF or a sheet the page
      // can't show. Only a regular file whose real path, links resolved, is inside that folder
      const body: unknown = await req.json().catch(() => undefined);
      const b = body as { path: unknown; entry?: unknown };
      if (
        typeof body !== "object" ||
        body === null ||
        Array.isArray(body) ||
        !Object.keys(body).every((k) => k === "path" || k === "entry") ||
        typeof b.path !== "string" ||
        !safe(b.path) ||
        (b.entry !== undefined && typeof b.entry !== "string")
      ) {
        return fail(
          400,
          'send {"path": "<a path in the repo>", "entry"?: "<a worktree\'s review>"}'
        );
      }
      let dir = repo.top;
      if (typeof b.entry === "string") {
        try {
          const t = await targetOf(io, repo.top, b.entry);
          if (t.kind === "worktree") {
            dir = t.path;
          }
        } catch (e) {
          return fail(404, message(e));
        }
      }
      const top = realpathSync(dir);
      let real: string;
      try {
        real = realpathSync(join(dir, b.path));
      } catch {
        return fail(404, `no file ${b.path}`);
      }
      const rel = relative(top, real);
      if (
        !rel ||
        rel.startsWith("..") ||
        isAbsolute(rel) ||
        !statSync(real).isFile()
      ) {
        return fail(404, `no file ${b.path} in the repo`);
      }
      if (!opens(real)) {
        return fail(
          403,
          `treefy opens documents and media, never a program or a script: ${b.path}`
        );
      }
      launch(real);
      return Response.json({ opened: b.path });
    }
    case "POST /api/suggestion": {
      // A note's suggestion applied to its worktree's file, or undone: only while those lines read as it expects
      const body: unknown = await req.json().catch(() => undefined);
      const b = body as { id: unknown; undo?: unknown };
      const ok =
        typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        Object.keys(body).every((k) => k === "id" || k === "undo") &&
        typeof b.id === "string" &&
        (b.undo === undefined || typeof b.undo === "boolean");
      if (!ok) {
        return fail(400, 'send {"id": "<note>", "undo"?: true}');
      }
      const n = noteById(await store(), b.id as string);
      if (!n) {
        return fail(404, `no note ${b.id}`);
      }
      if (!n.suggest || !n.at.file || !n.at.lines || !n.entry) {
        return fail(400, `the note ${n.id} suggests no lines of a change`);
      }
      let place: { dir: string; path: string };
      try {
        place = await worktreeFile(
          repo.top,
          n.entry,
          n.at.file,
          (await repo.reviewOf(n.entry).value()).repos.map((x) => x.path)
        );
      } catch (e) {
        return fail(400, message(e));
      }
      // The file the path names, through a link that stays in its worktree; never in git's own folder, a worktree's .git file
      // included, named straight or through a link: written in place, so its mode, and a link to it, stay
      const named = join(place.dir, place.path);
      const file = existsSync(named) ? realpathSync(named) : named;
      const tree = `${realpathSync(place.dir)}/`;
      if (file !== named && !file.startsWith(tree)) {
        return fail(
          400,
          `${n.at.file} links out of its worktree: apply it there by hand`
        );
      }
      if (
        [place.path, file.startsWith(tree) ? file.slice(tree.length) : ""].some(
          (p) => p.split("/").includes(".git")
        )
      ) {
        return fail(
          400,
          `${n.at.file} is in git's own folder: apply it there by hand`
        );
      }
      const text = await io.read(place.dir, place.path);
      // Written back as UTF-8 only when its bytes are already that: a Latin-1 file's other lines would turn to U+FFFD
      if (text !== undefined && !Buffer.from(text).equals(readFileSync(file))) {
        return fail(400, `${n.at.file} is not UTF-8: apply it by hand`);
      }
      const lines = text?.split("\n");
      const [was, now] = b.undo
        ? [n.suggest.to, n.suggest.from]
        : [n.suggest.from, n.suggest.to];
      const at = n.at.lines[0] - 1;
      const count = was.split("\n").length;
      // A CRLF file's lines read without their \r, and written with it, the last one's as the line it replaces, so endings never mix
      const bare = (s: string) => s.replaceAll(/\r$/gm, "");
      const block = lines?.slice(at, at + count) ?? [];
      if (!lines || bare(block.join("\n")) !== bare(was)) {
        return fail(
          409,
          `${n.at.file}:${n.at.lines[0]} no longer reads as the suggestion ${b.undo ? "left it" : "expects"}: suggest again on the lines as they are`
        );
      }
      // A suggestion that only adds lines after the ones it names still finds them once applied: done already, not again
      const after = bare(now).split("\n");
      if (
        after.length > count &&
        bare(lines.slice(at, at + after.length).join("\n")) === after.join("\n")
      ) {
        return fail(
          409,
          `${n.at.file}:${n.at.lines[0]} already ${b.undo ? "reads as before the suggestion" : "holds the suggestion"}`
        );
      }
      const crlf = text!.includes("\r\n");
      const last = !!block.at(-1)?.endsWith("\r");
      lines.splice(
        at,
        count,
        ...after.map((l, i, all) =>
          (i < all.length - 1 ? crlf : last) ? `${l}\r` : l
        )
      );
      writeFileSync(file, lines.join("\n"));
      return Response.json({ file: n.at.file });
    }
  }
  return undefined;
}
