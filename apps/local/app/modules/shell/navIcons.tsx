import type { ComponentChildren } from "preact";

import { still } from "../../shared/still";
import type { Tab } from "../../store";

/**
 * The tabs' icons, each drawn in parts that move by what its page is (ADR-171, nav-icons.css): at rest they are the icons they were. A `pathLength`
 * of 1 on a stroke lets it be drawn from its start whatever its length.
 */
const PARTS: Record<Tab, ComponentChildren> = {
  // A wave passes
  overview: <path class="ni-draw" pathLength={1} d="M3 12h4l3-8 4 16 3-8h4" />,
  // Its columns are laid out, one after another
  review: (
    <>
      <path
        class="ni-col"
        d="M9 4H5.5A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20H9"
      />
      <path class="ni-col" d="M9 4v16M9 4h6M9 20h6" />
      <path
        class="ni-col"
        d="M15 4v16M15 4h3.5A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5H15"
      />
    </>
  ),
  // The wand is flicked, and its sparks come off it
  wizard: (
    <>
      <path class="ni-wave" d="m4 20 11-11" />
      <path class="ni-spark" d="M14 4v3M19 9h-3M17.5 5.5l-1.5 1.5" />
      <path
        class="ni-spark"
        d="M10 4l.6 1.4L12 6l-1.4.6L10 8l-.6-1.4L8 6l1.4-.6z"
      />
      <path
        class="ni-spark"
        d="M19 14l.6 1.4 1.4.6-1.4.6L19 18l-.6-1.4L17 16l1.4-.6z"
      />
    </>
  ),
  // The plus is drawn, then the minus
  diff: (
    <>
      <path class="ni-draw" pathLength={1} d="M12 4v10" />
      <path class="ni-draw" pathLength={1} d="M7 9h10" />
      <path class="ni-draw" pathLength={1} d="M7 19h10" />
    </>
  ),
  // A node grows into a branch
  prs: (
    <>
      <circle class="ni-node" cx="6" cy="19" r="2.2" />
      <path class="ni-draw" pathLength={1} d="M6 16.8V7.2" />
      <circle class="ni-node" cx="6" cy="5" r="2.2" />
      <path class="ni-draw" pathLength={1} d="M6.8 17.2c5.2-4 11.2-3 11.2-8" />
      <circle class="ni-node" cx="18" cy="7" r="2.2" />
    </>
  ),
  // From the middle to the edges
  files: (
    <>
      <path class="ni-slash" d="m13.5 4-3 16" />
      <path class="ni-edge" d="m8 7-5 5 5 5" />
      <path class="ni-edge" d="m16 7 5 5-5 5" />
    </>
  ),
  // The eye blinks
  docs: (
    <g transform="rotate(-24 12 12)">
      <g class="ni-lids">
        <ellipse cx="12" cy="12" rx="9.5" ry="4.2" />
        <circle cx="12" cy="12" r="2.6" />
      </g>
      <circle
        class="ni-glint"
        cx="20.55"
        cy="10.99"
        r="1.4"
        fill="currentColor"
        stroke="none"
      />
    </g>
  ),
};

export const NavIcon = ({ of }: { of: Tab }) => (
  <svg
    data-of={of}
    class="nav-i"
    width={15}
    height={15}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {PARTS[of]}
  </svg>
);

/** Plays a tab's icon as the pointer comes onto it: once, to its end though the pointer leaves, and never with Reduce motion. */
export function playIcon(tab: Element) {
  const icon = tab.querySelector(".nav-i");
  if (!icon || still() || icon.classList.contains("play")) {
    return;
  }
  icon.classList.add("play");
  void Promise.allSettled(
    icon.getAnimations({ subtree: true }).map((a) => a.finished)
  ).then(() => icon.classList.remove("play"));
}
