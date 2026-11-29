import { basename } from "node:path";

import { git, scratch, slow, write } from "@treefy/core/test/fixture";
import { huge } from "@treefy/core/test/huge";
import { afterAll, expect, test } from "vitest";

import { serve } from "./server";

const servers: { stop(force?: boolean): unknown }[] = [];

afterAll(() => {
  for (const s of servers) {
    s.stop(true);
  }
});

/** What each read may take once the server is warm, in ms: a move in the app has 100 ms, and this leaves it half for drawing. */
const BUDGET = 50;

// Measured on the main machine on 2026-11-28, the slowest of ten asks: the project 3 ms, the big branch's review (1 MB, 1,700
// hunks) 4 ms, the 2,000-line file 1 ms, and as the branch leaves it 3 ms. Before the server kept what it built, the review took
// 516 ms. The budget leaves more than ten times the reads' time for a slower machine or a busy one; two more tries ride out a burst
// of load (every package's tests at once, a build beside them), which a read that stops being kept fails every time
test(
  `speed budget: on a huge repo, the project, its big branch's review and a file each answer within ${BUDGET} ms, warm`,
  { retry: 2, timeout: 60_000 },
  async () => {
    const root = huge();
    expect(git(root, "diff", "--shortstat", "main", "wt/huge")).toContain(
      "301 files changed, 3300 insertions(+), 3300 deletions(-)"
    );
    process.env.XDG_CONFIG_HOME = scratch();
    const server = await serve({
      root,
      port: 0,
      dist: `${write(scratch(), { "dist/index.html": "<!doctype html>" })}/dist`,
      gh: async () => "[]",
    });
    servers.push(server);
    const ask = async (path: string) => {
      const from = performance.now();
      const r = await fetch(
        `http://127.0.0.1:${server.port}${path}&project=${encodeURIComponent(basename(root))}`,
        { headers: { authorization: `Bearer ${server.key}` } }
      );
      await r.text();
      return {
        ms: performance.now() - from,
        status: r.status,
        kept: r.headers.get("x-treefy-kept"),
      };
    };
    const reads = {
      project: "/api/project?",
      review: "/api/review?entry=branch%3Awt%2Fhuge",
      file: "/api/file?path=src%2Fbig%2Ftable.ts",
      "file at the review":
        "/api/file?path=src%2Fbig%2Ftable.ts&entry=branch%3Awt%2Fhuge&side=head",
    };
    const took: Record<string, number[]> = {};
    for (const [what, path] of Object.entries(reads)) {
      // Cold: the first ask builds what it answers; it may take its time
      expect((await ask(path)).status).toBe(200);
      took[what] = [];
      for (let i = 0; i < 10; i++) {
        const r = await ask(path);
        expect(r.status).toBe(200);
        took[what].push(r.ms);
        // Each warm ask starts a build behind it; the next lands while that one runs, or after it
        if (r.kept && i % 2) {
          await ask(`${path}&after=${encodeURIComponent(r.kept)}`);
        }
      }
    }
    // The middle of ten, not the slowest: one spike from another process on a busy machine says nothing of the server, while a
    // read that stops being kept (516 ms) moves every ask
    const middle = Object.fromEntries(
      Object.entries(took).map(([what, ms]) => [
        what,
        Math.round(ms.toSorted((a, b) => a - b)[ms.length >> 1] ?? Infinity),
      ])
    );
    console.log("warm reads, the middle of ten, in ms:", middle);
    for (const ms of Object.values(middle)) {
      expect(ms).toBeLessThan(BUDGET * slow);
    }
  }
);
