/**
 * A pill that slides to the picked one of a row's items, as the web app's segmented controls and tabs draw it
 * (apps/local/app/ui/bits.tsx#useSlide): the place and size of `item` set on the box as --x and --w, again as the box resizes.
 * The box eases them from the frame after its first place on (data-slid), so a page never opens with a slide.
 */
export const slide = (box: HTMLElement, item: HTMLElement | null): void => {
  const place = () => {
    box.style.setProperty("--x", `${item?.offsetLeft ?? 0}px`);
    box.style.setProperty("--w", `${item?.offsetWidth ?? 0}px`);
  };
  place();
  if (!box.dataset.watched) {
    box.dataset.watched = "";
    new ResizeObserver(() =>
      slide(
        box,
        box.querySelector<HTMLElement>(
          "[aria-pressed='true'], [aria-current='true']"
        )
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
