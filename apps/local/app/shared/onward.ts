import { signal } from "@preact/signals";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

/** What's left to check around a place, in the order it's read. */
export interface Around<T> {
  above: T[];
  below: T[];
}

/** What's left in a list on each side of a place in it: `at` its index, or between two for a place that's not in it. */
export const around = <T>(
  list: readonly T[],
  at: number,
  left: (x: T) => boolean
): Around<T> => ({
  above: list.filter((x, i) => i < at && left(x)),
  below: list.filter((x, i) => i > at && left(x)),
});
/** Where a check by a key goes on to: the nearest left the way you read, never back the other way (ADR-171). */
export const onward = <T>({ above, below }: Around<T>, down: boolean) =>
  down ? below[0] : above.at(-1);

/** What a check left behind, said in the corner till you go there or it's checked: how many, on which side, and the way there. */
export const leftOver = signal<
  { n: number; up: boolean; go: () => void } | undefined
>(undefined);

/**
 * Says what's left the other way once a check finds none on the way you read: what it gives is told the place checked, and it stands
 * while the pick stays, counted again as you check. `find` says what's left around a place, `go` goes to the first of it.
 */
export function useLeft<P, T>(
  pick: unknown,
  find: (at: P) => Around<T>,
  go: (to: T) => void
) {
  const [stuck, stick] = useState<{ at: P; down: boolean }>();
  // The pick it stands by is the one drawn with it: a press beside a card's check picks the card and checks it at once
  const by = useRef<{ stuck: typeof stuck; pick: unknown } | undefined>(
    undefined
  );
  if (by.current?.stuck !== stuck) {
    by.current = { stuck, pick };
  }
  const go1 = useRef(go);
  go1.current = go;
  useLayoutEffect(() => {
    const at = by.current?.pick === pick ? stuck : undefined;
    const { above, below } = at ? find(at.at) : { above: [], below: [] };
    // What's left on the way you read is where the next check goes
    const list =
      at && !(at.down ? below : above).length ? [...above, ...below] : [];
    const up = above.length > 0;
    const was = leftOver.peek();
    if (!list.length) {
      if (was) {
        leftOver.value = undefined;
      }
    } else if (was?.n !== list.length || was.up !== up) {
      leftOver.value = {
        n: list.length,
        up,
        go: () => (stick(undefined), go1.current(list[0]!)),
      };
    }
  });
  useLayoutEffect(() => () => void (leftOver.value = undefined), []);
  return (at: P, down = true) => stick({ at, down });
}
