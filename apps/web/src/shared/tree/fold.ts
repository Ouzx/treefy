/**
 * Folding, as the web app's trees fold: pressing a node with children (or Enter or Space on it) eases them shut, its dot ringed,
 * and open again. In a tree whose rows are picked by a press (`picks`, the review's), only the dot folds. Rows are flat, so a node's children are the rows after it that sit deeper; a child folded on its own stays shut.
 */
const depthOf = (row: HTMLElement) => Number(row.dataset.depth);

/** Folds a row's children shut, or opens them again. */
export const toggle = (row: HTMLElement): void => {
  const open = row.getAttribute("aria-expanded") !== "true";
  row.setAttribute("aria-expanded", String(open));
  row.classList.toggle("shut", !open);
  const depth = depthOf(row);
  let shutBelow = Number.POSITIVE_INFINITY;
  for (
    let next = row.nextElementSibling as HTMLElement | null;
    next && depthOf(next) > depth;
    next = next.nextElementSibling as HTMLElement | null
  ) {
    const d = depthOf(next);
    if (d <= shutBelow) {
      shutBelow = Number.POSITIVE_INFINITY;
    }
    const hidden = !open || d > shutBelow;
    next.classList.toggle("gone", hidden);
    next.inert = hidden;
    if (open && next.classList.contains("shut") && d < shutBelow) {
      shutBelow = d;
    }
  }
};

// A still tree (the hero's) folds only as its own script says
for (const tree of document.querySelectorAll<HTMLElement>(
  ".ftree.folds:not(.still)"
)) {
  tree.addEventListener("click", (event) => {
    const target = event.target as Element;
    const row = target.closest<HTMLElement>("[aria-expanded]");
    if (tree.classList.contains("picks") && !target.closest(".tm")) {
      return;
    }
    if (row && tree.contains(row)) {
      toggle(row);
    }
  });
  tree.addEventListener("keydown", (event) => {
    const row = event.target as HTMLElement;
    if (
      (event.key === "Enter" || event.key === " ") &&
      row.hasAttribute("aria-expanded") &&
      !tree.classList.contains("picks")
    ) {
      event.preventDefault();
      toggle(row);
    }
  });
}
