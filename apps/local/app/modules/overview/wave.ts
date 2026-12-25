/** The room over the busiest day and under a quiet one, in the wave's own hundred of height. */
const [TOP, LOW] = [6, 97];
/** What the busiest day is taken for at least, so days of one commit aren't a wall at the top. */
const BUSY = 4;

/**
 * A line through the days' commits, one a unit across, as a path: each turn eased, never past a day's own height. Their square roots, so
 * one busy day leaves the others in sight.
 */
export function wave(days: readonly number[]) {
  const most = Math.sqrt(Math.max(BUSY, ...days));
  const y = (n: number) =>
    Math.round((LOW - (Math.sqrt(n) / most) * (LOW - TOP)) * 10) / 10;
  return days
    .map((n, i) =>
      i
        ? `C${i - 0.5} ${y(days[i - 1]!)} ${i - 0.5} ${y(n)} ${i} ${y(n)}`
        : `M0 ${y(n)}`
    )
    .join("");
}
