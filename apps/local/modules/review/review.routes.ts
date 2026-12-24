import { patch, targetOf } from "@treefy/core";
import type { Review } from "@treefy/core";

import { commitsOf } from "../../shared/data";
import { fail, message } from "../../shared/http";
import type { Ask } from "../../shared/http";
import { io } from "../../shared/io";
import type { Repo } from "../repos/repo";

/** A repo's project and an entry's review, each as kept; a branch's own commits to pick, and what changed between two of its heads. */
export async function reviewRoutes(
  { req, url, q }: Ask,
  repo: Repo
): Promise<Response | undefined> {
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/project": {
      return repo.project.answer(q);
    }
    case "GET /api/review": {
      if (!q("entry")) {
        return fail(400, "entry is required");
      }
      try {
        return await repo.reviewOf(q("entry")).answer(q);
      } catch (e) {
        return fail(404, message(e));
      }
    }
    case "GET /api/picks": {
      // A branch's own commits, to pick one or a range of them (R2): in the repo's top only
      let r: Review;
      try {
        if ((await targetOf(io, repo.top, q("entry"))).kind !== "branch") {
          return fail(400, "only a branch has commits to pick");
        }
        r = await repo.reviewOf(q("entry")).value();
      } catch (e) {
        return fail(400, message(e));
      }
      // A branch outside the repo's top, or across its submodules, has none to pick: the picker stays hidden
      if (r.repos.length !== 1 || r.repos[0]!.path) {
        return Response.json({ base: "", commits: [] });
      }
      return Response.json({
        base: r.repos[0]!.base,
        commits: await commitsOf(
          io,
          repo.top,
          r.repos[0]!.base,
          r.repos[0]!.head
        ),
      });
    }
    case "GET /api/interdiff": {
      // What changed in a branch's files between two of its heads (R1), and the lines that came only with its base, as a rebase brings them
      const [from, to] = [q("from"), q("to")];
      if (![from, to].every((x) => /^[0-9a-f]{7,64}$/.test(x))) {
        return fail(400, "from and to are commits, by their hashes");
      }
      let target;
      let r: Review;
      try {
        target = await targetOf(io, repo.top, q("entry"));
        r = await repo.reviewOf(q("entry")).value();
      } catch (e) {
        return fail(400, message(e));
      }
      if (
        target.kind !== "branch" ||
        r.repos.length !== 1 ||
        r.repos[0]!.path
      ) {
        return fail(400, "only a branch's heads in the repo's top are diffed");
      }
      const run = (...args: string[]) => io.git(["-C", repo.top, ...args]);
      for (const rev of [from, to]) {
        if (
          !(await run("rev-parse", "-q", "--verify", `${rev}^{commit}`)).trim()
        ) {
          return fail(400, `no commit ${rev}`);
        }
      }
      const [ba, bb] = await Promise.all(
        [from, to].map(async (rev) =>
          (await run("merge-base", rev, r.repos[0]!.base)).trim()
        )
      );
      // The files it changes now, and those it changed at the head before, one put back as its base has it since among them
      const before = ba
        ? await run("diff", "--name-only", "--no-renames", "-z", ba, from)
        : "";
      const paths = [
        ...new Set([
          ...r.files.flatMap((f) => [f.path, ...(f.from ? [f.from] : [])]),
          ...before.split("\0").filter(Boolean),
        ]),
      ];
      if (!paths.length) {
        return Response.json({ files: [], base: [] });
      }
      const diff = async (a: string, b: string) =>
        patch(
          await run(
            // Their names as written, never patterns: `[id].ts` would match `d.ts` too
            "--literal-pathspecs",
            "-c",
            "core.quotePath=false",
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "-M",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            a,
            b,
            "--",
            ...paths
          )
        );
      const moved =
        ba && bb && ba !== bb
          ? (await diff(ba, bb)).flatMap((f) =>
              f.hunks.flatMap((h) =>
                h.lines.filter((l) => /^[-+]/.test(l)).map((l) => l.slice(1))
              )
            )
          : [];
      return Response.json({
        files: await diff(from, to),
        base: [...new Set(moved)],
      });
    }
  }
  return undefined;
}
