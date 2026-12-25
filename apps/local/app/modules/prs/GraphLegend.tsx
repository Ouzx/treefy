import type { GNode } from "../../shared/graph";
import { Marker, tint } from "../graph/Graph";

/** A marker as the atlas draws it, alone, for the legend (modules/help/Legend.tsx): a PR's in its state, with what it carries, or a doc's. */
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
      {prs ? (
        <Marker n={{ id: "", label: "", state, marks }} />
      ) : (
        <rect class="gm-doc" x={-6} y={-6} width={12} height={12} rx={3} />
      )}
    </g>
  </svg>
);

/** A line as an atlas draws it, alone: its classes, and its line's hue. */
export const LegendLine = ({ cls, hue }: { cls: string; hue?: number }) => (
  <svg width="22" height="10" aria-hidden="true">
    <path d="M1 5h20" class={cls} style={tint(hue)} />
  </svg>
);
