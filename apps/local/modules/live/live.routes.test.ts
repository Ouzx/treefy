import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { commit, git, repo, slow, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import type { Tour } from "../../app/types";
import { start, NOTE, fixture } from "../../shared/fixture";
import {
  saveDoubt,
  saveNote,
  saveReviewed,
  saveTour,
} from "../../shared/notes";

describe("live", () => {
  /** Reads a server's /api/events until a message names `project`, or gives up after `ms`; with `marks`, one that says so of its review file, or not. */
  const heard = async (
    body: ReadableStream<Uint8Array>,
    project: string,
    // A CI runner's watcher is slower to tell
    ms = 4000 * slow,
    marks?: boolean
  ) => {
    const reader = body.getReader();
    const text = new TextDecoder();
    let got = "";
    const end = Date.now() + ms;
    try {
      while (Date.now() < end) {
        const next = await Promise.race([
          reader.read(),
          sleep(end - Date.now()).then(() => undefined),
        ]);
        if (!next || next.done) {
          return false;
        }
        got += text.decode(next.value);
        if (
          got.split("\n").some((l) => {
            if (!l.startsWith("data:")) {
              return false;
            }
            const m = JSON.parse(l.slice(5)) as {
              project: string;
              marks?: boolean;
            };
            return (
              m.project === project &&
              (marks === undefined || !!m.marks === marks)
            );
          })
        ) {
          return true;
        }
      }
      return false;
    } finally {
      reader.releaseLock();
    }
  };

  test("/api/events tells a page when git or a tracked file changes in a repo it serves: a file written, a commit", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const events = await get("/api/events");
    expect([events.status, events.headers.get("content-type")]).toEqual([
      200,
      "text/event-stream",
    ]);
    const body = events.body!;
    // It opens once the watches are set: a change from now on is told
    write(dir, { "src/job.ts": "written again\n" });
    expect(await heard(body, basename(dir))).toBe(true);
    commit(dir, { "README.md": "a commit\n" }, "a commit");
    expect(await heard(body, basename(dir))).toBe(true);
    await body.cancel();
  });

  test("a repo disconnected is watched no more: a change in it is told to no page, so connecting it again tells each change once", async () => {
    const [a, b] = [fixture(), fixture()];
    const { get, send, connect } = await start(a);
    const nb = (await (await connect({ path: b })).json()).name;
    const events = await get("/api/events");
    const body = events.body!;
    write(b, { "src/job.ts": "written\n" });
    expect(await heard(body, nb)).toBe(true);
    expect((await send("DELETE", `/api/projects?name=${nb}`)).status).toBe(204);
    write(b, { "src/job.ts": "written again\n" });
    expect(await heard(body, nb, 1500 * slow)).toBe(false);
    await body.cancel();
  });

  test("writing those copies is no change: a page listening hears nothing of it", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const events = await get("/api/events");
    const body = events.body!;
    await get("/api/project");
    await get("/api/review?entry=branch%3Awt%2Fsend");
    expect(await heard(body, basename(dir), 1500)).toBe(false);
    await body.cancel();
  });

  test("a change to the review file, this server's or another app's, tells a page that its review changed, and nothing else", async () => {
    const dir = fixture();
    const { send, get } = await start(dir);
    const events = await get("/api/events");
    const body = events.body!;
    await send(
      "POST",
      "/api/marks",
      JSON.stringify({
        entry: "branch:wt/send",
        mark: {
          "c:src/job.ts:1x": { rev: "h1", at: "2026-11-25T10:00:00.000Z" },
        },
      }),
      { "content-type": "application/json" }
    );
    expect(await heard(body, basename(dir), 4000, true)).toBe(true);
    // No review read again for it: git and the tracked files didn't change
    expect(await heard(body, basename(dir), 1500, false)).toBe(false);
    // Another app's server writes the file itself
    saveReviewed(`${dir}/.git/treefy`, "", (e) => ({
      ...e,
      "branch:other": { marks: ["x"], marked: {}, answers: {} },
    }));
    expect(await heard(body, basename(dir), 4000, true)).toBe(true);
    await body.cancel();
  });

  test("a submodule served as a repo of its own is told when its home's store changes: a tour, a doubt, a session's notes", async () => {
    const top = repo({ "README.md": "workspace\n" });
    git(top, "submodule", "add", "-q", repo({ "a.ts": "a\n" }), "lib");
    git(top, "commit", "-qm", "add lib");
    const { get, connect } = await start(top);
    await connect({ path: `${top}/lib` });
    const events = await get("/api/events");
    const body = events.body!;
    const store = `${top}/.git/treefy`;
    const tour: Tour = {
      entry: "branch:wt/send",
      title: "Send",
      steps: [],
      written: "2026-11-25T10:00:00.000Z",
    };
    saveTour(store, tour);
    expect(await heard(body, "lib")).toBe(true);
    saveDoubt(store, {
      id: "d1",
      file: "lib/a.ts",
      line: 1,
      lines: ["a"],
      why: "Unsure",
      created: "2026-11-25T10:00:00.000Z",
    });
    expect(await heard(body, "lib")).toBe(true);
    saveNote(store, NOTE);
    expect(await heard(body, "lib")).toBe(true);
    await body.cancel();
  });
});
