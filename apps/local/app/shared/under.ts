import { zoomOf } from "./util";

/** The room kept between what floats and what it's for, and the window's edge. */
const GAP = 8;

/** Where something of a size floats for a box on screen: under it and centered on it, else over it, kept in the window; in the page's own pixels, as the app's size zooms it. */
export function under(
  box: Pick<DOMRect, "x" | "y" | "width" | "height">,
  { w, h }: { w: number; h: number }
) {
  const z = zoomOf();
  const [vw, vh] = [innerWidth / z, innerHeight / z];
  const foot = (box.y + box.height) / z + GAP;
  const mid = (box.x + box.width / 2) / z;
  return {
    left: Math.max(GAP, Math.min(mid - w / 2, vw - w - GAP)),
    top: foot + h <= vh - GAP ? foot : Math.max(GAP, box.y / z - GAP - h),
  };
}
