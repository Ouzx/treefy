/**
 * Glass (treefy.css's .glass), on this page.
 *
 * It answers the pointer: over a glass surface, a soft light follows it, and the edge nearest it lights (drawn from --mx and --my,
 * the pointer's place in the surface). A frame at most per move; nothing runs while the pointer is elsewhere, or for touch.
 *
 * It blurs only where frames keep up. A blurred backdrop is cheap on a graphics card and dear where the browser draws in software
 * (Firefox on Linux often does): there, glass over the hero's moving stage drops the page to a few frames a second. So once the
 * page has loaded, a moment of its frames is timed once the stage plays (a page opened lower down waits for it), and when they
 * run long the page takes `lite` glass: solid, unblurred, every motion kept.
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

/** How long frames may run, at the middle of a sample, before the glass stops blurring: a 60 Hz frame and a little. */
const LONG = 22;
const SAMPLE = 1500;

const time = () => {
  const gaps: number[] = [];
  let last = 0;
  let end = 0;
  const tick = (now: number) => {
    // A tab hidden while the sample runs measures nothing: frames wait there, so one gap would read as slow
    if (document.hidden) {
      return;
    }
    gaps.push(now - last);
    last = now;
    if (now < end) {
      requestAnimationFrame(tick);
      return;
    }
    const middle = gaps.toSorted((a, b) => a - b)[Math.floor(gaps.length / 2)];
    if ((middle ?? 0) > LONG) {
      document.documentElement.classList.add("lite");
    }
  };
  // The sample starts at the first frame, not the timer: a page opened in a background tab gets none until it is shown
  requestAnimationFrame((first) => {
    last = first;
    end = first + SAMPLE;
    requestAnimationFrame(tick);
  });
};

// The stage marks itself paused while out of view or in a hidden tab (stage.ts); frames timed then say nothing of it playing
addEventListener(
  "load",
  () => {
    const stage = document.querySelector<HTMLElement>("[data-stage]");
    if (!stage) {
      return;
    }
    const begin = () => {
      if (Object.hasOwn(stage.dataset, "paused")) {
        return false;
      }
      setTimeout(time, 700);
      return true;
    };
    if (!begin()) {
      const watch = new MutationObserver(() => begin() && watch.disconnect());
      watch.observe(stage, { attributeFilter: ["data-paused"] });
    }
  },
  { once: true }
);
