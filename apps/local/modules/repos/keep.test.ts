import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";

import { scratch } from "@treefy/core/test/fixture";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { keep } from "./keep";

/** An ask as a route hands it over: after a tag, again, or with a copy. */
const ask =
  (after = "", again = false, have = "") =>
  (key: string) =>
    ({ after, again: again ? "1" : "", have })[key] ?? "";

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
    expect(await (await k.answer(ask())).json()).toEqual({ state: 1 });
    // A slow build starts behind the next ask, reading the repo as it is
    wait = new Promise((r) => (release = r));
    await k.answer(ask());
    // A change lands while it runs; the page, told, asks again, then after the tag it was given
    state = 2;
    const told = await k.answer(ask());
    const after = k.answer(ask(told.headers.get("x-treefy-kept")!));
    release();
    const fresh = await after;
    expect([
      fresh.status,
      fresh.status === 200 && (await fresh.json()),
    ]).toEqual([200, { state: 2 }]);
  });

  /** A build that takes `ms`, counting how often it runs; `state` is what it reads as it starts. */
  const slow = (ms: number, fresh = 0) => {
    const x = { state: 1, builds: 0 };
    const k = keep(async () => {
      x.builds++;
      const seen = x.state;
      await new Promise((r) => setTimeout(r, ms));
      return { state: seen };
    }, fresh);
    return { x, k };
  };

  test("asks that come together on a copy past its age read again once, not once more after: GitHub's PRs asked by several pages", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    const { x, k } = slow(30, 60_000);
    await k.answer(ask());
    vi.advanceTimersByTime(61_000);
    const asks = await Promise.all([
      k.answer(ask()),
      k.answer(ask()),
      k.answer(ask()),
    ]);
    const tag = asks[0]!.headers.get("x-treefy-kept")!;
    expect(asks.map((r) => r.headers.get("x-treefy-kept"))).toEqual([
      tag,
      tag,
      tag,
    ]);
    expect((await k.answer(ask(tag))).status).toBe(204);
    expect(x.builds).toBe(2);
  });

  test("an ask after a change, while the first build runs, is given what comes after the change, or told there is more", async () => {
    const { x, k } = slow(40);
    const first = k.answer(ask());
    await new Promise((r) => setTimeout(r, 10));
    x.state = 2;
    const again = k.answer(ask("", true));
    const plain = await k.answer(ask());
    expect(await (await first).json()).toEqual({ state: 1 });
    expect(await (await again).json()).toEqual({ state: 2 });
    // Built from before the change, so as a kept copy, whose tag asks for the one behind it
    const tag = plain.headers.get("x-treefy-kept")!;
    expect(tag).toBeTruthy();
    expect(await (await k.answer(ask(tag))).json()).toEqual({ state: 2 });
  });

  test("the ask after a kept copy's tag is answered by the build started behind that copy, though it ended before the ask came", async () => {
    const { x, k } = slow(1);
    await k.answer(ask());
    const kept = async () =>
      (await k.answer(ask())).headers.get("x-treefy-kept")!;
    const same = await kept();
    await new Promise((r) => setTimeout(r, 20));
    expect((await k.answer(ask(same))).status).toBe(204);
    expect(x.builds).toBe(2);
    x.state = 2;
    const old = await kept();
    await new Promise((r) => setTimeout(r, 20));
    expect(await (await k.answer(ask(old))).json()).toEqual({ state: 2 });
    expect(x.builds).toBe(3);
    // Asked after it again, as a change is told: a build of its own
    x.state = 3;
    expect(await (await k.answer(ask(old))).json()).toEqual({ state: 3 });
  });

  test("asked again after a tag, it answers with a build that starts then, 204 when it came out the same", async () => {
    const { x, k } = slow(1);
    const tag = (await k.answer(ask())).headers.get("x-treefy-tag")!;
    expect((await k.answer(ask(tag, true))).status).toBe(204);
    x.state = 2;
    const now = await k.answer(ask(tag, true));
    expect([now.status, await now.json()]).toEqual([200, { state: 2 }]);
  });

  test("while its stamp is the same nothing is built, for a day at most; a stamp it can't have builds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    let [stamp, builds]: [string | undefined, number] = ["a", 0];
    const k = keep(
      async () => ({ n: ++builds }),
      0,
      undefined,
      async () => stamp
    );
    const tag = (await k.answer(ask())).headers.get("x-treefy-tag")!;
    expect((await k.answer(ask(tag, true))).status).toBe(204);
    expect(await k.again()).toEqual({ n: 1 });
    stamp = "b";
    expect(await k.again()).toEqual({ n: 2 });
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(await k.again()).toEqual({ n: 3 });
    stamp = undefined;
    expect(await k.again()).toEqual({ n: 4 });
    expect(await k.again()).toEqual({ n: 5 });
  });

  test("a copy is written where its place was as it was built, not where it is once built", async () => {
    const dir = scratch();
    let into = "dev";
    const k = keep(
      async () => {
        const seen = into;
        await new Promise((r) => setTimeout(r, 10));
        into = "main";
        return { into: seen };
      },
      0,
      async () => `${dir}/${into}.json`
    );
    await k.again();
    await vi.waitFor(() => expect(readdirSync(dir)).toEqual(["dev.json"]));
  });

  test("what a build read while things changed stands for no stamp, though they came back as they were", async () => {
    let state = "a";
    let go = () => {};
    const k = keep(
      async () => (await new Promise<void>((done) => (go = done)), { state }),
      0,
      undefined,
      async () => state
    );
    const built = async (now: string) => {
      const copy = k.again();
      await new Promise((r) => setTimeout(r, 5));
      state = now;
      go();
      return (await copy).state;
    };
    expect(await built("b")).toBe("b");
    state = "a";
    expect(await built("a")).toBe("a");
  });

  test("a copy on disk keeps the stamp it was built with: a server started later builds nothing while it's the same, and reads nothing ahead", async () => {
    const file = `${scratch()}/copy.json`;
    let [stamp, builds] = ["a", 0];
    const started = () =>
      keep(
        async () => ({ n: ++builds }),
        0,
        async () => file,
        async () => stamp
      );
    await started().again();
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
    const next = started();
    await next.ahead();
    expect(await next.again()).toEqual({ n: 1 });
    stamp = "b";
    const last = started();
    await last.ahead();
    expect([await last.value(), await last.again()]).toEqual([
      { n: 1 },
      { n: 2 },
    ]);
    rmSync(file);
    await started().ahead();
    expect(builds).toBe(3);
  });

  test("a copy that came out the same isn't written to disk again", async () => {
    const file = `${scratch()}/copy.json`;
    let state = 1;
    const k = keep(
      async () => ({ state }),
      0,
      async () => file
    );
    await k.again();
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
    rmSync(file);
    await k.again();
    await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(file)).toBe(false);
    state = 2;
    await k.again();
    await vi.waitFor(() =>
      expect(readFileSync(file, "utf-8").split("\n")[1]).toBe('{"state":2}')
    );
  });
});
