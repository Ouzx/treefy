import { describe, expect, test } from "vitest";

import { fit, guess, hues, LINES, plan, slot, track } from "./graph";
import type { Box, GNode, Ground, Plan } from "./graph";

const day = (d: number) =>
  Date.parse(`2026-11-${String(d).padStart(2, "0")}T10:00:00Z`);
// Two PRs on main, the second with a PR stacked on it, and one more on that; and a PR into another branch
const prs: GNode[] = [
  {
    id: "a",
    label: "A",
    state: "merged",
    base: "main",
    time: day(1),
  },
  {
    id: "b",
    label: "B",
    state: "open",
    base: "main",
    time: day(2),
  },
  {
    id: "c",
    label: "C",
    state: "draft",
    base: "b",
    parent: "b",
    time: day(4),
  },
  {
    id: "d",
    label: "D",
    state: "open",
    base: "b",
    parent: "b",
    time: day(5),
  },
  {
    id: "e",
    label: "E",
    state: "open",
    base: "dev",
    time: day(6),
  },
];
const at = (p: ReturnType<typeof plan>, id: string) => p.pos.get(id)!;

// Seven PRs into main within two days, with long names and branches, as the atlas drew them on top of each other
const titles = [
  "Retry a declined card twice before the order waits",
  "Cart totals round half to even",
  "Sessions expire after a week of no use",
  "The nightly export writes one file a day",
  "Rate-limit the login form per address",
  "Refunds reverse the charge and email the buyer",
  "Search index rebuilds in the background",
];
const hour = 3_600_000;
const seven: GNode[] = titles.map((t, i) => ({
  id: `p${i}`,
  label: `#${11 + i} ${t}`,
  sub: `someone · feat/${t.toLowerCase().replaceAll(/\W+/g, "-").slice(0, 28)}`,
  state: i === 1 || i === 6 ? "merged" : i === 4 ? "closed" : "open",
  base: "main",
  time: day(1) + i * 3 * hour,
}));
// The same, with a stack on the fourth: one PR going on along its line, one branching off; and a PR into a second base
const stacked: GNode[] = [
  ...seven,
  {
    id: "s1",
    label: "#18 Export the cleanup report beside the orders",
    sub: "someone · feat/export-cleanup-report",
    state: "open",
    base: "x",
    parent: "p3",
    time: day(2) + 2 * hour,
  },
  {
    id: "s2",
    label: "#20 Export the refunds report in the same run",
    sub: "someone · feat/export-refunds-report",
    state: "draft",
    base: "x",
    parent: "p3",
    time: day(2) + 4 * hour,
  },
  {
    id: "v",
    label: "#19 Tax rules for the new region",
    sub: "someone · feat/tax-rules-region",
    state: "open",
    base: "release/2.0",
    time: day(1) + 20 * hour,
  },
];
// A hundred PRs over two months, as a busy repo has them: a branch of its own first, a third of the PRs stacked on it and merging
// back into it; the rest into dev in bursts days apart, most merged within hours, one with nine stacked on it and one on that; a few
// closed, two drafts, one open
const hundred: GNode[] = Array.from({ length: 100 }, (_, k): GNode => {
  const i = k + 1;
  const t = titles[i % titles.length]!;
  const on =
    i > 40 && i < 50
      ? "pr:40"
      : i === 50
        ? "pr:41"
        : i > 1 && i % 3 === 0
          ? "pr:1"
          : undefined;
  return {
    id: `pr:${i}`,
    label: i === 1 ? "release" : `#${i} ${t}`,
    sub: `someone · feat/${t.toLowerCase().replaceAll(/\W+/g, "-").slice(0, 24)}`,
    state:
      i === 1
        ? "local"
        : i === 100
          ? "open"
          : i > 97
            ? "draft"
            : i % 13 === 0
              ? "closed"
              : "merged",
    ...(on ? { parent: on } : { base: "dev" }),
    time: day(1) + Math.floor(i / 6) * 4 * 24 * hour + (i % 6) * hour,
    marks: {},
  };
});

/** A node's label and marker, where the plan puts them. */
const boxOf = (p: Plan, id: string): Box => {
  const q = p.pos.get(id)!;
  const b = p.labels.get(id)!.box;
  return { x0: q.x + b.x0, y0: q.y + b.y0, x1: q.x + b.x1, y1: q.y + b.y1 };
};
const meets = (a: Box, b: Box) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
/** The pairs of nodes whose labels or markers overlap. */
const clashes = (p: Plan) => {
  const ids = [...p.pos.keys()];
  return ids.flatMap((a, i) =>
    ids
      .slice(i + 1)
      .flatMap((b) => (meets(boxOf(p, a), boxOf(p, b)) ? [`${a}×${b}`] : []))
  );
};

