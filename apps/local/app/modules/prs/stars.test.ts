import { expect, test } from "vitest";

import { lineOf, spread } from "./stars";

const star = (x: number, y: number, r = 20, root = false) => ({
  x,
  y,
  r,
  root,
});
const near = (all: ReturnType<typeof star>[]) =>
  Math.min(
    ...all.flatMap((a, i) =>
      all.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r)
    )
  );

test("docs over each other are moved apart, room for their dots between them; the root stays in the middle", () => {
  const all = [
    star(0, 0, 30, true),
    // A ring too full for its docs, two of them in one place
    ...Array.from({ length: 24 }, (_, i) =>
      star(
        Math.cos((i / 24) * Math.PI * 2) * 210,
        Math.sin((i / 24) * Math.PI * 2) * 210,
        26
      )
    ),
    star(210, 0, 26),
  ];
  expect(near(all)).toBeLessThan(0);
  spread(all);
  expect(near(all)).toBeGreaterThan(30);
  expect(all[0]).toMatchObject({ x: 0, y: 0 });
});

test("docs with room stay where they are; an edge follows its docs", () => {
  const all = [star(0, 0, 30, true), star(210, 0)];
  spread(all);
  expect(all[1]).toMatchObject({ x: 210, y: 0 });
  expect(lineOf({ from: "a", to: "b" }, all[0]!, all[1]!)).toBe(
    "M0,0 Q86.1,0 210,0"
  );
});
