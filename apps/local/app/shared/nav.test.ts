import { describe, expect, test } from "vitest";

import type { Route } from "../store";
import { pushes, restore, spotsOf, Steps } from "./nav";

describe("pushes: a move that goes somewhere is a step back retraces; a small move replaces the one on screen", () => {
  const at: Route = {
    view: "review",
    entry: "branch:x",
    doc: "docs/a.md",
    mode: "split",
  };

  test("another view, change, flow or doc, PR, tab, Wizard step or drawn tree goes somewhere", () => {
    for (const to of [
      { ...at, view: "files" },
      { ...at, entry: "branch:y" },
      { ...at, doc: "docs/b.md" },
      { ...at, mode: "flags" },
      { view: "prs", pr: "pr:1" },
      { view: "wizard", entry: "branch:x", step: 2 },
    ] as Route[]) {
      expect(pushes(at, to), JSON.stringify(to)).toBe(true);
    }
    expect(
      pushes({ view: "prs", pr: "pr:1" }, { view: "prs", pr: "pr:2" })
    ).toBe(true);
    expect(
      pushes({ view: "wizard", step: 1 }, { view: "wizard", step: 2 })
    ).toBe(true);
    expect(pushes({ view: "draw", id: "a" }, { view: "draw", id: "b" })).toBe(
      true
    );
  });

  test("in Files, another file or a symbol's definition goes somewhere", () => {
    const f: Route = { view: "files", file: "src/a.ts" };
    expect(pushes(f, { ...f, file: "src/b.ts" })).toBe(true);
    expect(pushes(f, { ...f, symbol: "send" })).toBe(true);
  });

  test("picking a node or a change, a line, a side, the commits shown or a search typed only replaces", () => {
    for (const to of [
      { ...at, node: "0.1" },
      { ...at, node: "0.1", file: "src/a.ts", hunk: 2 },
      { ...at, side: "base" },
      { ...at, commits: "abc" },
    ] as Route[]) {
      expect(pushes(at, to), JSON.stringify(to)).toBe(false);
    }
    const f: Route = { view: "files", file: "src/a.ts" };
    expect(pushes(f, { ...f, line: 40 })).toBe(false);
    expect(pushes(f, { ...f, find: "send" })).toBe(false);
  });
});

/** A pane as the page has it: its scroll, clamped to how much of it is drawn. */
const pane = (height: number) => {
  let top = 0;
  return {
    height,
    scrollLeft: 0,
    get scrollTop() {
      return top;
    },
    set scrollTop(v: number) {
      top = Math.max(0, Math.min(v, this.height));
    },
  };
};

describe("the scroll a history entry keeps, and puts back", () => {
  test("spotsOf: each pane there, by its selector", () => {
    const code = pane(900);
    code.scrollTop = 300;
    const found: Record<string, ReturnType<typeof pane>> = {
      ".diffpanes > .chgpane": code,
    };
    expect(spotsOf((s) => found[s])).toEqual({
      ".diffpanes > .chgpane": { top: 300, left: 0 },
    });
  });

  test("restore puts each pane back once it is drawn and tall enough, in steps as it draws, and holds it there a while; gives up after its frames", async () => {
    const code = pane(100);
    let late: ReturnType<typeof pane> | undefined;
    const found = () => ({ ".diffpanes > .chgpane": code, ".vbody": late });
    let frames = 0;
    const frame = async () => {
      frames++;
      code.height += 200;
      if (frames === 3) {
        late = pane(5000);
      }
    };
    await restore(
      {
        ".diffpanes > .chgpane": { top: 700, left: 0 },
        ".vbody": { top: 50, left: 0 },
      },
      (s) => found()[s as keyof ReturnType<typeof found>],
      frame
    );
    expect([code.scrollTop, late?.scrollTop]).toEqual([700, 50]);
    expect(frames).toBeLessThan(30);
    // A pane that never draws, or never grows tall enough, stops it after its frames
    let n = 0;
    await restore(
      { ".gone": { top: 10, left: 0 } },
      () => undefined,
      async () => void n++,
      { tries: 5 }
    );
    expect(n).toBe(5);
  });

  test("a pane moved after it got there, as lines drawn above shift it, is put back; you scrolling yourself stops it", async () => {
    const code = pane(5000);
    let n = 0;
    await restore(
      { ".diffpanes > .chgpane": { top: 700, left: 0 } },
      () => code,
      async () => {
        n++;
        if (n === 4) {
          code.scrollTop = 2000;
        }
      },
      { hold: 5 }
    );
    expect(code.scrollTop).toBe(700);
    let moved = false;
    await restore(
      { ".diffpanes > .chgpane": { top: 100, left: 0 } },
      () => code,
      async () => void (moved = true),
      { stop: () => moved }
    );
    expect(code.scrollTop).toBe(700);
  });
});

describe("Steps: the history a snapshot page keeps in memory, its back and forward", () => {
  test("a push drops what was ahead; back and forward walk it; a replace changes the step on screen", () => {
    const s = new Steps<string>("a");
    s.to("b");
    s.to("c");
    expect(s.back()).toBe("b");
    expect(s.back()).toBe("a");
    expect(s.back()).toBeUndefined();
    expect(s.forward()).toBe("b");
    s.replace("b2");
    s.to("d");
    expect(s.forward()).toBeUndefined();
    expect(s.back()).toBe("b2");
  });

  test("each step has an id of its own, the one its scroll is kept under", () => {
    const s = new Steps<string>("a");
    const first = s.id();
    s.to("b");
    const second = s.id();
    s.back();
    expect(s.id()).toBe(first);
    s.forward();
    expect(s.id()).toBe(second);
    expect(second).not.toBe(first);
  });
});
