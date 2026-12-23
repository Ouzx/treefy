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
  // Overview's right column
  overview: [280, 640],
  // At the left of what they serve: Files' tree and search, the Wizard's steps
  tree: [200, 640, "left"],
  steps: [240, 560, "left"],
} as const satisfies Record<string, [min: number, max: number, at?: "left"]>;

/**
 * A side panel's inner edge, a line to drag as Review's tree's is (shared/scroll.ts#resizeDrag), drawn just before the panel, at
 * the right of the box that holds them both, or just after one at its left: its width set on that box as --side-w, or --side-l at the
 * left, which the stylesheet reads where the window is wide enough to show the panel beside, kept in this browser by the panel's name;
 * a double click puts it back. With `keys`, Shift and ← or → move it a step, as they move Review's tree's line (ADR-096): one line a
 * page, its main one; a page's other line, keys `inside`, takes them while the focus is in its own panel (ADR-140).
 */
export function SideLine({
  name,
  keys = false,
}: {
  name: keyof typeof SIDES;
  keys?: boolean | "inside";
}) {
  const line = useRef<HTMLDivElement>(null);
  const kept$ = `treefy:side-${name}`;
  const [min, max, at] = SIDES[name] as [number, number, "left"?];
  const prop = at ? "--side-l" : "--side-w";
  const put = (w: number | null) => {
    const box = line.current?.parentElement;
    if (w === null) {
      box?.style.removeProperty(prop);
    } else {
      box?.style.setProperty(prop, `${w}px`);
    }
  };
  useLayoutEffect(() => {
    const box = line.current?.parentElement;
    put(kept.get<number | null>(kept$, null));
    return () => box?.style.removeProperty(prop);
  }, [kept$]);
  const keep = (w: number | null) => (put(w), kept.set(kept$, w));
  // Shift and ← move the line left, Shift and → right, the panel wider or narrower by the side it's on; at either end, it says so
  useEffect(() => {
    if (!keys) {
      return;
    }
    const step = (e: KeyboardEvent) => {
      const k = which(e, ["narrower", "wider"]);
      const el = line.current;
      const panel = at ? el?.previousElementSibling : el?.nextElementSibling;
      const inside = document.querySelector(
        ".sideline[data-line=inside] + :focus-within"
      );
      // Only while the panel shows beside: a narrow window lays it over the map, its width its own
      if (
        !k ||
        inField(e) ||
        covered() ||
        !el?.offsetParent ||
        (keys === "inside" ? inside !== panel : inside)
      ) {
        return;
      }
      e.preventDefault();
      const now = (panel?.getBoundingClientRect().width ?? 0) / zoomOf();
      const grow = (k === "wider") === !!at;
      const w = sideWidth(now + (grow ? 48 : -48), min, max);
      if (Math.abs(w - now) < 1) {
        toast(`The panel is as ${grow ? "wide" : "narrow"} as it goes`, "edge");
      } else {
        keep(w);
      }
    };
    document.addEventListener("keydown", step);
    return () => document.removeEventListener("keydown", step);
  }, [keys, kept$]);
  // A drag sets the width alone, kept once it ends; the panel's outer edge is the box's
  const drag = (e: PointerEvent) => {
    const box = line.current?.parentElement;
    if (!box) {
      return;
    }
    const { left, right } = box.getBoundingClientRect();
    const z = zoomOf();
    let w: number | undefined;
    resizeDrag(e, {
      move: (mv) =>
        put(
          (w = sideWidth(
            (at ? mv.clientX - left : right - mv.clientX) / z,
            min,
            max
          ))
        ),
      end: () => w !== undefined && keep(w),
      reset: () => keep(null),
    });
  };
  return (
    <div
      ref={line}
      class={`sideline ${at ?? ""}`}
      data-line={keys === "inside" ? keys : undefined}
      onPointerDown={drag}
      title="Drag to resize; a double click puts it back"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the panel"
    />
  );
}
