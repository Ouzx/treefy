import type { JSX } from "preact";

import type { Pr } from "../types";
import { svgs } from "./charmed";
import { iconFor } from "./files";

type P = { size?: number; class?: string };
/** An icon; `pose`, a CSS transform, is how it moves while the pointer is on its control (--pose, shared/base.css), each its own way. */
const svg = (d: JSX.Element, { size = 16, class: c }: P, pose?: string) => (
  <svg
    class={c}
    style={pose && { "--pose": pose }}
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
    {d}
  </svg>
);

/** treefy's mark: a root, its rail, and two branches ending in nodes. */
export const Logo = (p: P) =>
  svg(
    <>
      <circle cx="6" cy="5" r="2.4" fill="currentColor" stroke="none" />
      <path d="M6 7.6V19M6 11.5H10M6 19h6.5" />
      <circle cx="12.9" cy="11.5" r="2.4" fill="currentColor" stroke="none" />
      <circle cx="15.4" cy="19" r="2.4" />
    </>,
    { size: 22, ...p },
    "rotate(-8deg)"
  );
export const ChevronRight = (p: P) =>
  svg(<path d="m9 6 6 6-6 6" />, p, "translateX(2px)");
export const UpDown = (p: P) =>
  svg(<path d="m7 15 5 5 5-5M7 9l5-5 5 5" />, p, "scaleY(1.2)");
export const Search = (p: P) =>
  svg(
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>,
    p,
    "rotate(-12deg) scale(1.08)"
  );
export const Branch = (p: P) =>
  svg(
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="7" r="2.2" />
      <path d="M6 7.2v9.6M18 9.2c0 5-6 4-11.2 8" />
    </>,
    p,
    "translateY(-1.5px)"
  );
export const PullRequest = (p: P) =>
  svg(
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="19" r="2.2" />
      <path d="M6 7.2v9.6M18 16.8V9a3 3 0 0 0-3-3h-4m2-2.5L10.5 6 13 8.5" />
    </>,
    p,
    "translateY(-1.5px)"
  );
/** git's merge glyph: two lines joining. */
export const MergeIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    aria-hidden="true"
  >
    <circle cx="6" cy="5" r="2.2" />
    <circle cx="6" cy="19" r="2.2" />
    <circle cx="18" cy="12" r="2.2" />
    <path d="M6 7.2v9.6M6 7.5c0 3 3 4.5 9.8 4.5" />
  </svg>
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
    return <MergeIcon size={size} />;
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
export const Refresh = (p: P) =>
  svg(
    <path d="M20 11a8 8 0 0 0-14.3-3.9L4 9m0-5v5h5M4 13a8 8 0 0 0 14.3 3.9L20 15m0 5v-5h-5" />,
    p,
    "rotate(45deg)"
  );

export const Commit = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M2 12h6.4M15.6 12H22" />
    </>,
    p,
    "scaleX(1.15)"
  );
export const Worktree = (p: P) =>
  svg(
    <>
      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
      <path d="M12 11v5M9.5 13.5h5" />
    </>,
    p
  );
export const FileIcon = (p: P) =>
  svg(
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </>,
    p
  );
export const Folder = (p: P) =>
  svg(
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />,
    p,
    "translateY(-1.5px)"
  );
export const Flag = (p: P) =>
  svg(
    <>
      <path d="M5 21V4" />
      <path d="M5 4.5c4-2.5 7 2.5 11 0 1-.6 2-.8 3-.5v9.5c-1-.3-2-.1-3 .5-4 2.5-7-2.5-11 0" />
    </>,
    p,
    "rotate(-8deg)"
  );
export const Tree = (p: P) =>
  svg(
    <>
      <path d="M5 4v16M5 9h7M5 16h7" />
      <circle cx="15" cy="9" r="2.2" />
      <circle cx="15" cy="16" r="2.2" />
    </>,
    p
  );
