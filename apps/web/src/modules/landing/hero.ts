/**
 * The hero's grid, lit by the pointer (treefy.css's .hero::before): plain until a mouse moves over it, then a faint grid shows around
 * the pointer and fades as it leaves. A frame at most per move; touch and a pen leave it plain.
 */
for (const hero of document.querySelectorAll<HTMLElement>(".hero")) {
  let at: PointerEvent | undefined;
  const place = () => {
    if (!at) {
      return;
    }
    const box = hero.getBoundingClientRect();
    hero.style.setProperty("--gx", `${at.clientX - box.left}px`);
    hero.style.setProperty("--gy", `${at.clientY - box.top}px`);
    at = undefined;
  };
  hero.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse") {
        return;
      }
      if (!at) {
        requestAnimationFrame(place);
      }
      at = event;
      hero.classList.add("lit");
    },
    { passive: true }
  );
  hero.addEventListener("pointerleave", () => hero.classList.remove("lit"));
}
