import type { GNode } from "../../shared/graph";
import { Marker, tint } from "../graph/Graph";

/** A PR's marker as the map draws it, alone, for the legend (modules/help/Legend.tsx): in its state, with what it carries. */
export const LegendMark = ({
  state,
  marks = {},
}: {
  state: string;
  marks?: GNode["marks"];
}) => (
  <svg width="18" height="18" viewBox="-11 -11 22 22" aria-hidden="true">
    <g class={`g-node pr ${state} plain-ring`}>
      <Marker n={{ id: "", label: "", state, marks }} />
    </g>
  </svg>
);

/** A line as a map draws it, alone: its classes, and its line's hue. */
export const LegendLine = ({ cls, hue }: { cls: string; hue?: number }) => (
  <svg width="22" height="10" aria-hidden="true">
    <path d="M1 5h20" class={cls} style={tint(hue)} />
  </svg>
);
