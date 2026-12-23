import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { repo, scratch } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import type { Recorded } from "../../app/types";
import { start } from "../../shared/fixture";
import { CAP } from "./record";

const AT = { at: "2026-12-22T10:00:00.000Z", s: "ab12cd34", page: "overview" };
const press = (what: string, more: object = {}) => ({
  ...AT,
  t: "press",
  what,
  by: "mouse",
  ...more,
});

/** A server with a data folder of its own, and what the recorder's routes answer there. */
async function recorder() {
  const data = scratch();
  const { send, json } = await start(repo({ "a.ts": "a\n" }), { data });
  const say = (method: string, body?: unknown) =>
    send(
      method,
      "/api/record",
      body === undefined ? undefined : JSON.stringify(body),
      { "content-type": "application/json" }
    );
  const file = join(data, "treefy", "usage.jsonl");
  return {
    file,
    say,
    state: () => json("/api/record") as Promise<Recorded>,
    lines: () =>
      readFileSync(file, "utf-8")
        .trimEnd()
        .split("\n")
        .map((l) => JSON.parse(l)),
  };
}

test("off at first: it says so and where it would write, refuses events, and leaves no file", async () => {
  const { say, state, file } = await recorder();
  expect(await state()).toEqual({ on: false, path: file, bytes: 0 });
  expect((await say("POST", [press("ix-row")])).status).toBe(409);
  expect(existsSync(file)).toBe(false);
});

test("on, each event is a line of JSON in a file only you can read; off again, refused, what was written kept; deleted, gone", async () => {
  const { say, state, file, lines } = await recorder();
  expect(await (await say("PUT", { on: true })).json()).toMatchObject({
    on: true,
  });
  const search = {
    ...AT,
    t: "search",
    where: "prs",
    chars: 5,
    found: 3,
    picked: true,
    rank: 1,
  };
  expect((await say("POST", [press("ix-row"), search])).status).toBe(204);
  expect((await say("POST", [press("tt-go", { by: "key" })])).status).toBe(204);
  expect(lines()).toEqual([
    press("ix-row"),
    search,
    press("tt-go", { by: "key" }),
  ]);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect((await state()).bytes).toBe(statSync(file).size);
  await say("PUT", { on: false });
  expect((await say("POST", [press("ix-row")])).status).toBe(409);
  expect(lines()).toHaveLength(3);
  expect((await say("DELETE")).status).toBe(204);
  expect(existsSync(file)).toBe(false);
  expect(await state()).toMatchObject({ on: false, bytes: 0 });
});

test("the ids' secret: told only while it records, kept over off and on, in a file only you can read, and new once the record is deleted", async () => {
  const { say, state, file } = await recorder();
  expect(await state()).not.toHaveProperty("secret");
  const on = async () => {
    await say("PUT", { on: true });
    return (await state()).secret;
  };
  const first = await on();
  expect(first).toMatch(/^[\w-]{43}$/);
  const key = file.replace("usage.jsonl", "usage.key");
  expect(statSync(key).mode & 0o777).toBe(0o600);
  await say("PUT", { on: false });
  expect(await state()).not.toHaveProperty("secret");
  expect(await on()).toBe(first);
  await say("DELETE");
  expect(existsSync(key)).toBe(false);
  expect((await state()).secret).toMatch(/^[\w-]{43}$/);
  expect((await state()).secret).not.toBe(first);
});

test("what a review came to: a change by its id, its size, checks, verdicts, notes, and nothing of what's in them", async () => {
  const { say, lines } = await recorder();
  await say("PUT", { on: true });
  const change = "a1b2c3d4e5f6";
  const of = (e: object) => ({ ...AT, page: "review", ...e });
  const good = [
    of({ t: "open", kind: "change", change }),
    of({ t: "size", change, files: 4, lines: 23, flows: 1, flags: 2 }),
    of({ t: "time", ms: 900, change }),
    of({ t: "check", change, on: true, by: "file", n: 3 }),
    of({ t: "verdict", change, to: "none" }),
    of({ t: "note", change, kind: "must-fix", on: "description", images: 1 }),
    of({ t: "note", on: "none", images: 0 }),
  ];
  expect((await say("POST", good)).status).toBe(204);
  expect(lines()).toEqual(good);
  for (const bad of [
    of({ t: "verdict", change: "branch:wt/x", to: "approved" }),
    of({ t: "verdict", change, to: "Looks good" }),
    of({ t: "check", change, on: true, by: "src/pay.ts", n: 1 }),
    of({ t: "note", change, on: "none", images: 0, text: "Ring it" }),
    of({ t: "note", change, on: "none", images: ["a.png"] }),
    of({ t: "size", change, files: 4, lines: 23, flows: 1 }),
  ]) {
    expect([bad, (await say("POST", [bad])).status]).toEqual([bad, 400]);
  }
});

test("only the shapes it knows, whatever a page sends: no key it doesn't know, nothing that reads as a path, a name or a sentence", async () => {
  const { say, file } = await recorder();
  await say("PUT", { on: true });
  for (const bad of [
    press("src/pay.ts"),
    press("wt/refund-once"),
    press("Pay a refund once"),
    press("ix-row", { title: "x" }),
    press("ix-row", { page: "elsewhere" }),
    press("ix-row", { s: "a session" }),
    { ...AT, t: "typed", what: "x" },
    { ...AT, t: "open", kind: "file", id: "docs/pay.md" },
    { ...AT, t: "error", name: "TypeError", place: "it broke at pay()" },
    { ...AT, t: "search", where: "prs", chars: "refund", found: 1 },
    "ix-row",
  ]) {
    expect([bad, (await say("POST", [press("ix-row"), bad])).status]).toEqual([
      bad,
      400,
    ]);
  }
  expect(existsSync(file)).toBe(false);
  for (const body of [
    {},
    { on: "yes" },
    Array.from({ length: 501 }, () => press("x")),
  ]) {
    const method = Array.isArray(body) ? "POST" : "PUT";
    expect((await say(method, body)).status).toBe(400);
  }
});

test("past its cap the oldest lines go, whole", async () => {
  const { say, file, lines } = await recorder();
  await say("PUT", { on: true });
  await say("POST", [press("first")]);
  const old = `${JSON.stringify(press("old"))}\n`;
  writeFileSync(
    file,
    `${JSON.stringify(press("first"))}\n${old.repeat(Math.ceil(CAP / old.length))}`
  );
  await say("POST", [press("newest")]);
  expect(statSync(file).size).toBeLessThan(CAP);
  const kept = lines();
  expect(kept[0]).toEqual(press("old"));
  expect(kept.at(-1)).toEqual(press("newest"));
  expect(statSync(file).mode & 0o777).toBe(0o600);
});
