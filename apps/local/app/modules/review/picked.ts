import type { Commit } from "../../types";

/** The commits a pick names, as places in a branch's commits, first to last: one, or a range; none for all of them, or a pick of none here. */
export function picked(
  pick: string | undefined,
  base: string,
  list: readonly Commit[]
): [number, number] | undefined {
  if (!pick) {
    return undefined;
  }
  const at = (rev: string) => list.findIndex((c) => c.rev === rev);
  if (!pick.includes("..")) {
    return at(pick) < 0 ? undefined : [at(pick), at(pick)];
  }
  const [from, to] = [
    pick.slice(0, pick.indexOf("..")),
    pick.slice(pick.indexOf("..") + 2),
  ];
  const first = from === base ? 0 : at(from) + 1;
  return (first > 0 || from === base) && at(to) >= 0
    ? [first, at(to)]
    : undefined;
}

/** The pick a run of a branch's commits makes, a to b either way: one commit by itself, else from the one before the first (or the base) to the last. */
export const pickOf = (
  a: number,
  b: number,
  base: string,
  list: readonly Commit[]
) => {
  const [i, j] = [Math.min(a, b), Math.max(a, b)];
  return i === j
    ? list[i]!.rev
    : `${i ? list[i - 1]!.rev : base}..${list[j]!.rev}`;
};
