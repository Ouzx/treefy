import { describe, expect, it } from "vitest";

import { railsOf } from "./rails.ts";

describe(railsOf, () => {
  it("draws a tree's rails from its rows' depths, as Tidy draws them", () => {
    // root
    // ├── a
    // │   └── a1
    // └── b
    //     ├── b1
    //     └── b2
    expect(railsOf([0, 1, 2, 1, 2, 2])).toStrictEqual([
      { kids: true, last: true, pass: [] },
      { kids: true, last: false, pass: [] },
      { kids: false, last: true, pass: [0] },
      { kids: true, last: true, pass: [] },
      { kids: false, last: false, pass: [] },
      { kids: false, last: true, pass: [] },
    ]);
  });

  it("ends a line at the last row that shows, once the rows after it are hidden", () => {
    // a filter kept a and a1 only: a is the last child of the root now
    expect(railsOf([0, 1, 2])).toStrictEqual([
      { kids: true, last: true, pass: [] },
      { kids: true, last: true, pass: [] },
      { kids: false, last: true, pass: [] },
    ]);
  });

  it("keeps a line passing while a later sibling of the row it hangs from still shows", () => {
    // root, a, a1, a1x, b: under a1x, column 0 passes (b follows a)
    expect(railsOf([0, 1, 2, 3, 1]).map((r) => r.pass)).toStrictEqual([
      [],
      [],
      [0],
      [0],
      [],
    ]);
  });
});
