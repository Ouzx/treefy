import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { repo, scratch } from "@treefy/core/test/fixture";
import { beforeEach, expect, test } from "vitest";

import { start } from "../../shared/fixture";

const json = { "content-type": "application/json" };
const body = (bytes: Buffer | string) =>
  JSON.stringify({ data: Buffer.from(bytes).toString("base64") });
const GIF = "GIF89a a cup of tea";
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

beforeEach(() => {
  process.env.XDG_DATA_HOME = scratch();
});

test("your picture is kept in treefy's data folder, one at a time, the same for every project, and given back as it was", async () => {
  const { send } = await start(repo({ "a.txt": "a\n" }));
  expect((await send("GET", "/api/picture")).status).toBe(204);
  expect((await send("PUT", "/api/picture", body(GIF), json)).status).toBe(204);
  expect((await send("PUT", "/api/picture", body(PNG), json)).status).toBe(204);
  const r = await send("GET", "/api/picture");
  expect(r.headers.get("content-type")).toBe("image/png");
  expect(Buffer.from(await r.arrayBuffer())).toEqual(PNG);
  const kept = join(process.env.XDG_DATA_HOME!, "treefy/picture/images");
  const files = readdirSync(kept);
  expect(files).toHaveLength(1);
  // No other account of this computer reads it
  expect(statSync(join(kept, files[0]!)).mode & 0o777).toBe(0o600);
});

test("a file that is no picture is refused, and the one there stays; a picture taken away is gone from the disk", async () => {
  const { send } = await start(repo({ "a.txt": "a\n" }));
  await send("PUT", "/api/picture", body(GIF), json);
  for (const bad of [body("<svg onload=alert(1)>"), "{}", "x"]) {
    const r = await send("PUT", "/api/picture", bad, json);
    expect(r.status).toBeGreaterThanOrEqual(400);
  }
  expect(await (await send("GET", "/api/picture")).text()).toBe(GIF);
  expect((await send("DELETE", "/api/picture")).status).toBe(204);
  expect((await send("GET", "/api/picture")).status).toBe(204);
  expect(existsSync(join(process.env.XDG_DATA_HOME!, "treefy/picture"))).toBe(
    false
  );
});
