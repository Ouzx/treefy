import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
} from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { runInNewContext } from "node:vm";

import { scratch, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { serve } from "./server";
import { start, NOTE, fixture } from "./shared/fixture";
import { notes, STORE } from "./shared/notes";

describe("API", () => {
  test("bad requests: 400 for a missing or unsafe parameter, 404 for what is not there", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const status = async (path: string) => {
      const r = await get(path);
      const body = await r.json();
      expect(body.error).toBeTypeOf("string");
      return r.status;
    };
    expect(await status("/api/review")).toBe(400);
    expect(await status("/api/review?entry=nope")).toBe(404);
    expect(await status("/api/review?entry=branch:nope")).toBe(404);
    expect(await status("/api/file")).toBe(400);
    expect(await status(`/api/file?path=${encodeURIComponent("../x")}`)).toBe(
      400
    );
    expect(
      await status(`/api/file?path=${encodeURIComponent("src/../../x")}`)
    ).toBe(400);
    expect(
      await status(`/api/file?path=${encodeURIComponent(`${dir}/src/job.ts`)}`)
    ).toBe(400);
    expect(await status("/api/file?path=src/job.ts&entry=branch:wt/send")).toBe(
      400
    );
    expect(
      await status("/api/file?path=src/job.ts&entry=branch:wt/send&side=middle")
    ).toBe(400);
    expect(
      await status("/api/file?path=src/job.ts&entry=branch:nope&side=head")
    ).toBe(404);
    expect(await status("/api/log")).toBe(400);
    expect(await status(`/api/log?path=${encodeURIComponent("../x")}`)).toBe(
      400
    );
    expect(await status("/api/nope")).toBe(404);
    // A repo's route names one it serves
    expect(await status("/api/project?project=")).toBe(400);
    expect(await status("/api/project?project=nope")).toBe(404);
    expect(await status(`/api/file?project=nope&path=src/job.ts`)).toBe(404);
    expect(await status("/api/notes?project=nope&session=s1")).toBe(404);
  });
});

describe("projects", () => {
  test("the opener page sends the browser on with the key, and the project and route it was opened with", async () => {
    const { server } = await start(fixture());
    const script = /<script>([^<]*)<\/script>/.exec(
      readFileSync(server.opener, "utf-8")
    )![1]!;
    const went = (search: string, hash: string) => {
      let to = "";
      runInNewContext(script, {
        location: { hash, replace: (url: string) => (to = url), search },
      });
      return to;
    };
    expect(went("", "")).toBe(`${server.url}?key=${server.key}`);
    expect(went("?project=shop", "#review?entry=branch%3Afix")).toBe(
      `${server.url}?key=${server.key}&project=shop#review?entry=branch%3Afix`
    );
  });
});

describe("notes and tours", () => {
  test("other methods on the API are refused", async () => {
    const { send } = await start(fixture());
    expect(
      (
        await send("POST", "/api/project", "{}", {
          "content-type": "application/json",
        })
      ).status
    ).toBe(404);
    expect(
      (
        await send("PUT", "/api/notes", JSON.stringify(NOTE), {
          "content-type": "application/json",
        })
      ).status
    ).toBe(404);
    expect((await send("DELETE", "/api/tour?entry=x")).status).toBe(404);
  });
});

