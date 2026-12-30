/** The room over the busiest day and under a quiet one, in the wave's own hundred of height. */
const [TOP, LOW] = [6, 97];
/** What the busiest day is taken for at least, so days of one commit aren't a wall at the top. */
const BUSY = 4;

const near = (n: number) => Math.round(n * 10) / 10;
/** How tall each day stands: the square roots of its commits, so one busy day leaves the others in sight. */
const tall = (days: readonly number[]) => {
  const most = Math.sqrt(Math.max(BUSY, ...days));
  return days.map((n) => (Math.sqrt(n) / most) * (LOW - TOP));
};
/** The way from a day's height to the next one's, each turn eased, never past a day's own height; so two lines that don't cross on a day never do. */
const to = (x: number, was: number, is: number, step = 1) =>
  `C${x - step / 2} ${was} ${x - step / 2} ${is} ${x} ${is}`;

/** A line through the days' commits, one a unit across, as a path. */
export function wave(days: readonly number[]) {
  const ys = tall(days).map((h) => near(LOW - h));
  return ys.map((y, i) => (i ? to(i, ys[i - 1]!, y) : `M0 ${y}`)).join("");
}

/** A repo's part of a workspace's wave: where it is among the ones given, its line's height each day, the line, and what it fills down to the next. */
export interface Band {
  at: number;
  ys: number[];
  line: string;
  fill: string;
}

/**
 * A workspace's wave: as tall as one repo's with all their commits, each day of it parted among the repos that made them, the one with
 * the most over the days at the foot. Parted by their square roots too, so a repo with one commit beside another's fifty is still seen.
 * They lie one on the other, so however many there are no line crosses another; one is drawn only by the days its repo saw a commit, and
 * a repo with none has no part.
 */
export function waves(repos: readonly (readonly number[])[]): Band[] {
  const sum = (days: readonly number[]) => days.reduce((a, b) => a + b, 0);
  const all = (repos[0] ?? []).map((_, d) => sum(repos.map((r) => r[d]!)));
  const high = tall(all);
  const roots = all.map((_, d) => sum(repos.map((r) => Math.sqrt(r[d]!))));
  const under = all.map(() => 0);
  let below: number[] | undefined;
  return repos
    .map((days, at) => ({ at, days, of: sum(days) }))
    .filter((r) => r.of)
    .sort((a, b) => b.of - a.of)
    .map(({ at, days }) => {
      const ys = days.map((n, d) => {
        under[d]! += Math.sqrt(n);
        return near(LOW - (roots[d] ? (under[d]! / roots[d]!) * high[d]! : 0));
      });
      let on = false;
      const line = days
        .map((n, d) => {
          const drawn = d > 0 && (n > 0 || days[d - 1]! > 0);
          const start = drawn && !on ? `M${d - 1} ${ys[d - 1]}` : "";
          on = drawn;
          return drawn ? start + to(d, ys[d - 1]!, ys[d]!) : "";
        })
        .join("");
      const last = ys.length - 1;
      const over = ys
        .map((y, d) => (d ? to(d, ys[d - 1]!, y) : `M0 ${y}`))
        .join("");
      const floor = below;
      const back = floor
        ? `V${floor[last]}${floor
            .map((_, k) => last - k)
            .slice(1)
            .map((d) => to(d, floor[d + 1]!, floor[d]!, -1))
            .join("")}Z`
        : "V100H0Z";
      below = ys;
      return { at, ys, line, fill: over + back };
    });
}
