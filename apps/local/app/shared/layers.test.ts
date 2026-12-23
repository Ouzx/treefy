import { describe, expect, test, vi } from "vitest";

import { layers } from "./layers";

describe("Esc and a click outside act on the topmost layer only, whatever opened it", () => {
  test("Esc closes the layer opened last, and only it", () => {
    const s = layers();
    const tour = vi.fn<() => void>();
    const settings = vi.fn<() => void>();
    s.open({ close: tour });
    const off = s.open({ close: settings });
    expect(s.esc()).toBe(true);
    expect(settings).toHaveBeenCalledOnce();
    expect(tour).not.toHaveBeenCalled();
    // Settings closed takes itself off; the next Esc is the tour's
    off();
    expect(s.esc()).toBe(true);
    expect(tour).toHaveBeenCalledOnce();
  });

  test("with no layer, Esc is the page's: it backs out", () => {
    expect(layers().esc()).toBe(false);
  });

  test("a click outside the top layer closes it alone; a click inside, or under a layer that has no outside, closes nothing", () => {
    const s = layers();
    const dialog = vi.fn<() => void>();
    const menu = vi.fn<() => void>();
    const inDialog = (t: unknown) => t === "dialog" || t === "menu";
    s.open({ close: dialog, holds: inDialog });
    s.open({ close: menu, holds: (t) => t === "menu" });
    // The dialog's own rows are outside the menu: the menu closes, the dialog stays; it says it closed one, so the click goes no further
    expect(s.outside("dialog")).toBe(true);
    expect(menu).toHaveBeenCalledOnce();
    expect(dialog).not.toHaveBeenCalled();
    expect(s.outside("menu")).toBe(false);
    expect(menu).toHaveBeenCalledOnce();
    const tour = layers();
    const t = vi.fn<() => void>();
    tour.open({ close: t });
    expect(tour.outside("anywhere")).toBe(false);
    expect(t).not.toHaveBeenCalled();
  });

  test("a layer is told whether a press outside closes it or Esc does: a search with words in it empties on Esc alone", () => {
    const s = layers();
    const close = vi.fn<(outside?: boolean) => void>();
    s.open({ close, holds: () => false });
    s.esc();
    expect(close).toHaveBeenLastCalledWith();
    s.outside("the page");
    expect(close).toHaveBeenLastCalledWith(true);
  });

  test("a layer taken off from under another leaves the top as it was", () => {
    const s = layers();
    const a = vi.fn<() => void>();
    const b = vi.fn<() => void>();
    const offA = s.open({ close: a });
    s.open({ close: b });
    offA();
    s.esc();
    expect(b).toHaveBeenCalledOnce();
    expect(a).not.toHaveBeenCalled();
    expect(s.size()).toBe(1);
  });
});
