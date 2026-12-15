import { pick } from "@/shared/lib/seg.ts";

/**
 * One change, three ways to read it (Grouped.astro): the seg shows one view, A to Z, by flow or the agent's tour, and nothing moves
 * by itself. The flow is the review's own (review.ts). A check is the change's, as the app's are, so it counts in all three: A to
 * Z's check and the tour's Mark reviewed press the flow's own check, and each view shows what the flow holds; the doc's change, which
 * the flow lays out as its tree, is kept here. The tour walks a step at a time, as the app's Wizard does: Back, and Mark reviewed,
 * next, which checks the step's change and opens the next; any step opens from the list.
 */
const bind = (box: HTMLElement) => {
  const flow = box.querySelector<HTMLElement>('[data-view="flow"]');
  const az = [...box.querySelectorAll<HTMLElement>("[data-az-check]")];
  const views = [...box.querySelectorAll<HTMLElement>("[data-step]")];
  const list = [...box.querySelectorAll<HTMLElement>("[data-go]")];
  const back = box.querySelector<HTMLButtonElement>("[data-back]");
  const next = box.querySelector<HTMLButtonElement>("[data-next]");
  const label = next?.querySelector<HTMLElement>("[data-next-label]");
  const said = label?.textContent ?? "";
  const count = box.querySelector<HTMLElement>("[data-tour-done]");
  const ring = box.querySelector<SVGCircleElement>("[data-tour-ring]");
  // The parts the flow doesn't lay out as a change: the doc's
  const own = new Set<string>();
  let at = 0;

  const changeOf = (id: string) =>
    flow?.querySelector<HTMLElement>(`[data-change="${id}"]`);
  const isDone = (id: string) => {
    const change = changeOf(id);
    return change ? change.classList.contains("done") : own.has(id);
  };
  const setDone = (id: string, done: boolean) => {
    if (isDone(id) === done) {
      return;
    }
    const change = changeOf(id);
    if (change) {
      change.querySelector<HTMLElement>("[data-check-change]")?.click();
    } else if (done) {
      own.add(id);
    } else {
      own.delete(id);
    }
  };

  /** Each view as the checks stand: A to Z's checks, the tour's steps, its count and ring. */
  const sync = () => {
    for (const check of az) {
      const done = isDone(check.dataset.azCheck ?? "");
      check.classList.toggle("done", done);
      check.classList.toggle("todo", !done);
      check.setAttribute("aria-pressed", String(done));
      check.closest(".gp-part")?.classList.toggle("done", done);
    }
    let done = 0;
    for (const [i, item] of list.entries()) {
      const on = isDone(item.dataset.part ?? "");
      done += on ? 1 : 0;
      item.classList.toggle("done", on);
      if (i === at) {
        item.setAttribute("aria-current", "step");
      } else {
        item.removeAttribute("aria-current");
      }
    }
    if (count) {
      count.textContent = String(done);
    }
    ring?.setAttribute(
      "stroke-dashoffset",
      String(62.83 * (1 - done / Math.max(1, list.length)))
    );
  };

  const go = (step: number) => {
    at = step;
    for (const [i, view] of views.entries()) {
      view.hidden = i !== at;
    }
    if (back) {
      back.disabled = at === 0;
    }
    if (label) {
      label.textContent =
        at === views.length - 1 ? (next?.dataset.last ?? said) : said;
    }
  };

  // After the flow's own handlers, which this box's listener follows as the press bubbles up
  box.addEventListener("click", (event) => {
    const target = event.target as Element;
    const check = target.closest<HTMLElement>("[data-az-check]");
    const to = target.closest<HTMLElement>("[data-go]");
    if (check) {
      const id = check.dataset.azCheck ?? "";
      setDone(id, !isDone(id));
    } else if (to) {
      go(Number(to.dataset.go));
    } else if (target.closest("[data-back]")) {
      go(Math.max(0, at - 1));
    } else if (target.closest("[data-next]")) {
      setDone(views[at]?.dataset.part ?? "", true);
      go(Math.min(views.length - 1, at + 1));
    }
    sync();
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
  bind(box);
}
