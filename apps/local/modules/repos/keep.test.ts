import { describe, expect, test } from "vitest";

import { keep } from "./keep";

describe("keep: a copy kept, answered at once, and a build behind it", () => {
  test("an ask made while a build runs gets a build that starts after it, so a change made meanwhile shows", async () => {
    let state = 1;
    let release = () => {};
    let wait = Promise.resolve();
    const k = keep(async () => {
      const seen = state;
      await wait;
      return { state: seen };
    });
    expect(await (await k.answer("")).json()).toEqual({ state: 1 });
    // A slow build starts behind the next ask, reading the repo as it is
    wait = new Promise((r) => (release = r));
    await k.answer("");
    // A change lands while it runs; the page, told, asks again, then after the tag it was given
    state = 2;
    const told = await k.answer("");
    const after = k.answer(told.headers.get("x-treefy-kept")!);
    release();
    const fresh = await after;
    expect([
      fresh.status,
      fresh.status === 200 && (await fresh.json()),
    ]).toEqual([200, { state: 2 }]);
  });

  test("now: the copy kept while it's fresh, else a new build, never an old copy first as value gives", async () => {
    let state = 1;
    const fresh = keep(async () => state, 60_000);
    const old = keep(async () => state);
    expect([await fresh.now(), await old.now()]).toEqual([1, 1]);
    state = 2;
    expect([await fresh.now(), await old.value(), await old.now()]).toEqual([
      1, 1, 2,
    ]);
  });
});
