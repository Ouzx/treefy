/**
 * A pill that slides to the picked one of a row's items, as the web app's segmented controls and tabs draw it
 * (apps/local/app/shared/bits.tsx#useSlide): the place and size of the item set on the box as --x and --w, again when the box resizes.
 * The box eases them from the frame after its first place on (data-slid), so a page never opens with a slide.
 */
const PICKED = "[aria-pressed='true'], [aria-current='true']";
const watched = new WeakSet<HTMLElement>();

const place = (box: HTMLElement, item: HTMLElement | null) => {
  box.style.setProperty("--x", `${item?.offsetLeft ?? 0}px`);
  box.style.setProperty("--w", `${item?.offsetWidth ?? 0}px`);
};

export const slide = (box: HTMLElement, item: HTMLElement | null): void => {
  place(box, item);
  if (!watched.has(box)) {
    watched.add(box);
    // A frame later, so the new place never resizes what is being observed within the same frame.
    new ResizeObserver(() =>
      requestAnimationFrame(() =>
        place(box, box.querySelector<HTMLElement>(PICKED))
      )
    ).observe(box);
  }
  requestAnimationFrame(() => box.toggleAttribute("data-slid", true));
};

/** Picks one button of a segmented control: pressed, its siblings not, the pill sliding to it. */
export const pick = (box: HTMLElement, button: HTMLElement): void => {
  for (const other of box.querySelectorAll("button")) {
    other.setAttribute("aria-pressed", String(other === button));
  }
  slide(box, button);
};
