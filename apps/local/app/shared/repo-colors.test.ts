import { describe, expect, test } from "vitest";

import { over, PALETTES, ratio, seen } from "./palettes.fixture";
import type { Rgba } from "./palettes.fixture";
import type { RepoColor } from "./repo-colors";

// The store, which the open workspace is read from, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { colorsOf, distances, lit, projectColor, repoLine } =
  await import("./repo-colors");
const { angle, hue } = await import("./util");
const { name, project } = await import("../store");

/** Names as repos have them, made up: enough for many workspaces of 13. */
const NAMES =
  "harbor crane quay buoy rope lantern tide api web docs infra shop mobile admin worker core ui auth mail search billing jobs edge data tools cli site blog shared gateway".split(
    " "
  );
/** A workspace of `n` of them, another for each `k`, its own first. */
const workspace = (n: number, k: number) =>
  Array.from({ length: n }, (_, i) => {
    const of = NAMES[(k * 7 + i * (1 + 2 * (k % 7 === 2 ? 3 : k % 7))) % 30]!;
    return i
      ? { path: `repos/${of}-${i}`, name: `${of}-${i}` }
      : { path: "", name: of };
  });
const MANY = Array.from({ length: 60 }, (_, k) => k);
const pairs = <T>(all: readonly T[]) =>
  all.flatMap((a, i) => all.slice(i + 1).map((b) => [a, b] as const));
/** The least two of a workspace's colors are apart, to every eye, then to a red-blind and a green-blind one. */
const least = (n: number, k: number) => {
  const all = pairs([...colorsOf(workspace(n, k)).values()]).map(([a, b]) =>
    distances(a, b)
  );
  return [0, 1, 2].map((i) => Math.min(...all.map((d) => d[i]!)));
};
const rgba = (c: RepoColor): Rgba => {
  const [r, g, b] = lit(c).map(
    (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
  );
  return [r!, g!, b!, 1];
};
const every = () => [
  ...new Map(
    MANY.flatMap((k) => [...colorsOf(workspace(12, k)).values()]).map((c) => [
      String(c),
      c,
    ])
  ).values(),
];

describe("a workspace's repos in colors clearly apart (ADR-171)", () => {
  test("seven are clear of each other, to a color-blind eye too, and twelve still told apart", () => {
    // 0.02 is about the least an eye tells apart (palettes.fixture.ts#seen)
    for (const k of MANY) {
      const [seven, twelve] = [least(7, k), least(12, k)];
      expect(seven[0], `7, ${k}`).toBeGreaterThan(0.08);
      expect(Math.min(...seven), `7, ${k}`).toBeGreaterThan(0.035);
      expect(twelve[0], `12, ${k}`).toBeGreaterThan(0.04);
      expect(Math.min(...twelve), `12, ${k}`).toBeGreaterThan(0.018);
    }
    // The distance measured here is the one the color themes are held to
    const [a, b] = [...colorsOf(workspace(2, 1)).values()] as [
      RepoColor,
      RepoColor,
    ];
    expect(distances(a, b)[0]).toBeCloseTo(seen(rgba(a), rgba(b)), 3);
  });

  test("three whose names are one red are three colors; the ones near no other keep their names'", () => {
    const names = [
      "harbor",
      "crane",
      "quay",
      "buoy",
      "rope",
      "lantern",
      "tide",
    ];
    const all = colorsOf(
      names.map((name, i) => ({ path: i ? name : "", name }))
    );
    const hues = ["quay", "buoy", "rope"].map((n) => all.get(n)![1]);
    for (const [a, b] of pairs(hues)) {
      expect(Math.min(Math.abs(a - b), 360 - Math.abs(a - b))).toBeGreaterThan(
        25
      );
    }
    for (const n of ["", "quay", "crane"]) {
      expect(all.get(n)).toEqual([0.53, angle(n || "harbor")]);
    }
  });

  test("the same repos have the same colors in any order; the workspace's own always its name's; one more moves few", () => {
    let moved = 0;
    for (const k of MANY) {
      const more = workspace(8, k);
      const seven = more.slice(0, 7);
      const was = colorsOf(seven);
      expect(new Map(colorsOf(seven.toReversed()))).toEqual(new Map(was));
      expect(was.get("")).toEqual([0.53, angle(seven[0]!.name)]);
      const now = colorsOf(more);
      moved += seven.filter(
        (r) => String(was.get(r.path)) !== String(now.get(r.path))
      ).length;
    }
    expect(moved / MANY.length).toBeLessThan(2.2);
  });

  test("white reads on each, a line is seen on every theme's grounds, and a PR's chip's words read on its tint", () => {
    const all = every();
    for (const c of all) {
      expect(ratio([255, 255, 255, 1], rgba(c))).toBeGreaterThanOrEqual(4.5);
    }
    for (const [theme, modes] of PALETTES) {
      for (const [mode, t] of Object.entries(modes)) {
        for (const [l, h] of all) {
          const line = rgba([mode === "dark" ? l + 0.2 : l, h]);
          const of = `${theme} ${mode} ${l} ${h}`;
          for (const g of ["bg-2", "surface"]) {
            expect(ratio(line, t[g]!), `${of} on ${g}`).toBeGreaterThanOrEqual(
              2.7
            );
          }
          const tint = (a: number, on: Rgba) =>
            over([line[0], line[1], line[2], a], on);
          expect(
            ratio(t.fg!, tint(0.26, tint(0.22, t.surface!))),
            `chip ${of}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  test("one color a repo, wherever it shows; in a project of one repo, its name's", () => {
    name.value = "harbor";
    const at = (inner?: Record<string, null>) => {
      project.value = { inner } as unknown as typeof project.value;
    };
    at({ quay: null, rope: null, "parts/tide": null });
    expect(repoLine("rope")).toMatch(
      /^light-dark\(oklch\(.+\), oklch\(.+\)\)$/
    );
    expect(repoLine("rope")).toContain(projectColor("rope"));
    expect(repoLine("parts/tide")).toContain(projectColor("tide"));
    expect(repoLine("rope")).not.toContain(hue("rope"));
    expect(repoLine("quay")).toContain(hue("quay"));
    expect(projectColor("harbor")).toBe(hue("harbor"));
    // One that isn't of this workspace
    expect(projectColor("teapot")).toBe(hue("teapot"));
    at();
    expect([repoLine(), projectColor("rope")]).toEqual([
      hue("harbor"),
      hue("rope"),
    ]);
  });
});
