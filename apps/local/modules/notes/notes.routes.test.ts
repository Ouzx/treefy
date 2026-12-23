import { writeFileSync } from "node:fs";

import type { Doubt } from "@treefy/core";
import { git, repo } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import type { Note, Tour } from "../../app/types";
import { start, NOTE, fixture } from "../../shared/fixture";
import { io } from "../../shared/io";
import {
  named,
  notes,
  resolveNote,
  saveDoubt,
  saveMessage,
  savePrereview,
  saveTour,
  tourFor,
} from "../../shared/notes";

describe("notes and tours", () => {
  test("/api/notes: GET lists a session's notes oldest first, POST creates or replaces one by id, DELETE removes one", async () => {
    const dir = fixture();
    const { post, send, json } = await start(dir);
    const list = (session: string) => json(`/api/notes?session=${session}`);
    expect(await list("s1")).toEqual([]);
    // Later than NOTE, though its date's text sorts first; a note may name no change, and point at nothing
    const late = {
      ...NOTE,
      id: "late",
      created: "2026-11-25T09:30:00-01:00",
      at: {},
      entry: undefined,
    };
    const other = {
      ...NOTE,
      id: "other",
      session: "s2",
      created: "2026-11-25T10:15:00.000Z",
    };
    for (const n of [NOTE, late, other]) {
      const r = await post(n);
      expect([r.status, await r.json()]).toEqual([
        200,
        JSON.parse(JSON.stringify(n)),
      ]);
    }
    expect((await list("s1")).map((n: Note) => n.id)).toEqual(["n-1", "late"]);
    expect(await list("s2")).toEqual([other]);
    // Resolved: the same id, replaced whole
    const done = {
      ...NOTE,
      resolved: "2026-11-25T12:00:00.000Z",
      reply: "Done: `send` returns early.",
    };
    expect((await post(done)).status).toBe(200);
    expect((await list("s1")).map((n: Note) => n.id)).toEqual(["n-1", "late"]);
    expect((await list("s1"))[0]).toEqual(done);
    // Kept in the store of the outermost repo around the root, where the CLI reads them
    expect(notes(`${dir}/.git/treefy`, "s1").map((n) => n.id)).toEqual([
      "n-1",
      "late",
    ]);
    const gone = await send("DELETE", "/api/notes?id=late");
    expect([gone.status, await gone.text()]).toEqual([204, ""]);
    // Deleted twice, as from two tabs, it's gone all the same
    expect((await send("DELETE", "/api/notes?id=late")).status).toBe(204);
    expect(await list("s1")).toEqual([done]);
    expect((await send("GET", "/api/notes?session=..%2Fx")).status).toBe(400);
  });

  test("an image pasted into a note: kept by its bytes under a random name, served back as itself behind the key; anything else, too big or outside its folder refused", async () => {
    const dir = fixture();
    const { post, send, json, get } = await start(dir);
    const add = async (data: unknown) => {
      const r = await send(
        "POST",
        "/api/notes/image",
        JSON.stringify({ data }),
        { "content-type": "application/json" }
      );
      return [r.status, await r.json()] as const;
    };
    const base64 = (text: string) =>
      Buffer.from(text, "latin1").toString("base64");
    const png = "\u0089PNG\r\n\u001A\n and its pixels";
    for (const [text, ext, type] of [
      [png, "png", "image/png"],
      ["\u00FF\u00D8\u00FF\u00E0 a photo", "jpg", "image/jpeg"],
      ["GIF89a a loop", "gif", "image/gif"],
      ["RIFF\u0001\u0002\u0003\nWEBPVP8 ", "webp", "image/webp"],
    ] as const) {
      const [status, { name }] = await add(base64(text));
      expect([status, name]).toEqual([
        200,
        expect.stringMatching(new RegExp(`^[a-z0-9]{24}\\.${ext}$`)),
      ]);
      const r = await get(`/api/notes/image?name=${name}`);
      expect(Buffer.from(await r.arrayBuffer()).toString("latin1")).toBe(text);
      expect(r.headers.get("content-type")).toBe(type);
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("content-security-policy")).toContain("sandbox");
    }
    // What it is, never what it's called: an SVG, a page and nothing at all are none of them
    for (const other of ["<svg onload='x'/>", "<!doctype html>", ""]) {
      expect((await add(base64(other)))[0]).toBe(415);
    }
    expect((await add(7))[0]).toBe(400);
    expect(await add(base64(png + " ".repeat(10 * 1024 * 1024)))).toEqual([
      413,
      { error: "an image is at most 10 MB" },
    ]);
    for (const out of ["../version", "nope.png", "..%2Fsessions%2Factive"]) {
      expect((await get(`/api/notes/image?name=${out}`)).status).toBe(404);
    }
    const [, { name }] = await add(base64(png));
    expect(
      (await get(`/api/notes/image?name=${name}`, { authorization: "" })).status
    ).toBe(401);
    // An image alone is a note, its session listed by it; a name that isn't one is refused
    const note = { ...NOTE, text: "", images: [name] };
    expect((await post(note)).status).toBe(200);
    expect(await json("/api/notes?session=s1")).toEqual([note]);
    expect((await json("/api/sessions")).sessions[0].title).toBe("1 image");
    for (const images of [["../x.png"], "x", [name, 7], [`${name}/..`]]) {
      expect((await post({ ...NOTE, images })).status).toBe(400);
    }
  });

  test("a note on a PR's description or a review message: which text, the PR and its repo; anything else refused", async () => {
    const { post } = await start(fixture());
    const at = { pr: "pr:7", repo: "app", text: "description", quote: "Why" };
    expect((await post({ ...NOTE, at })).status).toBe(200);
    expect((await post({ ...NOTE, at: { text: "message" } })).status).toBe(200);
    for (const bad of [
      { ...at, text: "title" },
      { ...at, repo: "../app" },
      { ...at, repo: 7 },
      { repo: "app", text: "description" },
    ]) {
      expect([bad, (await post({ ...NOTE, at: bad })).status]).toEqual([
        bad,
        400,
      ]);
    }
  });

  test("POST /api/notes/resolve resolves a note, or opens it again, under its file's lock: the agent's reply written meanwhile stays, the app's own words go with its undo", async () => {
    const dir = fixture();
    const { post, send, json } = await start(dir);
    const resolve = async (body: unknown) => {
      const r = await send(
        "POST",
        "/api/notes/resolve",
        typeof body === "string" ? body : JSON.stringify(body),
        { "content-type": "application/json" }
      );
      return [r.status, await r.json()];
    };
    const store = `${dir}/.git/treefy`;
    await post(NOTE);
    // The agent answers while the page still shows the note open; the page's Mark resolved keeps that answer
    resolveNote(store, NOTE.id, "Done: full batches only.");
    const [, agent] = await resolve({ id: NOTE.id, resolved: true });
    expect(agent).toMatchObject({ reply: "Done: full batches only." });
    expect(await resolve({ id: NOTE.id, resolved: false })).toEqual([
      200,
      { ...NOTE, reply: "Done: full batches only." },
    ]);
    // A suggestion applied, then taken back: the app's words with it
    const words = "Applied in the worktree from the treefy app.";
    await post({ ...NOTE, id: "n-2" });
    expect(
      (await resolve({ id: "n-2", resolved: true, reply: words }))[1]
    ).toMatchObject({ reply: words, resolved: expect.any(String) });
    expect(await resolve({ id: "n-2", resolved: false, reply: words })).toEqual(
      [200, { ...NOTE, id: "n-2" }]
    );
    expect(await json("/api/notes?session=s1")).toEqual([
      { ...NOTE, reply: "Done: full batches only." },
      { ...NOTE, id: "n-2" },
    ]);
    for (const bad of [
      "{",
      { id: NOTE.id },
      { id: NOTE.id, resolved: "yes" },
      { id: NOTE.id, resolved: true, reply: 7 },
      { id: NOTE.id, resolved: true, more: 1 },
    ]) {
      expect([bad, (await resolve(bad))[0]]).toEqual([bad, 400]);
    }
    expect((await resolve({ id: "nope", resolved: true }))[0]).toBe(404);
  });

  test("/api/sessions: every review session with its counts, and the active one; PUT /api/sessions/active points the agent at another", async () => {
    const dir = fixture();
    const { post, send, json } = await start(dir);
    // And the folder a note's images are in, whose paths the copied prompt names
    const images = `${dir}/.git/treefy/images`;
    expect(await json("/api/sessions")).toEqual({
      active: null,
      sessions: [],
      images,
    });
    await post(NOTE);
    await post({
      ...NOTE,
      id: "n-2",
      session: "s2",
      created: "2026-11-25T11:00:00.000Z",
      text: "Why 50?",
    });
    expect(await json("/api/sessions")).toEqual({
      active: "s2",
      images,
      sessions: [
        {
          id: "s2",
          started: "2026-11-25T11:00:00.000Z",
          title: "Why 50?",
          notes: 1,
          open: 1,
        },
        {
          id: "s1",
          started: "2026-11-25T10:00:00.000Z",
          title: "Send only **full** batches.",
          notes: 1,
          open: 1,
        },
      ],
    });
    const put = (
      body: string,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("PUT", "/api/sessions/active", body, headers);
    const r = await put(JSON.stringify({ id: "s1" }));
    expect([r.status, await r.json()]).toEqual([200, { active: "s1" }]);
    expect((await json("/api/sessions")).active).toBe("s1");
    expect(
      (
        await put(JSON.stringify({ id: "s1" }), {
          "content-type": "text/plain",
        })
      ).status
    ).toBe(415);
    for (const bad of [
      '{"id":"../x"}',
      '{"id":7}',
      "{}",
      '"s1"',
      '{"id":"s1","more":1}',
    ]) {
      expect([bad, (await put(bad)).status]).toEqual([bad, 400]);
    }
    expect(
      (
        await put(JSON.stringify({ id: "s3" }), {
          "content-type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
    expect((await json("/api/sessions")).active).toBe("s1");
  });

  test("PUT /api/sessions/name names a session, kept in its file, or takes its name away; a note resolved can't be posted again, 409", async () => {
    const dir = fixture();
    const { post, send, json } = await start(dir);
    await post(NOTE);
    const put = (body: unknown) =>
      send("PUT", "/api/sessions/name", JSON.stringify(body), {
        "content-type": "application/json",
      });
    const r = await put({ id: "s1", name: "The retry" });
    expect([r.status, await r.json()]).toEqual([
      200,
      { id: "s1", name: "The retry" },
    ]);
    expect((await json("/api/sessions")).sessions[0].name).toBe("The retry");
    expect((await put({ id: "s1", name: "" })).status).toBe(200);
    expect((await json("/api/sessions")).sessions[0].name).toBeUndefined();
    for (const bad of [
      { id: "../x", name: "a" },
      { id: "s1" },
      { id: "s1", name: 7 },
      { id: "s1", name: "x".repeat(81) },
      { id: "s1", name: "a", more: 1 },
    ]) {
      expect([bad, (await put(bad)).status]).toEqual([bad, 400]);
    }
    // A note sent again keeps its id; its edited mark is the server's own, never the page's
    const again = await post({
      ...NOTE,
      text: "Edited.",
      edited: "2026-11-25T10:00:00.000Z",
    });
    expect(again.status).toBe(200);
    expect((await again.json()).edited).toBeUndefined();
    resolveNote(`${dir}/.git/treefy`, NOTE.id, "Done.");
    const refused = await post({ ...NOTE, text: "Again." });
    expect(refused.status).toBe(409);
  });

  test("POST /api/notes takes only a note as JSON: anything else is refused and nothing is saved", async () => {
    const dir = fixture();
    const { post, json } = await start(dir);
    const status = async (body: unknown, headers?: Record<string, string>) => {
      const r = await post(body, headers);
      expect((await r.json()).error).toBeTypeOf("string");
      return r.status;
    };
    expect(await status(NOTE, { "content-type": "text/plain" })).toBe(415);
    expect(await status(NOTE, {})).toBe(415);
    const bad: unknown[] = [
      '{"id":',
      "[]",
      '"note"',
      "null",
      { ...NOTE, extra: 1 },
      { ...NOTE, at: { ...NOTE.at, color: "red" } },
      ...["", "a b", "x".repeat(65), "../x", 7].map((id) => ({ ...NOTE, id })),
      { ...NOTE, id: undefined },
      ...["", "a b", "x".repeat(65), "../x", 7, undefined].map((session) => ({
        ...NOTE,
        session,
      })),
      ...["", "x".repeat(513), 7].map((entry) => ({ ...NOTE, entry })),
      ...["x".repeat(20_001), 7, undefined].map((text) => ({ ...NOTE, text })),
      ...[
        undefined,
        "docs/job.md",
        [],
        { doc: 7 },
        { node: ["send it"] },
        { doc: "../x.md" },
        { file: "/etc/passwd" },
        { file: "src/../../x" },
        { file: "" },
        { pr: "12" },
        { pr: "pr:x" },
        { pr: 7 },
      ].map((at) => ({ ...NOTE, at })),
      ...[[0, 1], [3, 2], [1], [1, 2, 3], [1.5, 2], "1-2", ["1", "2"]].map(
        (lines) => ({ ...NOTE, at: { file: "src/job.ts", lines } })
      ),
      ...[
        "yesterday",
        "2026-13-45T10:00:00Z",
        "2026-11-25",
        1_764_064_800_000,
        undefined,
      ].map((created) => ({ ...NOTE, created })),
      { ...NOTE, resolved: "now" },
      { ...NOTE, reply: 7 },
      { ...NOTE, reply: "x".repeat(20_001) },
      { ...NOTE, at: { file: "src/job.ts", quote: "x".repeat(20_001) } },
      { ...NOTE, refs: {} },
      { ...NOTE, refs: [{ file: "../x" }] },
      { ...NOTE, refs: [{ color: "red" }] },
      {
        ...NOTE,
        refs: Array.from({ length: 21 }, () => ({ file: "src/job.ts" })),
      },
      ...["urgent", "", 7, null].map((kind) => ({ ...NOTE, kind })),
      { ...NOTE, suggest: { from: "a", to: "b" }, at: { file: "src/job.ts" } },
      {
        ...NOTE,
        suggest: { from: "a" },
        at: { file: "src/job.ts", lines: [1, 1] },
      },
      {
        ...NOTE,
        suggest: { from: "a", to: "b", more: 1 },
        at: { file: "src/job.ts", lines: [1, 1] },
      },
      {
        ...NOTE,
        suggest: { from: "a", to: "x".repeat(20_001) },
        at: { file: "src/job.ts", lines: [1, 1] },
      },
      { ...NOTE, suggest: "b", at: { file: "src/job.ts", lines: [1, 1] } },
      // Where in the app it was written: a view it knows, each of its picks of its type and in its bounds, and its words
      ...[
        "review",
        [],
        { view: "review" },
        { view: "draw", label: "Draw" },
        { view: "review", label: "Review", color: "red" },
        { view: "review", label: "x".repeat(201) },
        { view: "review", label: 7 },
        { view: "review", entry: "", label: "Review" },
        { view: "review", entry: "x".repeat(513), label: "Review" },
        { view: "review", mode: "grid", label: "Review" },
        { view: "review", doc: "../x.md", label: "Review" },
        { view: "files", file: "/etc/passwd", label: "Files" },
        { view: "review", node: 7, label: "Review" },
        { view: "review", hunk: -2, label: "Review" },
        { view: "review", hunk: 1.5, label: "Review" },
        { view: "files", side: "left", label: "Files" },
        { view: "files", line: 0, label: "Files" },
        { view: "files", to: "48", label: "Files" },
        { view: "wizard", step: -1, label: "Wizard" },
        { view: "prs", pr: "12", label: "PRs" },
        { view: "tour", tour: "x".repeat(101), step: 0, label: "Tour" },
      ].flatMap((from) => [
        { ...NOTE, from },
        { ...NOTE, at: { file: "src/job.ts", from } },
        { ...NOTE, refs: [{ doc: "docs/job.md", from }] },
      ]),
    ];
    for (const body of bad) {
      expect([body, await status(body)]).toEqual([body, 400]);
    }
    expect(await json("/api/notes?session=s1")).toEqual([]);
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([]);
    // The shortest note: no anchor, no words; a note on a PR, or on a branch with none
    expect((await post({ ...NOTE, at: {}, text: "" })).status).toBe(200);
    expect(
      (await post({ ...NOTE, id: "n-pr", at: { pr: "pr:12" } })).status
    ).toBe(200);
    // More places than one, each with the words picked there
    expect(
      (
        await post({
          ...NOTE,
          id: "n-refs",
          at: {
            file: "src/job.ts",
            lines: [1, 2],
            quote: "export function send",
          },
          refs: [
            { doc: "docs/job.md", node: "send it" },
            { pr: "pr:7", quote: "the PR" },
          ],
        })
      ).status
    ).toBe(200);
    expect(
      (await post({ ...NOTE, id: "n-br", at: { pr: "branch:wt/send" } })).status
    ).toBe(200);
    // A disposition: a must-fix, a question or an FYI
    for (const kind of ["must-fix", "question", "fyi", "btw"]) {
      expect((await post({ ...NOTE, id: `n-${kind}`, kind })).status).toBe(200);
    }
    // A suggestion: the lines it names as they read, and as they should
    expect(
      (
        await post({
          ...NOTE,
          id: "n-sug",
          at: { file: "src/job.ts", lines: [2, 2] },
          suggest: {
            from: "  return batch.length",
            to: "  return batch.length > 0",
          },
        })
      ).status
    ).toBe(200);
    // Where in the app it was written, and each of its places: kept as sent, for the app to go back there
    const placed = {
      ...NOTE,
      id: "n-from",
      at: {
        file: "src/job.ts",
        lines: [37, 48] as [number, number],
        from: {
          view: "review" as const,
          entry: "branch:wt/send",
          mode: "split" as const,
          doc: "docs/job.md",
          node: "0.1",
          file: "src/job.ts",
          hunk: 0,
          commits: "a1..b2",
          label: "Review › send it › job.ts 37–48",
        },
      },
      refs: [
        {
          doc: "docs/job.md",
          node: "send it",
          from: {
            view: "wizard" as const,
            entry: "branch:wt/send",
            step: 2,
            label: "Wizard › step 3",
          },
        },
        {
          file: "src/job.ts",
          from: {
            view: "files" as const,
            entry: "branch:wt/send",
            file: "src/job.ts",
            side: "head" as const,
            line: 37,
            to: 48,
            symbol: "send",
            label: "Files › job.ts 37–48",
          },
        },
        {
          pr: "pr:7",
          from: { view: "prs" as const, pr: "pr:7", label: "PRs › #7" },
        },
        {
          pr: "pr:7",
          from: {
            view: "review" as const,
            entry: "branch:wt/send",
            mode: "pr" as const,
            label: "Review › PR",
          },
        },
        {
          doc: "docs/job.md",
          from: {
            view: "tour" as const,
            tour: "The app",
            step: 4,
            label: "Tour › The app › step 5",
          },
        },
      ],
      from: {
        view: "docs" as const,
        doc: "docs/job.md",
        node: "0",
        label: "Docs › job",
      },
    };
    expect((await post(placed)).status).toBe(200);
    expect(
      (await json("/api/notes?session=s1")).find((n: Note) => n.id === "n-from")
    ).toEqual(placed);
    expect(
      (
        await post({
          ...NOTE,
          id: "n-over",
          from: { view: "overview", label: "Overview" },
        })
      ).status
    ).toBe(200);
    // Diff's: the change, and the card picked
    expect(
      (
        await post({
          ...NOTE,
          id: "n-diff",
          from: {
            view: "diff",
            entry: "branch:wt/send",
            file: "src/job.ts",
            hunk: 0,
            label: "Diff › job.ts",
          },
        })
      ).status
    ).toBe(200);
  });

  test("/api/tour: the tour the store holds for an entry, else 204", async () => {
    const dir = fixture();
    const { get, json } = await start(dir);
    const tour: Tour = {
      entry: "branch:wt/send",
      title: "Send only full batches",
      intro: "Why.",
      steps: [
        {
          title: "send it",
          at: { doc: "docs/job.md", node: "send it" },
          text: "Check the guard.",
        },
      ],
      written: "2026-11-25T10:00:00.000Z",
    };
    const none = await get("/api/tour?entry=branch%3Awt%2Fsend");
    // Nothing kept is an answer, never an error the browser's console logs on each page load
    expect(none.status).toBe(204);
    saveTour(`${dir}/.git/treefy`, tour);
    expect(await json("/api/tour?entry=branch%3Awt%2Fsend")).toEqual(tour);
    expect((await get("/api/tour?entry=branch%3Aother")).status).toBe(204);
  });

  test("/api/message: the review message the store holds for an entry, else 204 (round 17)", async () => {
    const dir = fixture();
    const { get, json } = await start(dir);
    const none = await get("/api/message?entry=branch%3Awt%2Fsend");
    // Nothing kept is an answer, never an error the browser's console logs on each page load
    expect(none.status).toBe(204);
    const msg = {
      entry: "branch:wt/send",
      text: "Read the guard first.",
      written: "2026-11-25T10:00:00.000Z",
    };
    saveMessage(`${dir}/.git/treefy`, msg);
    expect(await json("/api/message?entry=branch%3Awt%2Fsend")).toEqual(msg);
    expect((await get("/api/message?entry=branch%3Aother")).status).toBe(204);
  });

  test("/api/prereview: the pre-review the store holds for an entry, else 204; /api/doubts: every doubt the store holds", async () => {
    const dir = fixture();
    const { get, json } = await start(dir);
    const pre: Tour = {
      entry: "branch:wt/send",
      title: "Fine but for the guard",
      steps: [
        {
          title: "The guard",
          call: "✗",
          at: { doc: "docs/job.md", node: "send it" },
          text: "A batch of one is sent.",
        },
      ],
      written: "2026-11-25T10:00:00.000Z",
    };
    const none = await get("/api/prereview?entry=branch%3Awt%2Fsend");
    // Nothing kept is an answer, never an error the browser's console logs on each page load
    expect(none.status).toBe(204);
    savePrereview(`${dir}/.git/treefy`, pre);
    expect(await json("/api/prereview?entry=branch%3Awt%2Fsend")).toEqual(pre);
    expect(await json("/api/doubts")).toEqual([]);
    const doubt: Doubt = {
      id: "d1",
      file: "src/job.ts",
      line: 2,
      lines: ["  return batch.length > 0"],
      why: "A guess.",
      created: "2026-11-25T10:00:00.000Z",
    };
    saveDoubt(`${dir}/.git/treefy`, doubt);
    expect(await json("/api/doubts")).toEqual([doubt]);
  });
});

describe("your review, kept for every app", () => {
  test("a tour written from the workspace's top reads in a submodule served as a repo of its own: its paths from the submodule's top", async () => {
    const top = repo({ "README.md": "workspace\n" });
    const lib = repo({ "src/job.ts": "export const send = () => 1\n" });
    git(lib, "switch", "-qc", "wt/send");
    writeFileSync(`${lib}/src/job.ts`, "export const send = () => 2\n");
    git(lib, "commit", "-qam", "send two");
    git(lib, "switch", "-q", "main");
    git(top, "submodule", "add", "-q", lib, "lib");
    git(`${top}/lib`, "fetch", "-q", "origin", "wt/send:wt/send");
    git(top, "commit", "-qm", "add lib");
    // As treefy tour --write saves it, from the workspace's top: the agent named the file from there
    saveTour(
      `${top}/.git/treefy`,
      await tourFor(
        io,
        top,
        await named(io, top, "wt/send"),
        "# Send two\n\n## The send\ncode: lib/src/job.ts:1\n\nCheck it.\n"
      )
    );
    const { json, get, connect } = await start(top);
    await connect({ path: `${top}/lib` });
    const entry = "branch%3Awt%2Fsend";
    const t = (await json(`/api/tour?project=lib&entry=${entry}`)) as Tour;
    expect(t.steps[0]!.at).toEqual({ file: "src/job.ts", lines: [1, 1] });
    const file = await get(
      `/api/file?project=lib&path=${encodeURIComponent(t.steps[0]!.at.file!)}&entry=${entry}&side=head`
    );
    expect([file.status, await file.text()]).toEqual([
      200,
      "export const send = () => 2\n",
    ]);
    // The workspace's own app reads it as written, from its top
    expect(
      ((await json(`/api/tour?entry=${entry}`)) as Tour).steps[0]!.at.file
    ).toBe("lib/src/job.ts");
  });
});
