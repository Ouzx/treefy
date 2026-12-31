import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { repo, scratch } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import { build, fresh, source } from "./build";
import { serve } from "./server";

/** The scripts a built page loads, by their text. */
const scripts = (dir: string) =>
  [
    ...readFileSync(`${dir}/index.html`, "utf-8").matchAll(
      /<script[^>]* src="\.\/([^"]+)"/g
    ),
  ].map((m) => readFileSync(`${dir}/${m[1]}`, "utf-8"));

// What only the highlighter holds: a theme's name and a grammar's
const SHIKI = /github-dark-default|displayName\\?["']?\s*:\s*\\?["']TypeScript/;

test("the build: the page's script is the app, the highlighter a worker beside it, each grammar a file it reads when first needed; a snapshot's page holds it all in one script", async () => {
  const dist = `${scratch()}/dist`;
  await build(dist);
  const [app, ...more] = scripts(dist);
  expect(more).toEqual([]);
  expect(app).not.toMatch(SHIKI);
  // Far under what the highlighter alone would add, its grammars megabytes: room for the app to grow, none for Shiki to slip in
  expect(app!.length).toBeLessThan(920_000);
  const files = readdirSync(dist);
  expect(readFileSync(`${dist}/worker.js`, "utf-8")).not.toContain(
    "displayName"
  );
  for (const lang of ["typescript", "tsx", "rust", "markdown"]) {
    expect(
      files.filter((f) => f.startsWith(`${lang}-`) && f.endsWith(".js"))
    ).toHaveLength(1);
  }
  // A snapshot opens with no server to read a chunk from
  const [page, ...rest] = scripts(`${dist}/page`);
  expect(rest).toEqual([]);
  expect(page).toMatch(SHIKI);
  expect(
    readdirSync(`${dist}/page`).filter((f) => f.endsWith(".js"))
  ).toHaveLength(1);
  // Its type its own, Geist and Geist Mono: the local-first app reads nothing from the internet, and a snapshot carries them inside
  const css = (dir: string) =>
    readdirSync(dir)
      .filter((f) => f.endsWith(".css"))
      .map((f) => readFileSync(`${dir}/${f}`, "utf-8"))
      .join("");
  for (const dir of [dist, `${dist}/page`]) {
    // An SVG's namespace names a host it never reads from
    const away = /https?:\/\/(?!www\.w3\.org\/2000\/svg)/;
    expect(readFileSync(`${dir}/index.html`, "utf-8")).not.toMatch(away);
    expect(css(dir)).not.toMatch(away);
  }
  expect(
    files.filter((f) => /^Geist(Mono)?-Variable-.*\.woff2$/.test(f))
  ).toHaveLength(2);
  expect(
    css(`${dist}/page`).match(/url\(data:font\/woff2;base64,/g)
  ).toHaveLength(2);
  // Stamped with what it was made from, so treefy app builds again once a pull changes the app
  expect(readFileSync(`${dist}/source`, "utf-8")).toBe(source());
});

test("a build is fresh while it was made from the code as it is: one stamped from other code, or from before stamps, or none at all, is built again", () => {
  const dist = `${scratch()}/dist`;
  expect(fresh(dist)).toBe(false);
  mkdirSync(dist);
  writeFileSync(`${dist}/index.html`, "<!doctype html>");
  expect(fresh(dist)).toBe(false);
  writeFileSync(`${dist}/source`, "older");
  expect(fresh(dist)).toBe(false);
  writeFileSync(`${dist}/source`, source());
  expect(fresh(dist)).toBe(true);
  rmSync(`${dist}/index.html`);
  expect(fresh(dist)).toBe(false);
});

test("the dev server: Vite serves the page and the highlighter's worker from their source, and the API stays the server's", async () => {
  process.env.XDG_CONFIG_HOME = scratch();
  const server = await serve({
    root: repo({ "a.ts": "a\n" }),
    port: 0,
    dev: true,
    warm: false,
  });
  try {
    const get = (path: string) =>
      fetch(`http://127.0.0.1:${server.port}${path}`, {
        headers: { authorization: `Bearer ${server.key}` },
      });
    const page = await get("/");
    expect([page.status, await page.text()]).toEqual([
      200,
      expect.stringContaining("/@vite/client"),
    ]);
    const worker = await get("/worker.ts");
    expect([worker.status, worker.headers.get("content-type")]).toEqual([
      200,
      "text/javascript",
    ]);
    expect(await worker.text()).toContain("postMessage");
    expect(await (await get("/api/projects")).json()).toHaveLength(1);
    // Vite serves what the app loads, and no other file of the checkout: another account's curl, with no key, reads no
    // apps/api/.dev.vars
    const checkout = join(import.meta.dirname, "../..");
    const fs = async (path: string) =>
      (await fetch(`http://127.0.0.1:${server.port}/@fs${checkout}/${path}`))
        .status;
    expect(
      await Promise.all(
        ["packages/core/src/index.ts", "packages/look/tokens.css"].map(fs)
      )
    ).toEqual([200, 200]);
    expect(
      await Promise.all(
        [
          "apps/api/package.json",
          "package.json",
          "apps/cli/treefy.ts",
          "apps/cli/shared/body.ts",
        ].map(fs)
      )
    ).toEqual([403, 403, 403, 403]);
  } finally {
    server.stop(true);
  }
});

test("no two modules side by side differ only by capitals: where a file system knows none, as a Mac's, one is loaded for the other", () => {
  const names = readdirSync(join(import.meta.dirname, "app"), {
    recursive: true,
    encoding: "utf-8",
  }).flatMap((f) => (/\.tsx?$/.test(f) ? [f.replace(/\.tsx?$/, "")] : []));
  const same = [...Map.groupBy(names, (x) => x.toLowerCase()).values()];
  expect(same.filter((x) => x.length > 1)).toEqual([]);
});