export const Orbit = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="2.6" />
      <ellipse
        cx="12"
        cy="12"
        rx="9.5"
        ry="4.2"
        transform="rotate(-24 12 12)"
      />
      <circle cx="19.4" cy="7.6" r="1.4" fill="currentColor" stroke="none" />
    </>,
    p,
    "rotate(32deg)"
  );
export const Book = (p: P) =>
  svg(
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
      <path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" />
    </>,
    p,
    "rotate(-7deg)"
  );
export const Code = (p: P) =>
  svg(<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16" />, p, "scaleX(1.18)");
export const Check = (p: P) =>
  svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, { size: 12, ...p }, "scale(1.18)");
/** Two checks, every change at once: Check all, apart from Approve's one (round 17); its strike drawn over them, Uncheck all (controls.css). */
export const CheckAll = (p: P) =>
  svg(
    <>
      <path d="M18 6 7 17l-5-5" />
      <path d="m22 10-7.5 7.5L13 16" />
      <path class="strike" d="m4 3 17 18" />
    </>,
    p,
    "translateX(1.5px)"
  );
export const CopyIcon = (p: P) =>
  svg(
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>,
    p,
    "translate(1px, 1px)"
  );
export const Monitor = (p: P) =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>,
    p
  );
/** The color themes: three swatches, overlapping. */
/** A picture in its frame: hills, and the sun over them. */
export const Picture = (p: P) =>
  svg(
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <circle cx="15.5" cy="9.5" r="1.8" />
      <path d="m3.5 17 5-5.5 4 4 2.5-2.2 5.5 4.7" />
    </>,
    p,
    "rotate(-4deg)"
  );
/** The Lab: a flask, its drops shaken. */
export const Flask = (p: P) =>
  svg(
    <path d="M9.5 3.5h5M10.5 3.5v6L5.2 18a1.7 1.7 0 0 0 1.4 2.5h10.8a1.7 1.7 0 0 0 1.4-2.5L13.5 9.5v-6M7.5 15h9" />,
    p,
    "rotate(-10deg)"
  );
export const Swatches = (p: P) =>
  svg(
    <>
      <circle cx="8.5" cy="9" r="4.5" />
      <circle cx="15.5" cy="9" r="4.5" />
      <circle cx="12" cy="15.5" r="4.5" />
    </>,
    p,
    "rotate(60deg)"
  );
export const Command = (p: P) =>
  svg(
    <path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />,
    p
  );
export const X = (p: P) =>
  svg(<path d="M6 6l12 12M18 6 6 18" />, p, "rotate(90deg)");
/** A question mark alone, as your agent's "worth a look" (shared/calls.tsx#CallGlyph). */
export const Ask = (p: P) =>
  svg(
    <path d="M8.2 8.6a3.8 3.8 0 1 1 5.6 3.4c-1.2.6-1.8 1.4-1.8 2.7v.4M12 19.6h.01" />,
    p
  );
/** A tilde, as your agent's doubt (shared/calls.tsx#CallGlyph). */
export const Tilde = (p: P) =>
  svg(<path d="M4.5 14.2c1.6-3 3.8-3.6 6-2.2s4.4.8 6-2.2" />, p);
export const Sparkles = (p: P) =>
  svg(
    <>
      <path d="M10 3.5 11.6 8.4 16.5 10l-4.9 1.6L10 16.5 8.4 11.6 3.5 10l4.9-1.6z" />
      <path d="M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z" />
    </>,
    p
  );
export const Arrow = (p: P) =>
  svg(<path d="M5 12h14M13 6l6 6-6 6" />, p, "translateX(2.5px)");
export const External = (p: P) =>
  svg(
    <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />,
    p,
    "translate(1.5px, -1.5px)"
  );
export const Columns = (p: P) =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16M15 4v16" />
    </>,
    p,
    "scaleX(1.14)"
  );
export const Alert = (p: P) =>
  svg(
    <>
      <path d="M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4.5M12 17h.01" />
    </>,
    p
  );
export const Info = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>,
    p
  );
/** `?`: the keys and the tours. */
export const Question = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.5M12 16.8h.01" />
    </>,
    p,
    "rotate(-14deg) scale(1.06)"
  );
