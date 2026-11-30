/**
 * The page's rail: each part's dot is checked as you pass it, once its title has come up past the middle of the window, read as
 * the app checks a node once its changes are reviewed. Only passing checks a dot: the parts above where the page opens (a link to
 * a part, a reload halfway down) start unchecked. A dot is a button too: a press checks or unchecks it, and from then on it is the
 * visitor's alone.
 */
const set = (node: HTMLElement, read: boolean) => {
  const dot = node.querySelector<HTMLElement>(".tm");
  dot?.classList.toggle("done", read);
  dot?.setAttribute("aria-pressed", String(read));
};

const reported = new WeakSet<Element>();
const watch = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const node = entry.target as HTMLElement;
      const first = !reported.has(node);
      reported.add(node);
      // Its first report is where the page opened: only the part in the window's upper half counts as read
      const above = !first && entry.boundingClientRect.bottom < 0;
      if (entry.isIntersecting || above) {
        set(node, true);
        watch.unobserve(node);
      }
    }
  },
  { rootMargin: "0px 0px -55% 0px" }
);

for (const node of document.querySelectorAll<HTMLElement>("[data-rail]")) {
  watch.observe(node);
  node.querySelector(".tm")?.addEventListener("click", () => {
    watch.unobserve(node);
    set(node, node.querySelector(".tm.done") === null);
  });
}