/** Points along a path the shapes draw: M, L, H, C, and the closed line's h, m and v. */
function points(d: string) {
  const tok = d.match(/[A-Za-z]|-?\d+(?:\.\d+)?(?:e-?\d+)?/g)!;
  const out: { x: number; y: number }[] = [];
  let [x, y, i, cmd] = [0, 0, 0, ""];
  const num = () => Number(tok[i++]);
  // In whole steps, so each piece's end is among its points
  const line = (nx: number, ny: number) => {
    for (let i = 0; i <= 50; i++) {
      out.push({ x: x + ((nx - x) * i) / 50, y: y + ((ny - y) * i) / 50 });
    }
    [x, y] = [nx, ny];
  };
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i]!)) {
      cmd = tok[i++]!;
    }
    if (cmd === "M") {
      (([x, y] = [num(), num()]), out.push({ x, y }));
    } else if (cmd === "m") {
      [x, y] = [x + num(), y + num()];
    } else if (cmd === "L") {
      line(num(), num());
    } else if (cmd === "H") {
      line(num(), y);
    } else if (cmd === "h") {
      line(x + num(), y);
    } else if (cmd === "v") {
      line(x, y + num());
    } else if (cmd === "C") {
      const [x1, y1, x2, y2, x3, y3] = [
        num(),
        num(),
        num(),
        num(),
        num(),
        num(),
      ];
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        const u = 1 - t;
        out.push({
          x:
            u * u * u * x +
            3 * u * u * t * x1 +
            3 * u * t * t * x2 +
            t * t * t * x3,
          y:
            u * u * u * y +
            3 * u * u * t * y1 +
            3 * u * t * t * y2 +
            t * t * t * y3,
        });
      }
      [x, y] = [x3, y3];
    } else {
      throw new Error(`no ${cmd} in ${d}`);
    }
  }
  return out;
}
/** Whether a point lies on a path, within a px and a half of it. */
const onPath = (d: string, q: { x: number; y: number }) =>
  points(d).some((a, i, all) => {
    const b = all[i + 1] ?? a;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const t = len
      ? Math.max(
          0,
          Math.min(
            1,
            ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / len ** 2
          )
        )
      : 0;
    return (
      Math.hypot(a.x + (b.x - a.x) * t - q.x, a.y + (b.y - a.y) * t - q.y) < 1.5
    );
  });
/** Each line or join drawn through a station's label or marker but its own: a line's own stations, a join's station. */
const through = (p: Plan) =>
  p.ground.flatMap((g) =>
    g.kind !== "line" && g.kind !== "join"
      ? []
      : [...p.pos.keys()].flatMap((id) => {
          if (g.stops?.includes(id) || (g.kind === "join" && g.at === id)) {
            return [];
          }
          const b = boxOf(p, id);
          return points(g.d!).some(
            (q) =>
              q.x > b.x0 + 1 &&
              q.x < b.x1 - 1 &&
              q.y > b.y0 + 1 &&
              q.y < b.y1 - 1
          )
            ? [`${g.kind} to ${g.at} through ${id}`]
            : [];
        })
  );
/** The metro line a station is on. */
const lineOf = (p: Plan, id: string) =>
  p.ground.find((g) => g.kind === "line" && g.stops!.includes(id))!;

