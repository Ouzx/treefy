import { describe, expect, test } from "vitest";

import { moves } from "./timer";
import type { Move } from "./timer";

const timer = () => {
  const done: Move[] = [];
  return { t: moves((m) => done.push(m)), done };
};

describe("moves: each move timed from its input to the paint once the page settled on it", () => {
  test("a move ends at the first of two frames with no read and no redraw, whose paint showed all it did", () => {
    const { t, done } = timer();
    t.start("files · table.ts", 0);
    t.redraw();
    t.frame(16);
    // The file is read: busy until it comes, and the page draws it
    t.read(1);
    t.frame(32);
    t.frame(48);
    t.read(-1);
    t.redraw();
    t.frame(64);
    t.frame(80);
    expect(done).toEqual([]);
    t.frame(96);
    expect(done).toEqual([{ what: "files · table.ts", ms: 80 }]);
    // Nothing more until the next move
    t.frame(112);
    t.redraw();
    t.frame(128);
    expect(done).toHaveLength(1);
  });

  test("a move that reads and draws nothing ends at its first frame", () => {
    const { t, done } = timer();
    t.start("review · node 0.1", 100);
    t.frame(110);
    t.frame(126);
    expect(done).toEqual([{ what: "review · node 0.1", ms: 10 }]);
  });

  test("the next move cuts an open one short, and one still going after five seconds ends there", () => {
    const { t, done } = timer();
    t.start("review · wt/huge", 0);
    t.read(1);
    t.frame(16);
    t.start("files · table.ts", 40);
    t.read(-1);
    t.frame(5100);
    t.read(1);
    t.start("overview", 6000);
    t.frame(6016);
    t.frame(11_100);
    expect(done).toEqual([
      { what: "review · wt/huge", ms: 40, cut: true },
      { what: "files · table.ts", ms: 5060, cut: true },
      { what: "overview", ms: 5100, cut: true },
    ]);
  });
});
