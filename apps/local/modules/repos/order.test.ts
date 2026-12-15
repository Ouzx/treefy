import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { git, repo, scratch } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { fixture, start } from "../../shared/fixture";
import { orderOf } from "./order";

describe("orderOf: the repos served, in your order, each with the served repo it's a submodule of", () => {
  const served = [
    { name: "tea-timer", top: "/w/tea-timer", sup: "" },
    { name: "harbor-api", top: "/w/harbor-root/api", sup: "/w/harbor-root" },
    { name: "harbor-root", top: "/w/harbor-root", sup: "" },
    { name: "harbor-web", top: "/w/harbor-root/web", sup: "/w/harbor-root" },
    {
      name: "vendored",
      top: "/w/harbor-root/web/v",
      sup: "/w/harbor-root/web",
    },
    { name: "lone-sub", top: "/x/ws/lone", sup: "/x/ws" },
  ];

  test("as served with nothing kept; the parent named only when it's served too, as deep as submodules go", () => {
    expect(orderOf(served, [])).toEqual([
      { name: "tea-timer" },
      { name: "harbor-api", parent: "harbor-root" },
      { name: "harbor-root" },
      { name: "harbor-web", parent: "harbor-root" },
      { name: "vendored", parent: "harbor-web" },
      { name: "lone-sub" },
    ]);
  });

  test("by each folder's place in the order kept; the ones it doesn't name after, as served", () => {
    expect(
      orderOf(served, [
        "/w/harbor-root",
        "/gone/elsewhere",
        "/w/harbor-root/web",
        "/w/tea-timer",
      ]).map((p) => p.name)
    ).toEqual([
      "harbor-root",
      "harbor-web",
      "tea-timer",
      "harbor-api",
      "vendored",
      "lone-sub",
    ]);
  });
});

describe("/api/projects/order: your order of the repos served, kept beside the list of them", () => {
  test("GET nests a served submodule under its served superproject; PUT keeps an order, which the next server reads; a name not served is refused", async () => {
    const tea = fixture();
    const root = repo({ "README.md": "harbor\n" });
    for (const at of ["api", "web"]) {
      git(
        root,
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        "-q",
        repo({ "x.ts": `export const x = "${at}"\n` }),
        at
      );
    }
    git(root, "commit", "-qm", "two");
    const config = scratch();
    const first = await start(tea, { config });
    for (const path of [`${root}/api`, root, `${root}/web`]) {
      expect((await first.connect({ path })).status).toBe(200);
    }
    const [t, r] = [basename(tea), basename(root)];
    expect(await first.json("/api/projects/order")).toEqual([
      { name: t },
      { name: "api", parent: r },
      { name: r },
      { name: "web", parent: r },
    ]);
    const put = (body: string) =>
      first.send("PUT", "/api/projects/order", body, {
        "content-type": "application/json",
      });
    const moved = await put(JSON.stringify({ names: [r, "web", "api", t] }));
    expect([moved.status, await moved.json()]).toEqual([
      200,
      [
        { name: r },
        { name: "web", parent: r },
        { name: "api", parent: r },
        { name: t },
      ],
    ]);
    // Kept as folders beside repos.json, out of any repo, the list itself as it was
    expect(
      JSON.parse(readFileSync(`${config}/treefy/order.json`, "utf-8"))
    ).toEqual([root, `${root}/web`, `${root}/api`, tea]);
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([`${root}/api`, root, `${root}/web`]);
    const next = await start(tea, { config });
    expect(
      (await next.json("/api/projects/order")).map(
        (p: { name: string }) => p.name
      )
    ).toEqual([r, "web", "api", t]);
    // A name it doesn't serve, one twice, or anything but a list of names: refused, the order kept as it was
    for (const bad of [
      JSON.stringify({ names: [r, "nope"] }),
      JSON.stringify({ names: [r, r] }),
      JSON.stringify({ names: r }),
      JSON.stringify({ names: [r], more: 1 }),
      "[]",
    ]) {
      expect((await put(bad)).status).toBe(400);
    }
    expect((await put(JSON.stringify({ names: [t] }))).status).toBe(200);
    // Some names alone: they go first, the rest keep their order after
    expect(
      (await first.json("/api/projects/order")).map(
        (p: { name: string }) => p.name
      )
    ).toEqual([t, r, "web", "api"]);
  });
});