describe("plan: where each shape puts a graph", () => {
  test("metro: each base a trunk, each PR on it a line of its own in time, a stack going on along its line, a second one branching off", () => {
    const p = plan("metro", prs);
    expect(
      p.ground.filter((x) => x.kind === "trunk").map((x) => x.label)
    ).toEqual(["main", "dev"]);
    expect(at(p, "a").x).toBeLessThanOrEqual(at(p, "b").x);
    expect(at(p, "a").y).not.toBe(at(p, "b").y);
    // The first PR stacked on b goes on along b's line, later; the next one branches off it onto a line of its own
    expect(lineOf(p, "c").stops).toEqual(["b", "c"]);
    expect(at(p, "c").x).toBeGreaterThan(at(p, "b").x);
    expect(lineOf(p, "d").stops).toEqual(["d"]);
    expect(
      lineOf(p, p.ground.find((g) => g.kind === "join" && g.at === "d")!.from!)
        .stops
    ).toContain("b");
    // main's first PR on the row below its trunk, the next on the row above; dev's trunk and its PR below everything on main's
    const [main, dev] = p.ground
      .filter((x) => x.kind === "trunk")
      .map((x) => x.y!);
    expect([at(p, "a").y - main!, at(p, "b").y - main!]).toEqual([58, -58]);
    for (const id of ["a", "b", "c", "d"]) {
      expect(Math.min(dev!, at(p, "e").y)).toBeGreaterThan(at(p, id).y);
    }
  });

  test("radial: the roots on the first ring around the center, what hangs from them further out", () => {
    const p = plan("radial", prs);
    const r = (id: string) => Math.round(Math.hypot(at(p, id).x, at(p, id).y));
    expect(new Set(["a", "b", "e"].map(r)).size).toBe(1);
    expect(r("c")).toBeGreaterThan(r("b"));
    expect(r("d")).toBe(r("c"));
  });
});

describe("labels: where names go, none over another", () => {
  test("fit: a text that fits stays whole; a longer one is cut to the width, an ellipsis at its end", () => {
    expect(fit("Billing", 200, "name", guess)).toBe("Billing");
    const cut = fit(titles[0]!, 120, "name", guess);
    expect(cut.endsWith("…")).toBe(true);
    expect(guess(cut, "name")).toBeLessThanOrEqual(120);
    // As much of it as fits
    expect(titles[0]!.startsWith(cut.slice(0, -1))).toBe(true);
    expect(guess(cut, "name")).toBeGreaterThan(120 - 14);
  });

  test("radial: seven nodes on one ring: no two labels overlap, none runs over the middle, each anchored away from it", () => {
    const p = plan("radial", seven);
    expect(clashes(p)).toEqual([]);
    const core = p.ground.find((g) => g.kind === "ring");
    for (const n of seven) {
      const b = boxOf(p, n.id);
      const near = {
        x: Math.max(b.x0, Math.min(0, b.x1)),
        y: Math.max(b.y0, Math.min(0, b.y1)),
      };
      expect(Math.hypot(near.x, near.y)).toBeGreaterThan(core!.r!);
      const q = at(p, n.id);
      const l = p.labels.get(n.id)!;
      // Left of the middle a name ends at its node, right of it a name starts there; near the top and bottom it is centered
      expect(l.anchor).toBe(
        Math.abs(q.x) < Math.hypot(q.x, q.y) * 0.34
          ? "middle"
          : q.x < 0
            ? "end"
            : "start"
      );
    }
  });

  test("radial: the root that holds the rest in the middle, a doc it can't reach on a ring of its own outside", () => {
    const docs: GNode[] = [
      {
        id: "root",
        label: "The shop",
        sub: "docs/index.md",
        state: "root",
      },
      {
        id: "a",
        label: "Billing",
        sub: "docs/billing.md",
        state: "plain",
        parent: "root",
      },
      {
        id: "b",
        label: "Jobs",
        sub: "docs/jobs.md",
        state: "plain",
        parent: "root",
      },
      {
        id: "a1",
        label: "Refunds",
        sub: "docs/refunds.md",
        state: "plain",
        parent: "a",
      },
      {
        id: "lost",
        label: "Old notes",
        sub: "docs/old.md",
        state: "loose",
      },
    ];
    const p = plan("radial", docs);
    const r = (id: string) => Math.round(Math.hypot(at(p, id).x, at(p, id).y));
    expect(r("root")).toBe(0);
    expect(r("a")).toBe(r("b"));
    expect(r("a1")).toBeGreaterThan(r("a"));
    expect(r("lost")).toBeGreaterThan(r("a1"));
    expect(clashes(p)).toEqual([]);
  });

  test("metro: stations at nearby times: no two labels overlap, and no line or join runs through a label", () => {
    const p = plan("metro", stacked);
    expect(clashes(p)).toEqual([]);
    expect(
      p.ground.filter((g) => g.kind === "line" || g.kind === "join").length
    ).toBeGreaterThan(stacked.length);
    // A line runs between the names and second lines of the stations on it, and a join ends at its station
    expect(through(p)).toEqual([]);
  });
});

