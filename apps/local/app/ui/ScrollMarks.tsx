import { useLayoutEffect, useRef, useState } from "preact/hooks";

/**
 * Where a file's matches are, on its pane's scrollbar, as VS Code and Chrome mark them: a mark at each one's place among the
 * file's `total` lines, as tall as its lines, `lit` the one picked; pressing one scrolls there. The track lies over the scrollbar
 * of the scroller right before it, as wide, and takes no press but on a mark, so the scrollbar's own still work.
 */
export function ScrollMarks({
  total,
  marks,
  lit,
  onGo,
}: {
  total: number;
  /** Each match's first and last line. */
  marks: readonly (readonly [number, number])[];
  lit?: number;
  onGo: (line: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  // As wide as the scrollbar it lies on; overlay scrollbars take no room, so a thin track then
  const [wide, setWide] = useState(8);
  useLayoutEffect(() => {
    const pane = track.current?.previousElementSibling as HTMLElement | null;
    if (pane) {
      setWide(
        Math.max(6, pane.offsetWidth - pane.clientWidth - pane.clientLeft * 2)
      );
    }
  }, [total]);
  const pct = (n: number) => `${(n / Math.max(1, total)) * 100}%`;
  return (
    <div
      ref={track}
      class="smarks"
      style={{ width: `${wide}px` }}
      aria-hidden="true"
    >
      {marks.map(([a, b]) => (
        <button
          type="button"
          key={a}
          tabIndex={-1}
          class={`smk ${lit !== undefined && lit >= a && lit <= b ? "on" : ""}`}
          style={{ top: pct(a - 1), height: `max(3px, ${pct(b - a + 1)})` }}
          title={a === b ? `Line ${a}` : `Lines ${a}–${b}`}
          onClick={() => onGo(a)}
        />
      ))}
    </div>
  );
}
