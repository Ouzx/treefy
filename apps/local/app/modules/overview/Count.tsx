import { useLayoutEffect, useRef } from "preact/hooks";

import { still } from "../../shared/scroll";
import { name } from "../../store";

/** What each number said last, by the project's name and its own: one seen before never counts up again. */
const said = new Map<string, number>();
const MS = 700;

/** A number that counts up the first time it's seen, and on from what it was as it changes; there at once with less motion asked for. */
export function Count({ of, n }: { of: string; n: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const key = `${name.value}:${of}`;
  // The words are set by hand alone: Preact draws the span and never looks in it
  useLayoutEffect(() => {
    const el = box.current!;
    const from = said.get(key) ?? 0;
    const say = (v: number) => (el.textContent = v.toLocaleString());
    said.set(key, n);
    if (from === n || still()) {
      say(n);
      return;
    }
    let frame = 0;
    let t0: number | undefined;
    const step = (now: number) => {
      t0 ??= now;
      const k = Math.min(1, (now - t0) / MS);
      say(Math.round(from + (n - from) * (1 - (1 - k) ** 4)));
      if (k < 1) {
        frame = requestAnimationFrame(step);
      }
    };
    say(from);
    frame = requestAnimationFrame(step);
    return () => (cancelAnimationFrame(frame), say(n));
  }, [key, n]);
  return <span ref={box} />;
}
