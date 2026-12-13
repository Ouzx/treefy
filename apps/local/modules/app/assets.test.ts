import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { scratch } from "@treefy/core/test/fixture";
import { afterEach, expect, test } from "vitest";

import { serve } from "../../server";
import { asset, built, embedded } from "./assets";

afterEach(() => {
  delete embedded.files;
  delete embedded.build;
});

/** A folder holding files, by their paths. */
const folder = (files: Record<string, string>) => {
  const dir = scratch();
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(`${dir}/${name}`), { recursive: true });
    writeFileSync(`${dir}/${name}`, text);
  }
  return dir;
};

test("with nothing embedded, the build is read from dist on disk", async () => {
  const dist = folder({ "index.html": "disk page", "app.js": "disk js" });
  expect(built(dist)).toBe(true);
  expect(built(scratch())).toBe(false);
  expect((await asset(dist, "app.js")).toString()).toBe("disk js");
  await expect(asset(dist, "gone.js")).rejects.toThrow();
});

test("with a build embedded, it is read from there and dist is never looked at", async () => {
  const inside = folder({ "a.html": "embedded page", "b.js": "embedded js" });
  embedded.files = {
    "index.html": `${inside}/a.html`,
    "app.js": `${inside}/b.js`,
  };
  const dist = folder({ "index.html": "disk page", "disk-only.js": "disk" });
  expect(built(scratch())).toBe(true);
  expect((await asset(dist, "index.html")).toString()).toBe("embedded page");
  expect((await asset(dist, "app.js")).toString()).toBe("embedded js");
  // Not on a name the map has no key for, whatever is on disk, nor one only the prototype holds
  await expect(asset(dist, "disk-only.js")).rejects.toThrow("no disk-only.js");
  await expect(asset(dist, "constructor")).rejects.toThrow("no constructor");
});

test("an embedded build with no index.html is no build", () => {
  embedded.files = {};
  expect(built(folder({ "index.html": "disk page" }))).toBe(false);
});

test("the server serves an embedded build, and its index.html for a path with no file", async () => {
  process.env.XDG_CONFIG_HOME = scratch();
  const inside = folder({ "a.html": "<p>embedded page</p>", "b.js": "1;" });
  embedded.files = {
    "index.html": `${inside}/a.html`,
    "worker.js": `${inside}/b.js`,
  };
  const server = await serve({
    root: scratch(),
    port: 0,
    dist: `${scratch()}/none`,
    warm: false,
  });
  try {
    const get = async (path: string) => {
      const res = await fetch(`http://127.0.0.1:${server.port}${path}`);
      return [res.status, res.headers.get("content-type"), await res.text()];
    };
    expect(await get(`/?key=${server.key}`)).toEqual([
      200,
      "text/html;charset=utf-8",
      "<p>embedded page</p>",
    ]);
    expect(await get("/worker.js")).toEqual([
      200,
      "text/javascript;charset=utf-8",
      "1;",
    ]);
    expect((await get("/some/route"))[2]).toBe("<p>embedded page</p>");
  } finally {
    server.stop(true);
  }
});
