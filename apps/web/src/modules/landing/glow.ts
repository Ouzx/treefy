/**
 * Glass that answers the pointer: over a glass surface (.glass), a soft light follows it, and the edge nearest it lights (treefy.css
 * draws both from --mx and --my, the pointer's place in the surface). A frame at most per move; nothing runs while the pointer is
 * elsewhere, or for touch.
 */
let queued: PointerEvent | undefined;

const place = () => {
  const event = queued;
  queued = undefined;
  const glass = (event?.target as Element | null)?.closest<HTMLElement>(
    ".glass"
  );
  if (!(event && glass)) {
    return;
  }
  const box = glass.getBoundingClientRect();
  glass.style.setProperty("--mx", `${event.clientX - box.left}px`);
  glass.style.setProperty("--my", `${event.clientY - box.top}px`);
};

addEventListener(
  "pointermove",
  (event) => {
    if (event.pointerType !== "mouse") {
      return;
    }
    if (!queued) {
      requestAnimationFrame(place);
    }
    queued = event;
  },
  { passive: true }
);
