import { describe, expect, test } from "vitest";

import {
  fit,
  guess,
  hubbed,
  hues,
  LINES,
  plan,
  settled,
  slot,
  step,
  track,
} from "./graph";
import type { Body, Box, GEdge, GNode, Ground, Plan, Sim } from "./graph";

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
    lane: "main",
    group: "billing",
  },
  {
    id: "b",
    label: "B",
    state: "open",
    base: "main",
    time: day(2),
    lane: "b",
    group: "jobs",
  },
  {
    id: "c",
    label: "C",
    state: "draft",
    base: "b",
    parent: "b",
    time: day(4),
    lane: "b",
    group: "jobs",
  },
  {
    id: "d",
    label: "D",
    state: "open",
    base: "b",
    parent: "b",
    time: day(5),
    lane: "b",
    group: "jobs",
  },
  {
    id: "e",
    label: "E",
    state: "open",
    base: "dev",
    time: day(6),
    lane: "dev",
    group: "billing",
  },
];
const edges: GEdge[] = [
  { from: "b", to: "c", kind: "stack" },
  { from: "b", to: "d", kind: "stack" },
  { from: "e", to: "a", kind: "mention" },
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
  lane: "into main",
  group: ["billing", "jobs", "auth"][i % 3]!,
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
    lane: "stack",
    group: "jobs",
  },
  {
    id: "s2",
    label: "#20 Export the refunds report in the same run",
    sub: "someone · feat/export-refunds-report",
    state: "draft",
    base: "x",
    parent: "p3",
    time: day(2) + 4 * hour,
    lane: "stack",
    group: "jobs",
  },
  {
    id: "v",
    label: "#19 Tax rules for the new region",
    sub: "someone · feat/tax-rules-region",
    state: "open",
    base: "release/2.0",
    time: day(1) + 20 * hour,
    lane: "into release",
    group: "billing",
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
    lane: "x",
    group: "x",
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
    const p = plan("metro", prs, edges);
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

  test("lanes: a row of cards for each lane, in time, none overlapping", () => {
    const p = plan("lanes", prs, edges);
    expect(
      p.ground.filter((x) => x.kind === "lane").map((x) => x.label)
    ).toEqual(["main", "b", "dev"]);
    expect([at(p, "b").y, at(p, "c").y, at(p, "d").y]).toEqual([
      at(p, "b").y,
      at(p, "b").y,
      at(p, "b").y,
    ]);
    expect(at(p, "c").x - at(p, "b").x).toBeGreaterThanOrEqual(p.card.w);
    expect(at(p, "d").x - at(p, "c").x).toBeGreaterThanOrEqual(p.card.w);
  });

  test("islands: each group an island, its nodes inside it", () => {
    const p = plan("islands", prs, edges);
    const isles = p.ground.filter((x) => x.kind === "island");
    expect(isles.map((x) => x.label)).toEqual(["billing", "jobs"]);
    for (const [id, i] of [
      ["a", 0],
      ["e", 0],
      ["b", 1],
      ["c", 1],
      ["d", 1],
    ] as const) {
      const { cx, cy, r } = isles[i]!;
      expect(Math.hypot(at(p, id).x - cx!, at(p, id).y - cy!)).toBeLessThan(r!);
    }
  });

  test("radial: the roots on the first ring around the center, what hangs from them further out", () => {
    const p = plan("radial", prs, edges);
    const r = (id: string) => Math.round(Math.hypot(at(p, id).x, at(p, id).y));
    expect(new Set(["a", "b", "e"].map(r)).size).toBe(1);
    expect(r("c")).toBeGreaterThan(r("b"));
    expect(r("d")).toBe(r("c"));
  });

  test("force: every node placed, the same graph in the same places each time", () => {
    const p = plan("force", stacked, edges);
    expect([...p.pos.keys()].sort()).toEqual(stacked.map((n) => n.id).sort());
    expect(plan("force", stacked, edges).pos).toEqual(p.pos);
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

  test("radial: seven PRs on one ring: no two labels overlap, none runs over the core, each anchored away from the middle", () => {
    const p = plan("radial", seven, []);
    expect(clashes(p)).toEqual([]);
    const core = p.ground.find((g) => g.kind === "ring" && g.label)!;
    for (const n of seven) {
      const b = boxOf(p, n.id);
      const near = {
        x: Math.max(b.x0, Math.min(0, b.x1)),
        y: Math.max(b.y0, Math.min(0, b.y1)),
      };
      expect(Math.hypot(near.x, near.y)).toBeGreaterThan(core.r!);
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
        lane: "x",
        group: "x",
      },
      {
        id: "a",
        label: "Billing",
        sub: "docs/billing.md",
        state: "plain",
        parent: "root",
        lane: "x",
        group: "x",
      },
      {
        id: "b",
        label: "Jobs",
        sub: "docs/jobs.md",
        state: "plain",
        parent: "root",
        lane: "x",
        group: "x",
      },
      {
        id: "a1",
        label: "Refunds",
        sub: "docs/refunds.md",
        state: "plain",
        parent: "a",
        lane: "x",
        group: "x",
      },
      {
        id: "lost",
        label: "Old notes",
        sub: "docs/old.md",
        state: "loose",
        lane: "x",
        group: "x",
      },
    ];
    const p = plan("radial", docs, []);
    const r = (id: string) => Math.round(Math.hypot(at(p, id).x, at(p, id).y));
    expect(r("root")).toBe(0);
    expect(r("a")).toBe(r("b"));
    expect(r("a1")).toBeGreaterThan(r("a"));
    expect(r("lost")).toBeGreaterThan(r("a1"));
    expect(clashes(p)).toEqual([]);
  });

  test("radial: the core grows to hold its bases; a stack further out clears the ring inside it", () => {
    const p = plan("radial", stacked, []);
    expect(clashes(p)).toEqual([]);
    const core = p.ground.find((g) => g.kind === "ring" && g.label)!;
    expect(core.label).toBe("main · release/2.0");
    expect(core.r! * 2).toBeGreaterThan(guess(core.label!, "label") + 8);
  });

  test("metro: stations at nearby times: no two labels overlap, and no line or join runs through a label", () => {
    const p = plan("metro", stacked, []);
    expect(clashes(p)).toEqual([]);
    expect(
      p.ground.filter((g) => g.kind === "line" || g.kind === "join").length
    ).toBeGreaterThan(stacked.length);
    // A line runs between the names and second lines of the stations on it, and a join ends at its station
    expect(through(p)).toEqual([]);
  });

  test("lanes: a card's name and second line fit inside it", () => {
    const p = plan("lanes", stacked, []);
    for (const n of stacked) {
      const l = p.labels.get(n.id)!;
      expect(l.anchor).toBe("start");
      expect(l.x + guess(l.name, "name")).toBeLessThanOrEqual(p.card.w / 2 - 8);
      expect(l.x + guess(l.sub, "sub")).toBeLessThanOrEqual(p.card.w / 2 - 8);
    }
    expect(p.labels.get("p0")!.name.endsWith("…")).toBe(true);
    // A lane's name fits before its first card
    for (const g of p.ground.filter((x) => x.kind === "lane")) {
      expect(g.lx! + guess(g.label!, "label")).toBeLessThan(
        Math.min(...stacked.map((n) => at(p, n.id).x - p.card.w / 2))
      );
    }
  });

  test("islands: no label over another, within an island or across them; an island's name above its nodes", () => {
    const p = plan("islands", stacked, []);
    expect(clashes(p)).toEqual([]);
    for (const g of p.ground.filter((x) => x.kind === "island")) {
      for (const n of stacked.filter((x) => x.group === g.label)) {
        expect(boxOf(p, n.id).y0).toBeGreaterThan(g.ly!);
      }
    }
  });

  test("force: settled, no label or marker over another", () => {
    expect(
      clashes(
        plan("force", stacked, [
          { from: "p3", to: "s1", kind: "stack" },
          { from: "p3", to: "s2", kind: "stack" },
          { from: "p0", to: "p5", kind: "mention" },
        ])
      )
    ).toEqual([]);
  });
});

