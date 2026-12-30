import type { JSX } from "preact";

import type { Pr } from "../types";
import { svgs } from "./charmed";
import { iconFor } from "./files";

type P = {
  size?: number;
  class?: string;
  /** As a state it only tells, which never plays. */
  still?: boolean;
};

/** How a part of an icon moves: which of its children, its frames, and when, for how long and by which of the look's eases it goes
 * from each to the next, but for a frame that names its own. */
export interface Move {
  on: number | readonly number[];
  frames: Keyframe[];
  ms?: number;
  at?: number;
  ease?: "smooth-out" | "in-out" | "spring";
}
/** The icons that move, by name, and the only controls one plays on, where it's a state elsewhere (shared/play.ts). */
export const MOVES = new Map<string, { moves: Move[]; only?: string }>();

/**
 * An icon, and its motion beside its drawing (ADR-171): what it does to what it's on, once, as the pointer comes onto its control
 * (shared/play.ts). It ends as it stands, so at rest it's the drawing alone. Without moves it's one that only tells.
 */
function icon(
  name: string,
  parts: () => JSX.Element,
  moves: Move[] = [],
  {
    size: own = 16,
    width = 1.6,
    only,
  }: { size?: number; width?: number; only?: string } = {}
) {
  if (moves.length) {
    MOVES.set(name, { moves, only });
  }
  return ({ size = own, class: c, still }: P) => (
    <svg
      class={c}
      data-i={moves.length && !still ? name : undefined}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={width}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {parts()}
    </svg>
  );
}

// What a part does, in the drawing's own units: every frame names the point it turns on, or that would move too
type At = readonly [x: number, y: number];
const MID: At = [12, 12];
const frame = (transform: string, [x, y]: At): Keyframe => ({
  transform,
  transformOrigin: `${x}px ${y}px`,
});
/** Through some poses, each come to rest at, and back by the move's own ease. */
const pose = (at: At, ...poses: string[]) =>
  ["none", ...poses, "none"].map((x, i) => ({
    ...frame(x, at),
    ...(i < poses.length && { easing: "in-out" }),
  }));
/** Round from a place that looks as it does here. */
const turn = (deg: number) => [
  frame(`rotate(${-deg}deg)`, MID),
  frame("none", MID),
];
/** Into its place from another. */
const enter = (from: string, at = MID): Keyframe[] => [
  { ...frame(from, at), opacity: 0 },
  { ...frame("none", at), opacity: 1 },
];
/** Off the way it points, and in again from behind. */
const go = (x: number, y = 0): Keyframe[] => [
  { ...frame("none", MID), easing: "in-out", opacity: 1 },
  { ...frame(`translate(${x}px, ${y}px)`, MID), offset: 0.45, opacity: 0 },
  { ...frame(`translate(${-x}px, ${-y}px)`, MID), offset: 0.46, opacity: 0 },
  { ...frame("none", MID), opacity: 1 },
];
/** A line drawn from its start, or `back` from its end; its length, or a little more. A round end draws a dot before its line begins. */
const draw = (length: number, back = false): Keyframe[] => [
  {
    opacity: 0,
    strokeDasharray: length,
    strokeDashoffset: back ? -length : length,
  },
  { offset: 0.08, opacity: 1 },
  { opacity: 1, strokeDasharray: length, strokeDashoffset: 0 },
];

