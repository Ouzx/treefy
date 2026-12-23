import { SHAPES } from "../../shared/graph";
import type { Shape } from "../../shared/graph";
import { tip } from "../../shared/Tip";

const SHAPE_ICONS: Record<Shape, preact.JSX.Element> = {
  radial: (
    <>
      <circle cx="12" cy="12" r="2.4" />
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="3.5" r="1.6" fill="currentColor" />
      <circle cx="19.4" cy="16.2" r="1.6" fill="currentColor" />
      <circle cx="4.6" cy="16.2" r="1.6" fill="currentColor" />
    </>
  ),
  metro: (
    <>
      <path d="M3 8h18M8 8c3.5 0 3.5 8 7 8h6" />
      <circle cx="15" cy="16" r="1.6" fill="currentColor" />
    </>
  ),
  lanes: (
    <>
      <rect x="3" y="4.5" width="7.5" height="5.5" rx="1.6" />
      <rect x="13.5" y="4.5" width="7.5" height="5.5" rx="1.6" />
      <rect x="3" y="14" width="7.5" height="5.5" rx="1.6" />
    </>
  ),
  islands: (
    <>
      <circle cx="8" cy="9" r="5" />
      <circle cx="16.5" cy="15.5" r="4.5" />
    </>
  ),
  force: (
    <>
      <circle cx="6" cy="7" r="2.2" />
      <circle cx="17.5" cy="5.5" r="1.8" />
      <circle cx="11.5" cy="17.5" r="2.4" />
      <circle cx="19.5" cy="15.5" r="1.6" />
      <path d="M8.1 6.6 15.7 5.8M7.1 9 10.4 15.4M14 16.9l3.9-1.1M17.8 7.3l1.4 6.5" />
    </>
  ),
};

/** The shapes an atlas can take, as icons beside its legend; the one picked lit by a pill that slides to it. */
export function ShapePicker({
  value,
  onChange,
}: {
  value: Shape;
  onChange: (s: Shape) => void;
}) {
  return (
    <div
      class="shapes"
      role="radiogroup"
      aria-label="The atlas's shape"
      style={{ "--at": SHAPES.findIndex((s) => s.value === value) }}
      {...tip("The atlas's shape", "prevTab", "nextTab")}
    >
      {SHAPES.map((s) => (
        <button
          type="button"
          key={s.value}
          role="radio"
          aria-checked={value === s.value}
          class={value === s.value ? "on" : ""}
          {...tip(s.label)}
          aria-label={s.label}
          onClick={() => onChange(s.value)}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            aria-hidden="true"
          >
            {SHAPE_ICONS[s.value]}
          </svg>
        </button>
      ))}
    </div>
  );
}
