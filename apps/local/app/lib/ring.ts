/**
 * The focus ring shows only on what a key moved focus to: Tab, or W and S walking a list, whose ring is then the selection's look.
 * A click's focus shows none, nor does a shortcut pressed after it, nor focus a script moves later, as a dialog opening on its field.
 * The root carries `kb` while it shows; the stylesheet draws the ring under it.
 */
export function watchRing(doc: Document) {
  let key = false;
  const root = doc.documentElement;
  doc.addEventListener(
    "keydown",
    () => ((key = true), setTimeout(() => (key = false), 0)),
    true
  );
  doc.addEventListener("focusin", () => root.classList.toggle("kb", key), true);
  doc.addEventListener(
    "pointerdown",
    () => root.classList.remove("kb", "keyed"),
    true
  );
  // `keyed` from a key that isn't Shift, Ctrl, Alt or Meta alone until the pointer presses: the side the keys are on shows meanwhile
  doc.addEventListener(
    "keydown",
    (e) =>
      /^(Shift|Control|Alt|Meta)$/.test(e.key) || root.classList.add("keyed"),
    true
  );
}
