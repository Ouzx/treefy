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
});
