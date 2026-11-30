import { pick } from "@/shared/lib/seg.ts";

/**
 * The core-idea section (Grouped.astro): one change's parts laid out A to Z, by flow, or on the agent's tour. Each item says its
 * place in each layout (data-az, data-flow, data-tour; none, it isn't in that one). A new layout puts the items in its order and
 * moves each on screen from where it was to where it goes (first, last, invert, play); the ones it brings in rise in. The first
 * time the section is well in view, it shows A to Z, then moves into the flow by itself, unless the visitor picked first; with less
 * motion asked for, it stays by flow.
 */
type Mode = "az" | "flow" | "tour";
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const bind = (box: HTMLElement) => {
  const seg = box.querySelector<HTMLElement>("[data-gp-seg]");
  const list = box.querySelector<HTMLElement>(".gp-list");
  if (!(seg && list)) {
    return;
  }
  const items = [...list.children] as HTMLElement[];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const lay = (mode: Mode, move: boolean) => {
    const first = new Map(
      items.map((item) => [item, item.getBoundingClientRect()])
    );
    const shown = new Set(items.filter((item) => !item.hidden));
    box.dataset.mode = mode;
    // The items moved in the page, not only on screen, so a screen reader reads them in the layout's order too
    const placed = items
      .filter((item) => item.dataset[mode] !== undefined)
      .toSorted((a, b) => Number(a.dataset[mode]) - Number(b.dataset[mode]));
    for (const item of items) {
      item.hidden = item.dataset[mode] === undefined;
    }
    list.append(...placed);
    const button = seg.querySelector<HTMLElement>(`[data-mode="${mode}"]`);
    if (button) {
      pick(seg, button);
    }
    if (!move || calm) {
      return;
    }
    for (const item of items) {
      if (item.hidden) {
        continue;
      }
      const from = first.get(item);
      const to = item.getBoundingClientRect();
      if (!(from && shown.has(item))) {
        item.animate(
          [
            { opacity: 0, transform: "translateY(0.5rem) scale(0.98)" },
            { opacity: 1, transform: "none" },
          ],
          { delay: 120, duration: 320, easing: EASE, fill: "backwards" }
        );
        continue;
      }
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (dx || dy) {
        item.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
          { duration: 520, easing: EASE }
        );
      }
    }
  };

  let touched = false;
  seg.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>(
      "[data-mode]"
    );
    const mode = button?.dataset.mode as Mode | undefined;
    if (!mode) {
      return;
    }
    touched = true;
    if (mode !== box.dataset.mode) {
      lay(mode, true);
    }
  });

  if (calm) {
    return;
  }
  // The first look: A to Z, then into the flow
  lay("az", false);
  const seen = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        seen.disconnect();
        setTimeout(() => {
          if (!touched) {
            lay("flow", true);
          }
        }, 900);
      }
    },
    { threshold: 0.55 }
  );
  seen.observe(list);
};

for (const box of document.querySelectorAll<HTMLElement>("[data-grouped]")) {
  bind(box);
}
