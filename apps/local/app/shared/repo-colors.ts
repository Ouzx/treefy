import { computed } from "@preact/signals";

import { name, project } from "../store";
import { folder } from "./inbox";
import { angle, hue, numberOf } from "./util";

/** A repo's color: its lightness, and its hue in degrees, all of one chroma, as every name's is (shared/util.ts#hue). */
export type RepoColor = readonly [light: number, hue: number];

const CHROMA = 0.14;
/** The lightness a name's color has, then the darker ones a repo may take: white reads on each. */
const LIGHTS = [0.53, 0.465, 0.4];
/** How much lighter a line is on the dark theme, so the darkest still stands out there. */
const LIFT = 0.2;
/** What two colors are clearly apart by: their distance in OKLab, the same as red-blind and green-blind eyes have it, and their hues' angle. */
const [SEEN, BLIND, TURN] = [0.1, 0.05, 30];

type Three = readonly [number, number, number];
type Matrix = readonly [Three, Three, Three];
const times = (m: Matrix, [x, y, z]: Three) =>
  m.map(([a, b, c]) => a * x + b * y + c * z) as unknown as Three;
const shown = (c: Three) =>
  c.map((x) => Math.min(1, Math.max(0, x))) as unknown as Three;

/** The color as a screen has it, its red, green and blue 0 to 1 before gamma, what it can't show cut off. */
export function lit([l, h]: RepoColor): Three {
  const [a, b] = [Math.cos, Math.sin].map(
    (f) => CHROMA * f((h * Math.PI) / 180)
  ) as [number, number];
  const cones: Three = [
    (l + 0.3963378 * a + 0.2158038 * b) ** 3,
    (l - 0.1055613 * a - 0.0638542 * b) ** 3,
    (l - 0.0894842 * a - 1.2914855 * b) ** 3,
  ];
  return shown(
    times(
      [
        [4.0767417, -3.3077116, 0.2309699],
        [-1.268438, 2.6097574, -0.3413194],
        [-0.0041961, -0.7034186, 1.7076147],
      ],
      cones
    )
  );
}
/** Back from what the screen shows to OKLab. */
function lab(rgb: Three) {
  const cones = times(
    [
      [0.4122215, 0.5363325, 0.051446],
      [0.2119035, 0.6806995, 0.107397],
      [0.0883025, 0.2817188, 0.6299787],
    ],
    rgb
  ).map(Math.cbrt) as unknown as Three;
  return times(
    [
      [0.2104543, 0.7936178, -0.0040721],
      [1.9779985, -2.4285922, 0.4505937],
      [0.025904, 0.7827718, -0.8086758],
    ],
    cones
  );
}
/** How a screen's color looks to an eye with no red cones, and with no green ones (Machado, Oliveira and Fernandes, 2009). */
const BLINDS: readonly Matrix[] = [
  [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
];
/** A color as every eye has it, then a red-blind and a green-blind one, in OKLab; each worked out once. */
const looked = new Map<string, Three[]>();
function looks(c: RepoColor) {
  const key = c.join(" ");
  let its = looked.get(key);
  if (!its) {
    const rgb = lit(c);
    its = [rgb, ...BLINDS.map((m) => shown(times(m, rgb)))].map(lab);
    looked.set(key, its);
  }
  return its;
}
/** How far apart two colors look: to every eye, then to a red-blind and a green-blind one. */
export function distances(a: RepoColor, b: RepoColor) {
  const [x, y] = [looks(a), looks(b)];
  return x.map((p, i) =>
    Math.hypot(...p.map((v, k) => v - y[i]![k as 0 | 1 | 2]))
  ) as unknown as Three;
}
const turn = (a: number, b: number) =>
  Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
/** How clearly apart two are, 1 or more enough. */
function apart(a: RepoColor, b: RepoColor) {
  const [seen, red, green] = distances(a, b);
  return Math.min(
    seen / SEEN,
    red / BLIND,
    green / BLIND,
    turn(a[1], b[1]) / TURN
  );
}

/**
 * A workspace's repos in colors clearly apart, by their paths, its own ("") first. Each keeps its name's color unless one before it is too
 * near: its own first, then the others in an order their names alone give, so the same repos always have the same colors, and one more
 * moves only what it is near to. One that can't keep it takes the nearest free: another hue, else a darker one of these. With so many that
 * none is free, the one farthest from all.
 */
export function colorsOf(repos: readonly { path: string; name: string }[]) {
  const out = new Map<string, RepoColor>();
  const room = (c: RepoColor) =>
    Math.min(...[...out.values()].map((x) => apart(c, x)));
  const order = repos
    .map((r) => ({ ...r, at: angle(r.name), nth: numberOf(r.name) }))
    .sort(
      (a, b) =>
        Number(!!a.path) - Number(!!b.path) ||
        a.nth - b.nth ||
        (a.path < b.path ? -1 : 1)
    );
  const near: typeof order = [];
  for (const r of order) {
    const own: RepoColor = [LIGHTS[0]!, r.at];
    if (room(own) >= 1) {
      out.set(r.path, own);
    } else {
      near.push(r);
    }
  }
  for (const { path, at } of near) {
    const free = LIGHTS.flatMap((l) =>
      Array.from({ length: 24 }, (_, k): RepoColor => [l, (at + k * 15) % 360])
    )
      .map((c) => ({ c, room: room(c) }))
      // A step darker is as far from its own color as 20 degrees around
      .sort(
        (a, b) =>
          turn(a.c[1], at) - a.c[0] * 300 - (turn(b.c[1], at) - b.c[0] * 300)
      );
    const pick =
      free.find((x) => x.room >= 1) ??
      free.reduce((a, b) => (b.room > a.room ? b : a));
    out.set(path, pick.c);
  }
  return out;
}

/** The open workspace's repos, a line each: a project read again with the same ones has its colors stand. */
const inner = computed(() =>
  Object.keys(project.value?.inner ?? {}).join("\n")
);
/** Its colors, by path; none in a project of one repo, whose colors are its names'. */
const here = computed(() => {
  const own = name.value;
  return inner.value
    ? colorsOf(
        ["", ...inner.value.split("\n")].map((path) => ({
          path,
          name: folder(path) || own,
        }))
      )
    : undefined;
});

const css = ([l, h]: RepoColor, lift = 0) =>
  `oklch(${Math.round((l + lift) * 1000) / 10}% ${CHROMA} ${h})`;

/** A repo's line, dot or tint, by its path from the workspace's top: lighter on the dark theme, the same hue. */
export function repoLine(path = "") {
  const c = here.value?.get(path);
  return c
    ? `light-dark(${css(c)}, ${css(c, LIFT)})`
    : hue(folder(path) || name.value);
}
/** A project's fill behind white, by its name: a repo of the open workspace has the color it has there. */
export function projectColor(of: string) {
  const c = [...(here.value ?? [])].find(
    ([path]) => (folder(path) || name.value) === of
  );
  return c ? css(c[1]) : hue(of);
}
