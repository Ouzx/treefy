/** Where the pointer is in a box, 0 to 1 each way, set on it as --mx and --my too: what its light is drawn round (page.css). */
export function lightAt(
  box: HTMLElement,
  { clientX, clientY }: Pick<PointerEvent, "clientX" | "clientY">
) {
  const r = box.getBoundingClientRect();
  const at = {
    x: (clientX - r.left) / r.width,
    y: (clientY - r.top) / r.height,
  };
  box.style.setProperty("--mx", `${at.x * 100}%`);
  box.style.setProperty("--my", `${at.y * 100}%`);
  return at;
}
