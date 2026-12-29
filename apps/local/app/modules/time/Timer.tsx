import { Clock } from "../../shared/icons";
import { tip } from "../../shared/Tip";
import { go } from "../../store";
import { spent } from "./clock";
import { long } from "./words";

/**
 * How long the change open was read in all, in the top bar, on every page and as wide whatever it says, so nothing beside it moves
 * (ADR-170): `--m` where no change is open. Pressed, the timesheet.
 */
export function Timer() {
  const ms = spent.value;
  const said = ms === undefined ? "--m" : long(ms);
  return (
    <div class="timeroom roomy">
      <button
        type="button"
        class="timer"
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
    </div>
  );
}
