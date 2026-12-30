import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { scratch } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { ask, start, fixture } from "../../shared/fixture";

describe("projects", () => {
  test("POST /api/open shows the app in a window of its own, at a project and a route, through the opener page: never the key; a project it serves, a route as the app writes one; JSON only", async () => {
    const shown: string[] = [];
    const root = fixture();
    const { send, server } = await start(root, {
      show: (url) => void shown.push(url),
    });
    const open = (
      body: unknown,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("POST", "/api/open", JSON.stringify(body), headers);
    const page = pathToFileURL(server.opener).href;
    const name = basename(root);
    expect((await open({}, {})).status).toBe(415);
    expect((await open({})).status).toBe(204);
    expect(
      (await open({ project: name, route: "review?entry=branch%3Afix" })).status
    ).toBe(204);
    expect(shown).toEqual([
      page,
      `${page}?project=${encodeURIComponent(name)}#review?entry=branch%3Afix`,
    ]);
    const no = await open({ project: "nope" });
    expect([no.status, (await no.json()).error]).toEqual([
      404,
      "no project nope",
    ]);
    for (const route of ["review entry", "#review", "../x", 7]) {
      expect((await open({ route })).status).toBe(400);
    }
    expect(
      (
        await open(
          {},
          { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }
        )
      ).status
    ).toBe(403);
    expect(shown).toHaveLength(2);
    expect(shown.join(" ")).not.toContain(server.key);
  });
});

test("POST /api/visit opens a web page in the system's browser, by its whole address; nothing else, as the system would run it; JSON only", async () => {
  const shown: string[] = [];
  let opens = true;
  const { send } = await start(fixture(), {
    visit: async (url) => opens && shown.push(url) > 0,
  });
  const visit = async (url: unknown, type = "application/json") =>
    (
      await send("POST", "/api/visit", JSON.stringify({ url }), {
        "content-type": type,
      })
    ).status;
  const pr = "https://git.tea.example/shop/tea-timer/pull/12";
  expect(await visit(pr)).toBe(204);
  // What a shell or a desktop could read as more than an address goes in it written out
  expect(await visit("http://git.tea.example/a b?c='d'\"")).toBe(204);
  for (const no of [
    "file:///etc/passwd",
    "vscode://file/x",
    "javascript:alert(1)",
    "--help",
    "/pull/12",
    "",
    7,
    undefined,
  ]) {
    expect(await visit(no), String(no)).toBe(400);
  }
  expect(await visit(pr, "text/plain")).toBe(415);
  // The system had no way to, or its browser failed
  opens = false;
  expect(await visit(pr)).toBe(502);
  expect(shown).toEqual([pr, "http://git.tea.example/a%20b?c=%27d%27%22"]);
});

describe("its version, and stepping aside", () => {
  const cli = JSON.parse(
    readFileSync(`${import.meta.dirname}/../../../cli/package.json`, "utf-8")
  ) as { version: string };

  test("/api/version: the version of treefy it is, @treefy/cli's, and the repo it started with, which can't be disconnected", async () => {
    const { json } = await start(fixture());
    const [first] = (await json("/api/projects")) as string[];
    expect(await json("/api/version")).toEqual({
      version: cli.version,
      started: first,
    });
  });

  test("POST /api/quit, JSON only, with the run's key: it answers, then stops listening and ends, its key file gone", async () => {
    let ended = 0;
    const config = scratch();
    const { server, send } = await start(fixture(), {
      config,
      quit: () => ended++,
    });
    expect((await send("POST", "/api/quit", "{}")).status).toBe(415);
    expect(
      (await send("POST", "/api/quit", "{}", { authorization: "" })).status
    ).toBe(401);
    const r = await send("POST", "/api/quit", "{}", {
      "content-type": "application/json",
    });
    expect(r.status).toBe(204);
    await sleep(100);
    expect(ended).toBe(1);
    expect(existsSync(`${config}/treefy/keys/${server.port}`)).toBe(false);
    await expect(
      ask(`http://127.0.0.1:${server.port}/api/version`, "GET")
    ).rejects.toThrow();
  });

  test("POST /api/front, JSON only: a window says whether it's in front, one at most, so a crashed one's word ends as another speaks; a page asked for has a full share before it speaks, and none open is none in front", async () => {
    const said: boolean[] = [];
    const { server, send } = await start(fixture(), {
      front: (on) => void said.push(on),
    });
    const say = async (page: unknown, front: unknown) =>
      (
        await send("POST", "/api/front", JSON.stringify({ page, front }), {
          "content-type": "application/json",
        })
      ).status;
    const heard = () => said.splice(0);
    expect((await send("POST", "/api/front", "{}")).status).toBe(415);
    expect([await say("not a name", true), await say("one", "yes")]).toEqual([
      400, 400,
    ]);
    expect(heard()).toEqual([]);
    // Opened behind another program's window
    expect(await say("one", false)).toBe(204);
    expect(heard()).toEqual([false]);
    // From one to the other, the first speaking last; then the second crashes, and a third is opened and left
    await say("one", true);
    await say("two", true);
    await say("one", false);
    expect(heard()).toEqual([true, true]);
    await say("three", true);
    await say("three", false);
    expect(heard()).toEqual([true, false]);
    // A page on its way, with no window in front, then with one
    const page = `http://127.0.0.1:${server.port}/`;
    await ask(page, "GET");
    expect(heard()).toEqual([true, false]);
    await say("four", true);
    await ask(page, "GET");
    expect(heard()).toEqual([true, true]);
    // The last window's stream breaks off, and is back with the window still in front
    const listen = async () => {
      const gone = new AbortController();
      const live = await fetch(`${page}api/events`, {
        headers: { authorization: `Bearer ${server.key}` },
        signal: gone.signal,
      });
      expect(live.status).toBe(200);
      return gone;
    };
    const first = await listen();
    expect(heard()).toEqual([true]);
    first.abort();
    await expect.poll(heard).toEqual([false]);
    (await listen()).abort();
    await expect.poll(() => said.length).toBe(2);
    expect(heard()).toEqual([true, false]);
  });
});
