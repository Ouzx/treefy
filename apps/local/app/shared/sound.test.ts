import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type * as Sound from "./sound";

/** A stand-in for the browser's audio: what it was asked to do, in order. */
const did: string[] = [];
const node = () => ({
  connect: (n: unknown) => n,
  frequency: { value: 0 },
  gain: { exponentialRampToValueAtTime() {}, setValueAtTime() {}, value: 1 },
  offset: { value: 0 },
  start: () => void did.push("start"),
  stop() {},
  type: "",
});
// Made with new, as the browser's is: a constructor that returns its object
function Context() {
  did.push("open");
  const c = {
    createConstantSource: () => (did.push("keep"), node()),
    createGain: node,
    createOscillator: () => (did.push("note"), node()),
    currentTime: 0,
    destination: {},
    resume: () => (
      did.push("resume"),
      (c.state = "running"),
      Promise.resolve()
    ),
    state: "running",
    suspend: () => (
      did.push("suspend"),
      (c.state = "suspended"),
      Promise.resolve()
    ),
  };
  return c;
}
(globalThis as { AudioContext?: unknown }).AudioContext = Context;

let sound: typeof Sound;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  did.length = 0;
  sound = await import("./sound");
});
afterEach(() => vi.useRealTimers());

test("a press wakes the sound's way out before its click, so the chime the click brings rings at once", () => {
  sound.wake();
  expect(did).toEqual(["open", "keep", "start"]);
  did.length = 0;
  sound.chime("tree");
  expect(did).not.toContain("open");
  expect(did).toContain("note");
});

test("it keeps awake while you work, and lets the device sleep a minute after the last press; the next press wakes it", () => {
  sound.wake();
  vi.advanceTimersByTime(50_000);
  sound.wake();
  vi.advanceTimersByTime(50_000);
  expect(did).not.toContain("suspend");
  vi.advanceTimersByTime(20_000);
  expect(did.at(-1)).toBe("suspend");
  sound.wake();
  expect(did.at(-1)).toBe("resume");
  expect(did.filter((d) => d === "open")).toHaveLength(1);
});