/** treefy's mark: a root, its rail, and two branches ending in nodes. */
export const Logo = icon(
  "logo",
  () => (
    <>
      <circle cx="6" cy="5" r="2.4" fill="currentColor" stroke="none" />
      <path d="M6 7.6V19M6 11.5H10M6 19h6.5" />
      <circle cx="12.9" cy="11.5" r="2.4" fill="currentColor" stroke="none" />
      <circle cx="15.4" cy="19" r="2.4" />
    </>
  ),
  // The rail grows down from the root, a node at the end of each branch
  [
    { frames: draw(12), ms: 460, on: 1 },
    { at: 180, ease: "spring", frames: enter("scale(0)", [12.9, 11.5]), on: 2 },
    { at: 320, ease: "spring", frames: enter("scale(0)", [15.4, 19]), on: 3 },
  ],
  { size: 22 }
);
export const ChevronRight = icon(
  "chevron",
  () => <path d="m9 6 6 6-6 6" />,
  // A step the way it points, whichever way that's turned
  [{ frames: pose(MID, "translateX(3px)"), on: 0 }]
);
export const UpDown = icon(
  "up-down",
  () => (
    <>
      <path d="m7 15 5 5 5-5" />
      <path d="m7 9 5-5 5 5" />
    </>
  ),
  // One up, one down
  [
    { frames: pose(MID, "translateY(2.5px)"), on: 0 },
    { frames: pose(MID, "translateY(-2.5px)"), on: 1 },
  ]
);
export const Search = icon(
  "search",
  () => (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  // The glass goes over what it looks at
  [
    {
      ease: "in-out",
      frames: pose(
        MID,
        "translate(-2.5px, -1px)",
        "translate(0, -3px)",
        "translate(2px, 0)"
      ),
      ms: 640,
      on: [0, 1],
    },
  ]
);
export const Branch = icon(
  "branch",
  () => (
    <>
      <circle cx="6" cy="19" r="2.2" />
      <path d="M6 16.8V7.2" />
      <circle cx="6" cy="5" r="2.2" />
      <path d="M6.8 17.2c5.2-4 11.2-3 11.2-8" />
      <circle cx="18" cy="7" r="2.2" />
    </>
  ),
  // A node, its line to the next, and the branch that grows off it
  [
    { ease: "spring", frames: enter("scale(0)", [6, 19]), ms: 300, on: 0 },
    { at: 140, frames: draw(9.6), ms: 260, on: 1 },
    {
      at: 300,
      ease: "spring",
      frames: enter("scale(0)", [6, 5]),
      ms: 300,
      on: 2,
    },
    { at: 300, frames: draw(15), ms: 320, on: 3 },
    {
      at: 520,
      ease: "spring",
      frames: enter("scale(0)", [18, 7]),
      ms: 300,
      on: 4,
    },
  ]
);
export const PullRequest = icon(
  "pull-request",
  () => (
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="19" r="2.2" />
      <path d="M6 7.2v9.6" />
      <path d="M18 16.8V9a3 3 0 0 0-3-3h-4" />
      <path d="M13 3.5 10.5 6 13 8.5" />
    </>
  ),
  // The work goes over to the base, its arrow last
  [
    { ease: "in-out", frames: draw(17), on: 4 },
    { at: 340, ease: "spring", frames: enter("translateX(4px)"), on: 5 },
  ]
);
/** git's merge glyph: two lines joining. */
export const MergeIcon = icon(
  "merge",
  () => (
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="12" r="2.2" />
      <path d="M6 7.2v9.6" />
      <path d="M6 7.5c0 3 3 4.5 9.8 4.5" />
    </>
  ),
  // One line comes over to the other
  [
    { frames: draw(13), ms: 420, on: 4 },
    { at: 260, ease: "spring", frames: enter("scale(0)", [18, 12]), on: 2 },
  ]
);

/** A PR's glyph, its state drawn as GitHub draws it: open, a draft's dotted line, merged, closed's cross; its colour is its row's (inbox.css). */
export function PrIcon({
  state,
  size = 14,
}: {
  state: Pr["state"];
  size?: number;
}) {
  if (state === "merged") {
    return <MergeIcon size={size} still />;
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="19" r="2.2" />
      <path d="M6 7.2v9.6" />
      {state === "closed" ? (
        <path d="M18 16.8V12m-2.5-7.5 5 5m0-5-5 5" />
      ) : state === "draft" ? (
        <path d="M18 13.5h.01M18 8.5h.01" stroke-width="2.6" />
      ) : (
        <path d="M18 16.8V9a3 3 0 0 0-3-3h-4m2-2.5L10.5 6 13 8.5" />
      )}
    </svg>
  );
}

/** Read it all again: two arrows round a circle. */
export const Refresh = icon(
  "refresh",
  () => (
    <path d="M20 11a8 8 0 0 0-14.3-3.9L4 9m0-5v5h5M4 13a8 8 0 0 0 14.3 3.9L20 15m0 5v-5h-5" />
  ),
  // Half a round, the way it goes on turning while it works
  [{ frames: turn(180), ms: 620, on: 0 }]
);

export const Commit = icon(
  "commit",
  () => (
    <>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M2 12h6.4M15.6 12H22" />
    </>
  ),
  // One more comes onto the line
  [{ ease: "spring", frames: enter("translateY(-8px)"), on: 0 }]
);
export const Worktree = icon(
  "worktree",
  () => (
    <>
      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
      <path d="M12 11v5M9.5 13.5h5" />
    </>
  ),
  // One more folder of the repo: the plus grows in it
  [
    {
      ease: "spring",
      frames: enter("scale(0) rotate(-90deg)", [12, 13.5]),
      ms: 520,
      on: 1,
    },
  ]
);
export const FileIcon = icon(
  "file",
  () => (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </>
  ),
  // Its corner is folded down
  [{ frames: enter("scale(0.1)", [19, 3]), ms: 480, on: 1 }]
);
export const Folder = icon(
  "folder",
  () => (
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
  ),
  // It opens toward you, held at its foot
  [{ frames: pose([12, 20], "scaleY(0.8) skewX(-12deg)"), ms: 520, on: 0 }]
);
export const Flag = icon("flag", () => (
  <>
    <path d="M5 21V4" />
    <path d="M5 4.5c4-2.5 7 2.5 11 0 1-.6 2-.8 3-.5v9.5c-1-.3-2-.1-3 .5-4 2.5-7-2.5-11 0" />
  </>
));
export const Tree = icon(
  "tree",
  () => (
    <>
      <path d="M5 4v16M5 9h7M5 16h7" />
      <circle cx="15" cy="9" r="2.2" />
      <circle cx="15" cy="16" r="2.2" />
    </>
  ),
  // Its nodes come out of the trunk, one under the other
  [
    { ease: "spring", frames: enter("translateX(-9px)"), on: 1 },
    { at: 130, ease: "spring", frames: enter("translateX(-9px)"), on: 2 },
  ]
);
export const Orbit = icon(
  "orbit",
  () => (
    <>
      <g>
        <circle cx="12" cy="12" r="2.6" />
        <ellipse
          cx="12"
          cy="12"
          rx="9.5"
          ry="4.2"
          transform="rotate(-24 12 12)"
        />
      </g>
      <circle cx="19.4" cy="7.6" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  // The eye blinks, and the glint in it with it
  [
    {
      ease: "in-out",
      frames: [
        "none",
        "rotate(-24deg) scaleY(0.08) rotate(24deg)",
        "rotate(-24deg) scaleY(0.08) rotate(24deg)",
        "none",
      ].map((x, i) => ({ ...frame(x, MID), offset: [0, 0.4, 0.52, 1][i]! })),
      ms: 520,
      on: 0,
    },
    {
      frames: [1, 0, 0, 1].map((opacity, i) => ({
        ...frame(opacity ? "none" : "scale(0.4)", [19.4, 7.6]),
        offset: [0, 0.25, 0.6, 1][i]!,
        opacity,
      })),
      ms: 640,
      on: 1,
    },
  ]
);
export const Book = icon(
  "book",
  () => (
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
      <path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" />
    </>
  ),
  // Its cover opens at the spine, and falls shut
  [
    {
      frames: pose([4, 12], "scaleX(0.55) skewY(-10deg)"),
      ms: 620,
      on: 0,
    },
  ]
);
export const Code = icon(
  "code",
  () => (
    <>
      <path d="m13.5 4-3 16" />
      <path d="m8 7-5 5 5 5" />
      <path d="m16 7 5 5-5 5" />
    </>
  ),
  // From the middle to the edges
  [
    { frames: enter("scaleY(0)"), on: 0 },
    {
      at: 90,
      ease: "spring",
      frames: enter("translateX(6px)"),
      ms: 480,
      on: 1,
    },
    {
      at: 90,
      ease: "spring",
      frames: enter("translateX(-6px)"),
      ms: 480,
      on: 2,
    },
  ]
);
export const Check = icon(
  "check",
  () => <path d="m5 12.5 4.5 4.5L19 7.5" />,
  // It's drawn, where a press checks; in a list it says what's picked, and stands
  [{ frames: draw(21), on: 0 }],
  { only: ".btn, .iconbtn, .ck", size: 12 }
);
/** Two checks, every change at once: Check all, apart from Approve's one (round 17); its strike drawn over them, Uncheck all (controls.css). */
export const CheckAll = icon(
  "check-all",
  () => (
    <>
      <path d="M18 6 7 17l-5-5" />
      <path d="m22 10-7.5 7.5L13 16" />
      <path class="strike" d="m4 3 17 18" />
    </>
  ),
  // One check, then the next
  [
    { frames: draw(23, true), on: 0 },
    { at: 160, frames: draw(13, true), on: 1 },
  ]
);
export const CopyIcon = icon(
  "copy",
  () => (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  // The second sheet slides out from the first
  [
    {
      ease: "spring",
      frames: enter("translate(-4px, -4px)"),
      ms: 520,
      on: 0,
    },
  ]
);
export const Monitor = icon(
  "monitor",
  () => (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  // Its screen comes on, a line first
  [{ frames: enter("scale(0.7, 0.04)", [12, 10]), ms: 480, on: 0 }]
);
/** The color themes: three swatches, overlapping. */
/** A picture in its frame: hills, and the sun over them. */
export const Picture = icon("picture", () => (
  <>
    <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
    <circle cx="15.5" cy="9.5" r="1.8" />
    <path d="m3.5 17 5-5.5 4 4 2.5-2.2 5.5 4.7" />
  </>
));
/** The Lab: a flask, its drops shaken. */
export const Flask = icon(
  "flask",
  () => (
    <path d="M9.5 3.5h5M10.5 3.5v6L5.2 18a1.7 1.7 0 0 0 1.4 2.5h10.8a1.7 1.7 0 0 0 1.4-2.5L13.5 9.5v-6M7.5 15h9" />
  ),
  // Shaken, held at its neck
  [
    {
      ease: "in-out",
      frames: pose(
        [12, 4],
        "rotate(-14deg)",
        "rotate(11deg)",
        "rotate(-7deg)",
        "rotate(4deg)"
      ),
      ms: 680,
      on: 0,
    },
  ]
);
export const Swatches = icon(
  "swatches",
  () => (
    <>
      <circle cx="8.5" cy="9" r="4.5" />
      <circle cx="15.5" cy="9" r="4.5" />
      <circle cx="12" cy="15.5" r="4.5" />
    </>
  ),
  // The colors spread from one
  [
    { ease: "spring", frames: enter("translate(3.5px, 2.2px)"), on: 0 },
    {
      at: 60,
      ease: "spring",
      frames: enter("translate(-3.5px, 2.2px)"),
      on: 1,
    },
    { at: 120, ease: "spring", frames: enter("translate(0, -4.3px)"), on: 2 },
  ]
);
export const Command = icon("command", () => (
  <path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />
));
export const X = icon(
  "x",
  () => <path d="M6 6l12 12M18 6 6 18" />,
  // A quarter round, as a tap that shuts
  [{ ease: "spring", frames: turn(90), on: 0 }]
);
/** A question mark alone, as your agent's "worth a look" (shared/calls.tsx#CallGlyph). */
export const Ask = icon("ask", () => (
  <path d="M8.2 8.6a3.8 3.8 0 1 1 5.6 3.4c-1.2.6-1.8 1.4-1.8 2.7v.4M12 19.6h.01" />
));
/** A tilde, as your agent's doubt (shared/calls.tsx#CallGlyph). */
export const Tilde = icon("tilde", () => (
  <path d="M4.5 14.2c1.6-3 3.8-3.6 6-2.2s4.4.8 6-2.2" />
));
export const Sparkles = icon(
  "sparkles",
  () => (
    <>
      <path d="M10 3.5 11.6 8.4 16.5 10l-4.9 1.6L10 16.5 8.4 11.6 3.5 10l4.9-1.6z" />
      <path d="M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z" />
    </>
  ),
  // They twinkle, the small one after
  [
    { frames: pose([10, 10], "scale(0.5)"), on: 0 },
    { at: 160, frames: pose([18, 17], "scale(0.3)"), on: 1 },
  ]
);
export const Arrow = icon("arrow", () => <path d="M5 12h14M13 6l6 6-6 6" />, [
  { frames: go(9), ms: 520, on: 0 },
]);
export const External = icon(
  "external",
  () => (
    <>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </>
  ),
  // The arrow leaves the box
  [{ frames: go(6, -6), ms: 520, on: 0 }]
);
export const Columns = icon(
  "columns",
  () => (
    <>
      <path d="M9 4H5.5A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20H9" />
      <path d="M9 4v16M9 4h6M9 20h6" />
      <path d="M15 4v16M15 4h3.5A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5H15" />
    </>
  ),
  // They are laid out, one after another
  [0, 1, 2].map((on) => ({
    at: on * 110,
    frames: enter("translateY(-5px)"),
    on,
  }))
);
export const Alert = icon("alert", () => (
  <>
    <path d="M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    <path d="M12 9v4.5M12 17h.01" />
  </>
));
export const Info = icon("info", () => (
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </>
));
/** `?`: the keys and the tours. */
export const Question = icon(
  "question",
  () => (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.5M12 16.8h.01" />
    </>
  ),
  // It wonders: its head to one side, then the other
  [
    {
      ease: "in-out",
      frames: pose([12, 17], "rotate(-20deg)", "rotate(14deg)"),
      ms: 620,
      on: 1,
    },
  ]
);
/** A grip to drag a row by: two columns of three dots. */
export const Grip = icon(
  "grip",
  () => (
    <path
      d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"
      stroke-width="2.6"
    />
  ),
  // Up and down, the ways it's dragged
  [
    {
      ease: "in-out",
      frames: pose(MID, "translateY(-2.5px)", "translateY(2.5px)"),
      ms: 560,
      on: 0,
    },
  ]
);
export const Pulse = icon(
  "pulse",
  () => <path d="M3 12h4l3-8 4 16 3-8h4" />,
  // A wave passes
  [{ ease: "in-out", frames: draw(42), ms: 720, on: 0 }]
);
export const Fit = icon(
  "fit",
  () => (
    <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
  ),
  // Its corners close on what there is, and stand round it
  [{ ease: "spring", frames: pose(MID, "scale(0.6)"), ms: 520, on: 0 }]
);
export const Plus = icon("plus", () => <path d="M12 5v14M5 12h14" />, [
  { ease: "spring", frames: turn(90), on: 0 },
]);
/** ±: lines as they should read. */
export const Diff = icon(
  "diff",
  () => (
    <>
      <path d="M12 4v10" />
      <path d="M7 9h10" />
      <path d="M7 19h10" />
    </>
  ),
  // The plus is drawn, then the minus
  [
    { frames: draw(10), ms: 240, on: 0 },
    { at: 140, frames: draw(10), ms: 240, on: 1 },
    { at: 380, frames: draw(10), ms: 300, on: 2 },
  ]
);
export const Minus = icon(
  "minus",
  () => <path d="M5 12h14" />,
  // It gives way toward its middle
  [{ ease: "spring", frames: pose(MID, "scaleX(0.35)"), on: 0 }]
);
export const Link = icon(
  "link",
  () => (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  // Its two halves come apart and catch again
  [
    {
      ease: "spring",
      frames: pose(MID, "translate(3px, -3px)"),
      ms: 520,
      on: 0,
    },
    {
      ease: "spring",
      frames: pose(MID, "translate(-3px, 3px)"),
      ms: 520,
      on: 1,
    },
  ]
);
/** Back to where it was: the docs of Overview's atlas put back. */
export const Undo = icon(
  "undo",
  () => <path d="M4 8h10.5a5.5 5.5 0 0 1 0 11H9M4 8l4-4M4 8l4 4" />,
  // The way back is drawn, its head last
  [{ frames: draw(34, true), ms: 620, on: 0 }]
);
export const Clock = icon(
  "clock",
  () => (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </>
  ),
  // Its hands go round
  [{ ease: "in-out", frames: turn(360), ms: 720, on: 1 }]
);
export const History = icon(
  "history",
  () => (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  // Time goes back: the hands round the other way, the arrow a little with them
  [
    {
      frames: pose(MID, "rotate(-20deg)"),
      ms: 720,
      on: [0, 1],
    },
    { ease: "in-out", frames: turn(-360), ms: 720, on: 2 },
  ]
);
export const Message = icon(
  "message",
  () => (
    <path d="M20 15.5a2.5 2.5 0 0 1-2.5 2.5H9l-4.5 3.5V18H6.5A2.5 2.5 0 0 1 4 15.5v-9A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5z" />
  ),
  // It's said: up out of its tail
  [
    {
      ease: "spring",
      frames: pose([4.5, 21.5], "scale(0.72) rotate(10deg)"),
      ms: 520,
      on: 0,
    },
  ]
);
/** A letter: what a PR says, never the bubble a note of yours is. */
export const Letter = icon(
  "letter",
  () => (
    <>
      <path d="M5.5 5h13A2.5 2.5 0 0 1 21 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5v-9A2.5 2.5 0 0 1 5.5 5z" />
      <path d="m3.8 7.3 6.7 5.2a2.5 2.5 0 0 0 3 0l6.7-5.2" />
    </>
  ),
  // Its flap opens, and is shut again
  [
    {
      ease: "in-out",
      frames: pose([12, 7.3], "scaleY(-0.75)"),
      ms: 640,
      on: 1,
    },
  ]
);
export const Gear = icon(
  "gear",
  () => (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  // It turns a notch, tooth onto tooth
  [{ ease: "spring", frames: turn(45), ms: 620, on: 1 }]
);
export const PanelRight = icon(
  "panel",
  () => (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M15 4v16" />
    </>
  ),
  // The panel comes in from its side
  [{ frames: enter("translateX(6px)"), on: 1 }]
);
export const Wand = icon(
  "wand",
  () => (
    <>
      <path d="m4 20 11-11" />
      <path d="M14 4v3M19 9h-3M17.5 5.5l-1.5 1.5" />
      <path d="M10 4l.6 1.4L12 6l-1.4.6L10 8l-.6-1.4L8 6l1.4-.6z" />
      <path d="M19 14l.6 1.4 1.4.6-1.4.6L19 18l-.6-1.4L17 16l1.4-.6z" />
    </>
  ),
  // It's flicked, held at its lower end, and its sparks come off it
  [
    {
      ease: "in-out",
      frames: [
        frame("none", [4, 20]),
        { ...frame("rotate(-20deg)", [4, 20]), offset: 0.3 },
        { ...frame("rotate(11deg)", [4, 20]), offset: 0.62 },
        frame("none", [4, 20]),
      ],
      ms: 560,
      on: 0,
    },
    ...(
      [
        [16.5, 6.5],
        [10, 6],
        [19, 16],
      ] as const
    ).map((at, i): Move => ({
      at: 240 + i * 70,
      ease: "spring",
      frames: enter("scale(0)", at),
      on: i + 1,
    })),
  ]
);
export const Volume = icon(
  "volume",
  () => (
    <>
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </>
  ),
  // The sound goes out, the near wave first
  [
    { frames: enter("translateX(-4px) scale(0.6)", [12, 12]), on: 1 },
    {
      at: 130,
      frames: enter("translateX(-4px) scale(0.6)", [12, 12]),
      on: 2,
    },
  ]
);
export const ArrowLeft = icon(
  "arrow-left",
  () => <path d="M19 12H5M11 6l-6 6 6 6" />,
  [{ frames: go(-9), ms: 520, on: 0 }]
);
export const Pencil = icon(
  "pencil",
  () => <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />,
  // It writes a little, its tip on the line
  [
    {
      ease: "in-out",
      frames: pose(
        [4, 20],
        "rotate(-9deg)",
        "translateX(1.5px) rotate(5deg)",
        "translateX(3px) rotate(-7deg)"
      ),
      ms: 640,
      on: 0,
    },
  ]
);
export const Trash = icon(
  "trash",
  () => (
    <>
      <path d="M4 7h16M9 7V4.5h6V7" />
      <path d="m6.5 7 1 13h9l1-13" />
    </>
  ),
  // Its lid lifts, and falls shut
  [
    {
      frames: pose([20, 7], "rotate(13deg)"),
      ms: 560,
      on: 0,
    },
  ]
);
/** What is over and done, swept away: its branch here, its worktree. */
export const Broom = icon(
  "broom",
  () => <path d="M14.5 3.5 10 11M7 11h7l1.5 9.5h-10zM9.5 15v5.5M12.5 15v5.5" />,
  // Two sweeps, held at the top
  [
    {
      ease: "in-out",
      frames: pose(
        [14.5, 3.5],
        "rotate(-14deg)",
        "rotate(12deg)",
        "rotate(-9deg)"
      ),
      ms: 680,
      on: 0,
    },
  ]
);
export const FoldAll = icon(
  "fold",
  () => (
    <>
      <path d="m7 4 5 5 5-5" />
      <path d="m7 20 5-5 5 5" />
    </>
  ),
  // Together
  [
    { frames: pose(MID, "translateY(2.5px)"), on: 0 },
    { frames: pose(MID, "translateY(-2.5px)"), on: 1 },
  ]
);
export const UnfoldAll = icon(
  "unfold",
  () => (
    <>
      <path d="m7 9 5-5 5 5" />
      <path d="m7 15 5 5 5-5" />
    </>
  ),
  // Apart
  [
    { frames: pose(MID, "translateY(-2.5px)"), on: 0 },
    { frames: pose(MID, "translateY(2.5px)"), on: 1 },
  ]
);
/** A stack's glyph going round: rebased onto what moved. */
export const Restack = icon(
  "restack",
  () => (
    <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" />
  ),
  [{ frames: turn(180), ms: 620, on: 0 }]
);
/** What an ask goes off by, to your agent. */
export const Plane = icon(
  "plane",
  () => <path d="M20.5 3.5 3.5 10.2l6.8 3.5 3.5 6.8zM20.5 3.5 10.3 13.7" />,
  // Off, and in again from behind
  [{ frames: go(10, -10), ms: 560, on: 0 }],
  { size: 15, width: 1.8 }
);
/** What's left out of what you read. */
export const Funnel = icon(
  "funnel",
  () => <path d="M4 5h16l-6.2 7.4V19l-3.6-1.8v-4.8z" />,
  // Shaken, so what's too fine falls through
  [
    {
      ease: "in-out",
      frames: pose(
        MID,
        "translateX(-2px)",
        "translateX(2px)",
        "translateX(-1.5px)",
        "translateX(1px)"
      ),
      ms: 520,
      on: 0,
    },
  ],
  { size: 14, width: 1.8 }
);
/** A path's icon from Charmed Icons, as VS Code draws it, at the size asked; its colors follow the theme (the --ci-* variables in styles.css). */
export const PathIcon = ({
  path,
  folder,
  open,
  size = 16,
}: {
  path: string;
  folder?: boolean;
  open?: boolean;
  size?: number;
}) => (
  <span
    class="ficon"
    style={{ width: `${size}px`, height: `${size}px` }}
    aria-hidden="true"
    dangerouslySetInnerHTML={{
      __html: svgs[iconFor(path, { folder, open })] ?? "",
    }}
  />
);
