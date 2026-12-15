import { useEffect, useLayoutEffect, useRef } from "preact/hooks";

import { toast } from "../store";
import { inField, which } from "./keys";
import { covered } from "./Modal";
import { resizeDrag } from "./scroll";
import { sideWidth, store as kept, zoomOf } from "./util";

/** Each side panel's least and most width in pixels, by its name: what its line, dragged or moved by the keys, keeps it within. */
const SIDES = {
  // Review's and Diff's changed files
  files: [180, 640],
  // The atlases' side: the PRs', the docs' list, a doc read there
  prs: [260, 900],
  docs: [260, 900],
  doc: [360, 1100],
  // Files' outline and history beside a file
  outline: [180, 640],
} as const;

/**
 * A side panel's inner edge, a line to drag as Review's tree's is (shared/scroll.ts#resizeDrag), drawn just before the panel, at
 * the right of the box that holds them both: its width set on that box as --side-w, which the stylesheet reads where the window is
 * wide enough to show the panel beside, kept in this browser by the panel's name; a double click puts it back. With `keys`, where
 * W and S walk the panel's list, Shift and ← or → move it a step, as they move Review's tree's line (ADR-096).
 */
export function SideLine({
  name,
  keys = false,
}: {
  name: keyof typeof SIDES;
  keys?: boolean;
}) {
  const line = useRef<HTMLDivElement>(null);
  const kept$ = `treefy:side-${name}`;
  const [min, max] = SIDES[name];
  const put = (w: number | null) => {
    const box = line.current?.parentElement;
    if (w === null) {
      box?.style.removeProperty("--side-w");
    } else {
      box?.style.setProperty("--side-w", `${w}px`);
    }
  };
  useLayoutEffect(() => {
    const box = line.current?.parentElement;
    put(kept.get<number | null>(kept$, null));
    return () => box?.style.removeProperty("--side-w");
  }, [kept$]);
  const keep = (w: number | null) => (put(w), kept.set(kept$, w));
  // Shift and ← move the line left, the panel wider; Shift and → right, narrower; at either end, it says so
  useEffect(() => {
    if (!keys) {
      return;
    }
    const step = (e: KeyboardEvent) => {
      const k = which(e, ["narrower", "wider"]);
      const panel = line.current?.nextElementSibling;
      // Only while the panel shows beside: a narrow window lays it over the map, its width its own
      if (!k || inField(e) || covered() || !line.current?.offsetParent) {
        return;
      }
      e.preventDefault();
      const now = (panel?.getBoundingClientRect().width ?? 0) / zoomOf();
      const w = sideWidth(now + (k === "narrower" ? 48 : -48), min, max);
      if (Math.abs(w - now) < 1) {
        toast(
          `The panel is as ${k === "narrower" ? "wide" : "narrow"} as it goes`,
          "edge"
        );
      } else {
        keep(w);
      }
    };
    document.addEventListener("keydown", step);
    return () => document.removeEventListener("keydown", step);
  }, [keys, kept$]);
  // A drag sets the width alone, kept once it ends; the panel's right edge is the box's
  const drag = (e: PointerEvent) => {
    const box = line.current?.parentElement;
    if (!box) {
      return;
    }
    const right = box.getBoundingClientRect().right;
    const z = zoomOf();
    let w: number | undefined;
    resizeDrag(e, {
      move: (mv) => put((w = sideWidth((right - mv.clientX) / z, min, max))),
      end: () => w !== undefined && keep(w),
      reset: () => keep(null),
    });
  };
  return (
    <div
      ref={line}
      class="sideline"
      onPointerDown={drag}
      title="Drag to resize; a double click puts it back"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the panel"
    />
  );
}