describe("guards and the app", () => {
  test("refuses a request whose Host isn't this server, as a DNS rebinding attack sends it", async () => {
    const { server, get } = await start(fixture());
    expect((await get("/api/projects", { Host: "evil.example" })).status).toBe(
      403
    );
    expect(
      (await get("/api/projects", { Host: `evil.example:${server.port}` }))
        .status
    ).toBe(403);
    expect((await get("/", { Host: "evil.example" })).status).toBe(403);
    // Any port of its own names: a forwarded port (VS Code Remote, ssh -L) reaches it as localhost:<another>
    expect((await get("/api/projects", { Host: "127.0.0.1:1" })).status).toBe(
      200
    );
    expect(
      (await get("/api/projects", { Host: "localhost:9999" })).status
    ).toBe(200);
    expect(
      (await get("/api/projects", { Host: "localhost.evil.example:1" })).status
    ).toBe(403);
    expect(
      (await get("/api/projects", { Host: `localhost:${server.port}` })).status
    ).toBe(200);
    expect((await get("/api/projects")).status).toBe(200);
  });

  test("refuses another site's page, even a blind request: browsers say where it comes from", async () => {
    const { get } = await start(fixture());
    expect(
      (await get("/api/project", { "Sec-Fetch-Site": "cross-site" })).status
    ).toBe(403);
    expect(
      (await get("/api/project", { "Sec-Fetch-Site": "same-site" })).status
    ).toBe(403);
    expect((await get("/", { "Sec-Fetch-Site": "cross-site" })).status).toBe(
      403
    );
    expect(
      (await get("/api/projects", { "Sec-Fetch-Site": "same-origin" })).status
    ).toBe(200);
    expect((await get("/", { "Sec-Fetch-Site": "none" })).status).toBe(200);
  });

  test("no other site's frame loads a page or the API, and no page may be framed at all", async () => {
    const { get } = await start(fixture());
    const framed = {
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Dest": "iframe",
    };
    expect((await get("/", framed)).status).toBe(403);
    expect((await get("/api/projects", framed)).status).toBe(403);
    expect((await get("/")).headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'"
    );
  });

  test("the page runs the build's own scripts alone, none written in it, and asks no other server for anything", async () => {
    const { get } = await start(fixture());
    const policy = (
      (await get("/")).headers.get("content-security-policy") ?? ""
    ).split("; ");
    // Scripts, and all else no directive of its own names, by default-src
    expect(policy).toEqual(
      expect.arrayContaining([
        "default-src 'self'",
        "img-src 'self' data:",
        "object-src 'none'",
        "base-uri 'none'",
      ])
    );
    expect(policy.filter((d) => d.startsWith("script-src"))).toEqual([]);
  });

  test("refuses another site's note, sent or deleted, and a rebinding Host's: nothing is written", async () => {
    const dir = fixture();
    const { server, get, post, send } = await start(dir);
    const json = { "content-type": "application/json" };
    expect(
      (await post(NOTE, { ...json, "Sec-Fetch-Site": "cross-site" })).status
    ).toBe(403);
    expect(
      (await post(NOTE, { ...json, "Sec-Fetch-Site": "same-site" })).status
    ).toBe(403);
    expect((await post(NOTE, { ...json, Host: "evil.example" })).status).toBe(
      403
    );
    expect(
      (await post(NOTE, { ...json, Host: `evil.example:${server.port}` }))
        .status
    ).toBe(403);
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([]);
    expect(
      (await post(NOTE, { ...json, "Sec-Fetch-Site": "same-origin" })).status
    ).toBe(200);
    expect(
      (
        await send("DELETE", "/api/notes?id=n-1", undefined, {
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
    expect(
      (
        await send("DELETE", "/api/notes?id=n-1", undefined, {
          Host: "evil.example",
        })
      ).status
    ).toBe(403);
    expect(
      (await get("/api/notes?session=s1", { "Sec-Fetch-Site": "cross-site" }))
        .status
    ).toBe(403);
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([NOTE]);
  });

  test("every /api/ route asks for the run's key, another user's curl on this machine too: none, or another, is 401 and nothing is done", async () => {
    const dir = fixture();
    const { server, get, post } = await start(dir);
    expect(server.key).toMatch(/^[\w-]{43}$/);
    const json = { "content-type": "application/json" };
    for (const authorization of ["", "Bearer", "Bearer nope", server.key]) {
      expect((await get("/api/projects", { authorization })).status).toBe(401);
      expect((await post(NOTE, { ...json, authorization })).status).toBe(401);
      expect((await get("/api/events", { authorization })).status).toBe(401);
    }
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([]);
    // Its header, or ?key=, as an EventSource and an <img> can send it; never a cookie, which a browser sends every port of 127.0.0.1
    expect((await get("/api/projects")).status).toBe(200);
    for (const cookie of [
      `a=b; treefy-${server.port}=${server.key}`,
      `treefy-1=${server.key}`,
    ]) {
      expect(
        (await get("/api/projects", { authorization: "", cookie })).status
      ).toBe(401);
    }
    expect(
      (await get(`/api/projects?key=${server.key}`, { authorization: "" }))
        .status
    ).toBe(200);
    // Two servers, two keys
    const other = await start(fixture());
    expect(other.server.key).not.toBe(server.key);
    expect(
      (
        await other.get("/api/projects", {
          authorization: `Bearer ${server.key}`,
        })
      ).status
    ).toBe(401);
  });

  test("the page's link carries the key, and no cookie: a cookie goes to every port of 127.0.0.1, where another account's server would catch it", async () => {
    const { server, get } = await start(fixture());
    for (const path of [`/?key=${server.key}`, "/?key=nope", "/"]) {
      const r = await get(path, { authorization: "" });
      expect([path, r.status, r.headers.get("set-cookie")]).toEqual([
        path,
        200,
        null,
      ]);
    }
  });

  test("the app's page needs no key, as a reload or a browser that can't read the page treefy app opens asks for it; its API says to open the link treefy app printed", async () => {
    const { server, get } = await start(fixture());
    const app = await (await get("/")).text();
    for (const path of ["/", "/?key=nope", `/?key=${server.key}`, "/app.js"]) {
      const r = await get(path, { authorization: "" });
      expect([path, r.status]).toEqual([path, 200]);
    }
    expect(await (await get("/", { authorization: "" })).text()).toBe(app);
    expect(app).not.toContain(server.key);
    const api = await get("/api/projects", { authorization: "" });
    expect([api.status, (await api.json()).error]).toEqual([
      401,
      "no key: open the link treefy app printed",
    ]);
  });

  test("the page treefy app opens from a file comes in as another site's navigation: let through to / with the key, and nothing more", async () => {
    const { server, get } = await start(fixture());
    const nav = {
      authorization: "",
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Dest": "document",
    };
    expect((await get(`/?key=${server.key}`, nav)).status).toBe(200);
    for (const [path, headers] of [
      ["/?key=nope", nav],
      ["/", nav],
      [`/x?key=${server.key}`, nav],
      [`/api/projects?key=${server.key}`, nav],
      [`/?key=${server.key}`, { ...nav, "Sec-Fetch-Mode": "no-cors" }],
      [`/?key=${server.key}`, { ...nav, "Sec-Fetch-Dest": "image" }],
    ] as const) {
      expect([path, headers, (await get(path, headers)).status]).toEqual([
        path,
        headers,
        403,
      ]);
    }
  });

  test("the key is in a file only you can read, $XDG_CONFIG_HOME/treefy/keys/<port>, for the mod; gone when it stops", async () => {
    const config = scratch();
    const { server } = await start(fixture(), { config });
    const file = `${config}/treefy/keys/${server.port}`;
    expect(readFileSync(file, "utf-8")).toBe(server.key);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(`${config}/treefy/keys`).mode & 0o777).toBe(0o700);
    // Beside it, the page treefy app opens: it sends the browser on with the key, so no command line carries it
    expect(server.opener).toBe(`${file}.html`);
    expect(statSync(server.opener).mode & 0o777).toBe(0o600);
    expect(readFileSync(server.opener, "utf-8")).toContain(
      `content="0;url=${server.url}?key=${server.key}"`
    );
    server.stop(true);
    expect([existsSync(file), existsSync(server.opener)]).toEqual([
      false,
      false,
    ]);
  });

  test("every POST and PUT is JSON only, as another site's page can't send that without asking first: one check, one answer", async () => {
    const quit: string[] = [];
    const { send } = await start(fixture(), { quit: () => quit.push("quit") });
    for (const route of [
      "POST /api/quit",
      "POST /api/projects",
      "POST /api/pick",
      "POST /api/open",
      "POST /api/draw",
      "PUT /api/sessions/active",
      "POST /api/notes",
      "POST /api/notes/image",
      "POST /api/notes/resolve",
      "POST /api/marks",
      "POST /api/marks/merge",
      "POST /api/prs/merge",
      "POST /api/prs/restack",
      "POST /api/prs/cleanup",
      "POST /api/prs/checkout",
      "POST /api/linked",
      "POST /api/linked/dismiss",
      "POST /api/links",
      "POST /api/hunk",
      "POST /api/launch",
      "POST /api/suggestion",
    ]) {
      const [method, path] = route.split(" ") as [string, string];
      for (const headers of [{ "content-type": "text/plain" }, {}] as Record<
        string,
        string
      >[]) {
        const r = await send(method, path, "{}", headers);
        expect([route, r.status, (await r.json()).error]).toEqual([
          route,
          415,
          "send it as application/json",
        ]);
      }
    }
    await sleep(50);
    expect(quit).toEqual([]);
  });

  test("listens on 127.0.0.1 only", async () => {
    expect((await start(fixture())).server.hostname).toBe("127.0.0.1");
  });

  test("serves the build, and its index.html for any other path", async () => {
    const { get } = await start(fixture());
    const page = async (path: string) => {
      const r = await get(path);
      return [
        r.status,
        r.headers.get("content-type")?.split(";")[0],
        await r.text(),
      ];
    };
    const index = [200, "text/html", "<!doctype html><p>treefy</p>"];
    expect(await page("/")).toEqual(index);
    expect(await page("/app.js")).toEqual([
      200,
      "text/javascript",
      "console.log(1)\n",
    ]);
    expect(await page("/review/branch:wt%2Fsend")).toEqual(index);
    expect(await page("/none.js")).toEqual(index);
    expect(await page("/api")).toEqual(index);
  });

  test("a file the build names by its hash is kept by the browser; the page, and what else has the same name in the next build, is asked for each time", async () => {
    const { get } = await start(fixture());
    const kept = async (path: string) =>
      (await get(path)).headers.get("cache-control");
    expect(await kept("/app-CbSZ4HVD.js")).toContain("immutable");
    for (const path of ["/", "/app.js", "/app-aaaaaaaa.js"]) {
      expect(await kept(path)).toBe("no-cache");
    }
  });

  test("no static path leaves the build", async () => {
    const { get } = await start(fixture());
    for (const path of [
      "/..%2Fsecret.txt",
      "/..%5Csecret.txt",
      "/%2e%2e/secret.txt",
      "/../secret.txt",
      "/x/%2E%2E%2F%2E%2E%2Fsecret.txt",
    ]) {
      expect(await (await get(path)).text()).not.toContain("TOP SECRET");
    }
    expect((await get("/..%2Fsecret.txt")).status).toBe(400);
  });

  test("without a build, it says how to make one", async () => {
    await expect(
      serve({ root: fixture(), port: 0, dist: scratch() })
    ).rejects.toThrow(/no build in .*: run `pnpm build` in apps\/local\//);
  });
});

describe("the store kept by treefy", () => {
  const DAY = 86_400_000;
  const tour = (entry: string) =>
    `.git/treefy/tours/${encodeURIComponent(entry)}.json`;
  /** Files written into a repo's folder, the ones named last written that many days ago. */
  const aged = (dir: string, files: Record<string, string>, days = 31) => {
    write(dir, files);
    const at = (Date.now() - days * DAY) / 1000;
    for (const f of Object.keys(files)) {
      utimesSync(`${dir}/${f}`, at, at);
    }
  };

  test("a project opened prunes its store once, after its project answers: what clean lists, last written over 30 days ago; never marks or notes", async () => {
    const dir = fixture();
    aged(dir, {
      [tour("branch:wt/gone")]: "{}",
      [tour("branch:wt/send")]: "{}",
      ".git/treefy/sessions/s1.json": JSON.stringify([NOTE]),
      ".git/treefy/sessions/s2.json": "[]",
      ".git/treefy/sessions/active": "s1\n",
      ".git/treefy/review.json": JSON.stringify({ version: 1, projects: {} }),
    });
    aged(dir, { [tour("branch:wt/new")]: "{}" }, 1);
    await start(dir, { warm: true });
    for (
      const end = Date.now() + 10_000;
      existsSync(`${dir}/${tour("branch:wt/gone")}`) && Date.now() < end;
    ) {
      await sleep(50);
    }
    expect(readdirSync(`${dir}/.git/treefy/tours`).sort()).toEqual([
      "branch%3Awt%2Fnew.json",
      "branch%3Awt%2Fsend.json",
    ]);
    expect(readdirSync(`${dir}/.git/treefy/sessions`).sort()).toEqual([
      "active",
      "s1.json",
    ]);
    expect(existsSync(`${dir}/.git/treefy/review.json`)).toBe(true);
  });

  test("a store a newer treefy wrote: the app reads it, and writes nothing in it", async () => {
    const dir = fixture();
    write(dir, {
      ".git/treefy/version": `${STORE + 1}\n`,
      ".git/treefy/cache/its/r/project.json": "{}",
    });
    const { get } = await start(dir);
    expect((await get("/api/project")).status).toBe(200);
    await sleep(200);
    // Not even another version's copies go, as they do from a store of this version
    expect(readdirSync(`${dir}/.git/treefy`).sort()).toEqual([
      "cache",
      "version",
    ]);
    expect(readdirSync(`${dir}/.git/treefy/cache`)).toEqual(["its"]);
  });
});
