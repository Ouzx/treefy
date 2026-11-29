import { hunkMarks, span } from "@treefy/core";
import type { Review, Reviewed } from "@treefy/core";

/** What a file's gutter shows of your review: the lines of a code change from 0, whether it is marked reviewed or changed since you marked it, and when you marked it. */
export interface Gutter {
  lines: [number, number];
  state: "reviewed" | "since";
  at?: string;
}

/** The changes of a file, as your review of the entry marked them: the marked ones, and the ones that read otherwise than what you marked; the rest have no mark. */
export function gutterOf(
  r: Review,
  mine: Reviewed | undefined,
  path: string
): Gutter[] {
  const marks = hunkMarks(r.files, mine);
  return (r.files.find((f) => f.path === path)?.hunks ?? []).flatMap((h, i) => {
    const m = marks.get(`${path}:${i}`);
    const [a, b] = span(h)!;
    const at = m && (m.state === "reviewed" ? m.at : m.was.at);
    return m
      ? [
          {
            lines: [a - 1, b - 1] as [number, number],
            state: m.state,
            ...(at && { at }),
          },
        ]
      : [];
  });
}

const icon = (path: string, color: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  )}`;

/** The gutter's two marks: a tick for reviewed, a bang for changed since. */
export const ICONS = {
  reviewed: icon("M3 8.5l3.5 3.5L13 4.5", "#3fb950"),
  since: icon("M8 3v6M8 12.5v.5", "#d29922"),
};

/** The words on hover. */
export const hover = (g: Gutter) =>
  g.state === "reviewed"
    ? `**treefy** · reviewed${g.at ? `, marked ${g.at.slice(0, 10)}` : ""}`
    : `**treefy** · changed since you marked it${g.at ? ` on ${g.at.slice(0, 10)}` : ""}`;
