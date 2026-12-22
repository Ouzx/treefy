import type { JSX } from "preact";

import type { Pr } from "../types";
import { svgs } from "./charmed";
import { iconFor } from "./files";

type P = { size?: number; class?: string };
const svg = (d: JSX.Element, { size = 16, class: c }: P, fill = false) => (
  <svg
    class={c}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={fill ? "currentColor" : "none"}
    stroke={fill ? "none" : "currentColor"}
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
    { size: 22, ...p }
  );
export const ChevronRight = (p: P) => svg(<path d="m9 6 6 6-6 6" />, p);
export const ChevronsRight = (p: P) =>
  svg(<path d="m6 6 6 6-6 6m7-12 6 6-6 6" />, p);
export const UpDown = (p: P) => svg(<path d="m7 15 5 5 5-5M7 9l5-5 5 5" />, p);
export const Search = (p: P) =>
  svg(
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>,
    p
  );
export const Branch = (p: P) =>
  svg(
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="7" r="2.2" />
      <path d="M6 7.2v9.6M18 9.2c0 5-6 4-11.2 8" />
    </>,
    p
  );
export const PullRequest = (p: P) =>
  svg(
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="19" r="2.2" />
      <path d="M6 7.2v9.6M18 16.8V9a3 3 0 0 0-3-3h-4m2-2.5L10.5 6 13 8.5" />
    </>,
    p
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

export const Commit = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M2 12h6.4M15.6 12H22" />
    </>,
    p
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
    p
  );
export const Flag = (p: P) =>
  svg(
    <>
      <path d="M5 21V4" />
      <path d="M5 4.5c4-2.5 7 2.5 11 0 1-.6 2-.8 3-.5v9.5c-1-.3-2-.1-3 .5-4 2.5-7-2.5-11 0" />
    </>,
    p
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
    p
  );
export const Book = (p: P) =>
  svg(
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
      <path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" />
    </>,
    p
  );
export const Code = (p: P) =>
  svg(<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16" />, p);
export const Check = (p: P) =>
  svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, { size: 12, ...p });
/** Two checks, every change at once: Diff's Check all, apart from Approve's one (round 17). */
export const CheckAll = (p: P) =>
  svg(
    <>
      <path d="M18 6 7 17l-5-5" />
      <path d="m22 10-7.5 7.5L13 16" />
    </>,
    p
  );
export const CopyIcon = (p: P) =>
  svg(
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>,
    p
  );
export const Sun = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>,
    p
  );
export const Moon = (p: P) =>
  svg(<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z" />, p);
export const Monitor = (p: P) =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>,
    p
  );
/** The color themes: three swatches, overlapping. */
export const Swatches = (p: P) =>
  svg(
    <>
      <circle cx="8.5" cy="9" r="4.5" />
      <circle cx="15.5" cy="9" r="4.5" />
      <circle cx="12" cy="15.5" r="4.5" />
    </>,
    p
  );
export const Command = (p: P) =>
  svg(
    <path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />,
    p
  );
export const X = (p: P) => svg(<path d="M6 6l12 12M18 6 6 18" />, p);
/** A question mark alone, as your agent's "worth a look" (bits.tsx#CallGlyph). */
export const Ask = (p: P) =>
  svg(
    <path d="M8.2 8.6a3.8 3.8 0 1 1 5.6 3.4c-1.2.6-1.8 1.4-1.8 2.7v.4M12 19.6h.01" />,
    p
  );
/** A tilde, as your agent's doubt (bits.tsx#CallGlyph). */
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
export const Arrow = (p: P) => svg(<path d="M5 12h14M13 6l6 6-6 6" />, p);
export const External = (p: P) =>
  svg(
    <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />,
    p
  );
/** Three dots: what else there is. */
export const More = (p: P) =>
  svg(<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3" />, p);
/** Tasks waiting in a tray: the queue. */
export const Inbox = (p: P) =>
  svg(
    <path d="M4 13.5 6.4 5.6A2 2 0 0 1 8.3 4h7.4a2 2 0 0 1 1.9 1.6L20 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 13.5h4.5a3.5 3.5 0 0 0 7 0H20" />,
    p
  );
/** Review's columns with a plus: Review+. */
export const ReviewPlus = (p: P) =>
  svg(
    <path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M11 4v16M17.5 3.5v6M14.5 6.5h6" />,
    p
  );
export const Columns = (p: P) =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16M15 4v16" />
    </>,
    p
  );
export const Grid = (p: P) =>
  svg(
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>,
    p
  );
export const PanelLeft = (p: P) =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
    </>,
    p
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
    p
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
export const Pulse = (p: P) => svg(<path d="M3 12h4l3-8 4 16 3-8h4" />, p);
export const Fit = (p: P) =>
  svg(
    <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />,
    p
  );
export const Plus = (p: P) => svg(<path d="M12 5v14M5 12h14" />, p);
/** ±: lines as they should read. */
export const Diff = (p: P) => svg(<path d="M12 4v10M7 9h10M7 19h10" />, p);
export const Minus = (p: P) => svg(<path d="M5 12h14" />, p);
export const Link = (p: P) =>
  svg(
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>,
    p
  );
export const History = (p: P) =>
  svg(
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>,
    p
  );
export const Message = (p: P) =>
  svg(
    <path d="M20 15.5a2.5 2.5 0 0 1-2.5 2.5H9l-4.5 3.5V18H6.5A2.5 2.5 0 0 1 4 15.5v-9A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5z" />,
    p
  );
export const Gear = (p: P) =>
  svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>,
    p
  );
export const PanelRight = (p: P) =>
  svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M15 4v16" />
    </>,
    p
  );
export const Wand = (p: P) =>
  svg(
    <>
      <path d="m4 20 11-11M14 4v3M19 9h-3M17.5 5.5l-1.5 1.5M10 4l.6 1.4L12 6l-1.4.6L10 8l-.6-1.4L8 6l1.4-.6zM19 14l.6 1.4 1.4.6-1.4.6L19 18l-.6-1.4L17 16l1.4-.6z" />
    </>,
    p
  );
export const Volume = (p: P) =>
  svg(
    <>
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </>,
    p
  );
export const Mute = (p: P) =>
  svg(
    <>
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="m16 9.5 5 5M21 9.5l-5 5" />
    </>,
    p
  );
export const ArrowLeft = (p: P) => svg(<path d="M19 12H5M11 6l-6 6 6 6" />, p);
export const Pencil = (p: P) =>
  svg(<path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />, p);
export const Trash = (p: P) =>
  svg(<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" />, p);
export const Dot = (p: P) =>
  svg(<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />, p);
export const FoldAll = (p: P) => svg(<path d="m7 4 5 5 5-5M7 20l5-5 5 5" />, p);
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
