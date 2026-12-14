/** The review session's panel size as dragged, within the window: at least 300 by 280, at most the window less a margin. */
export const fitSize = (
  w: number,
  h: number,
  win = { w: innerWidth, h: innerHeight }
) => ({
  w: Math.round(Math.max(300, Math.min(w, win.w - 32))),
  h: Math.round(Math.max(280, Math.min(h, win.h - 32))),
});