/** A grip to drag a row by: two columns of three dots. */
export const Grip = (p: P) =>
  svg(
    <path
      d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"
      stroke-width="2.6"
    />,
    p
  );
export const Pulse = (p: P) =>
  svg(<path d="M3 12h4l3-8 4 16 3-8h4" />, p, "scaleY(1.22)");
export const Fit = (p: P) =>
  svg(
    <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />,
    p,
    "scale(1.14)"
  );
export const Plus = (p: P) =>
  svg(<path d="M12 5v14M5 12h14" />, p, "rotate(90deg)");
/** ±: lines as they should read. */
export const Diff = (p: P) =>
  svg(<path d="M12 4v10M7 9h10M7 19h10" />, p, "scale(1.14)");
export const Minus = (p: P) => svg(<path d="M5 12h14" />, p, "scaleX(1.2)");
export const Link = (p: P) =>
  svg(
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>,
    p,
    "rotate(-16deg)"
  );
/** Back to where it was: the docs of Overview's atlas put back. */
export const Undo = (p: P) =>
  svg(
    <path d="M4 8h10.5a5.5 5.5 0 0 1 0 11H9M4 8l4-4M4 8l4 4" />,
    p,
    "rotate(-24deg)"
  );
export const Clock = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </>,
    p,
    "rotate(30deg)"
  );
export const History = (p: P) =>
  svg(
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>,
    p,
    "rotate(-40deg)"
  );
export const Message = (p: P) =>
  svg(
    <path d="M20 15.5a2.5 2.5 0 0 1-2.5 2.5H9l-4.5 3.5V18H6.5A2.5 2.5 0 0 1 4 15.5v-9A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5z" />,
    p,
    "translateY(-1.5px) rotate(-5deg)"
  );
/** A letter: what a PR says, never the bubble a note of yours is. */
export const Letter = (p: P) =>
  svg(
    <>
      <path d="M5.5 5h13A2.5 2.5 0 0 1 21 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5v-9A2.5 2.5 0 0 1 5.5 5z" />
      <path d="m3.8 7.3 6.7 5.2a2.5 2.5 0 0 0 3 0l6.7-5.2" />
    </>,
    p,
    "translateY(-1.5px)"
  );
export const Gear = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>,
    p,
    "rotate(60deg)"
  );
export const PanelRight = (p: P) =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M15 4v16" />
    </>,
    p,
    "translateX(1.5px)"
  );
export const Wand = (p: P) =>
  svg(
    <>
      <path d="m4 20 11-11M14 4v3M19 9h-3M17.5 5.5l-1.5 1.5M10 4l.6 1.4L12 6l-1.4.6L10 8l-.6-1.4L8 6l1.4-.6zM19 14l.6 1.4 1.4.6-1.4.6L19 18l-.6-1.4L17 16l1.4-.6z" />
    </>,
    p,
    "rotate(-16deg)"
  );
export const Volume = (p: P) =>
  svg(
    <>
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </>,
    p,
    "scale(1.12)"
  );
export const ArrowLeft = (p: P) =>
  svg(<path d="M19 12H5M11 6l-6 6 6 6" />, p, "translateX(-2.5px)");
export const Pencil = (p: P) =>
  svg(<path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />, p, "rotate(-12deg)");
export const Trash = (p: P) =>
  svg(<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" />, p, "rotate(-8deg)");
/** What is over and done, swept away: its branch here, its worktree. */
export const Broom = (p: P) =>
  svg(
    <path d="M14.5 3.5 10 11M7 11h7l1.5 9.5h-10zM9.5 15v5.5M12.5 15v5.5" />,
    p,
    "rotate(-14deg)"
  );
export const FoldAll = (p: P) =>
  svg(<path d="m7 4 5 5 5-5M7 20l5-5 5 5" />, p, "scaleY(0.82)");
export const UnfoldAll = (p: P) =>
  svg(<path d="m7 9 5-5 5 5M7 15l5 5 5-5" />, p, "scaleY(1.18)");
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
