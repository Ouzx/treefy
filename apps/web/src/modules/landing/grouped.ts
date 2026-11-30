import { pick } from "@/shared/lib/seg.ts";

/**
 * One change, three ways to read it (Grouped.astro): the seg shows one view, A to Z, by flow or the agent's tour, and nothing moves
 * by itself. The flow is the review's own (review.ts). The tour walks a step at a time, as the app's Wizard does: Back, and Mark
 * reviewed, next, which checks the step off and opens the next; any step opens from the list.
 */
const tour = (box: HTMLElement) => {
  const views = [...box.querySelectorAll<HTMLElement>("[data-step]")];
  const list = [...box.querySelectorAll<HTMLElement>("[data-go]")];
  const back = box.querySelector<HTMLButtonElement>("[data-back]");
  const next = box.querySelector<HTMLButtonElement>("[data-next]");
  const label = next?.querySelector<HTMLElement>("[data-next-label]");
  const said = label?.textContent ?? "";
  const count = box.querySelector<HTMLElement>("[data-tour-done]");
  const ring = box.querySelector<SVGCircleElement>("[data-tour-ring]");
  const done = new Set<number>();
  let at = 0;

  const go = (step: number) => {
    at = step;
    for (const [i, view] of views.entries()) {
      view.hidden = i !== at;
    }
    for (const [i, item] of list.entries()) {
      if (i === at) {
        item.setAttribute("aria-current", "step");
      } else {
        item.removeAttribute("aria-current");
      }
      item.classList.toggle("done", done.has(i));
    }
    if (back) {
      back.disabled = at === 0;
    }
    if (label) {
      label.textContent =
        at === views.length - 1 ? (next?.dataset.last ?? said) : said;
    }
    if (count) {
      count.textContent = String(done.size);
    }
    ring?.setAttribute(
      "stroke-dashoffset",
      String(62.83 * (1 - done.size / views.length))
    );
  };

  box.addEventListener("click", (event) => {
    const target = event.target as Element;
    const to = target.closest<HTMLElement>("[data-go]");
    if (to) {
      go(Number(to.dataset.go));
    } else if (target.closest("[data-back]")) {
      go(Math.max(0, at - 1));
    } else if (target.closest("[data-next]")) {
      done.add(at);
      go(Math.min(views.length - 1, at + 1));
    }
  });
};

for (const box of document.querySelectorAll<HTMLElement>("[data-grouped]")) {
  const seg = box.querySelector<HTMLElement>("[data-gp-seg]");
  const shown = seg?.querySelector<HTMLElement>("[aria-pressed='true']");
  if (seg && shown) {
    pick(seg, shown);
  }
  seg?.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>(
      "[data-mode]"
    );
    const mode = button?.dataset.mode;
    if (!(button && mode)) {
      return;
    }
    pick(seg, button);
    box.dataset.mode = mode;
    for (const view of box.querySelectorAll<HTMLElement>("[data-view]")) {
      view.hidden = view.dataset.view !== mode;
    }
  });
  const tourBox = box.querySelector<HTMLElement>("[data-tour]");
  if (tourBox) {
    tour(tourBox);
  }
}