describe("line colors: each line its own, the same for a branch whatever else shows", () => {
  test("what goes on along a line shares its color; a branch off it has its own", () => {
    const h = hues(prs);
    expect(h.get("c")).toBe(h.get("b"));
    expect(h.get("b")).toBe(slot("b"));
    expect(h.get("d")).toBe(slot("d"));
    expect(h.get("e")).toBe(slot("e"));
    for (const v of h.values()) {
      (expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThan(LINES));
    }
  });

  test("the same whatever else is shown or added, so a filter never repaints a line", () => {
    const all = hues(prs);
    const fewer = hues(prs.filter((n) => n.id !== "a" && n.id !== "e"));
    const more = hues([
      ...prs,
      {
        id: "f",
        label: "F",
        state: "open",
        parent: "b",
        time: day(9),
      },
    ]);
    for (const id of ["b", "c", "d"]) {
      expect([fewer.get(id), more.get(id)]).toEqual([all.get(id), all.get(id)]);
    }
  });

  test("PRs opened one after another take colors apart; a branch's color is its name's", () => {
    expect(
      new Set([11, 12, 13, 14, 15, 16, 17].map((n) => slot(`pr:${n}`))).size
    ).toBe(LINES);
    expect(slot("branch:feat/x")).toBe(slot("branch:feat/x"));
  });
});

describe("pins: a node dropped stays where it was dropped", () => {
  const pin = { x: 4321, y: -1234 };

  test("each atlas keeps a pinned node at its pin when it plans again, the rest where they were, the box around it", () => {
    for (const shape of ["metro", "radial"] as const) {
      const free = plan(shape, stacked);
      const p = plan(shape, stacked, guess, new Map([["p3", pin]]));
      expect(at(p, "p3")).toEqual(pin);
      for (const n of stacked) {
        if (n.id !== "p3") {
          expect(at(p, n.id)).toEqual(at(free, n.id));
        }
      }
      expect(p.box.x1).toBeGreaterThan(pin.x);
      expect(p.box.y0).toBeLessThan(pin.y);
    }
  });
});

describe("metro: its lines drawn from where the stations are", () => {
  const p = plan("metro", prs);
  const line = p.ground.find(
    (g) => g.kind === "line" && g.stops?.includes("c")
  )!;
  const join = p.ground.find((g) => g.kind === "join" && g.at === "d")!;

  test("as planned, each line and join is the path drawn from the planned places", () => {
    for (const g of p.ground.filter(
      (x) => x.kind === "line" || x.kind === "join"
    )) {
      expect(track(g, (id) => p.pos.get(id))).toBe(g.d!);
    }
    expect(line.stops).toEqual(["b", "c"]);
  });

  test("a station moved takes its line through its new place, and the joins at it with it", () => {
    const moved = new Map(p.pos);
    moved.set("c", { x: at(p, "c").x + 100, y: at(p, "c").y + 40 });
    moved.set("b", { x: at(p, "b").x - 30, y: at(p, "b").y - 20 });
    moved.set("d", { x: at(p, "d").x + 60, y: at(p, "d").y + 90 });
    const l = track(line, (id) => moved.get(id))!;
    expect(onPath(l, moved.get("b")!)).toBe(true);
    expect(onPath(l, moved.get("c")!)).toBe(true);
    // The join leaves b's line level with its station there, as far before d as it did, and ends at d
    const [was, now] = [
      points(join.d!),
      points(track(join, (id) => moved.get(id))!),
    ];
    expect(now[0]!.x - moved.get("d")!.x).toBeCloseTo(was[0]!.x - at(p, "d").x);
    expect(now[0]!.y).toBeCloseTo(moved.get(join.from!)!.y);
    expect(onPath(l, now[0]!)).toBe(true);
    expect(
      onPath(
        track(join, (id) => moved.get(id))!,
        moved.get("d")!
      )
    ).toBe(true);
    // A station with no place yet draws nothing
    expect(
      track(line, (id) => (id === "c" ? undefined : moved.get(id)))
    ).toBeUndefined();
  });

  test("a station moved: its line through it, its joins at it; what leaves its line or lands on it stays on it; nothing else moves", () => {
    const p = plan("metro", hundred);
    const tracks = p.ground.filter(
      (g) => g.kind === "line" || g.kind === "join"
    );
    // Whether a path turns back on itself while it bends: a hook
    const hooks = (d: string) =>
      points(d).some(
        (q, i, all) =>
          i > 0 &&
          q.x < all[i - 1]!.x - 0.01 &&
          Math.abs(q.y - all[i - 1]!.y) > 0.01
      );
    // The branch a third of the PRs are on, the PR with nine on it, the one going on along its line, one on its own, a draft
    for (const id of ["pr:1", "pr:40", "pr:41", "pr:7", "pr:98"]) {
      for (const [dx, dy] of [
        [-300, 250],
        [60, -40],
        [-60, 40],
      ] as const) {
        const moved = new Map(p.pos).set(id, {
          x: at(p, id).x + dx,
          y: at(p, id).y + dy,
        });
        const d = new Map(
          tracks.map((g) => [g, track(g, (k) => moved.get(k))!])
        );
        for (const g of tracks) {
          const ends = points(d.get(g)!);
          if (
            ![
              ...(g.stops ?? []),
              g.at,
              g.from,
              g.into,
              ...(g.hold ?? []).map((h) => h[1]),
            ].includes(id)
          ) {
            expect(d.get(g)).toBe(g.d!);
          }
          if (g.stops?.includes(id)) {
            expect(onPath(d.get(g)!, moved.get(id)!)).toBe(true);
          }
          if (g.kind === "join") {
            expect(
              Math.hypot(
                ends.at(-1)!.x - moved.get(g.at!)!.x,
                ends.at(-1)!.y - moved.get(g.at!)!.y
              )
            ).toBeLessThan(0.1);
          }
          if (g.from !== undefined) {
            expect(onPath(d.get(lineOf(p, g.from))!, ends[0]!)).toBe(true);
          }
          if (g.into !== undefined) {
            expect(onPath(d.get(lineOf(p, g.into))!, ends.at(-1)!)).toBe(true);
          }
          // Moved a little, nothing hooks back
          if (Math.abs(dx) < 100 && hooks(d.get(g)!)) {
            expect(
              `${g.kind} to ${g.at} hooks as ${id} moves ${dx}, ${dy}`
            ).toBe("");
          }
        }
      }
    }
  });
});

