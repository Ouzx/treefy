import type { Review } from "@treefy/core";

import type { Side } from "../../app/types";
import { safe } from "../../shared/data";
import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import type { Repo, Served } from "../repos/repo";
import { blame, commitsWith, definitions, files, grep, history } from "./code";

/** Getting around a repo's code: its files, a search, a name's definitions, a blame, some lines' history, and the history searched. */
export async function codeRoutes(
  { req, url, q }: Ask,
  repo: Repo,
  { searching }: Served
): Promise<Response | undefined> {
  const path = q("path");
  switch (`${req.method} ${url.pathname}`) {
    // Getting around the code: every file; in the working tree or on a side of a review, a search, a name's definitions, a blame,
    // the history of some lines; and the history searched
    case "GET /api/files": {
      return Response.json(await files(io, repo.top));
    }
    case "GET /api/grep":
    case "GET /api/defs":
    case "GET /api/blame":
    case "GET /api/history":
    case "GET /api/commits": {
      const [entry, side] = [q("entry"), q("side")];
      if (entry && side !== "base" && side !== "head") {
        return fail(400, "side is base or head");
      }
      let at: { review: Review; side: Side } | undefined;
      try {
        at = entry
          ? { review: await repo.reviewOf(entry).value(), side: side as Side }
          : undefined;
      } catch (e) {
        return fail(404, message(e));
      }
      // A path is the repo's, with none of git's magic: `src/`, `*.ts`
      const paths = url.searchParams.getAll("path");
      const bad = paths.find((p) => !safe(p) || p.startsWith(":"));
      if (url.pathname === "/api/commits") {
        const [contents, words] = [q("contents"), q("message")];
        if (!contents && !words) {
          return fail(400, "contents or message is required");
        }
        if (contents.length > 500 || words.length > 500) {
          return fail(400, "contents and message are at most 500 characters");
        }
        if (bad !== undefined || paths.length > 20) {
          return fail(
            400,
            bad === undefined
              ? "at most 20 paths"
              : `not a path in the repo: ${bad}`
          );
        }
        // A newer search in the repo stops this one's git, as its request's end does: each runs through all history
        searching.get(repo.top)?.abort();
        const stop = new AbortController();
        searching.set(repo.top, stop);
        try {
          return Response.json(
            await commitsWith(
              repo.top,
              { contents, message: words, paths },
              undefined,
              AbortSignal.any([req.signal, stop.signal])
            )
          );
        } catch (e) {
          return fail(400, message(e));
        } finally {
          if (searching.get(repo.top) === stop) {
            searching.delete(repo.top);
          }
        }
      }
      if (url.pathname === "/api/history") {
        // Some lines, first,last; else a symbol, as a code reference names one
        if (!safe(path)) {
          return fail(400, `not a path in the repo: ${path}`);
        }
        const m = /^(\d{1,7}),(\d{1,7})$/.exec(q("lines"));
        const lines = m
          ? ([Number(m[1]), Number(m[2])] as [number, number])
          : undefined;
        if (q("lines") && !(lines && lines[0] >= 1 && lines[1] >= lines[0])) {
          return fail(400, "lines is <first>,<last>, from line 1");
        }
        if (!lines && !/^[\w$.]{1,200}$/.test(q("symbol"))) {
          return fail(400, "lines, or a symbol as a code reference names it");
        }
        try {
          const h = await history(
            io,
            repo.top,
            path,
            lines ? { lines } : { symbol: q("symbol") },
            at
          );
          return h
            ? Response.json(h)
            : fail(404, `no ${q("symbol")} in ${path}`);
        } catch (e) {
          return fail(400, message(e));
        }
      }
      if (url.pathname === "/api/blame") {
        // At a commit, as the blame before a change asks it, else on the side asked, else in the working tree
        if (!safe(path)) {
          return fail(400, `not a path in the repo: ${path}`);
        }
        if (q("rev") && !/^[0-9a-f]{7,64}$/.test(q("rev"))) {
          return fail(400, "rev is a commit id");
        }
        try {
          return Response.json(
            await blame(io, repo.top, path, q("rev") ? { rev: q("rev") } : at)
          );
        } catch (e) {
          return fail(404, message(e));
        }
      }
      if (url.pathname === "/api/defs") {
        if (!/^[\p{L}_$][\p{L}\p{N}_$]{0,199}$/u.test(q("name"))) {
          return fail(400, "name is a word of code: letters, digits, _ or $");
        }
        if (q("from") && !safe(q("from"))) {
          return fail(400, `not a path in the repo: ${q("from")}`);
        }
        return Response.json(
          await definitions(io, repo.top, q("name"), q("from"), at)
        );
      }
      const pattern = q("pattern");
      if (!pattern || pattern.length > 500) {
        return fail(400, "pattern is 1 to 500 characters");
      }
      if (bad !== undefined || paths.length > 20) {
        return fail(
          400,
          bad === undefined
            ? "at most 20 paths"
            : `not a path in the repo: ${bad}`
        );
      }
      try {
        return Response.json(
          // A newer search drops this one's request, which ends its git
          await grep(
            repo.top,
            {
              pattern,
              word: q("word") === "1",
              regex: q("regex") === "1",
              case: q("case") === "1",
              paths,
            },
            at,
            undefined,
            req.signal
          )
        );
      } catch (e) {
        return fail(400, message(e));
      }
    }
  }
  return undefined;
}