describe("hubs: each branch PRs merge into, a node they gather around", () => {
  const kinds = (g: { edges: GEdge[] }, kind: GEdge["kind"]) =>
    g.edges
      .filter((e) => e.kind === kind)
      .map((e) => `${e.from}>${e.to}`)
      .sort();

  test("radial and force: a hub for each base, an edge from it to each PR on it not stacked on another; metro and lanes none", () => {
    for (const shape of ["radial", "force"] as const) {
      const g = hubbed(shape, prs, edges);
      expect(
        g.nodes.filter((n) => n.state === "hub").map((n) => [n.id, n.label])
      ).toEqual([
        ["hub:main", "main"],
        ["hub:dev", "dev"],
      ]);
      expect(kinds(g, "base")).toEqual([
        "hub:dev>e",
        "hub:main>a",
        "hub:main>b",
      ]);
      // The PRs' own lines as they were
      expect(g.edges.filter((e) => e.kind !== "base")).toEqual(edges);
    }
    // In metro the trunks are the branches already; lanes have none
    for (const shape of ["metro", "lanes"] as const) {
      expect(hubbed(shape, prs, edges)).toEqual({ nodes: prs, edges });
    }
    // Docs merge into nothing
    expect(
      hubbed(
        "force",
        [{ id: "x", label: "X", state: "root", lane: "x", group: "x" }],
        []
      ).nodes.map((n) => n.id)
    ).toEqual(["x"]);
  });

  test("a PR whose parent is hidden hangs from the hub of the branch it merges into", () => {
    const g = hubbed(
      "force",
      prs.filter((n) => n.id !== "b"),
      []
    );
    expect(kinds(g, "base")).toEqual([
      "hub:b>c",
      "hub:b>d",
      "hub:dev>e",
      "hub:main>a",
    ]);
    const lone = hubbed("force", [{ ...prs[2]!, parent: undefined }], []);
    expect(kinds(lone, "base")).toEqual(["hub:b>c"]);
  });

  test("radial: one base, its hub in the middle and its PRs around; two, the hubs on the first ring and their PRs further out", () => {
    const one = hubbed("radial", seven, []);
    const p1 = plan("radial", one.nodes, one.edges);
    expect(at(p1, "hub:main")).toEqual({ x: 0, y: 0 });
    expect(clashes(p1)).toEqual([]);
    const two = hubbed("radial", stacked, []);
    const p2 = plan("radial", two.nodes, two.edges);
    const r = (id: string) => Math.hypot(at(p2, id).x, at(p2, id).y);
    expect(Math.round(r("hub:main"))).toBe(Math.round(r("hub:release/2.0")));
    for (const n of stacked) {
      expect(r(n.id)).toBeGreaterThan(r("hub:main") + 20);
    }
    expect(clashes(p2)).toEqual([]);
  });

  test("force: each PR nearer its own hub than another's; no name over another", () => {
    const g = hubbed("force", stacked, [
      { from: "p3", to: "s1", kind: "stack" },
      { from: "p3", to: "s2", kind: "stack" },
    ]);
    const p = plan("force", g.nodes, g.edges);
    expect(clashes(p)).toEqual([]);
    const d = (a: string, b: string) =>
      Math.hypot(at(p, a).x - at(p, b).x, at(p, a).y - at(p, b).y);
    for (const e of g.edges.filter((x) => x.kind === "base")) {
      for (const other of ["hub:main", "hub:release/2.0"]) {
        if (other !== e.from) {
          expect(d(e.to, e.from)).toBeLessThan(d(e.to, other));
        }
      }
    }
  });

  test("force: a hundred PRs, most round one busy hub, still no name over another", () => {
    const many: GNode[] = Array.from({ length: 100 }, (_, i) => ({
      id: `pr:${i + 1}`,
      label: `#${i + 1} ${titles[i % titles.length]}`,
      sub: `someone · feat/${titles[i % titles.length]!.toLowerCase().replaceAll(/\W+/g, "-").slice(0, 24)}`,
      state: i % 9 ? "merged" : "open",
      base: i % 7 ? "dev" : "main",
      time: day(1) + i * hour,
      lane: "x",
      group: "x",
      marks: {},
    }));
    const g = hubbed("force", many, []);
    expect(clashes(plan("force", g.nodes, g.edges))).toEqual([]);
  });

  test("islands: each island its own hub for each base its PRs merge into, in its middle, inside the ring of its PRs", () => {
    const g = hubbed("islands", stacked, []);
    expect(g.nodes.filter((n) => n.state === "hub").map((n) => n.id)).toEqual([
      "hub:main@billing",
      "hub:main@jobs",
      "hub:main@auth",
      "hub:release/2.0@billing",
    ]);
    expect(kinds(g, "base")).toContain("hub:release/2.0@billing>v");
    const p = plan("islands", g.nodes, g.edges);
    expect(clashes(p)).toEqual([]);
    for (const isle of p.ground.filter((x) => x.kind === "island")) {
      const on = g.nodes.filter((n) => n.group === isle.label);
      const far = (n: GNode) =>
        Math.hypot(at(p, n.id).x - isle.cx!, at(p, n.id).y - isle.cy!);
      const nearest = Math.min(...on.filter((n) => n.state !== "hub").map(far));
      for (const h of on.filter((n) => n.state === "hub")) {
        expect(far(h)).toBeLessThan(nearest);
      }
    }
  });

  test("a hub's name sits in its pill, the pill its box", () => {
    const g = hubbed("force", prs, []);
    const l = plan("force", g.nodes, g.edges).labels.get("hub:main")!;
    expect(l).toMatchObject({ name: "main", anchor: "middle", x: 0 });
    expect(l.box.x0).toBeCloseTo(-l.box.x1);
    expect(l.box.x1 * 2).toBeGreaterThan(guess("main", "hub"));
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
        lane: "b",
        group: "jobs",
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

  test("every shape keeps a pinned node at its pin when it plans again, the rest where they were, the box around it", () => {
    for (const shape of ["metro", "lanes", "islands", "radial"] as const) {
      const free = plan(shape, stacked, []);
      const p = plan(shape, stacked, [], guess, new Map([["p3", pin]]));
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

  test("force: a pinned node held at its pin while the rest settle around it, the same each time", () => {
    const e: GEdge[] = [
      { from: "p3", to: "s1", kind: "stack" },
      { from: "p0", to: "p5", kind: "mention" },
    ];
    const pins = new Map([["p0", { x: 600, y: 40 }]]);
    const p = plan("force", stacked, e, guess, pins);
    expect(at(p, "p0")).toEqual({ x: 600, y: 40 });
    expect(plan("force", stacked, e, guess, pins).pos).toEqual(p.pos);
    expect(clashes(p)).toEqual([]);
  });
});

describe("metro: its lines drawn from where the stations are", () => {
  const p = plan("metro", prs, edges);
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
    const p = plan("metro", hundred, []);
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
  const p = plan("metro", hundred, []);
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
      plan(
        "metro",
        [prs[0]!, prs[1]!, { ...prs[4]!, base: "main", time: day(1) + gap }],
        []
      );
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
    const q = plan("metro", two, []);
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

describe("step: the force shape, a tick at a time", () => {
  const box = { x0: -9, y0: -9, x1: 9, y1: 9 };
  const body = (x: number, y = 0): Body => ({ x, y, vx: 0, vy: 0, box });
  const sim = (bodies: Body[], links: [number, number][] = []): Sim => ({
    bodies,
    links: links.map(([a, b]) => [a, b, 1, 110]),
    alpha: 1,
    target: 0,
  });

  test("a link pulls its ends toward its length; nodes with none push each other apart", () => {
    const far = sim([body(0), body(600)], [[0, 1]]);
    step(far);
    expect(far.bodies[1]!.x - far.bodies[0]!.x).toBeLessThan(600);
    const near = sim([body(0), body(30)]);
    step(near);
    expect(near.bodies[1]!.x - near.bodies[0]!.x).toBeGreaterThan(30);
  });

  test("a held node stays where it is held, and what it links to follows it", () => {
    const s = sim([{ ...body(0), fx: 400, fy: 300 }, body(20)], [[0, 1]]);
    s.target = 0.3;
    for (let i = 0; i < 200; i++) {
      step(s);
    }
    expect(s.bodies[0]).toMatchObject({ x: 400, y: 300 });
    expect(Math.hypot(s.bodies[1]!.x - 400, s.bodies[1]!.y - 300)).toBeLessThan(
      250
    );
  });

  test("it settles: alpha decays below its floor in a few hundred steps, markers apart, around the middle", () => {
    const s = sim(
      Array.from({ length: 40 }, (_, i) =>
        body((i % 7) * 3, Math.floor(i / 7) * 3)
      ),
      Array.from({ length: 30 }, (_, i): [number, number] => [
        i,
        (i * 7 + 3) % 40,
      ])
    );
    let n = 0;
    for (; !settled(s) && n < 1000; n++) {
      step(s);
    }
    expect(n).toBeLessThan(400);
    const b = s.bodies;
    for (let i = 0; i < b.length; i++) {
      for (let j = i + 1; j < b.length; j++) {
        expect(
          Math.hypot(b[i]!.x - b[j]!.x, b[i]!.y - b[j]!.y)
        ).toBeGreaterThan(18);
      }
    }
    expect(Math.abs(b.reduce((t, q) => t + q.x, 0) / b.length)).toBeLessThan(
      40
    );
    expect(Math.abs(b.reduce((t, q) => t + q.y, 0) / b.length)).toBeLessThan(
      40
    );
  });
});
