import { Clock } from "../../shared/icons";
import { tip } from "../../shared/Tip";
import { go } from "../../store";
import { spent } from "./clock";
import { long } from "./words";

/**
 * How long the change open was read in all, in the top bar, on every page: `--m` where no change is open. As wide as what it says,
 * the search beside it having the rest (modules/shell/topbar.css), so nothing else moves (ADR-170, ADR-171). Pressed, the timesheet.
 */
export function Timer() {
  const ms = spent.value;
  const said = ms === undefined ? "--m" : long(ms);
  return (
    <button
      type="button"
      class="timer roomy"
      onClick={() => go({ view: "time" })}
      aria-label={
        ms === undefined
          ? "No change is open: the timesheet"
          : `${said} on this change: the timesheet`
      }
      {...tip(
        ms === undefined
          ? "How long you've read a change, once one is open; press for your timesheet"
          : "How long you've read this change; press for your timesheet"
      )}
    >
      <Clock size={13} />
      {/* A new minute rises in */}
      <span key={said} class="num">
        {said}
      </span>
    </button>
  );
}
