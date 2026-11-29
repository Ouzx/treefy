/**
 * The page's rail: each part's dot is checked once its title has gone up past the middle of the window, read as the app checks a
 * node once its changes are reviewed. A check stays; scrolling back up doesn't take it back.
 */
const watch = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting || entry.boundingClientRect.top < 0) {
        const node = entry.target as HTMLElement;
        node.classList.add("read");
        node.querySelector(".tm")?.classList.add("done");
        watch.unobserve(node);
      }
    }
  },
  { rootMargin: "0px 0px -55% 0px" }
);
for (const node of document.querySelectorAll("[data-rail]")) {
  watch.observe(node);
}
