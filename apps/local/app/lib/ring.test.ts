import { afterEach, expect, test, vi } from "vitest";

import { watchRing } from "./ring";

/** A page as the ring reads it: events, and the classes on its root. */
function page() {
  const doc = new EventTarget() as EventTarget & {
    documentElement: {
      classList: Set<string> & { toggle: (c: string, on: boolean) => void };
    };
  };
  const classes = new Set<string>() as Set<string> & {
    toggle: (c: string, on: boolean) => void;
    remove: (...c: string[]) => void;
  };
  classes.toggle = (c, on) => void (on ? classes.add(c) : classes.delete(c));
  classes.remove = (...cs: string[]) =>
    void cs.forEach((c) => classes.delete(c));
  doc.documentElement = { classList: classes };
  watchRing(doc as unknown as Document);
  const fire = (type: string, key = "w") =>
    doc.dispatchEvent(Object.assign(new Event(type), { key }));
  return {
    fire,
    ring: () => classes.has("kb"),
    keyed: () => classes.has("keyed"),
  };
}

afterEach(() => vi.useRealTimers());

test("focus a key moves, by Tab or a key that walks a list, shows the ring", () => {
  vi.useFakeTimers();
  const p = page();
  p.fire("keydown");
  p.fire("focusin");
  expect(p.ring()).toBe(true);
});

test("a click's focus shows none, nor does a shortcut pressed after it that moves nothing", () => {
  vi.useFakeTimers();
  const p = page();
  p.fire("keydown");
  p.fire("focusin");
  vi.runAllTimers();
  p.fire("pointerdown");
  p.fire("focusin");
  expect(p.ring()).toBe(false);
  p.fire("keydown");
  vi.runAllTimers();
  expect(p.ring()).toBe(false);
});

test("focus a script moves later, as a dialog opening on its field, shows none", () => {
  vi.useFakeTimers();
  const p = page();
  p.fire("keydown");
  vi.runAllTimers();
  p.fire("focusin");
  expect(p.ring()).toBe(false);
});

test("after a key, until the pointer presses, the page is keyed: the side the keys are on shows; Shift or Ctrl alone doesn't key it", () => {
  vi.useFakeTimers();
  const p = page();
  p.fire("keydown", "Shift");
  p.fire("keydown", "Control");
  expect(p.keyed()).toBe(false);
  p.fire("keydown", "d");
  expect(p.keyed()).toBe(true);
  vi.runAllTimers();
  expect(p.keyed()).toBe(true);
  p.fire("pointerdown");
  expect(p.keyed()).toBe(false);
});
