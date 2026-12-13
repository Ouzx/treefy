import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { commit, git, repo, scratch, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { serve } from "../../server";
import {
  ask,
  build,
  servers,
  start,
  JOB,
  MAIL,
  PR,
  NOTE,
  fixture,
  other,
} from "../../shared/fixture";
import { notes } from "../../shared/notes";
import type { Gh } from "../prs/prs";

describe("projects", () => {
  test("/api/projects: the repo it started with, then each one connected; every other route names its repo, which keeps its own store, reviews and PRs", async () => {
    const [a, b] = [fixture(), other()];
    const gh: Gh = async (_, cwd) =>
      JSON.stringify([{ ...PR, number: cwd === a ? 7 : 8 }]);
    const { get, send, json, connect } = await start(a, { gh });
    const [na, nb] = [basename(a), basename(b)];
    expect(await json("/api/projects")).toEqual([na]);
    const r = await connect({ path: b });
    expect([r.status, await r.json()]).toEqual([
      200,
      { name: nb, submodules: [] },
    ]);
    expect(await json("/api/projects")).toEqual([na, nb]);
    const p = await json(`/api/project?project=${nb}`);
    expect([p.name, p.entries.map((e: { id: string }) => e.id)]).toEqual([
      nb,
      ["branch:wt/send", `commit:${git(b, "rev-parse", "HEAD").trim()}`],
    ]);
    // One branch's name in both: each repo's own review, and the files read from it
    const files = async (name: string) =>
      (
        await json(`/api/review?project=${name}&entry=branch:wt/send`)
      ).files.map((f: { path: string }) => f.path);
    expect([await files(na), await files(nb)]).toEqual([
      ["src/job.ts"],
      ["src/mail.ts"],
    ]);
    expect(
      await (
        await get(
          `/api/file?project=${nb}&path=src/mail.ts&entry=branch:wt/send&side=base`
        )
      ).text()
    ).toBe(MAIL);
    expect(
      (await json(`/api/log?project=${nb}&path=src/mail.ts`)).map(
        (c: { subject: string }) => c.subject
      )
    ).toEqual(["base"]);
    // Each one's notes in its own store
    expect(
      (
        await send("POST", `/api/notes?project=${nb}`, JSON.stringify(NOTE), {
          "content-type": "application/json",
        })
      ).status
    ).toBe(200);
    expect([
      notes(`${b}/.git/treefy`, "s1"),
      notes(`${a}/.git/treefy`, "s1"),
    ]).toEqual([[NOTE], []]);
    expect([
      await json(`/api/notes?project=${na}&session=s1`),
      await json(`/api/notes?project=${nb}&session=s1`),
    ]).toEqual([[], [NOTE]]);
    // And its own PRs, though the other's were read a moment ago
    const prs = async (name: string) =>
      (await json(`/api/prs?project=${name}`)).prs.map(
        (x: { id: string }) => x.id
      );
    expect([await prs(na), await prs(nb)]).toEqual([["pr:7"], ["pr:8"]]);
  });

  test("POST /api/projects connects the repo whose top folder holds the folder: one served already keeps its name, a submodule stays itself", async () => {
    const a = fixture();
    const top = repo({ "README.md": "workspace\n" });
    git(
      top,
      "submodule",
      "add",
      "-q",
      repo({ "lib.ts": "export const load = () => 1\n", "src/x.ts": "x\n" }),
      "lib"
    );
    git(top, "commit", "-qm", "add lib");
    git(`${top}/lib`, "checkout", "-qb", "wt/load");
    commit(`${top}/lib`, { "lib.ts": "export const load = () => 2\n" }, "load");
    git(`${top}/lib`, "checkout", "-q", "main");
    const { json, connect } = await start(a);
    const name = async (path: string) =>
      (await (await connect({ path })).json()).name;
    expect(await name(`${top}/lib/src`)).toBe("lib");
    expect(await name(`${top}/lib`)).toBe("lib");
    expect(await name(`${a}/src`)).toBe(basename(a));
    expect(await json("/api/projects")).toEqual([basename(a), "lib"]);
    // Its own branches, reviewed as a repo of its own, not as a part of its workspace
    expect(
      (await json("/api/project?project=lib")).entries.map(
        (e: { id: string }) => e.id
      )
    ).toContain("branch:wt/load");
    const r = await json("/api/review?project=lib&entry=branch:wt/load");
    expect([
      r.repos.map((x: { path: string }) => x.path),
      r.files.map((f: { path: string }) => f.path),
    ]).toEqual([[""], ["lib.ts"]]);
  });

  test("POST /api/projects names the submodules checked out in the repo it connects, to connect as repos of their own; none not checked out, connected, or outside it", async () => {
    const a = fixture();
    const top = repo({ "README.md": "workspace\n" });
    for (const at of ["lib", "vendor/ui", "docs/site"]) {
      git(
        top,
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        "-q",
        repo({ "x.ts": `export const x = "${at}"\n` }),
        at
      );
    }
    git(top, "commit", "-qm", "add three");
    // One not checked out, as a clone without --recurse-submodules leaves it
    git(top, "submodule", "deinit", "-q", "-f", "docs/site");
    // And a .gitmodules path that leaves the repo is never offered
    write(top, {
      ".gitmodules": `${readFileSync(`${top}/.gitmodules`, "utf-8")}[submodule "out"]\n\tpath = ../out\n\turl = ./out\n`,
    });
    const { connect } = await start(a);
    const answer = async (path: string) => (await connect({ path })).json();
    expect(await answer(top)).toEqual({
      name: basename(top),
      submodules: [
        { path: "lib", folder: `${top}/lib` },
        { path: "vendor/ui", folder: `${top}/vendor/ui` },
      ],
    });
    expect(await answer(`${top}/lib`)).toEqual({
      name: "lib",
      submodules: [],
    });
    // Connected since: no longer offered
    expect((await answer(top)).submodules).toEqual([
      { path: "vendor/ui", folder: `${top}/vendor/ui` },
    ]);
    expect((await answer(a)).submodules).toEqual([]);
  });

  test("POST /api/projects takes a folder's absolute path as JSON: anything else, a folder in no repo, or another site's request is refused, and nothing is connected", async () => {
    const [a, b, none] = [fixture(), other(), scratch()];
    const config = scratch();
    const { json, connect } = await start(a, { config });
    const refused = async (body: unknown, headers?: Record<string, string>) => {
      const r = await connect(body, headers);
      return [r.status, (await r.json()).error];
    };
    expect(
      (await refused({ path: b }, { "content-type": "text/plain" }))[0]
    ).toBe(415);
    expect((await refused({ path: b }, {}))[0]).toBe(415);
    for (const body of [
      '{"path":',
      "[]",
      '"x"',
      "null",
      {},
      { path: 7 },
      { path: b, more: 1 },
    ]) {
      expect([body, (await refused(body))[0]]).toEqual([body, 400]);
    }
    expect(await refused({ path: "src" })).toEqual([
      400,
      "src is not an absolute path or a GitHub link",
    ]);
    expect(await refused({ path: none })).toEqual([
      400,
      `${none} is not a folder in a git repo`,
    ]);
    expect(await refused({ path: `${b}/nope` })).toEqual([
      400,
      `${b}/nope is not a folder in a git repo`,
    ]);
    expect(await refused({ path: `${b}/src/mail.ts` })).toEqual([
      400,
      `${b}/src/mail.ts is not a folder in a git repo`,
    ]);
    expect(
      (
        await refused(
          { path: b },
          { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }
        )
      )[0]
    ).toBe(403);
    expect(
      (
        await refused(
          { path: b },
          { "content-type": "application/json", Host: "evil.example" }
        )
      )[0]
    ).toBe(403);
    expect(await json("/api/projects")).toEqual([basename(a)]);
    expect(existsSync(`${config}/treefy/repos.json`)).toBe(false);
  });

  test("DELETE /api/projects?name= disconnects a repo connected, never the one it started with", async () => {
    const [a, b] = [fixture(), other()];
    const config = scratch();
    const { get, send, json, connect } = await start(a, { config });
    const nb = (await (await connect({ path: b })).json()).name;
    expect(
      (await send("DELETE", `/api/projects?name=${basename(a)}`)).status
    ).toBe(400);
    expect((await send("DELETE", "/api/projects?name=nope")).status).toBe(404);
    expect(
      (
        await send("DELETE", `/api/projects?name=${nb}`, undefined, {
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
    expect(await json("/api/projects")).toEqual([basename(a), nb]);
    const r = await send("DELETE", `/api/projects?name=${nb}`);
    expect([r.status, await r.text()]).toEqual([204, ""]);
    expect(await json("/api/projects")).toEqual([basename(a)]);
    expect((await get(`/api/project?project=${nb}`)).status).toBe(404);
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([]);
  });

  test("the list is kept outside any repo, written whole to $XDG_CONFIG_HOME/treefy/repos.json; the next server serves it, a folder gone skipped", async () => {
    const [a, b, c] = [fixture(), other(), other()];
    const config = scratch();
    const first = await start(a, { config });
    for (const path of [b, c, a, b]) {
      expect((await first.connect({ path })).status).toBe(200);
    }
    // The one it started with isn't listed: it's served wherever treefy app starts
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([b, c]);
    expect(readdirSync(`${config}/treefy`)).toEqual(["keys", "repos.json"]);
    rmSync(c, { recursive: true, force: true });
    expect(await (await start(a, { config })).json("/api/projects")).toEqual([
      basename(a),
      basename(b),
    ]);
    expect(await (await start(b, { config })).json("/api/projects")).toEqual([
      basename(b),
    ]);
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([b, c]);
  });

  test("POST /api/projects takes a GitHub link too: its repo cloned once by gh into $XDG_DATA_HOME/treefy/repos, then connected as any folder", async () => {
    const [a, data] = [fixture(), scratch()];
    const asked: string[][] = [];
    const gh: Gh = async (args) => {
      asked.push(args);
      if (args[0] === "repo" && args[1] === "clone") {
        if (args[2] === "shop/gone") {
          throw new Error("GraphQL: Could not resolve to a Repository");
        }
        mkdirSync(args[3]!, { recursive: true });
        repo({ "README.md": "shop\n" }, args[3]);
      }
      return "";
    };
    const { json, connect } = await start(a, { data, gh });
    const name = async (path: string) => {
      const r = await connect({ path });
      const j = await r.json();
      return [r.status, j.name ?? j.error];
    };
    expect(await name("https://github.com/shop/cart")).toEqual([200, "cart"]);
    expect(await name("github.com/shop/cart.git")).toEqual([200, "cart"]);
    expect(await name("https://github.com/shop/cart/pull/7")).toEqual([
      200,
      "cart",
    ]);
    expect(asked).toEqual([
      ["repo", "clone", "shop/cart", `${data}/treefy/repos/shop/cart`],
    ]);
    expect(await json("/api/projects")).toEqual([basename(a), "cart"]);
    const r = await connect({ path: "https://github.com/shop/gone" });
    expect([r.status, (await r.json()).error]).toEqual([
      400,
      "shop/gone couldn't be cloned: GraphQL: Could not resolve to a Repository",
    ]);
    expect(existsSync(`${data}/treefy/repos/shop/gone`)).toBe(false);
    for (const path of [
      "https://github.com/../x",
      "https://github.com/shop/..",
      "https://gitlab.com/shop/cart",
    ]) {
      expect((await connect({ path })).status).toBe(400);
    }
    expect(asked).toHaveLength(2);
  });

  test("two connects of one GitHub link at once clone it once: the second waits for the first, and connects what it cloned", async () => {
    let [clones, cloned] = [0, false];
    const gh: Gh = async (args) => {
      if (args[0] === "repo" && args[1] === "clone") {
        clones++;
        // Its .git made at once, its files still coming
        mkdirSync(args[3]!, { recursive: true });
        repo({ "README.md": "shop\n" }, args[3]);
        await sleep(300);
        cloned = true;
      }
      return "";
    };
    const { connect } = await start(fixture(), { gh });
    const answers = await Promise.all(
      [1, 2].map(async () => {
        const r = await connect({ path: "https://github.com/shop/cart" });
        return [r.status, (await r.json()).name, cloned];
      })
    );
    expect([clones, answers]).toEqual([
      1,
      [
        [200, "cart", true],
        [200, "cart", true],
      ],
    ]);
  });

  test("POST /api/pick opens the OS's folder dialog: the folder picked, null when it was closed, 501 with no dialog; JSON only", async () => {
    const answers: (string | undefined | Error)[] = [
      "/home/you/shop",
      undefined,
      new Error("no folder dialog here"),
    ];
    const pick = async () => {
      const a = answers.shift();
      if (a instanceof Error) {
        throw a;
      }
      return a;
    };
    const { send } = await start(fixture(), { pick });
    const ask = (
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("POST", "/api/pick", "{}", headers);
    expect((await ask({})).status).toBe(415);
    expect(await (await ask()).json()).toEqual({ path: "/home/you/shop" });
    expect(await (await ask()).json()).toEqual({ path: null });
    const r = await ask();
    expect([r.status, (await r.json()).error]).toEqual([
      501,
      "no folder dialog here: run treefy app in the repo's folder, which connects it",
    ]);
    expect(
      (
        await ask({
          "content-type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
  });

  test("started with no repo, as from a menu outside one, it serves the repos connected before, or none until one is connected", async () => {
    const config = scratch();
    process.env.XDG_CONFIG_HOME = config;
    process.env.XDG_DATA_HOME = scratch();
    const server = await serve({
      port: 0,
      dist: `${build()}/dist`,
      warm: false,
    });
    servers.push(server);
    const send = (method: string, path: string, body?: unknown) =>
      ask(
        `http://127.0.0.1:${server.port}${path}`,
        method,
        body === undefined ? undefined : JSON.stringify(body),
        {
          authorization: `Bearer ${server.key}`,
          ...(body !== undefined && { "content-type": "application/json" }),
        }
      );
    expect(await (await send("GET", "/api/projects")).json()).toEqual([]);
    const dir = fixture();
    expect(
      await (await send("POST", "/api/projects", { path: dir })).json()
    ).toEqual({
      name: basename(dir),
      submodules: [],
    });
    expect(await (await send("GET", "/api/projects")).json()).toEqual([
      basename(dir),
    ]);
    // Kept for the next start, and with no repo started with, it can be disconnected too
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([dir]);
    expect(
      (await send("DELETE", `/api/projects?name=${basename(dir)}`)).status
    ).toBe(204);
  });

  test("two repos of one name are told apart", async () => {
    const [a, b] = [`${scratch()}/app`, `${scratch()}/app`];
    mkdirSync(a);
    mkdirSync(b);
    repo({ "src/job.ts": JOB }, a);
    other(b);
    const { json, connect } = await start(a);
    expect(await (await connect({ path: b })).json()).toEqual({
      name: "app-2",
      submodules: [],
    });
    expect(await json("/api/projects")).toEqual(["app", "app-2"]);
    const p = await json("/api/project?project=app-2");
    expect([p.name, p.head.rev]).toEqual([
      "app-2",
      git(b, "rev-parse", "HEAD").trim(),
    ]);
  });
});
