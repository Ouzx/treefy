import { describe, expect, test } from "vitest";

import { intent, REST } from "./intent";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("intent: what the pointer rests on is loaded ahead, as instant.page does", () => {
  test("resting about 65 ms runs it, once; not before", async () => {
    expect(REST).toBe(65);
    const hover = intent();
    let ran = 0;
    hover.rest(() => ran++);
    await wait(REST - 25);
    expect(ran).toBe(0);
    await wait(150);
    expect(ran).toBe(1);
  });

  test("leaving before that cancels it", async () => {
    const hover = intent();
    let ran = 0;
    hover.rest(() => ran++);
    await wait(20);
    hover.leave();
    await wait(150);
    expect(ran).toBe(0);
  });

  test("resting on another thing first cancels the one before: only the last waits its time", async () => {
    const hover = intent();
    const ran: string[] = [];
    hover.rest(() => ran.push("a"));
    await wait(30);
    hover.rest(() => ran.push("b"));
    await wait(REST - 25);
    expect(ran).toEqual([]);
    await wait(150);
    expect(ran).toEqual(["b"]);
  });
});
