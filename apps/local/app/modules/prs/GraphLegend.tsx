import type { GNode } from "../../shared/graph";
import { Marker, tint } from "../graph/Graph";

/** A marker as the atlas draws it, alone, for a legend: a PR's or a doc's, in its state, with what it carries. */
export const LegendMark = ({
  prs,
  state,
  marks = {},
}: {
  prs: boolean;
  state: string;
  marks?: GNode["marks"];
}) => (
  <svg width="18" height="18" viewBox="-11 -11 22 22" aria-hidden="true">
    <g class={`g-node ${prs ? "pr" : "doc"} ${state} plain-ring`}>
      <Marker
        n={{ id: "", label: "", state, lane: "", group: "", marks }}
        docs={!prs}
      />
    </g>
  </svg>
);

/** A line as an atlas draws it, alone, for a legend: its classes, and its line's hue. */
export const LegendLine = ({ cls, hue }: { cls: string; hue?: number }) => (
  <svg width="22" height="10" aria-hidden="true">
    <path d="M1 5h20" class={cls} style={tint(hue)} />
  </svg>
);

/**
 * What the generic shapes' markers and lines mean: a doc's part in a change; a PR's state by its marker's shape and fill, its line's
 * color by the ring, what it carries, the hubs; then the lines. The app's legend draws them too (modules/help/Legend.tsx#LegendButton).
 */
export function GraphLegend({ prs, hubs }: { prs: boolean; hubs: boolean }) {
  const mk = (state: string, marks?: GNode["marks"]) => (
    <LegendMark prs={prs} state={state} marks={marks} />
  );
  const line = (kind: string, hue?: number) => (
    <LegendLine
      cls={`g-edge ${kind} ${hue === undefined ? "" : "hued"}`}
      hue={hue}
    />
  );
  if (!prs) {
    return (
      <div class="legend" aria-label="Legend">
        <span>
          {mk("root")} root {mk("chg")} changed {mk("lit")} on the way{" "}
          {mk("plain")} untouched
        </span>
        <span>
          {line("tree")} attached {line("cross")} cross-link
        </span>
      </div>
    );
  }
  return (
    <div class="legend" aria-label="Legend">
      <span title="A PR's state reads from its marker's middle: its shape and fill">
        {mk("open")} open {mk("draft")} draft {mk("local")} no PR yet{" "}
        {mk("merged")} merged {mk("closed")} closed
      </span>
      <span title="Each line has a color of its own, as on a subway map: a PR's ring, its lines and its card's edge">
        <span class="legend-hues">
          {[0, 1, 2, 3, 4, 5, 6].map((h) => (
            <i key={h} style={tint(h)} />
          ))}
        </span>
        its line's color
        {hubs && (
          <>
            <svg width="30" height="16" aria-hidden="true">
              <rect class="g-hub" x="1" y="2" width="28" height="12" rx="6" />
            </svg>
            the branch it merges into
          </>
        )}
      </span>
      <span>
        {mk("open", { checks: "pass" })} checks pass{" "}
        {mk("open", { checks: "fail" })} fail{" "}
        {mk("open", { checks: "pending" })} running
      </span>
      <span>
        {mk("open", { clash: true })} conflicts {mk("open", { restack: true })}{" "}
        restack <b class="legend-news">bold</b> new since you looked
      </span>
      <span>
        {line("stack", 0)} stacked {line("mention")} names {line("link")} your
        link
      </span>
    </div>
  );
}