describe("metro: many PRs in little space", () => {
  const p = plan("metro", hundred);
  const lines = p.ground.filter((g) => g.kind === "line");
  const trunk = p.ground.find((g) => g.kind === "trunk")!;
  const rows = [...new Set(hundred.map((n) => at(p, n.id).y))];
  /** A line's points along a row, left to right. */
  const along = (g: Ground, y: number) =>
    points(g.d!)
      .filter((q) => Math.abs(q.y - y) < 0.5)
      .map((q) => q.x);

  test("a hundred PRs fit in about 3000 by 1300 px, where a line each and time to scale took 13,500 by 5,700", () => {
    expect(p.box.x1 - p.box.x0).toBeLessThan(3000);
    expect(p.box.y1 - p.box.y0).toBeLessThan(1300);
  });

  test("x by rank: stations left to right in time, a year apart as close as a day; no name over another, no line through one", () => {
    const byTime = [...hundred].sort((a, b) => a.time! - b.time!);
    byTime
      .slice(1)
      .forEach((n, i) =>
        expect(at(p, n.id).x).toBeGreaterThanOrEqual(at(p, byTime[i]!.id).x)
      );
    const two = (gap: number) =>
      plan("metro", [
        prs[0]!,
        prs[1]!,
        { ...prs[4]!, base: "main", time: day(1) + gap },
      ]);
    const [near, far] = [two(24 * hour), two(365 * 24 * hour)];
    expect(at(far, "e").x - at(far, "a").x).toBe(
      at(near, "e").x - at(near, "a").x
    );
    expect(clashes(p)).toEqual([]);
    expect(through(p)).toEqual([]);
  });

  test("rows reused: a line that ended gives its row to a later one, nearest the trunk first; an open line keeps its own", () => {
    expect(rows.length).toBeLessThan(lines.length / 3);
    for (const g of lines) {
      const s = at(p, g.stops![0]!);
      // Every row nearer the trunk, on either side, the one below first, is held where it starts: a line on it began there or before,
      // and runs on past it
      const far = (y: number) =>
        Math.abs(y - trunk.y!) * 2 - (y > trunk.y! ? 1 : 0);
      for (const y of rows.filter((r) => far(r) < far(s.y))) {
        expect(
          lines.some(
            (o) =>
              o !== g &&
              along(o, y).some((x) => x <= s.x) &&
              along(o, y).some((x) => x > s.x)
          )
        ).toBe(true);
      }
      // Past an open line's first station, nothing else on its row
      if (g.now !== undefined) {
        for (const n of hundred) {
          if (!g.stops!.includes(n.id) && at(p, n.id).y === s.y) {
            expect(at(p, n.id).x).toBeLessThan(s.x);
          }
        }
      }
    }
  });

  test("rows on both sides of the trunk, the first below it, the next above, so it sits in the middle of its PRs", () => {
    const [above, below] = [
      rows.filter((y) => y < trunk.y!),
      rows.filter((y) => y > trunk.y!),
    ];
    expect(below.length - above.length).toBeOneOf([0, 1]);
    // Above it too, lines leave it and land on it, and stacked lines leave theirs and land back on them
    const up = (id: string) => at(p, id).y < trunk.y!;
    expect(lines.some((g) => up(g.stops![0]!) && g.ty !== undefined)).toBe(
      true
    );
    expect(
      p.ground.some(
        (g) => g.kind === "join" && g.from !== undefined && up(g.from)
      )
    ).toBe(true);
    expect(lines.some((g) => g.into !== undefined && up(g.into))).toBe(true);
  });

  test("two trunks: each in the middle of its own PRs, their bands apart; no line through a trunk's name", () => {
    // A quarter of the PRs on dev into release/2.0 instead
    const two = hundred.map((n) =>
      n.base && Number(n.id.slice(3)) % 4 === 0
        ? { ...n, base: "release/2.0" }
        : n
    );
    const q = plan("metro", two);
    const trunks = q.ground.filter((g) => g.kind === "trunk");
    expect(trunks.map((g) => g.label)).toEqual(["dev", "release/2.0"]);
    const root = (n: GNode): GNode =>
      n.parent ? root(two.find((m) => m.id === n.parent)!) : n;
    const bands = trunks.map((t) => {
      const on = two.filter((n) => root(n).base === t.label);
      expect(
        on.some((n) => at(q, n.id).y < t.y!) &&
          on.some((n) => at(q, n.id).y > t.y!)
      ).toBe(true);
      return [
        Math.min(...on.map((n) => boxOf(q, n.id).y0)),
        Math.max(...on.map((n) => boxOf(q, n.id).y1)),
      ] as const;
    });
    expect(bands[0]![1]).toBeLessThan(bands[1]![0]);
    expect(clashes(q)).toEqual([]);
    expect(through(q)).toEqual([]);
    for (const t of trunks) {
      const b = {
        x0: t.lx!,
        y0: t.ly! - 12,
        x1: t.lx! + guess(t.label!, "label"),
        y1: t.ly! + 4,
      };
      for (const g of q.ground.filter(
        (x) => x.kind === "line" || x.kind === "join"
      )) {
        if (
          points(g.d!).some(
            (r) => r.x > b.x0 && r.x < b.x1 && r.y > b.y0 && r.y < b.y1
          )
        ) {
          expect(`${g.kind} to ${g.at} through ${t.label}`).toBe("");
        }
      }
    }
  });

  test("merged lines end soon, into the trunk or a stacked one into its parent's line; closed ones stop; only open ones run on", () => {
    const cols = [...new Set(hundred.map((n) => at(p, n.id).x))];
    for (const g of lines) {
      const on = g.stops!.map((id) => hundred.find((n) => n.id === id)!);
      const pts = points(g.d!);
      const open = on.some((n) => n.state !== "merged" && n.state !== "closed");
      expect(g.now !== undefined).toBe(open);
      if (open) {
        continue;
      }
      // Where the last thing on it happens: its last station, a line leaving it, a line landing on it
      const last = Math.max(
        at(p, g.stops!.at(-1)!).x,
        ...p.ground
          .filter((o) => o.kind === "join" && g.stops!.includes(o.from!))
          .map((o) => points(o.d!)[0]!.x),
        ...lines
          .filter((o) => g.stops!.includes(o.into!))
          .map((o) => points(o.d!).at(-1)!.x)
      );
      // It ends before the second column of stations after it
      const end = Math.max(...pts.map((q) => q.x));
      expect(
        cols.filter((x) => x > last && x < end).length
      ).toBeLessThanOrEqual(1);
      if (on.at(-1)!.state === "closed") {
        expect(g.stop).toBe(true);
      } else if (on[0]!.parent) {
        expect(onPath(lineOf(p, on[0]!.parent).d!, pts.at(-1)!)).toBe(true);
      } else {
        expect(pts.at(-1)!.y).toBe(trunk.y!);
      }
    }
  });
});
