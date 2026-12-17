import { pick } from "@/shared/lib/seg.ts";

/** The visitor's OS, as their browser names it; macOS when it says none of the three. */
const SYSTEMS = [
  ["windows", /Windows/u],
  ["linux", /Linux|X11|CrOS/u],
] as const;
const systemOf = (agent: string) =>
  SYSTEMS.find(
    ([, test]) => test.test(agent) && !/Android/u.test(agent)
  )?.[0] ?? "macos";

/*
 * Each OS switch on the page ([data-os-switch]): a control whose buttons name the systems each is for (data-os, one or more), and
 * the panels each shows (data-for: the systems a panel serves, one or more). The visitor's OS is picked first, on their side only:
 * the page itself is the same for everyone.
 */
// oxlint-disable-next-line react-doctor/no-unguarded-browser-global-at-module-scope -- a client script, imported only in the browser.
const mine = systemOf(navigator.userAgent);
for (const box of document.querySelectorAll<HTMLElement>("[data-os-switch]")) {
  const seg = box.querySelector<HTMLElement>("[data-os-seg]");
  if (!seg) {
    continue;
  }
  const show = (button: HTMLElement) => {
    pick(seg, button);
    for (const panel of box.querySelectorAll<HTMLElement>("[data-for]")) {
      const systems = new Set(button.dataset.os?.split(" "));
      panel.hidden = !panel.dataset.for
        ?.split(" ")
        .some((system) => systems.has(system));
    }
  };
  const first = [...seg.querySelectorAll<HTMLElement>("[data-os]")].find(
    (button) => button.dataset.os?.split(" ").includes(mine)
  );
  if (first) {
    show(first);
  }
  seg.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-os]");
    if (button) {
      show(button);
    }
  });
}
