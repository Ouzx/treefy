import { describe, expect, test } from "vitest";

import { appWindow, browserKey } from "./appwin";

const key = (
  k: string,
  mods: Partial<Record<"ctrl" | "meta" | "shift" | "alt", boolean>> = {}
) => ({
  key: k,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
});

describe("the app window: only where treefy app opened one", () => {
  test("?app on the address, and never a snapshot page", () => {
    expect(appWindow("?app=1", false)).toBe(true);
    expect(appWindow("?perf&app=1", false)).toBe(true);
    expect(appWindow("", false)).toBe(false);
    expect(appWindow("?perf", false)).toBe(false);
    expect(appWindow("?app=1", true)).toBe(false);
  });
});

describe("browserKey: the browser's own shortcuts a page can catch, which break the app's feel", () => {
  test("print, save, view source, open, history, downloads, bookmarks", () => {
    for (const k of ["p", "s", "u", "o", "h", "j", "d"]) {
      expect(browserKey(key(k, { ctrl: true }), false), k).toBe(true);
      expect(
        browserKey(key(k.toUpperCase(), { ctrl: true, shift: true }), false),
        k
      ).toBe(true);
      expect(browserKey(key(k, { meta: true }), false), k).toBe(true);
    }
    expect(browserKey(key("B", { ctrl: true, shift: true }), false)).toBe(true);
    expect(browserKey(key("Delete", { ctrl: true, shift: true }), false)).toBe(
      true
    );
  });

  test("the developer tools' keys, unless the developer tools are kept", () => {
    const devtools = [
      key("F12"),
      key("I", { ctrl: true, shift: true }),
      key("J", { ctrl: true, shift: true }),
      key("C", { ctrl: true, shift: true }),
      key("i", { meta: true, alt: true }),
      key("u", { meta: true, alt: true }),
    ];
    for (const e of devtools) {
      expect(browserKey(e, false), e.key).toBe(true);
      expect(browserKey(e, true), e.key).toBe(false);
    }
  });

  test("caret browsing, the menu bar's and the help's keys", () => {
    expect(browserKey(key("F7"), false)).toBe(true);
    expect(browserKey(key("F10"), false)).toBe(true);
    expect(browserKey(key("F1"), false)).toBe(true);
  });

  test("zoom, reload, find, text editing and the app's own keys stay", () => {
    const kept = [
      key("+", { ctrl: true }),
      key("=", { ctrl: true }),
      key("-", { ctrl: true }),
      key("0", { ctrl: true }),
      key("F5"),
      key("r", { ctrl: true }),
      key("R", { ctrl: true, shift: true }),
      key("f", { ctrl: true }),
      key("a", { ctrl: true }),
      key("c", { ctrl: true }),
      key("v", { ctrl: true }),
      key("x", { ctrl: true }),
      key("z", { ctrl: true }),
      key("k", { ctrl: true }),
      key("F", { ctrl: true, shift: true }),
      key("p"),
      key("s"),
      key("ArrowLeft", { alt: true }),
    ];
    for (const e of kept) {
      expect(browserKey(e, false), e.key).toBe(false);
    }
  });
});

test("Ctrl+B and Ctrl+Delete stay a field's own", () => {
  expect(browserKey(key("b", { ctrl: true }), false)).toBe(false);
  expect(browserKey(key("Delete", { ctrl: true }), false)).toBe(false);
});
